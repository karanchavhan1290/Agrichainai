import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const SOURCE_DB_PATH = path.join(ROOT_DIR, 'server', 'data', 'db.json');

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 3199;
      srv.close(() => resolve(port));
    });
  });
}

function assert(cond, msg) {
  if (!cond) throw new Error(`API REGRESSION FAILED: ${msg}`);
}

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agrichain-verify-'));
const tempDbPath = path.join(tempDir, 'db.json');
const tempUploadsDir = path.join(tempDir, 'uploads');
fs.mkdirSync(tempUploadsDir, { recursive: true });
if (fs.existsSync(SOURCE_DB_PATH)) {
  fs.copyFileSync(SOURCE_DB_PATH, tempDbPath);
}

const TEST_PORT = await getFreePort();
const BASE = `http://127.0.0.1:${TEST_PORT}`;

async function req(urlPath, { method = 'GET', token, body, rawBody, headers = {} } = {}) {
  const h = { ...headers };
  if (token) h.Authorization = `Bearer ${token}`;
  if (body !== undefined && !h['Content-Type']) h['Content-Type'] = 'application/json';
  const res = await fetch(`${BASE}${urlPath}`, {
    method,
    headers: h,
    body: rawBody !== undefined ? rawBody : body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text };
  }
  return { status: res.status, json };
}

