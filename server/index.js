import express from 'express';
import cors from 'cors';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { verifyToken } from '@clerk/backend';
import { ensureSeededDatabase } from './seedDb.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Zero-dependency .env loader (does not override existing process.env vars)
(function loadLocalEnv() {
  try {
    const envPath = path.resolve(__dirname, '../.env');
    if (!fs.existsSync(envPath)) return;
    const lines = fs.readFileSync(envPath, 'utf-8').split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx <= 0) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      let val = trimmed.slice(eqIdx + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (key && process.env[key] === undefined) {
        process.env[key] = val;
      }
    }
  } catch {
    // Ignore missing or unreadable .env
  }
})();
const DB_FILE = process.env.AGRICHAIN_DB_FILE
  ? path.resolve(process.env.AGRICHAIN_DB_FILE)
  : path.join(__dirname, 'data', 'db.json');
const DATA_DIR = path.dirname(DB_FILE);
const UPLOADS_DIR = process.env.AGRICHAIN_UPLOADS_DIR
  ? path.resolve(process.env.AGRICHAIN_UPLOADS_DIR)
  : path.join(__dirname, 'uploads');
const DIST_DIR = path.resolve(__dirname, '..', 'dist');
const DIST_INDEX = path.join(DIST_DIR, 'index.html');

function ensureStorageDirs() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

function isValidDbShape(obj) {
  return Boolean(
    obj &&
      typeof obj === 'object' &&
      Array.isArray(obj.users) &&
      Array.isArray(obj.chambers) &&
      Array.isArray(obj.batches)
  );
}

function ensureValidDb() {
  ensureStorageDirs();
  if (!fs.existsSync(DB_FILE)) {
    console.warn('Database file missing at server/data/db.json — seeding clean initial database.');
    return ensureSeededDatabase(DB_FILE);
  }
  try {
    const raw = fs.readFileSync(DB_FILE, 'utf-8').trim();
    if (!raw) {
      console.warn('Database file server/data/db.json was empty — re-seeding clean database.');
      return ensureSeededDatabase(DB_FILE);
    }
    const parsed = JSON.parse(raw);
    if (!isValidDbShape(parsed)) {
      console.warn('Database file server/data/db.json missing required arrays — re-seeding clean database.');
      return ensureSeededDatabase(DB_FILE);
    }
    if (!Array.isArray(parsed.sessions)) parsed.sessions = [];
    if (!Array.isArray(parsed.revokedTokens)) parsed.revokedTokens = [];
    if (!Array.isArray(parsed.notifications)) parsed.notifications = [];
    return parsed;
  } catch (err) {
    console.warn(`Corrupted server/data/db.json (${err.message}) — re-seeding clean database.`);
    return ensureSeededDatabase(DB_FILE);
  }
}

ensureValidDb();

function readDb() {
  return ensureValidDb();
}

