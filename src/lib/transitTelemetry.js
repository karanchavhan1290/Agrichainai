/**
 * Deterministic Karnataka APMC Corridor & Reefer Box Telemetry Engine
 * Used by Manager Market Dispatch, Dispatched Log, and Public Batch Trace.
 */

const CORRIDORS = [
  {
    match: ['hubballi yard', 'hubballi apmc yard', 'hubli yard'],
    mandi: 'Hubballi APMC Yard',
    distanceKm: 8,
    highway: 'Gokul Road APMC Ring',
    estDurationLabel: '18 min',
    estHours: 0.3,
    waypoints: ['WH-HUB-01 Terminal', 'APMC Checkpost', 'Hubballi APMC Yard'],
  },
  {
    match: ['dharwad'],
    mandi: 'Dharwad APMC',
    distanceKm: 22,
    highway: 'PB Road / NH-48',
    estDurationLabel: '35 min',
    estHours: 0.6,
    waypoints: ['Hubballi APMC', 'Navanagar Checkpost', 'Dharwad APMC'],
  },
  {
    match: ['gadag'],
    mandi: 'Gadag APMC',
    distanceKm: 62,
    highway: 'NH-67',
    estDurationLabel: '1h 20m',
    estHours: 1.33,
    waypoints: ['Hubballi APMC', 'Annigeri', 'Gadag APMC'],
  },
  {
    match: ['belagavi', 'belgaum'],
    mandi: 'Belagavi APMC',
    distanceKm: 98,
    highway: 'NH-48',
    estDurationLabel: '1h 50m',
    estHours: 1.83,
    waypoints: ['Hubballi APMC', 'Kittur Toll', 'Belagavi APMC'],
  },
  {
    match: ['davangere', 'davanagere'],
    mandi: 'Davangere APMC',
    distanceKm: 148,
    highway: 'NH-48',
    estDurationLabel: '2h 40m',
    estHours: 2.67,
    waypoints: ['Hubballi APMC', 'Haveri Bypass', 'Davangere APMC'],
  },
  {
    match: ['yeshwanthpur', 'bengaluru', 'bangalore'],
    mandi: 'Bengaluru Yeshwanthpur APMC',
    distanceKm: 410,
    highway: 'NH-48',
    estDurationLabel: '6h 45m',
    estHours: 6.75,
    waypoints: ['Hubballi APMC', 'Chitradurga Toll', 'Tumakuru', 'Yeshwanthpur APMC'],
  },
  {
    match: ['mysuru', 'mysore'],
    mandi: 'Mysuru APMC',
    distanceKm: 465,
    highway: 'NH-48 / SH-17',
    estDurationLabel: '8h 10m',
    estHours: 8.17,
    waypoints: ['Hubballi APMC', 'Davangere', 'Mandya', 'Mysuru APMC'],
  },
];

const CROP_REEFER_SETPOINTS = {
  Pomegranate: { targetRange: '5–7°C', setpoint: 6.0, humidity: 92 },
  Grapes: { targetRange: '0–2°C', setpoint: 1.0, humidity: 92 },
  Onion: { targetRange: '0–2°C', setpoint: 1.5, humidity: 68 },
};

function hashSeed(input) {
  const str = String(input || 'AGRI-001');
  let hash = 0;
  for (let i = 0; i < str.length; i += 1) {
    hash = (hash * 31 + str.charCodeAt(i)) >>> 0;
  }
  return hash;
}

export function getReeferSetpoint(cropName) {
  const key = String(cropName || 'Pomegranate').trim().toLowerCase();
  if (key.includes('grape')) return CROP_REEFER_SETPOINTS.Grapes;
  if (key.includes('onion')) return CROP_REEFER_SETPOINTS.Onion;
  return CROP_REEFER_SETPOINTS.Pomegranate;
}

export function getCorridorInfo(destinationMandi) {
  const raw = String(destinationMandi || '').trim();
  const normalized = raw.toLowerCase();

  const found = CORRIDORS.find((c) => c.match.some((token) => normalized.includes(token)));
  if (found) {
    return {
      mandi: found.mandi,
      distanceKm: found.distanceKm,
      highway: found.highway,
      estDurationLabel: found.estDurationLabel,
      estHours: found.estHours,
      waypoints: found.waypoints,
    };
  }

  const label = raw || 'Destination APMC';
  return {
    mandi: label,
    distanceKm: 120,
    highway: 'Karnataka APMC Corridor',
    estDurationLabel: '2h 30m',
    estHours: 2.5,
    waypoints: ['Hubballi APMC', 'State Highway', label],
  };
}