async function waitForHealth() {
  for (let i = 0; i < 40; i++) {
    try {
      const r = await req('/api/health');
      if (r.status === 200 && r.json?.ok) return r;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Isolated Express server did not become healthy on ${BASE}`);
}

const serverProc = spawn(process.execPath, [path.join(ROOT_DIR, 'server', 'index.js')], {
  cwd: ROOT_DIR,
  env: {
    ...process.env,
    HOST: '127.0.0.1',
    PORT: String(TEST_PORT),
    AGRICHAIN_DB_FILE: tempDbPath,
    AGRICHAIN_UPLOADS_DIR: tempUploadsDir,
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});

try {
  // 1. Health check
  const health = await waitForHealth();
  assert(health.status === 200 && health.json.ok === true, 'Health endpoint did not return 200 ok');

  // 2. Real Registration, Duplicate 409, Login, Wrong Password 401, & /api/auth/me JWT check
  const uniqueEmail = `farmer.qa.${Date.now()}@agrichain.in`;
  const regOk = await req('/api/auth/register', {
    method: 'POST',
    body: {
      name: 'QA Farmer',
      email: uniqueEmail,
      password: 'password123',
      role: 'farmer',
    },
  });
  assert(
    regOk.status === 201 &&
      typeof regOk.json.token === 'string' &&
      regOk.json.token.split('.').length === 3 &&
      regOk.json.user?.role === 'farmer' &&
      !regOk.json.user?.passwordHash,
    `Register failed: ${regOk.status} ${JSON.stringify(regOk.json)}`
  );

  const regDup = await req('/api/auth/register', {
    method: 'POST',
    body: { name: 'Dup User', email: uniqueEmail, password: 'password123', role: 'farmer' },
  });
  assert(regDup.status === 409, `Expected 409 duplicate email, got ${regDup.status}`);

  const regBadRole = await req('/api/auth/register', {
    method: 'POST',
    body: { name: 'Bad Role', email: `bad.${Date.now()}@agrichain.in`, password: 'password123', role: 'superadmin' },
  });
  assert(regBadRole.status === 400, `Expected 400 invalid role, got ${regBadRole.status}`);

  const badLogin = await req('/api/auth/login', {
    method: 'POST',
    body: { email: uniqueEmail, password: 'wrongpassword' },
  });
  assert(badLogin.status === 401, `Expected 401 on wrong password, got ${badLogin.status}`);

  const fLogin = await req('/api/auth/login', {
    method: 'POST',
    body: { email: uniqueEmail, password: 'password123' },
  });
  assert(fLogin.status === 200 && typeof fLogin.json.token === 'string', 'New farmer login failed');
  const fTok = fLogin.json.token;

  const meRes = await req('/api/auth/me', { token: fTok });
  assert(meRes.status === 200 && meRes.json.user?.email === uniqueEmail, '/api/auth/me JWT check failed');

  // Verify manager login & RBAC
  const mLogin = await req('/api/auth/login', {
    method: 'POST',
    body: { email: 'suresh@apmc.in', password: 'password123' },
  });
  assert(mLogin.status === 200 && mLogin.json.user?.role === 'manager', 'Seeded manager login failed');
  const mTok = mLogin.json.token;

  const unauthNotif = await req('/api/notifications');
  assert(unauthNotif.status === 401, `Expected 401 unauth GET /api/notifications, got ${unauthNotif.status}`);

  const forgedMe = await req('/api/auth/me', { token: 'forged.invalid.token' });
  assert(forgedMe.status === 401, `Expected 401 on forged JWT, got ${forgedMe.status}`);

  const authCfg = await req('/api/auth/config');
  assert(authCfg.status === 200 && typeof authCfg.json?.clerkPublishableKey === 'string', 'GET /api/auth/config failed');

  const clerkNoToken = await req('/api/auth/clerk', {
    method: 'POST',
    body: { role: 'farmer' },
  });
  assert(clerkNoToken.status === 400, `Expected 400 when POST /api/auth/clerk has no token, got ${clerkNoToken.status}`);

  for (const [method, ep, body] of [
    ['GET', '/api/analytics', undefined],
    ['GET', '/api/chambers', undefined],
    ['PATCH', '/api/batches/POM-HUB-2026-0041/approve', { grade: 'Grade A' }],
    ['PATCH', '/api/batches/POM-HUB-2026-0041/assign-chamber', { chamberId: 'Bay B1' }],
    ['PATCH', '/api/batches/POM-HUB-2026-0041/dispatch', { buyerName: 'X', destinationMandi: 'Y', finalPricePerQuintal: 2000, vehicleNumber: 'KA-25-AA-1111' }],
    ['PATCH', '/api/batches/POM-HUB-2026-0041/deliver', {}],
    ['POST', '/api/batches/POM-HUB-2026-0041/quality-check', { observedFreshness: 85, condition: 'GOOD' }],
  ]) {
    const r = await req(ep, { method, token: fTok, body });
    assert(r.status === 403, `Expected 403 farmer RBAC on ${method} ${ep}, got ${r.status}`);
  }

  // 3. Crop validation (only Pomegranate, Onion, Grapes allowed; reject Tomato/Orange/Potato/Mango & bad/rejected/mismatched images)
  const validPhotoBuf = fs.readFileSync(path.join(ROOT_DIR, 'public', 'images', 'crops', 'grapes.jpg'));
  const validPhoto = `data:image/jpeg;base64,${validPhotoBuf.toString('base64')}`;
  const validPomBuf = fs.readFileSync(path.join(ROOT_DIR, 'public', 'images', 'crops', 'pomegranate.jpg'));
  const validPomPhoto = `data:image/jpeg;base64,${validPomBuf.toString('base64')}`;
  const disguisedHtml = `data:image/jpeg;base64,${Buffer.from('<html><script>alert(1)</script></html>'.repeat(200)).toString('base64')}`;

  for (const badBody of [
    { cropType: 'Tomato', quantityQuintals: 10, durationMonths: 1, photoDataUrl: validPomPhoto },
    { cropType: 'Orange', quantityQuintals: 10, durationMonths: 1, photoDataUrl: validPhoto },
    { cropType: 'Potato', quantityQuintals: 10, durationMonths: 1, photoDataUrl: validPhoto },
    { cropType: 'Mango', quantityQuintals: 10, durationMonths: 1, photoDataUrl: validPhoto },
    { cropType: 'Pomegranate', quantityQuintals: -5, durationMonths: 1, photoDataUrl: validPomPhoto },
    { cropType: 'Pomegranate', quantityQuintals: 10, durationMonths: 1, freshnessScore: 999, photoDataUrl: validPomPhoto },
    { cropType: 'Pomegranate', quantityQuintals: 10, durationMonths: 1, photoDataUrl: disguisedHtml },
    { cropType: 'Pomegranate', quantityQuintals: 10, durationMonths: 1, accepted: false, isSupportedCrop: false, photoDataUrl: validPomPhoto },
    { cropType: 'Grapes', quantityQuintals: 10, durationMonths: 1, detectedCrop: 'Pomegranate', photoDataUrl: validPomPhoto },
  ]) {
    const r = await req('/api/batches', { method: 'POST', token: fTok, body: badBody });
    assert(r.status === 400, `Expected 400 invalid batch (${badBody.cropType}), got ${r.status}`);
  }

  // Vision endpoint rejects disguised/unsupported/mismatched images with 400 and accepts valid crop photos
  const badVision = await req('/api/vision/analyze', {
    method: 'POST',
    body: { cropType: 'Pomegranate', photoDataUrl: disguisedHtml },
  });
  assert(badVision.status === 400 && badVision.json?.accepted === false, `Expected 400 on invalid vision upload, got ${badVision.status}`);

  const rejectedVision = await req('/api/vision/analyze', {
    method: 'POST',
    body: {
      accepted: false,
      isSupportedCrop: false,
      reason: 'Unsupported image: Only Pomegranate, Grapes, and Onion photos are accepted.',
      photoDataUrl: validPomPhoto,
    },
  });
  assert(rejectedVision.status === 400 && rejectedVision.json?.isSupportedCrop === false, `Expected 400 on rejected vision flag, got ${rejectedVision.status}`);

  const okVision = await req('/api/vision/analyze', {
    method: 'POST',
    body: { cropType: 'Pomegranate', detectedCrop: 'Pomegranate', photoDataUrl: validPomPhoto },
  });
  assert(okVision.status === 200 && okVision.json?.accepted === true, `Expected 200 on valid vision check, got ${okVision.status}`);

  // 4. Farmer creates Grapes batch -> IDOR guard -> Manager grades & assigns Bay B1 -> Overfill check
  const lot1 = await req('/api/batches', {
    method: 'POST',
    token: fTok,
    body: {
      cropType: 'Grapes',
      farmerId: 'usr_forged_01',
      farmerName: 'Forged Name',
      quantityQuintals: 200,
      durationMonths: 1,
      estimatedRent: 999999,
      photoDataUrl: validPhoto,
    },
  });
  assert(lot1.status === 201, `Create lot1 failed: ${lot1.status} ${JSON.stringify(lot1.json)}`);
  assert(lot1.json.farmerEmail === uniqueEmail && lot1.json.monthlyRent === 25000, 'IDOR or rent lock failed');
  const id1 = lot1.json.id;

  const earlyAssign = await req(`/api/batches/${id1}/assign-chamber`, {
    method: 'PATCH', token: mTok, body: { chamberId: 'Bay B1' },
  });
  assert(earlyAssign.status === 400, `Expected 400 assigning ungraded lot, got ${earlyAssign.status}`);

  const okGrade = await req(`/api/batches/${id1}/approve`, {
    method: 'PATCH', token: mTok, body: { grade: 'Grade A', inspectorNotes: 'Crisp grapes verified' },
  });
  assert(okGrade.status === 200 && okGrade.json.status === 'GRADED', 'Approve/grade failed');

  const okStore = await req(`/api/batches/${id1}/assign-chamber`, {
    method: 'PATCH', token: mTok, body: { chamberId: 'Bay B1' },
  });
  assert(okStore.status === 200 && okStore.json.batch?.status === 'IN_STORAGE', 'Assign chamber failed');

  // 5. Manager logs Quality Check & verifies lastQualityCheck.checkedAt persists on GET /api/batches
  const qcOk = await req(`/api/batches/${id1}/quality-check`, {
    method: 'POST',
    token: mTok,
    body: { observedFreshness: 91, condition: 'GOOD', notes: 'E2E quality check verified' },
  });
  assert(
    qcOk.status === 200 &&
      qcOk.json.check?.checkedAt &&
      qcOk.json.check?.timestamp &&
      qcOk.json.check?.observedFreshness === 91,
    'Quality check save failed'
  );

  const listAfterQc = await req('/api/batches', { token: mTok });
  const storedLot = Array.isArray(listAfterQc.json)
    ? listAfterQc.json.find((b) => b.id === id1)
    : null;
  assert(
    storedLot?.lastQualityCheck?.checkedAt && storedLot?.lastQualityCheck?.observedFreshness === 91,
    'Quality check did not persist on GET /api/batches'
  );

  // 6. Manager dispatches batch -> frozen dispatchedFreshness & unread DISPATCHED notification
  const okDisp = await req(`/api/batches/${id1}/dispatch`, {
    method: 'PATCH',
    token: mTok,
    body: {
      buyerName: 'APMC Buyer',
      destinationMandi: 'Dharwad APMC',
      finalPricePerQuintal: 6800,
      vehicleNumber: 'KA-25-QA-2026',
    },
  });
  assert(
    okDisp.status === 200 &&
      okDisp.json.batch?.status === 'DISPATCHED' &&
      Number.isFinite(okDisp.json.batch?.dispatchedFreshness) &&
      typeof okDisp.json.batch?.dispatchedCondition === 'string',
    'Dispatch or frozen freshness snapshot failed'
  );

  const notifsAfterDisp = await req('/api/notifications', { token: fTok });
  assert(notifsAfterDisp.status === 200 && Array.isArray(notifsAfterDisp.json), 'GET /api/notifications failed');
  const dispNotif = notifsAfterDisp.json.find((n) => n.batchId === id1 && n.type === 'DISPATCHED');
  assert(dispNotif && dispNotif.read === false, 'Expected unread DISPATCHED notification for farmer');

  // 7. Farmer marks notification read
  const markRead = await req(`/api/notifications/${encodeURIComponent(dispNotif.id)}/read`, {
    method: 'PATCH',
    token: fTok,
  });
  assert(markRead.status === 200 && markRead.json.notification?.read === true, 'Mark notification read failed');

  // 8. Delivery marks DELIVERED & creates DELIVERED notification
  const okDeliv = await req(`/api/batches/${id1}/deliver`, {
    method: 'PATCH',
    token: mTok,
    body: {},
  });
  assert(okDeliv.status === 200 && okDeliv.json.batch?.dispatchDetails?.deliveryStatus === 'DELIVERED', 'Deliver failed');

  const notifsAfterDeliv = await req('/api/notifications', { token: fTok });
  assert(
    notifsAfterDeliv.json.some((n) => n.batchId === id1 && n.type === 'DELIVERED'),
    'Expected DELIVERED notification for farmer'
  );

  // 9. Public GET /api/trace/:batchId works unauthenticated without leaking PII
  const pubTrace = await req(`/api/trace/${encodeURIComponent(id1)}`);
  assert(
    pubTrace.status === 200 &&
      pubTrace.json.batch?.id === id1 &&
      Array.isArray(pubTrace.json.batch?.activityHistory) &&
      pubTrace.json.batch.activityHistory.length >= 5,
    'Public GET /api/trace/:batchId failed'
  );
  const pubJson = JSON.stringify(pubTrace.json);
  assert(!/passwordHash|farmerEmail|revokedTokens|sessions|usr_farmer/i.test(pubJson), 'Public trace leaked PII');

  // 10. Logout invalidates JWT token cleanly
  const logoutRes = await req('/api/auth/logout', { method: 'POST', token: fTok });
  assert(logoutRes.status === 200, 'Logout failed');
  const meAfterLogout = await req('/api/auth/me', { token: fTok });
  assert(meAfterLogout.status === 401, `Expected 401 after logout, got ${meAfterLogout.status}`);

  console.log('ALL_SECURITY_AND_LIFECYCLE_REGRESSION_TESTS_PASSED');
} finally {
  if (serverProc && !serverProc.killed) {
    serverProc.kill();
  }
  try {
    fs.rmSync(tempDir, { recursive: true, force: true });
  } catch {
    // ignore Windows file-handle cleanup timing
  }
}