function writeDb(data) {
  ensureStorageDirs();
  const payload = JSON.stringify(data, null, 2);
  const tmpFile = `${DB_FILE}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.writeFileSync(tmpFile, payload, 'utf-8');
    fs.renameSync(tmpFile, DB_FILE);
  } catch (err) {
    try {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    } catch {
      // ignore temp cleanup failure
    }
    throw err;
  }
}

const ALLOWED_CROPS = ['Pomegranate', 'Onion', 'Grapes'];

function normalizeTopCrop(rawName) {
  if (!rawName || typeof rawName !== 'string') return null;
  const trimmed = rawName.trim().toLowerCase();
  return ALLOWED_CROPS.find((c) => c.toLowerCase() === trimmed) || null;
}

function toTons(quintals) {
  return Number((Number(quintals || 0) / 10).toFixed(2));
}

function extractImageDimensions(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.byteLength < 24) return null;
  // PNG IHDR (bytes 16..23)
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
    return {
      width: buffer.readUInt32BE(16),
      height: buffer.readUInt32BE(20),
    };
  }
  // JPEG SOF0 / SOF1 / SOF2 markers
  if (buffer[0] === 0xff && buffer[1] === 0xd8) {
    let offset = 2;
    while (offset + 9 < buffer.byteLength) {
      if (buffer[offset] !== 0xff) {
        offset += 1;
        continue;
      }
      const marker = buffer[offset + 1];
      if (marker === 0xd9 || marker === 0xda) break;
      const segLen = buffer.readUInt16BE(offset + 2);
      if (segLen < 2) break;
      if (
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf)
      ) {
        if (offset + 8 < buffer.byteLength) {
          return {
            height: buffer.readUInt16BE(offset + 5),
            width: buffer.readUInt16BE(offset + 7),
          };
        }
      }
      offset += 2 + segLen;
    }
  }
  return null;
}

function validateVisionAndImageBuffer(body = {}) {
  const {
    photoDataUrl,
    cropType,
    cropName,
    expectedCrop,
    detectedCrop,
    accepted,
    isSupportedCrop,
    isValidCrop,
    reason,
    confidence,
  } = body || {};

  if (accepted === false || isSupportedCrop === false || isValidCrop === false) {
    return {
      ok: false,
      error:
        reason ||
        'Unsupported image: Only Pomegranate, Grapes, and Onion photos are accepted. Please upload a clear photo of one of these three crops.',
      detectedCrop: detectedCrop || null,
      confidence: Number.isFinite(Number(confidence)) ? Number(confidence) : 0,
    };
  }

  const targetCrop = normalizeTopCrop(expectedCrop || cropType || cropName);
  const cleanDetected = normalizeTopCrop(detectedCrop);
  if (detectedCrop !== undefined && detectedCrop !== null && detectedCrop !== '' && !cleanDetected) {
    return {
      ok: false,
      error:
        'Unsupported image: Only Pomegranate, Grapes, and Onion photos are accepted. Please upload a clear photo of one of these three crops.',
      detectedCrop: null,
      confidence: Number.isFinite(Number(confidence)) ? Number(confidence) : 0,
    };
  }
  if (targetCrop && cleanDetected && targetCrop !== cleanDetected) {
    return {
      ok: false,
      error: `Crop mismatch: Selected ${targetCrop}, but image was identified as ${cleanDetected}.`,
      detectedCrop: cleanDetected,
      confidence: Number.isFinite(Number(confidence)) ? Number(confidence) : 0,
    };
  }

  if (!photoDataUrl || typeof photoDataUrl !== 'string') {
    return {
      ok: false,
      error: 'A verified uploaded crop photo is required to book cold storage.',
      detectedCrop: cleanDetected || null,
    };
  }
  const imgMatch = photoDataUrl.match(/^data:image\/(jpeg|jpg|png|webp);base64,(.+)$/i);
  if (!imgMatch) {
    return {
      ok: false,
      error: 'A verified uploaded crop photo is required to book cold storage.',
      detectedCrop: cleanDetected || null,
    };
  }
  const decodedBuffer = Buffer.from(imgMatch[2], 'base64');
  if (decodedBuffer.byteLength < 5120 || decodedBuffer.byteLength > 8 * 1024 * 1024) {
    return {
      ok: false,
      error: 'Uploaded crop photo must be between 5 KB and 8 MB.',
      detectedCrop: cleanDetected || null,
    };
  }
  if (!detectValidImageExt(decodedBuffer)) {
    return {
      ok: false,
      error: 'Uploaded file signature does not match a valid JPEG, PNG, or WebP image.',
      detectedCrop: cleanDetected || null,
    };
  }
  const dims = extractImageDimensions(decodedBuffer);
  if (dims && (dims.width < 64 || dims.height < 64)) {
    return {
      ok: false,
      error:
        'Unsupported image: Image resolution is smaller than 64×64px. Only Pomegranate, Grapes, and Onion photos are accepted.',
      detectedCrop: null,
    };
  }

  return { ok: true, decodedBuffer, detectedCrop: cleanDetected || targetCrop || null };
}

function detectValidImageExt(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.byteLength < 5120 || buffer.byteLength > 8 * 1024 * 1024) {
    return null;
  }
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'jpg';
  }
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'png';
  }
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }
  return null;
}

function saveBase64PhotoToFile(batchId, dataUrl) {
  if (!dataUrl || typeof dataUrl !== 'string') {
    return null;
  }
  const match = dataUrl.match(/^data:image\/(jpeg|jpg|png|webp);base64,(.+)$/i);
  if (!match) return null;
  const buffer = Buffer.from(match[2], 'base64');
  const detectedExt = detectValidImageExt(buffer);
  if (!detectedExt) return null;
  const safeId = path.basename(String(batchId)).replace(/[^a-zA-Z0-9_-]/g, '');
  const filePath = path.join(UPLOADS_DIR, `${safeId}.${detectedExt}`);
  fs.writeFileSync(filePath, buffer);
  return `/uploads/${safeId}.${detectedExt}`;
}

// Normalize legacy statuses, ownership, chamber tonnage, & inline base64/blob photos on startup
(function normalizeDbOnStartup() {
  try {
    const db = readDb();
    let changed = false;
    const statusMap = {
      'Pending Approval': 'PENDING_APPROVAL',
      'Officially Graded': 'GRADED',
      'In Cold Storage': 'IN_STORAGE',
      'Dispatched': 'DISPATCHED',
    };
    const cropFallback = {
      Pomegranate: '/images/crops/pomegranate.jpg',
      Onion: '/images/crops/onion.jpg',
      Grapes: '/images/crops/grapes.jpg',
    };
    const usersByEmail = new Map((db.users || []).map(u => [u.email.toLowerCase(), u]));

    (db.batches || []).forEach((b) => {
      if (statusMap[b.status]) {
        b.status = statusMap[b.status];
        changed = true;
      }
      if (!b.farmerId && b.farmerEmail) {
        const owner = usersByEmail.get(b.farmerEmail.toLowerCase());
        if (owner) {
          b.farmerId = owner.id;
          changed = true;
        }
      }
      if (b.photoUrl && b.photoUrl.startsWith('data:image/')) {
        const saved = saveBase64PhotoToFile(b.id, b.photoUrl);
        if (saved) { b.photoUrl = saved; changed = true; }
      } else if (b.photoUrl && b.photoUrl.startsWith('blob:')) {
        b.photoUrl = cropFallback[b.cropName] || cropFallback.Pomegranate;
        changed = true;
      }
      if (!b.activityHistory && b.timeline) {
        b.activityHistory = b.timeline;
        changed = true;
      }
      // Sanitize any legacy jargon strings in batch activity history
      [b.activityHistory, b.timeline].forEach((list) => {
        if (!Array.isArray(list)) return;
        list.forEach((step) => {
          if (typeof step.detail === 'string') {
            let clean = step.detail
              .replace(/Cryptographic SHA-256 fingerprint anchored\./gi, 'Quality scan record saved.')
              .replace(/SHA-256 fingerprint anchored\./gi, 'Quality scan record saved.')
              .replace(/Cryptographic seal confirmed\./gi, 'Certified APMC gate pass issued.');
            if (clean !== step.detail) {
              step.detail = clean;
              changed = true;
            }
          }
        });
      });
    });

    // Reconcile every chamber's usedTon accurately against IN_STORAGE batches
    (db.chambers || []).forEach((c) => {
      const assignedBatches = (db.batches || []).filter(
        (b) => b.status === 'IN_STORAGE' && (b.chamberId === c.id || b.chamber === c.name || b.chamber === c.id)
      );
      const exactTons = Number(assignedBatches.reduce((sum, b) => sum + toTons(b.quantityQuintals), 0).toFixed(2));
      if (c.usedTon !== exactTons) {
        c.usedTon = exactTons;
        c.crop = assignedBatches.length > 0 ? assignedBatches[assignedBatches.length - 1].cropName : 'Empty / Ready';
        c.status = exactTons > 0 ? 'Optimal' : 'Ready';
        changed = true;
      }
    });

    if (changed) writeDb(db);
  } catch (e) {
    console.warn('DB startup normalization skipped:', e.message);
  }
})();

// Crypto password & JWT helpers
function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, key] = stored.split(':');
  const hashBuf = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(key, 'hex');
  if (hashBuf.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(hashBuf, keyBuf);
}

const app = express();
const PORT = Number(process.env.PORT) || 3001;
const HOST = process.env.HOST || (process.env.PORT ? '0.0.0.0' : '127.0.0.1');
const JWT_SECRET = process.env.JWT_SECRET || 'agrichain-dev-secret-key';

function toBase64Url(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function fromBase64Url(str) {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  return Buffer.from(padded, 'base64').toString('utf-8');
}

function signJwt(user) {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = toBase64Url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = toBase64Url(
    JSON.stringify({
      sub: user.id,
      email: user.email,
      role: user.role,
      name: user.name,
      terminal: user.terminal,
      jti: crypto.randomBytes(12).toString('hex'),
      iat: nowSec,
      exp: nowSec + 7 * 24 * 60 * 60,
    })
  );
  const signature = crypto
    .createHmac('sha256', JWT_SECRET)
    .update(`${header}.${payload}`)
    .digest('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
  return `${header}.${payload}.${signature}`;
}

function verifyJwt(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, payload, signature] = parts;
  const expectedSig = crypto
    .createHmac('sha256', JWT_SECRET)
    .update(`${header}.${payload}`)
    .digest('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
  const sigBuf = Buffer.from(signature);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const claims = JSON.parse(fromBase64Url(payload));
    if (!claims || !claims.sub) return null;
    if (claims.exp && Math.floor(Date.now() / 1000) > Number(claims.exp)) return null;
    return claims;
  } catch {
    return null;
  }
}

app.use(cors());
app.use(express.json({ limit: '15mb' }));
app.use('/uploads', express.static(UPLOADS_DIR));

app.get('/api/health', (req, res) => {
  try {
    const db = readDb();
    return res.json({
      ok: true,
      status: 'healthy',
      uptime: Number(process.uptime().toFixed(2)),
      batches: Array.isArray(db.batches) ? db.batches.length : 0,
      timestamp: new Date().toISOString()
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// Auth & Role middleware
function authenticate(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authentication required. Please sign in.' });
  }

  const token = authHeader.split(' ')[1];
  const db = readDb();
  const revoked = new Set(Array.isArray(db.revokedTokens) ? db.revokedTokens : []);
  const jwtClaims = verifyJwt(token);

  let user = null;
  if (jwtClaims) {
    if (jwtClaims.jti && revoked.has(jwtClaims.jti)) {
      return res.status(401).json({ error: 'Session expired or logged out. Please sign in again.' });
    }
    user = db.users.find(u => u.id === jwtClaims.sub);
  } else {
    const session = (db.sessions || []).find(s => s.token === token);
    if (!session) {
      return res.status(401).json({ error: 'Session expired or invalid token' });
    }
    user = db.users.find(u => u.id === session.userId);
  }

  if (!user) {
    return res.status(401).json({ error: 'User not found' });
  }

  req.user = {
    id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone || null,
    role: user.role,
    terminal: user.terminal,
    avatar: user.avatar || null,
    authProvider: user.authProvider || 'local',
  };
  req.authToken = token;
  req.jwtClaims = jwtClaims;
  next();
}

const requireAuth = authenticate;

function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        error: `Forbidden: requires role ${allowedRoles.join(' or ')}`
      });
    }
    next();
  };
}

// ==========================================
// 1. AUTH API
// ==========================================

app.get('/api/auth/config', (req, res) => {
  return res.json({
    clerkPublishableKey:
      process.env.VITE_CLERK_PUBLISHABLE_KEY || process.env.CLERK_PUBLISHABLE_KEY || '',
  });
});

app.post('/api/auth/clerk', async (req, res) => {
  try {
    const { token, email, phone, name, avatar, role } = req.body || {};
    if (!token || typeof token !== 'string' || !token.trim()) {
      return res.status(400).json({ error: 'Clerk session token is required' });
    }

    const secretKey = process.env.CLERK_SECRET_KEY;
    if (!secretKey) {
      return res.status(500).json({ error: 'Clerk authentication is not configured on the server' });
    }

    let verified;
    try {
      verified = await verifyToken(token.trim(), { secretKey });
    } catch (verifyErr) {
      console.warn('Clerk verifyToken failed:', verifyErr?.message || verifyErr);
      return res.status(401).json({ error: 'Invalid or expired Clerk session token' });
    }

    const clerkUserId = verified?.sub;
    if (!clerkUserId) {
      return res.status(401).json({ error: 'Invalid Clerk token subject' });
    }

    let resolvedEmail = typeof email === 'string' && email.trim() ? email.trim() : null;
    let resolvedPhone = typeof phone === 'string' && phone.trim() ? phone.trim() : null;
    let resolvedName = typeof name === 'string' && name.trim() ? name.trim() : null;
    let resolvedAvatar = typeof avatar === 'string' && avatar.trim() ? avatar.trim() : null;

    // Fetch profile from Clerk Backend API when email/phone wasn't supplied
    if (!resolvedEmail && !resolvedPhone) {
      try {
        const clerkRes = await fetch(
          `https://api.clerk.com/v1/users/${encodeURIComponent(clerkUserId)}`,
          {
            headers: {
              Authorization: `Bearer ${secretKey}`,
            },
          }
        );
        if (clerkRes.ok) {
          const clerkProfile = await clerkRes.json();
          const primaryEmailObj =
            (clerkProfile.email_addresses || []).find(
              (e) => e.id === clerkProfile.primary_email_address_id
            ) || (clerkProfile.email_addresses || [])[0];
          const primaryPhoneObj =
            (clerkProfile.phone_numbers || []).find(
              (p) => p.id === clerkProfile.primary_phone_number_id
            ) || (clerkProfile.phone_numbers || [])[0];
          resolvedEmail = primaryEmailObj?.email_address || resolvedEmail;
          resolvedPhone = primaryPhoneObj?.phone_number || resolvedPhone;
          if (!resolvedName) {
            const fullName = `${clerkProfile.first_name || ''} ${clerkProfile.last_name || ''}`.trim();
            resolvedName = fullName || clerkProfile.username || null;
          }
          if (!resolvedAvatar && clerkProfile.image_url) {
            resolvedAvatar = clerkProfile.image_url;
          }
        }
      } catch (fetchErr) {
        console.warn('Clerk profile fetch fallback failed:', fetchErr?.message || fetchErr);
      }
    }

    const cleanRoleInput = typeof role === 'string' ? role.trim().toLowerCase() : 'farmer';
    const cleanRole = ['farmer', 'manager'].includes(cleanRoleInput) ? cleanRoleInput : 'farmer';
    const normalizedEmail = resolvedEmail
      ? resolvedEmail.toLowerCase()
      : `${clerkUserId}@phone.agrichain.local`;

    const db = readDb();
    let user = db.users.find(
      (u) =>
        u.clerkId === clerkUserId ||
        (u.email && u.email.toLowerCase() === normalizedEmail)
    );

    if (user) {
      user.clerkId = clerkUserId;
      user.phone = resolvedPhone || user.phone || null;
      user.avatar = resolvedAvatar || user.avatar || null;
      if (!user.authProvider) {
        user.authProvider = 'clerk';
      }
      writeDb(db);
    } else {
      const defaultTerminal =
        cleanRole === 'manager' ? 'Hubballi Cold Terminal WH-HUB-01' : 'Hubballi APMC Yard';
      const fallbackDisplayName = resolvedEmail
        ? resolvedEmail.split('@')[0]
        : resolvedPhone || 'AgriChain User';
      user = {
        id: `usr_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
        name: (resolvedName || fallbackDisplayName).slice(0, 80),
        email: normalizedEmail,
        phone: resolvedPhone || null,
        role: cleanRole,
        terminal: defaultTerminal,
        authProvider: 'clerk',
        clerkId: clerkUserId,
        avatar: resolvedAvatar || null,
        createdAt: new Date().toISOString(),
      };
      db.users.push(user);
      writeDb(db);
    }

    const jwtToken = signJwt(user);
    const safeUser = {
      id: user.id,
      name: user.name,
      email: user.email,
      phone: user.phone || null,
      role: user.role,
      terminal: user.terminal,
      avatar: user.avatar || null,
      authProvider: user.authProvider || 'clerk',
    };

    return res.json({ token: jwtToken, user: safeUser });
  } catch (err) {
    console.error('Clerk auth error:', err);
    return res.status(500).json({ error: 'Failed to authenticate with Clerk' });
  }
});

app.post('/api/auth/register', (req, res) => {
  try {
    const { name, email, password, role = 'farmer', terminal } = req.body || {};
    const cleanName = typeof name === 'string' ? name.trim() : '';
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const cleanRole = typeof role === 'string' ? role.trim().toLowerCase() : 'farmer';
    if (!cleanName || cleanName.length < 2 || !cleanEmail || !password) {
      return res.status(400).json({ error: 'Valid name, email, and password are required' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ error: 'Please provide a valid email address' });
    }
    if (typeof password !== 'string' || password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters' });
    }
    if (!['farmer', 'manager'].includes(cleanRole)) {
      return res.status(400).json({ error: 'Role must be farmer or manager' });
    }

    const db = readDb();
    const existing = db.users.find(u => u.email.toLowerCase() === cleanEmail);
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists' });
    }

    const defaultTerminal =
      cleanRole === 'manager' ? 'Hubballi Cold Terminal WH-HUB-01' : 'Hubballi APMC Yard';
    const user = {
      id: `usr_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      name: cleanName.slice(0, 80),
      email: cleanEmail,
      passwordHash: hashPassword(password),
      role: cleanRole,
      terminal: (typeof terminal === 'string' && terminal.trim() ? terminal.trim() : defaultTerminal).slice(0, 120),
      createdAt: new Date().toISOString()
    };

    const token = signJwt(user);
    db.users.push(user);
    writeDb(db);

    const safeUser = {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      terminal: user.terminal
    };

    return res.status(201).json({ token, user: safeUser });
  } catch (err) {
    console.error('Registration error:', err);
    return res.status(500).json({ error: 'Failed to register user' });
  }
});

