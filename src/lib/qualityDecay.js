import { evaluateChamberCompatibility } from './thermalGuard.js';

const CROP_DECAY_RATES = {
  Pomegranate: {
    coldDrop: 0.7,
    ambientDrop: 6.5,
    wrongZoneDrop: 2.5,
    maxColdDays: 60,
  },
  Grapes: {
    coldDrop: 1.1,
    ambientDrop: 16.0,
    wrongZoneDrop: 4.0,
    maxColdDays: 45,
  },
  Onion: {
    coldDrop: 0.4,
    ambientDrop: 3.5,
    wrongZoneDrop: 1.8,
    maxColdDays: 150,
  },
};

function resolveDecayRule(cropName) {
  const key = String(cropName || 'Pomegranate').trim().toLowerCase();
  if (key.includes('grape')) return { crop: 'Grapes', ...CROP_DECAY_RATES.Grapes };
  if (key.includes('onion')) return { crop: 'Onion', ...CROP_DECAY_RATES.Onion };
  return { crop: 'Pomegranate', ...CROP_DECAY_RATES.Pomegranate };
}

function getConditionMeta(freshness) {
  if (freshness >= 88) {
    return {
      conditionLabel: 'Fresh & Firm',
      conditionNote: 'Optimal cold-chamber hold; minimal moisture loss.',
    };
  }
  if (freshness >= 78) {
    return {
      conditionLabel: 'Good Condition',
      conditionNote: 'Slight natural aging; safe for continued storage.',
    };
  }
  if (freshness >= 68) {
    return {
      conditionLabel: 'Monitor Closely',
      conditionNote: 'Visible softening/stem drying; plan dispatch soon.',
    };
  }
  return {
    conditionLabel: 'Dispatch Urgent',
    conditionNote: 'Approaching shelf-life limit; prioritize immediate APMC dispatch.',
  };
}