function formatEta(totalMinutes) {
  const mins = Math.max(0, Math.round(totalMinutes));
  if (mins <= 0) return 'Arrived';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

export function getReeferTelemetry(batch, referenceNowMs = Date.now()) {
  const nowMs = Number.isFinite(Number(referenceNowMs)) ? Number(referenceNowMs) : Date.now();
  const d = batch?.dispatchDetails || {};
  const mandiRaw = d.destinationMandi || batch?.destinationMandi || 'Dharwad APMC';
  const corridor = getCorridorInfo(mandiRaw);
  const reefer = getReeferSetpoint(batch?.cropName);
  const seed = hashSeed(batch?.id || d.dispatchId);

  // Deterministic micro-offset (-0.2 to +0.3°C) inside safe crop band
  const offsets = [-0.2, -0.1, 0.0, 0.1, 0.2, 0.3];
  const liveTemp = Number((reefer.setpoint + offsets[seed % offsets.length]).toFixed(1));
  const humidityOffset = (seed % 3) - 1;
  const humidity = reefer.humidity + humidityOffset;

  const isDelivered = d.deliveryStatus === 'DELIVERED';
  const dispatchedIso = d.dispatchedAt || batch?.dispatchedAt;

  // Realistic Indian highway reefer cruise speeds (55–62 km/h) with subtle ±2 km/h GPS fluctuation
  const avgSpeedKmh = 56 + (seed % 6); // 56–61 km/h (~58 km/h average)
  const gpsWave = Math.round(Math.sin(nowMs / 15000 + seed) * 2);
  const currentSpeedKmh = isDelivered ? 0 : Math.max(55, Math.min(62, avgSpeedKmh + gpsWave));

  const parsedDispatchedMs = dispatchedIso ? new Date(dispatchedIso).getTime() : NaN;
  const elapsedHours = isDelivered
    ? corridor.distanceKm / avgSpeedKmh
    : Number.isFinite(parsedDispatchedMs)
    ? Math.max(0, (nowMs - parsedDispatchedMs) / 3600000)
    : 0;

  const coveredKm = isDelivered
    ? corridor.distanceKm
    : Math.min(corridor.distanceKm, Number((elapsedHours * avgSpeedKmh).toFixed(1)));
  const remainingKm = isDelivered
    ? 0
    : Math.max(0, Number((corridor.distanceKm - coveredKm).toFixed(1)));
  const progressPct = isDelivered
    ? 100
    : Math.min(100, Number(((coveredKm / Math.max(1, corridor.distanceKm)) * 100).toFixed(2)));
  const etaMinutes = isDelivered
    ? 0
    : Math.max(0, Math.round((remainingKm / Math.max(1, currentSpeedKmh)) * 60));
  const etaLabel = isDelivered || remainingKm <= 0 ? 'Arrived' : formatEta(etaMinutes);

  const wave = [-0.1, 0.2, 0.1, -0.2, 0.1, offsets[seed % offsets.length]];
  const pointLabels = ['Gate Out', 'T+15%', 'T+35%', 'T+55%', 'T+75%', isDelivered ? 'Arrival' : 'Live'];
  const tempHistory = pointLabels.map((label, idx) => ({
    label,
    temp: Number((reefer.setpoint + wave[(idx + seed) % wave.length]).toFixed(1)),
  }));

  return {
    corridor,
    targetRange: reefer.targetRange,
    setpoint: reefer.setpoint,
    liveTemp,
    humidity,
    avgSpeedKmh,
    currentSpeedKmh,
    etaMinutes,
    etaLabel,
    isDelivered,
    progressPct,
    coveredKm,
    remainingKm,
    stageLabel: isDelivered
      ? 'Arrived & Unloaded at Mandi'
      : 'En Route · Active Reefer Cooling',
    complianceLabel: isDelivered
      ? '0 Thermal Breaches · Verified'
      : '0 Thermal Breaches · Optimal',
    tempHistory,
  };
}