app.post('/api/auth/login', (req, res) => {
  try {
    const { email, password } = req.body || {};
    if (!email || !password || typeof email !== 'string' || typeof password !== 'string') {
      return res.status(400).json({ error: 'Email and password are required' });
    }

    const db = readDb();
    const user = db.users.find(u => u.email.toLowerCase() === email.trim().toLowerCase());
    if (!user || !verifyPassword(password, user.passwordHash)) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const token = signJwt(user);

    const safeUser = {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      terminal: user.terminal
    };

    return res.json({ token, user: safeUser });
  } catch (err) {
    console.error('Login error:', err);
    return res.status(500).json({ error: 'Failed to login' });
  }
});

app.get('/api/auth/me', authenticate, (req, res) => {
  return res.json({ user: req.user });
});

app.post('/api/auth/logout', authenticate, (req, res) => {
  const db = readDb();
  let changed = false;
  if (Array.isArray(db.sessions) && db.sessions.some(s => s.token === req.authToken)) {
    db.sessions = db.sessions.filter(s => s.token !== req.authToken);
    changed = true;
  }
  if (req.jwtClaims?.jti) {
    if (!Array.isArray(db.revokedTokens)) db.revokedTokens = [];
    if (!db.revokedTokens.includes(req.jwtClaims.jti)) {
      db.revokedTokens = [req.jwtClaims.jti, ...db.revokedTokens].slice(0, 200);
      changed = true;
    }
  }
  if (changed) writeDb(db);
  return res.json({ ok: true, message: 'Logged out successfully' });
});

// ==========================================
// 2. BATCHES API (FARM-TO-MARKET OPERATIONS)
// ==========================================