function toLocalYmd(input) {
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getLiveChamberTelemetry(chamber, effectiveDate = new Date()) {
  const dateObj = effectiveDate instanceof Date ? effectiveDate : new Date(effectiveDate || Date.now());
  const safeDate = Number.isNaN(dateObj.getTime()) ? new Date() : dateObj;
  const rawTemp = parseFloat(chamber?.temp ?? chamber?.targetTemp ?? '4');
  const baseTemp = Number.isFinite(rawTemp) ? rawTemp : 4.0;
  const rawHum = parseFloat(chamber?.humidity ?? '88');
  const baseHum = Number.isFinite(rawHum) ? rawHum : 88;

  const idSeed = String(chamber?.id || chamber?.name || 'BAY')
    .split('')
    .reduce((acc, ch) => acc + ch.charCodeAt(0) * 13, 0);
  const dayToken =
    safeDate.getFullYear() * 372 + safeDate.getMonth() * 31 + safeDate.getDate();
  const hourToken = safeDate.getHours();

  const tempOffsets = [-0.2, -0.1, 0.0, 0.1, 0.2, 0.0];
  const humOffsets = [-1, 0, 1, 2, 0, -1];
  const tDelta = tempOffsets[Math.abs(idSeed + dayToken + hourToken) % tempOffsets.length];
  const hDelta = humOffsets[Math.abs(idSeed + dayToken * 3 + hourToken) % humOffsets.length];

  const tempC = Number((baseTemp + tDelta).toFixed(1));
  const humidityPct = Math.round(Math.max(30, Math.min(98, baseHum + hDelta)));
  return {
    tempC,
    tempLabel: `${tempC.toFixed(1)}°C`,
    humidityPct,
    humidityLabel: `${humidityPct}% RH`,
  };
}

export function getBatchQualityStatus(batch, chamber = null, previewOffsetDays = 0, referenceNowMs = null) {
  const rawCrop = batch?.cropName || batch?.cropType || 'Pomegranate';
  const rule = resolveDecayRule(rawCrop);
  const offsetDays = Math.max(0, Number(previewOffsetDays) || 0);
  const nowMs = Number.isFinite(Number(referenceNowMs)) ? Number(referenceNowMs) : Date.now();
  const isDispatched =
    batch?.status === 'DISPATCHED' ||
    batch?.dispatchDetails?.deliveryStatus === 'DELIVERED';

  const storedStartRaw =
    batch?.storedAt ||
    batch?.approvedAt ||
    batch?.gradedAt ||
    batch?.requestedAt ||
    batch?.createdAt;
  const parsedStoredMs = storedStartRaw ? new Date(storedStartRaw).getTime() : NaN;
  const storedMs = Number.isFinite(parsedStoredMs) ? parsedStoredMs : nowMs;
  const storedAtIso = new Date(storedMs).toISOString();

  const dispatchedAtRaw =
    batch?.dispatchDetails?.dispatchedAt || batch?.dispatchedAt;
  const parsedDispatchedMs = dispatchedAtRaw ? new Date(dispatchedAtRaw).getTime() : NaN;
  const baseEvaluationMs =
    isDispatched && Number.isFinite(parsedDispatchedMs)
      ? parsedDispatchedMs
      : nowMs;

  const effectiveMs = isDispatched ? baseEvaluationMs : baseEvaluationMs + offsetDays * 86400000;
  const effectiveDate = new Date(effectiveMs);
  const totalDaysInStorage = Math.max(0, (effectiveMs - storedMs) / 86400000);
  const daysElapsed = Number(totalDaysInStorage.toFixed(1));
  const totalDays = Math.max(0, Math.round(totalDaysInStorage));

  const rawInitial = Number(batch?.aiAnalysis?.freshnessScore ?? batch?.freshnessScore);
  const initialFreshness = Number.isFinite(rawInitial)
    ? Math.min(100, Math.max(10, Math.round(rawInitial)))
    : 90;

  const isWrongZone = Boolean(
    chamber && !evaluateChamberCompatibility(rule.crop, chamber).isCompatible
  );

  const isAwaitingColdBay =
    batch?.status === 'PENDING_APPROVAL' ||
    batch?.status === 'PENDING' ||
    batch?.status === 'GRADED';

  let dailyDrop;
  if (isAwaitingColdBay) {
    dailyDrop = rule.ambientDrop * 0.6;
  } else if (isWrongZone) {
    dailyDrop = rule.wrongZoneDrop;
  } else {
    dailyDrop = rule.coldDrop;
  }

  const lastCheck = batch?.lastQualityCheck;
  const hasSavedCheck = Boolean(lastCheck?.checkedAt && !isDispatched);
  const checkMs = hasSavedCheck ? new Date(lastCheck.checkedAt).getTime() : NaN;
  const hasValidCheck = hasSavedCheck && Number.isFinite(checkMs);

  const frozenFreshnessRaw = Number(
    batch?.dispatchedFreshness ?? batch?.dispatchDetails?.dispatchedFreshness
  );
  const hasFrozenFreshness = isDispatched && Number.isFinite(frozenFreshnessRaw);

  let currentFreshness;
  if (hasFrozenFreshness) {
    currentFreshness = Math.max(0, Math.min(100, Math.round(frozenFreshnessRaw)));
  } else if (hasValidCheck) {
    const daysSinceCheck = Math.max(0, (effectiveMs - checkMs) / 86400000);
    const rawAnchor = Number(lastCheck.observedFreshness);
    const anchorFreshness = Number.isFinite(rawAnchor)
      ? Math.min(100, Math.max(10, Math.round(rawAnchor)))
      : initialFreshness;
    currentFreshness = Math.max(
      0,
      Math.min(100, Math.round(anchorFreshness - daysSinceCheck * dailyDrop))
    );
  } else {
    currentFreshness = Math.max(
      0,
      Math.min(100, Math.round(initialFreshness - totalDaysInStorage * dailyDrop))
    );
  }

  const ambientFreshness = Math.max(
    0,
    Math.min(100, Math.round(initialFreshness - totalDaysInStorage * rule.ambientDrop))
  );
  const qualityDrop = Math.max(0, initialFreshness - currentFreshness);
  const freshnessDrop = qualityDrop;
  const savedByColdStorage = Math.max(0, currentFreshness - ambientFreshness);
  const savedByColdChain = savedByColdStorage;

  const projectedGrade =
    currentFreshness >= 82
      ? 'Grade A'
      : currentFreshness >= 68
      ? 'Grade B'
      : 'Grade C';

  const safeDaysRemaining =
    currentFreshness <= 70
      ? 0
      : Math.max(0, Math.floor((currentFreshness - 70) / dailyDrop));

  // Auto-reset check status whenever evaluated calendar date (YYYY-MM-DD) moves past lastQualityCheck
  const checkedRecently =
    hasValidCheck &&
    effectiveMs >= checkMs - 120000 &&
    toLocalYmd(checkMs) === toLocalYmd(effectiveDate);

  const checkStatus = checkedRecently
    ? {
        checkedRecently: true,
        label: 'Verified Today',
        checkedAt: lastCheck.checkedAt,
        checkedBy: lastCheck.checkedBy,
        notes: lastCheck.notes,
        condition: lastCheck.condition,
      }
    : {
        checkedRecently: false,
        label: 'Due for Check',
        checkedAt: hasValidCheck ? lastCheck.checkedAt : null,
        checkedBy: hasValidCheck ? lastCheck.checkedBy : null,
        notes: hasValidCheck ? lastCheck.notes : null,
        condition: hasValidCheck ? lastCheck.condition : null,
      };

  const isFlaggedUrgent = hasValidCheck && lastCheck.condition === 'URGENT';
  const defaultCond = getConditionMeta(currentFreshness);
  const frozenCondition =
    isDispatched && (batch?.dispatchedCondition || batch?.dispatchDetails?.dispatchedCondition);
  const conditionLabel = isFlaggedUrgent
    ? 'Dispatch Urgent'
    : frozenCondition || defaultCond.conditionLabel;
  const conditionNote = isFlaggedUrgent
    ? 'Flagged urgent during physical inspection. Authorize immediate market dispatch.'
    : defaultCond.conditionNote;

  let status;
  if (isFlaggedUrgent || currentFreshness < 68) {
    status = {
      label: 'Dispatch Urgent',
      tone: 'red',
      advice: conditionNote,
    };
  } else if (
    currentFreshness < 78 ||
    isWrongZone ||
    (hasValidCheck && lastCheck.condition === 'MONITOR')
  ) {
    status = {
      label: isWrongZone ? 'Faster Decay (Wrong Bay)' : conditionLabel,
      tone: 'amber',
      advice: isWrongZone
        ? 'Bay temperature/humidity mismatch is accelerating spoilage. Move bay or dispatch soon.'
        : conditionNote,
    };
  } else {
    status = {
      label: conditionLabel,
      tone: 'emerald',
      advice: conditionNote,
    };
  }

  return {
    cropName: rule.crop,
    maxColdDays: rule.maxColdDays,
    isDispatched,
    storedAt: storedAtIso,
    effectiveDate: effectiveDate.toISOString(),
    totalDaysInStorage,
    daysElapsed,
    totalDays,
    dailyDrop,
    isWrongZone,
    initialFreshness,
    currentFreshness,
    ambientFreshness,
    qualityDrop,
    freshnessDrop,
    savedByColdStorage,
    savedByColdChain,
    conditionLabel,
    conditionNote,
    projectedGrade,
    safeDaysRemaining,
    checkStatus,
    isFlaggedUrgent,
    status,
  };
}