app.get('/api/batches', requireAuth, (req, res) => {
  try {
    const db = readDb();
    const allBatches = db.batches || [];

    if (req.user.role === 'farmer') {
      const ownBatches = allBatches.filter((b) => {
        if (b.farmerId && b.farmerId === req.user.id) return true;
        if (b.farmerEmail && b.farmerEmail.toLowerCase() === req.user.email.toLowerCase()) return true;
        return false;
      });
      return res.json(ownBatches);
    }

    return res.json(allBatches);
  } catch (err) {
    return res.status(500).json({ error: 'Failed to fetch batches' });
  }
});

// Public Trace handler (no login required — strictly sanitized provenance fields only)
const publicTraceHandler = (req, res) => {
  try {
    const { batchId } = req.params;
    const db = readDb();
    const batch = db.batches.find(b => b.id.toLowerCase() === batchId.trim().toLowerCase());
    if (!batch) {
      return res.status(404).json({ error: `Batch '${batchId}' not found` });
    }

    const publicBatch = {
      id: batch.id,
      cropName: batch.cropName,
      variety: batch.variety,
      farmerName: batch.farmerName,
      mandi: batch.mandi,
      quantityQuintals: batch.quantityQuintals,
      durationMonths: batch.durationMonths,
      chamberId: batch.chamberId || null,
      chamber: batch.chamber,
      optimalTemp: batch.optimalTemp,
      currentTemp: batch.currentTemp,
      humidity: batch.humidity,
      aiGrade: batch.aiGrade,
      grade: batch.grade,
      freshnessScore: batch.freshnessScore,
      blemishPct: batch.blemishPct,
      shelfLifeDays: batch.shelfLifeDays,
      status: batch.status,
      photoUrl: batch.photoUrl,
      requestedAt: batch.requestedAt,
      approvedAt: batch.approvedAt,
      storedAt: batch.storedAt,
      dispatchedAt: batch.dispatchedAt,
      dispatchedFreshness: batch.dispatchedFreshness ?? null,
      dispatchedCondition: batch.dispatchedCondition ?? null,
      daysStored: batch.daysStored ?? null,
      buyerName: batch.buyerName || null,
      destinationMandi: batch.destinationMandi || null,
      finalPricePerQuintal: batch.finalPricePerQuintal || null,
      vehicleNumber: batch.vehicleNumber || batch.dispatchDetails?.vehicleNumber || null,
      dispatchDetails: batch.dispatchDetails || null,
      inspectorName: batch.inspectorName || null,
      inspectorNotes: batch.inspectorNotes || null,
      lastQualityCheck: batch.lastQualityCheck || null,
      qualityChecks: Array.isArray(batch.qualityChecks) ? batch.qualityChecks : [],
      activityHistory: batch.activityHistory || batch.timeline || []
    };

    return res.json({ batch: publicBatch });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to fetch batch details' });
  }
};

app.get('/api/batches/:batchId', publicTraceHandler);
app.get('/api/trace/:batchId', publicTraceHandler);

// Strict crop image pre-check / vision validation endpoint
app.post('/api/vision/analyze', (req, res) => {
  const check = validateVisionAndImageBuffer(req.body || {});
  if (!check.ok) {
    return res.status(400).json({
      accepted: false,
      isSupportedCrop: false,
      detectedCrop: check.detectedCrop || null,
      confidence: check.confidence || 0,
      reason: check.error,
    });
  }
  return res.json({
    accepted: true,
    isSupportedCrop: true,
    detectedCrop: check.detectedCrop,
    reason: 'Verified crop photograph.',
  });
});

// Farmer creates a new harvest scan & cold booking request
app.post('/api/batches', requireAuth, requireRole('farmer'), (req, res) => {
  try {
    const {
      cropType,
      cropName,
      variety,
      aiGrade = 'Grade A',
      freshnessScore = 90,
      blemishPct = 2.0,
      optimalTemp = '5–7°C',
      humidity = '90–95%',
      shelfLifeDays = 60,
      photoDataUrl,
      quantityQuintals,
      durationMonths,
      durationDays,
      estimatedRent
    } = req.body || {};

    const normalizedCrop = normalizeTopCrop(cropType || cropName);
    if (!normalizedCrop) {
      return res.status(400).json({
        error: 'Unsupported image: Only Pomegranate, Grapes, and Onion photos are accepted.',
      });
    }

    // Validate AI scan metadata ranges & grade enum
    if (!['Grade A', 'Grade B', 'Grade C'].includes(aiGrade)) {
      return res.status(400).json({ error: 'aiGrade must be Grade A, Grade B, or Grade C.' });
    }
    const parsedFreshness = Number(freshnessScore);
    if (!Number.isFinite(parsedFreshness) || parsedFreshness < 10 || parsedFreshness > 100) {
      return res.status(400).json({ error: 'freshnessScore must be between 10 and 100.' });
    }
    const parsedBlemish = Number(blemishPct);
    if (!Number.isFinite(parsedBlemish) || parsedBlemish < 0 || parsedBlemish > 100) {
      return res.status(400).json({ error: 'blemishPct must be between 0 and 100.' });
    }
    const parsedShelfDays = Number(shelfLifeDays);
    if (!Number.isFinite(parsedShelfDays) || parsedShelfDays < 1 || parsedShelfDays > 365) {
      return res.status(400).json({ error: 'shelfLifeDays must be between 1 and 365.' });
    }

    // Require valid crop photo (5 KB – 8 MB, JPEG/PNG/WebP magic bytes, >=64px) & no rejection/mismatch
    const imageCheck = validateVisionAndImageBuffer(req.body || {});
    if (!imageCheck.ok) {
      return res.status(400).json({ error: imageCheck.error });
    }

    // Validate numeric boundaries (1–200 quintals, 1–12 months)
    const qty = Number(quantityQuintals);
    const months = Number(durationMonths);
    if (!Number.isFinite(qty) || qty < 1 || qty > 200) {
      return res.status(400).json({ error: 'Harvest weight must be between 1 and 200 quintals.' });
    }
    if (!Number.isFinite(months) || months < 1 || months > 12) {
      return res.status(400).json({ error: 'Storage duration must be between 1 and 12 months.' });
    }
    if (durationDays !== undefined) {
      const daysVal = Number(durationDays);
      if (!Number.isFinite(daysVal) || daysVal < 1 || daysVal > 365) {
        return res.status(400).json({ error: 'Storage durationDays must be between 1 and 365.' });
      }
    }
    if (estimatedRent !== undefined) {
      const rentVal = Number(estimatedRent);
      if (!Number.isFinite(rentVal) || rentVal < 0) {
        return res.status(400).json({ error: 'estimatedRent cannot be negative.' });
      }
    }

    const db = readDb();

    // Server-trusted farmer identity from verified auth token
    const farmerId = req.user.id;
    const farmerName = req.user.name;
    const farmerEmail = req.user.email;
    const mandi = req.user.terminal || 'Hubballi APMC Yard';

    // Anti-spam & active lot cap
    const farmerBatches = (db.batches || []).filter(
      (b) => b.farmerId === farmerId || (b.farmerEmail && b.farmerEmail.toLowerCase() === farmerEmail.toLowerCase())
    );
    const nowMs = Date.now();
    const recentDup = farmerBatches.find((b) => b.requestedAt && nowMs - new Date(b.requestedAt).getTime() < 5000);
    if (recentDup) {
      return res.status(429).json({ error: 'Please wait a few seconds before submitting another booking.' });
    }
    const activeNonDispatched = farmerBatches.filter((b) => b.status !== 'DISPATCHED');
    if (activeNonDispatched.length >= 10) {
      return res.status(429).json({ error: 'Maximum limit of 10 active cold storage bookings reached.' });
    }

    const cropCodes = { Pomegranate: 'POM', Onion: 'ONI', Grapes: 'GRP' };
    const cropCode = cropCodes[normalizedCrop] || normalizedCrop.substring(0, 3).toUpperCase();
    const existingIds = new Set((db.batches || []).map((b) => b.id));
    let batchId = '';
    do {
      const randomNum = Math.floor(100 + Math.random() * 900);
      batchId = `${cropCode}-HUB-2026-0${randomNum}`;
    } while (existingIds.has(batchId));

    // Always calculate subsidized monthly rent server-side (₹125/qtl/month) to prevent rent tampering
    const effectiveRent = Math.round(qty * 125);

    // Save uploaded base64 photo to server/uploads/<batchId>.jpg
    const finalPhotoUrl = saveBase64PhotoToFile(batchId, photoDataUrl);

    const initialTimeline = [
      {
        step: 1,
        title: 'Harvest Photo Scanned & Booked',
        time: new Date().toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }),
        actor: `${farmerName} (Farmer)`,
        completed: true,
        detail: `AI quality scan complete — ${aiGrade} grade, ${freshnessScore}% freshness verified by APMC system.`
      },
      {
        step: 2,
        title: 'Storage Approved & Graded',
        time: 'Pending Inspection',
        actor: 'APMC Manager',
        completed: false,
        detail: 'Warehouse manager inspects harvest and assigns official certified grade.'
      },
      {
        step: 3,
        title: 'Cold Chamber Stored',
        time: 'Pending Assignment',
        actor: 'APMC Cold Chain',
        completed: false,
        detail: 'Produce transferred to optimal temperature-controlled cold chamber.'
      },
      {
        step: 4,
        title: 'Dispatched to Market',
        time: 'Awaiting Order',
        actor: 'Marketplace Buyer',
        completed: false,
        detail: 'Batch will be fulfilled and dispatched with certified APMC gate pass upon buyer order.'
      }
    ];

    const newBatch = {
      id: batchId,
      cropName: normalizedCrop,
      variety: variety || 'Regional APMC Standard',
      farmerId,
      farmerName,
      farmerEmail,
      mandi,
      quantityQuintals: qty,
      durationMonths: months,
      chamberId: null,
      chamber: 'Unassigned (Pending Approval)',
      optimalTemp,
      currentTemp: 'Ambient Inflow',
      humidity,
      aiGrade,
      grade: aiGrade,
      freshnessScore: Number(freshnessScore),
      blemishPct: Number(blemishPct),
      shelfLifeDays: Number(shelfLifeDays),
      status: 'PENDING_APPROVAL',
      photoUrl: finalPhotoUrl,
      requestedAt: new Date().toISOString(),
      approvedAt: null,
      storedAt: null,
      dispatchedAt: null,
      inspectorNotes: null,
      inspectorName: null,
      monthlyRent: effectiveRent,
      activityHistory: initialTimeline,
      timeline: initialTimeline
    };

    db.batches.unshift(newBatch);
    writeDb(db);

    return res.status(201).json(newBatch);
  } catch (err) {
    console.error('Error creating batch:', err);
    return res.status(500).json({ error: 'Failed to create storage request' });
  }
});

// Manager approves incoming request and records official harvest quality grading
app.patch('/api/batches/:batchId/approve', requireAuth, requireRole('manager'), (req, res) => {
  try {
    const { batchId } = req.params;
    const {
      officialGrade,
      grade,
      inspectorNotes = 'Standard physical visual inspection confirmed.'
    } = req.body || {};

    const resolvedGrade = officialGrade || grade;
    if (!['Grade A', 'Grade B', 'Grade C'].includes(resolvedGrade)) {
      return res.status(400).json({ error: 'Official grade must be Grade A, Grade B, or Grade C.' });
    }

    const db = readDb();
    const batchIndex = db.batches.findIndex(b => b.id.toLowerCase() === batchId.trim().toLowerCase());
    if (batchIndex === -1) {
      return res.status(404).json({ error: 'Batch not found' });
    }

    const batch = db.batches[batchIndex];
    if (batch.status !== 'PENDING_APPROVAL') {
      return res.status(400).json({ error: `Cannot approve batch in status ${batch.status}.` });
    }

    const inspectorName = req.user.name;
    batch.grade = resolvedGrade;
    batch.status = 'GRADED';
    batch.approvedAt = new Date().toISOString();
    batch.inspectorNotes = inspectorNotes;
    batch.inspectorName = inspectorName;

    const step2 = {
      step: 2,
      title: 'Storage Approved & Graded',
      time: new Date().toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }),
      actor: `${inspectorName} (APMC Inspector)`,
      completed: true,
      detail: `Physical inspection confirmed official ${resolvedGrade}. ${inspectorNotes}`
    };

    if (Array.isArray(batch.activityHistory) && batch.activityHistory.length >= 2) {
      batch.activityHistory[1] = step2;
    }
    if (Array.isArray(batch.timeline) && batch.timeline.length >= 2) {
      batch.timeline[1] = step2;
    }

    writeDb(db);
    return res.json(batch);
  } catch (err) {
    console.error('Error approving batch:', err);
    return res.status(500).json({ error: 'Failed to approve batch' });
  }
});

// Manager assigns graded batch to a cold storage chamber
app.patch('/api/batches/:batchId/assign-chamber', requireAuth, requireRole('manager'), (req, res) => {
  try {
    const { batchId } = req.params;
    const { chamberId } = req.body || {};

    if (!chamberId) {
      return res.status(400).json({ error: 'chamberId is required' });
    }

    const db = readDb();
    const batch = db.batches.find(b => b.id.toLowerCase() === batchId.trim().toLowerCase());
    if (!batch) {
      return res.status(404).json({ error: 'Batch not found' });
    }
    if (batch.status !== 'GRADED') {
      return res.status(400).json({ error: `Batch must be officially graded before assigning a cold chamber (current status: ${batch.status}).` });
    }

    const chamber = db.chambers.find(c => c.id === chamberId);
    if (!chamber) {
      return res.status(404).json({ error: `Chamber '${chamberId}' not found` });
    }

    // Exact quintals-to-tons check
    const batchTons = toTons(batch.quantityQuintals);
    const nextUsedTons = Number((chamber.usedTon + batchTons).toFixed(2));
    if (nextUsedTons > chamber.capacityTon) {
      return res.status(400).json({
        error: `Not enough remaining capacity in ${chamber.name}. Choose another cold bay.`
      });
    }

    chamber.usedTon = nextUsedTons;
    chamber.crop = batch.cropName;
    chamber.status = 'Optimal';

    batch.chamberId = chamber.id;
    batch.chamber = chamber.name;
    batch.status = 'IN_STORAGE';
    batch.currentTemp = chamber.temp;
    batch.humidity = chamber.humidity;
    batch.storedAt = new Date().toISOString();

    const step3 = {
      step: 3,
      title: 'Cold Chamber Stored',
      time: new Date().toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }),
      actor: `${chamber.name}`,
      completed: true,
      detail: `Transferred to ${chamber.name} maintained at ${chamber.temp}, ${chamber.humidity} RH.`
    };

    if (Array.isArray(batch.activityHistory) && batch.activityHistory.length >= 3) {
      batch.activityHistory[2] = step3;
    }
    if (Array.isArray(batch.timeline) && batch.timeline.length >= 3) {
      batch.timeline[2] = step3;
    }

    writeDb(db);
    return res.json({ batch, chambers: db.chambers });
  } catch (err) {
    console.error('Error assigning chamber:', err);
    return res.status(500).json({ error: 'Failed to assign cold chamber' });
  }
});

function computeBatchDispatchSnapshot(batch, chamber, dispatchedAtIso) {
  const cropKey = String(batch?.cropName || batch?.cropType || 'Pomegranate').trim().toLowerCase();
  const rates = cropKey.includes('grape')
    ? { crop: 'Grapes', cold: 1.1, wrong: 4.0, minTemp: -0.5, maxTemp: 2.5, minHum: 85, maxHum: 98 }
    : cropKey.includes('onion')
    ? { crop: 'Onion', cold: 0.4, wrong: 1.8, minTemp: -0.5, maxTemp: 2.5, minHum: 60, maxHum: 75 }
    : { crop: 'Pomegranate', cold: 0.7, wrong: 2.5, minTemp: 4.5, maxTemp: 8.0, minHum: 85, maxHum: 98 };

  const storedRaw = batch?.storedAt || batch?.approvedAt || batch?.createdAt;
  const nowMs = new Date(dispatchedAtIso).getTime();
  const storedMs = storedRaw && Number.isFinite(new Date(storedRaw).getTime())
    ? new Date(storedRaw).getTime()
    : nowMs;
  const daysStored = Math.max(0, Number(((nowMs - storedMs) / 86400000).toFixed(1)));

  const bayTemp = parseFloat(chamber?.temp ?? batch?.currentTemp);
  const bayHum = parseFloat(chamber?.humidity ?? batch?.humidity);
  const tempOk = !Number.isFinite(bayTemp) || (bayTemp >= rates.minTemp && bayTemp <= rates.maxTemp);
  const humOk = !Number.isFinite(bayHum) || (bayHum >= rates.minHum && bayHum <= rates.maxHum);
  const dailyDrop = tempOk && humOk ? rates.cold : rates.wrong;

  const initialFreshness = Number(batch?.freshnessScore ?? 90);
  const lastCheck = batch?.lastQualityCheck;
  const checkMs = lastCheck?.checkedAt ? new Date(lastCheck.checkedAt).getTime() : NaN;
  let dispatchedFreshness;
  if (Number.isFinite(checkMs) && Number.isFinite(Number(lastCheck?.observedFreshness))) {
    const daysSinceCheck = Math.max(0, (nowMs - checkMs) / 86400000);
    dispatchedFreshness = Math.max(0, Math.min(100, Math.round(Number(lastCheck.observedFreshness) - daysSinceCheck * dailyDrop)));
  } else {
    dispatchedFreshness = Math.max(0, Math.min(100, Math.round(initialFreshness - daysStored * dailyDrop)));
  }

  let dispatchedCondition = 'Fresh & Firm';
  if (lastCheck?.condition === 'URGENT' || dispatchedFreshness < 68) dispatchedCondition = 'Dispatch Urgent';
  else if (dispatchedFreshness < 78) dispatchedCondition = 'Monitor Closely';
  else if (dispatchedFreshness < 88) dispatchedCondition = 'Good Condition';

  return { dispatchedFreshness, dispatchedCondition, daysStored };
}

// Manager dispatches batch to market buyers
app.patch('/api/batches/:batchId/dispatch', requireAuth, requireRole('manager'), (req, res) => {
  try {
    const { batchId } = req.params;
    const { buyerName, destinationMandi, finalPricePerQuintal, vehicleNumber } = req.body || {};

    if (!buyerName || !String(buyerName).trim()) {
      return res.status(400).json({ error: 'Buyer / Trader name is required.' });
    }
    if (!destinationMandi || !String(destinationMandi).trim()) {
      return res.status(400).json({ error: 'Destination APMC mandi is required.' });
    }
    const cleanVehicle = String(vehicleNumber || '').trim().toUpperCase();
    if (!cleanVehicle) {
      return res.status(400).json({ error: 'Reefer transport vehicle number is required.' });
    }
    const price = Number(finalPricePerQuintal);
    if (!Number.isFinite(price) || price <= 0) {
      return res.status(400).json({ error: 'Final settlement price must be greater than 0.' });
    }

    const db = readDb();
    const batch = db.batches.find(b => b.id.toLowerCase() === batchId.trim().toLowerCase());
    if (!batch) {
      return res.status(404).json({ error: 'Batch not found' });
    }
    if (batch.status !== 'IN_STORAGE') {
      return res.status(400).json({ error: `Only batches currently in cold storage can be dispatched (current status: ${batch.status}).` });
    }

    // Free chamber space accurately and clamp >= 0
    const batchTons = toTons(batch.quantityQuintals);
    let releasedFromChamber = batch.chamberId || batch.chamber || 'Cold Bay';
    let matchedChamber = null;
    if (batch.chamberId || batch.chamber) {
      const chamber = db.chambers.find(
        c => c.id === batch.chamberId || c.name === batch.chamber || c.id === batch.chamber
      );
      if (chamber) {
        matchedChamber = chamber;
        releasedFromChamber = chamber.name || chamber.id;
        chamber.usedTon = Math.max(0, Number((chamber.usedTon - batchTons).toFixed(2)));
        if (chamber.usedTon === 0) {
          chamber.crop = 'Empty / Ready';
          chamber.status = 'Ready';
        }
      }
    }

    // Generate unique Gate Pass ID (DSP-HUB-XXXX)
    const existingGatePasses = new Set(
      db.batches.map(b => b.dispatchDetails?.dispatchId).filter(Boolean)
    );
    let dispatchId = '';
    do {
      dispatchId = `DSP-HUB-${String(Math.floor(1000 + Math.random() * 9000))}`;
    } while (existingGatePasses.has(dispatchId));

    const dispatchedAt = new Date().toISOString();
    const cleanBuyer = String(buyerName).trim();
    const cleanMandi = String(destinationMandi).trim();
    const grossSettlementValue = Math.round(Number(batch.quantityQuintals || 0) * price);
    const { dispatchedFreshness, dispatchedCondition, daysStored } = computeBatchDispatchSnapshot(
      batch,
      matchedChamber,
      dispatchedAt
    );

    batch.status = 'DISPATCHED';
    batch.dispatchedAt = dispatchedAt;
    batch.dispatchedFreshness = dispatchedFreshness;
    batch.dispatchedCondition = dispatchedCondition;
    batch.daysStored = daysStored;
    batch.buyerName = cleanBuyer;
    batch.destinationMandi = cleanMandi;
    batch.finalPricePerQuintal = price;
    batch.vehicleNumber = cleanVehicle;
    batch.dispatchDetails = {
      dispatchId,
      vehicleNumber: cleanVehicle,
      buyerName: cleanBuyer,
      destinationMandi: cleanMandi,
      finalPricePerQuintal: price,
      grossSettlementValue,
      dispatchedFreshness,
      dispatchedCondition,
      daysStored,
      releasedFromChamber,
      releasedTons: batchTons,
      dispatchedAt,
      dispatchedBy: req.user.name,
      deliveryStatus: 'IN_TRANSIT',
      deliveredAt: null
    };

    const step4 = {
      step: 4,
      title: 'Dispatched to Market',
      time: new Date().toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }),
      actor: `${req.user.name} · ${cleanVehicle}`,
      completed: true,
      detail: `Dispatched via ${cleanVehicle} to ${cleanMandi} (${cleanBuyer}) · Gate Pass ${dispatchId} · ₹${price}/qtl`
    };

    if (Array.isArray(batch.activityHistory) && batch.activityHistory.length >= 4) {
      batch.activityHistory[3] = step4;
    } else if (Array.isArray(batch.activityHistory)) {
      batch.activityHistory.push(step4);
    }
    if (Array.isArray(batch.timeline) && batch.timeline.length >= 4) {
      batch.timeline[3] = step4;
    }

    if (!Array.isArray(db.notifications)) db.notifications = [];
    const cropLabel = batch.cropName || batch.cropType || batch.crop || 'Harvest';
    const qtyLabel = batch.quantityQuintals ?? batch.weightQuintals ?? batch.quantity ?? 0;
    db.notifications.push({
      id: `NOTIF-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      farmerId: batch.farmerId || null,
      farmerEmail: batch.farmerEmail || null,
      batchId: batch.id,
      type: 'DISPATCHED',
      title: `${cropLabel} Lot Dispatched to Market`,
      message: `Lot ${batch.id} (${qtyLabel} Qtl) was dispatched to ${cleanBuyer} at ${cleanMandi} via reefer ${cleanVehicle}.`,
      read: false,
      createdAt: dispatchedAt,
    });

    writeDb(db);
    return res.json({
      batch,
      chambers: db.chambers,
      message: `Dispatch authorized · Gate Pass ${dispatchId}`
    });
  } catch (err) {
    console.error('Error dispatching batch:', err);
    return res.status(500).json({ error: 'Failed to dispatch batch' });
  }
});

// Manager confirms delivery of a dispatched batch at destination APMC
const confirmBatchDeliveryHandler = (req, res) => {
  try {
    const { batchId } = req.params;
    const db = readDb();
    const batch = db.batches.find(b => b.id.toLowerCase() === batchId.trim().toLowerCase());
    if (!batch) {
      return res.status(404).json({ error: 'Batch not found' });
    }
    if (batch.status !== 'DISPATCHED') {
      return res.status(400).json({ error: `Only dispatched batches can be marked delivered (current status: ${batch.status}).` });
    }
    if (batch.dispatchDetails?.deliveryStatus === 'DELIVERED') {
      return res.status(400).json({ error: 'Batch has already been marked as delivered.' });
    }

    const deliveredAt = new Date().toISOString();
    const existingDetails = batch.dispatchDetails || {};
    const dispatchId = existingDetails.dispatchId || batch.id;
    const vehicleNumber = existingDetails.vehicleNumber || batch.vehicleNumber || 'KA-25-AB-4821';
    const destinationMandi = existingDetails.destinationMandi || batch.destinationMandi || 'Destination APMC';

    batch.vehicleNumber = vehicleNumber;
    batch.dispatchDetails = {
      ...existingDetails,
      dispatchId,
      vehicleNumber,
      buyerName: existingDetails.buyerName || batch.buyerName || 'APMC Wholesale Buyer',
      destinationMandi,
      finalPricePerQuintal: existingDetails.finalPricePerQuintal || batch.finalPricePerQuintal || 0,
      grossSettlementValue:
        existingDetails.grossSettlementValue ||
        Math.round(Number(batch.quantityQuintals || 0) * Number(existingDetails.finalPricePerQuintal || batch.finalPricePerQuintal || 0)),
      deliveryStatus: 'DELIVERED',
      deliveredAt
    };

    const deliveryEntry = {
      step: 5,
      title: 'Delivered at Destination Mandi',
      time: new Date().toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }),
      actor: `${req.user.name} · ${vehicleNumber}`,
      completed: true,
      detail: `Confirmed Delivered at ${destinationMandi} via ${vehicleNumber} · Gate Pass ${dispatchId}`
    };

    if (Array.isArray(batch.activityHistory)) {
      batch.activityHistory.push(deliveryEntry);
    } else {
      batch.activityHistory = [deliveryEntry];
    }
    if (Array.isArray(batch.timeline)) {
      batch.timeline.push(deliveryEntry);
    }

    if (!Array.isArray(db.notifications)) db.notifications = [];
    const cropLabel = batch.cropName || batch.cropType || batch.crop || 'Harvest';
    const qtyLabel = batch.quantityQuintals ?? batch.weightQuintals ?? batch.quantity ?? 0;
    const buyerLabel = existingDetails.buyerName || batch.buyerName || 'APMC Buyer';
    db.notifications.push({
      id: `NOTIF-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      farmerId: batch.farmerId || null,
      farmerEmail: batch.farmerEmail || null,
      batchId: batch.id,
      type: 'DELIVERED',
      title: `${cropLabel} Lot Delivered to Market`,
      message: `Lot ${batch.id} (${qtyLabel} Qtl) arrived at ${destinationMandi} (${buyerLabel}) via reefer ${vehicleNumber}.`,
      read: false,
      createdAt: deliveredAt,
    });

    writeDb(db);
    return res.json({ batch });
  } catch (err) {
    console.error('Error confirming delivery:', err);
    return res.status(500).json({ error: 'Failed to confirm batch delivery' });
  }
};

app.patch('/api/batches/:batchId/confirm-delivery', requireAuth, requireRole('manager'), confirmBatchDeliveryHandler);
app.patch('/api/batches/:batchId/deliver', requireAuth, requireRole('manager'), confirmBatchDeliveryHandler);

// Farmer / User Notifications API
function isNotificationOwnedByUser(notif, user) {
  if (!notif || !user) return false;
  if (notif.farmerId && user.id && notif.farmerId === user.id) return true;
  if (
    notif.farmerEmail &&
    user.email &&
    String(notif.farmerEmail).toLowerCase() === String(user.email).toLowerCase()
  ) {
    return true;
  }
  return false;
}

app.get('/api/notifications', requireAuth, (req, res) => {
  try {
    const db = readDb();
    const list = (db.notifications || [])
      .filter((n) => isNotificationOwnedByUser(n, req.user))
      .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
    return res.json(list);
  } catch (err) {
    console.error('Error fetching notifications:', err);
    return res.status(500).json({ error: 'Failed to load notifications' });
  }
});

app.patch('/api/notifications/read-all', requireAuth, (req, res) => {
  try {
    const db = readDb();
    if (!Array.isArray(db.notifications)) db.notifications = [];
    let updatedCount = 0;
    db.notifications.forEach((n) => {
      if (isNotificationOwnedByUser(n, req.user) && !n.read) {
        n.read = true;
        updatedCount += 1;
      }
    });
    if (updatedCount > 0) writeDb(db);
    const list = db.notifications
      .filter((n) => isNotificationOwnedByUser(n, req.user))
      .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
    return res.json({ updatedCount, notifications: list });
  } catch (err) {
    console.error('Error marking all notifications read:', err);
    return res.status(500).json({ error: 'Failed to update notifications' });
  }
});

app.patch('/api/notifications/:id/read', requireAuth, (req, res) => {
  try {
    const { id } = req.params;
    const db = readDb();
    if (!Array.isArray(db.notifications)) db.notifications = [];
    const notif = db.notifications.find((n) => n.id === id);
    if (!notif) {
      return res.status(404).json({ error: 'Notification not found' });
    }
    if (!isNotificationOwnedByUser(notif, req.user)) {
      return res.status(403).json({ error: 'Forbidden: cannot modify another user notification' });
    }
    notif.read = true;
    writeDb(db);
    return res.json({ notification: notif });
  } catch (err) {
    console.error('Error marking notification read:', err);
    return res.status(500).json({ error: 'Failed to update notification' });
  }
});

// Manager logs physical cold-storage quality check
app.post('/api/batches/:batchId/quality-check', requireAuth, requireRole('manager'), (req, res) => {
  try {
    const { batchId } = req.params;
    const {
      observedFreshness: rawFreshness,
      condition: rawCondition = 'GOOD',
      notes: rawNotes = '',
    } = req.body || {};

    const parsedFreshness = Number(rawFreshness);
    if (!Number.isFinite(parsedFreshness) || parsedFreshness < 10 || parsedFreshness > 100) {
      return res.status(400).json({ error: 'observedFreshness must be a number between 10 and 100.' });
    }
    const observedFreshness = Math.round(parsedFreshness);

    const condition = String(rawCondition || 'GOOD').trim().toUpperCase();
    if (!['GOOD', 'MONITOR', 'URGENT'].includes(condition)) {
      return res.status(400).json({ error: 'condition must be GOOD, MONITOR, or URGENT.' });
    }

    const trimmedNotes = String(rawNotes || '').trim().slice(0, 240);

    const db = readDb();
    const batch = db.batches.find(
      (b) => b.id.toLowerCase() === batchId.trim().toLowerCase()
    );
    if (!batch) {
      return res.status(404).json({ error: 'Batch not found' });
    }
    if (batch.status === 'DISPATCHED') {
      return res.status(400).json({ error: 'Cannot log a storage quality check on a dispatched batch.' });
    }

    const assignedChamber =
      (batch.chamberId || batch.chamber) &&
      db.chambers.find(
        (c) =>
          c.id === batch.chamberId ||
          c.name === batch.chamber ||
          c.id === batch.chamber
      );

    const defaultNotes =
      condition === 'GOOD'
        ? 'Produce firm and stable inside cold chamber.'
        : condition === 'MONITOR'
        ? 'Minor wear observed; monitor closely.'
        : 'Quality decline detected; prioritize dispatch.';

    const nowIso = new Date().toISOString();
    const checkRecord = {
      id: `CHK-${Date.now().toString().slice(-6)}`,
      checkedAt: nowIso,
      timestamp: nowIso,
      checkedBy: req.user.name,
      observedFreshness,
      condition,
      notes: trimmedNotes || defaultNotes,
      chamberName: assignedChamber?.name || batch.chamber || null,
      chamberTemp: assignedChamber?.temp ?? batch.currentTemp ?? null,
    };

    batch.lastQualityCheck = checkRecord;
    batch.qualityChecks = [
      checkRecord,
      ...(Array.isArray(batch.qualityChecks) ? batch.qualityChecks : []),
    ].slice(0, 20);

    const conditionLabel =
      condition === 'GOOD'
        ? 'Holding Firm'
        : condition === 'MONITOR'
        ? 'Monitor Closely'
        : 'Urgent Dispatch';

    const historyEntry = {
      title: 'Cold Storage Quality Check',
      time: new Date(checkRecord.checkedAt).toLocaleString('en-IN', {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      }),
      timestamp: checkRecord.checkedAt,
      actor: `${req.user.name} (APMC Manager)`,
      completed: true,
      detail: `Observed ${observedFreshness}% freshness (${conditionLabel}) — ${checkRecord.notes}`,
    };

    if (Array.isArray(batch.activityHistory)) {
      batch.activityHistory.push(historyEntry);
    } else {
      batch.activityHistory = [historyEntry];
    }
    if (Array.isArray(batch.timeline)) {
      batch.timeline.push(historyEntry);
    }

    writeDb(db);
    return res.json({ batch, check: checkRecord });
  } catch (err) {
    console.error('Error logging quality check:', err);
    return res.status(500).json({ error: 'Failed to log quality check' });
  }
});

// ==========================================
// 3. CHAMBERS & PRICES API
// ==========================================

app.get('/api/chambers', requireAuth, requireRole('manager'), (req, res) => {
  try {
    const db = readDb();
    return res.json(db.chambers || []);
  } catch (err) {
    return res.status(500).json({ error: 'Failed to fetch chambers' });
  }
});

app.get('/api/prices', (req, res) => {
  try {
    const db = readDb();
    return res.json(db.prices || {});
  } catch (err) {
    return res.status(500).json({ error: 'Failed to fetch APMC mandi prices' });
  }
});

app.get('/api/mandi-rates', (req, res) => {
  try {
    const db = readDb();
    const rawPrices = db.prices || {};
    const fmt = new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short' });
    const now = new Date();
    const rolling = {};
    for (const [crop, series] of Object.entries(rawPrices)) {
      if (!Array.isArray(series)) continue;
      const len = series.length;
      rolling[crop] = series.map((pt, idx) => {
        const daysAgo = len - 1 - idx;
        let day = 'Today';
        if (daysAgo > 0) {
          const dt = new Date(now);
          dt.setDate(now.getDate() - daysAgo);
          day = fmt.format(dt);
        }
        return { ...pt, day };
      });
    }
    return res.json(rolling);
  } catch (err) {
    return res.status(500).json({ error: 'Failed to fetch APMC mandi rates' });
  }
});

// ==========================================
// 4. ANALYTICS API (MANAGER KPIs & CHARTS)
// ==========================================

app.get('/api/analytics', requireAuth, requireRole('manager'), (req, res) => {
  try {
    const db = readDb();
    const batches = db.batches || [];
    const chambers = db.chambers || [];

    // Calculate real stats strictly from db.json using exact toTons()
    const storedBatches = batches.filter(b => b.status === 'IN_STORAGE');
    const totalStoredTons = Number(storedBatches.reduce((acc, b) => acc + toTons(b.quantityQuintals), 0).toFixed(2));

    const totalCapacity = chambers.reduce((acc, c) => acc + c.capacityTon, 0);
    const totalUsedCapacity = chambers.reduce((acc, c) => acc + c.usedTon, 0);
    const chamberUtilization = totalCapacity > 0 ? Math.round((totalUsedCapacity / totalCapacity) * 100) : 0;

    const spoilageRiskCount = storedBatches.filter(b => b.shelfLifeDays <= 15).length;
    const activeChambers = chambers.filter(c => c.usedTon > 0).length;

    const safeCount = storedBatches.filter(b => b.shelfLifeDays > 30).length;
    const moderateCount = storedBatches.filter(b => b.shelfLifeDays > 15 && b.shelfLifeDays <= 30).length;
    const criticalCount = storedBatches.filter(b => b.shelfLifeDays <= 15).length;

    const spoilageRiskDistribution = [
      { name: 'Safe (>30 Days)', count: safeCount, fill: '#34D399' },
      { name: 'Moderate (15-30 Days)', count: moderateCount, fill: '#FBBF24' },
      { name: 'Spoilage Alert (<15 Days)', count: criticalCount, fill: '#F87171' }
    ];

    const dispatchedAll = batches.filter(b => b.status === 'DISPATCHED');
    const dispatchedTons = Number(
      dispatchedAll.reduce((acc, b) => acc + toTons(b.quantityQuintals), 0).toFixed(2)
    );
    const totalSettledValue = dispatchedAll.reduce((acc, b) => {
      const rate = Number(b.dispatchDetails?.finalPricePerQuintal || b.finalPricePerQuintal || 0);
      const gross = Number(
        b.dispatchDetails?.grossSettlementValue || Math.round(Number(b.quantityQuintals || 0) * rate)
      );
      return acc + gross;
    }, 0);
    const handledTons = Math.round((totalUsedCapacity + dispatchedTons) * 10) / 10;

    const dispatched = dispatchedAll.filter(b => b.finalPricePerQuintal || b.dispatchDetails?.finalPricePerQuintal);
    const latestAvgPrice = dispatched.length > 0
      ? Math.round(
          dispatched.reduce(
            (s, b) => s + Number(b.dispatchDetails?.finalPricePerQuintal || b.finalPricePerQuintal || 0),
            0
          ) / dispatched.length
        )
      : 2450;

    const trends = [
      { day: 'Day 1', volumeTon: 6.2, avgPrice: 2050 },
      { day: 'Day 5', volumeTon: 7.4, avgPrice: 2120 },
      { day: 'Day 10', volumeTon: 8.6, avgPrice: 2180 },
      { day: 'Day 15', volumeTon: 9.5, avgPrice: 2240 },
      { day: 'Day 20', volumeTon: 10.4, avgPrice: 2310 },
      { day: 'Day 25', volumeTon: 11.1, avgPrice: 2400 },
      { day: 'Today', volumeTon: handledTons, avgPrice: latestAvgPrice }
    ];

    return res.json({
      kpis: {
        totalStoredTons: Math.round(totalUsedCapacity * 10) / 10,
        dispatchedTons,
        handledTons,
        totalSettledValue,
        activeChambers,
        totalChambers: chambers.length,
        chamberUtilization,
        spoilageRiskCount,
        totalBatchesTracked: batches.length,
        dispatchedBatchesCount: dispatchedAll.length
      },
      spoilageRiskDistribution,
      volumePriceTrends: trends
    });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to compute analytics' });
  }
});

// Single-URL static serving of Vite dist/ build when available
if (fs.existsSync(DIST_INDEX)) {
  app.use(express.static(DIST_DIR));
  app.get(/^\/(?!api\/|uploads\/).*/, (req, res) => {
    return res.sendFile(DIST_INDEX);
  });
}

// Global JSON error-handling middleware (catches malformed JSON & unexpected errors cleanly)
app.use((err, req, res, next) => {
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Malformed JSON request body' });
  }
  if (err && err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Uploaded payload exceeds 15 MB limit' });
  }
  console.error('Unhandled server error:', err);
  return res.status(err?.status || 500).json({ error: err?.message || 'Internal server error' });
});

// Start Express server bound cleanly to IPv4 loopback locally or 0.0.0.0 in PaaS PORT environments
const server = app.listen(PORT, HOST, () => {
  console.log(`AgriChain REST API running on http://${HOST}:${PORT}`);
});

server.on('error', (err) => {
  if (err && err.code === 'EADDRINUSE') {
    console.error(`Port ${PORT} is already in use on ${HOST}. Stop the existing server or set PORT to another value.`);
    process.exit(1);
  }
  console.error('Express server error:', err);
});

