import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ShieldCheck,
  AlertTriangle,
  Clock,
  CheckCircle2,
  ArrowRight,
  ClipboardCheck,
  Truck,
  X,
  Loader2,
  Thermometer,
  Activity,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { api } from '../lib/api.js';
import { getCropThermalRule } from '../lib/thermalGuard.js';
import { getBatchQualityStatus, getLiveChamberTelemetry } from '../lib/qualityDecay.js';
import { getCropImage, handleImageFallback } from '../lib/cropImages.js';

const QUICK_PRESETS = [
  { days: 7, label: '+7d' },
  { days: 14, label: '+14d' },
  { days: 30, label: '+30d' },
];

const LOT_FILTERS = [
  { id: 'ALL', label: 'All Lots' },
  { id: 'DUE', label: 'Due for Check' },
  { id: 'Pomegranate', label: 'Pomegranate' },
  { id: 'Onion', label: 'Onion' },
  { id: 'Grapes', label: 'Grapes' },
];

const CONDITIONS = [
  {
    id: 'GOOD',
    label: 'Holding Firm',
    sub: 'Safe in bay',
    activeCls: 'border-[#0B5D2A] bg-emerald-50 text-[#0B5D2A]',
  },
  {
    id: 'MONITOR',
    label: 'Monitor Closely',
    sub: 'Plan sale soon',
    activeCls: 'border-[#D97706] bg-amber-50 text-amber-900',
  },
  {
    id: 'URGENT',
    label: 'Urgent Dispatch',
    sub: 'Move to market',
    activeCls: 'border-[#DC2626] bg-red-50 text-red-900',
  },
];

const CROP_PRESET_NOTES = {
  Pomegranate: [
    'Glossy ruby rind, firm crown, zero cracking',
    'Minor rind dehydration observed — plan sale',
    'Surface bruising or scald detected — dispatch now',
  ],
  Grapes: [
    'Crisp berries, intact green stems, zero shattering or mold',
    'Minor stem browning observed; prioritize dispatch within 5 days',
    'Berry softening or shattering detected — dispatch now',
  ],
  Onion: [
    'Dry papery skin, zero rot',
    'Slight humidity — check airflow',
    'Early rooting/softening — dispatch now',
  ],
};

function getCropPresetNotes(cropName) {
  const key = String(cropName || '').trim().toLowerCase();
  if (key.includes('grape')) return CROP_PRESET_NOTES.Grapes;
  if (key.includes('onion')) return CROP_PRESET_NOTES.Onion;
  return CROP_PRESET_NOTES.Pomegranate;
}

function generateQualityAiInsight(batch, chamber, qualityStatus, observedFreshness) {
  const cropType = qualityStatus?.cropName || batch?.cropName || batch?.cropType || 'Pomegranate';
  const bayName = chamber?.name || chamber?.id || batch?.chamber || batch?.chamberId || 'assigned bay';
  const tempStr =
    chamber?.temp !== undefined && chamber?.temp !== null && String(chamber.temp).trim() !== ''
      ? String(chamber.temp).trim().replace(/°C$/i, '')
      : '--';
  const humStr =
    chamber?.humidity !== undefined &&
    chamber?.humidity !== null &&
    String(chamber.humidity).trim() !== ''
      ? String(chamber.humidity).trim().replace(/%(\s*RH)?$/i, '')
      : '--';

  const expected = Number(qualityStatus?.currentFreshness ?? 90);
  const hasNumericObs =
    observedFreshness !== '' &&
    observedFreshness !== null &&
    observedFreshness !== undefined &&
    Number.isFinite(Number(observedFreshness));
  const obs = hasNumericObs ? Math.round(Number(observedFreshness)) : expected;
  const variance = obs - expected;
  const daysElapsed = Number(qualityStatus?.daysElapsed ?? 0);
  const safeDaysRemaining = Number(qualityStatus?.safeDaysRemaining ?? 0);
  const presets = getCropPresetNotes(cropType);

  // Case A — Thermal Mismatch
  if (qualityStatus?.isWrongZone) {
    const isUrgent = expected < 68 || obs < 68;
    const recommendedCondition = isUrgent ? 'URGENT' : 'MONITOR';
    return {
      tone: isUrgent ? 'red' : 'amber',
      recommendedCondition,
      recommendedLabel: isUrgent ? 'Urgent Dispatch' : 'Monitor Closely',
      recommendedFreshness: obs <= expected ? obs : expected,
      recommendedNote: isUrgent ? presets[2] : presets[1],
      summary: `Thermal mismatch: ${bayName} (${tempStr}°C) is outside ${cropType}'s safe zone. Decay is accelerating faster than normal — prioritize moving bay or scheduling early dispatch.`,
    };
  }

  // Case B — Manager Observed Significant Drop
  if (variance <= -10) {
    const isUrgent = obs < 68;
    const recommendedCondition = isUrgent ? 'URGENT' : 'MONITOR';
    const recommendedLabel = isUrgent ? 'Urgent Dispatch' : 'Monitor Closely';
    return {
      tone: isUrgent ? 'red' : 'amber',
      recommendedCondition,
      recommendedLabel,
      recommendedFreshness: obs,
      recommendedNote: isUrgent ? presets[2] : presets[1],
      summary: `Observed ${obs}% is ${Math.abs(variance)}% below the expected cold-chain model (${expected}%). Indicates unexpected handling damage, moisture stress, or early spoilage — recommend ${recommendedLabel}.`,
    };
  }

  // Case C — Natural Shelf-Life Decline
  if (expected < 80) {
    const isUrgent = expected < 68;
    const recommendedCondition = isUrgent ? 'URGENT' : 'MONITOR';
    return {
      tone: isUrgent ? 'red' : 'amber',
      recommendedCondition,
      recommendedLabel: isUrgent ? 'Urgent Dispatch' : 'Monitor Closely',
      recommendedFreshness: expected,
      recommendedNote: isUrgent ? presets[2] : presets[1],
      summary: `${cropType} has been stored for ${daysElapsed} ${daysElapsed === 1 ? 'day' : 'days'} and freshness has declined to ${expected}%. ${safeDaysRemaining} safe ${safeDaysRemaining === 1 ? 'day remains' : 'days remain'} before grade drop.`,
    };
  }

  // Case D — Optimal & Holding Steady
  return {
    tone: 'emerald',
    recommendedCondition: 'GOOD',
    recommendedLabel: 'Holding Firm',
    recommendedFreshness: expected,
    recommendedNote: presets[0],
    summary: `Optimal cold-chain stability in ${bayName} (${tempStr}°C · ${humStr}% RH). ${cropType} freshness is holding at ${expected}% with ${safeDaysRemaining} safe ${safeDaysRemaining === 1 ? 'day' : 'days'} remaining.`,
  };
}

const TONE_BADGE_CLS = {
  emerald: 'bg-emerald-50 text-[#0B5D2A] border-emerald-200',
  amber: 'bg-amber-50 text-amber-900 border-amber-200',
  red: 'bg-red-50 text-red-900 border-red-200',
};

const TONE_TEXT_CLS = {
  emerald: 'text-[#0B5D2A]',
  amber: 'text-[#B45309]',
  red: 'text-[#B91C1C]',
};

const TONE_BAR_CLS = {
  emerald: 'bg-[#0B5D2A]',
  amber: 'bg-[#D97706]',
  red: 'bg-[#DC2626]',
};

function formatName(name) {
  if (!name) return '';
  return String(name)
    .trim()
    .split(/\s+/)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function formatTemp(raw) {
  if (raw === undefined || raw === null || raw === '') return '—';
  const clean = String(raw).trim().replace(/°C$/i, '');
  return `${clean}°C`;
}

function formatCheckTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  })
    .format(d)
    .replace(/\b(am|pm)\b/gi, (m) => m.toUpperCase());
}

function formatClockHeader(ms) {
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return '';
  const datePart = new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(d);
  const timePart = new Intl.DateTimeFormat('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  })
    .format(d)
    .replace(/\b(am|pm)\b/gi, (m) => m.toUpperCase());
  return `${datePart} · ${timePart}`;
}

function resolveChamberForBatch(batch, chambers) {
  return (
    (Array.isArray(chambers) &&
      chambers.find(
        (c) =>
          c.id === batch.chamberId ||
          c.name === batch.chamber ||
          c.id === batch.chamber
      )) ||
    (batch.chamberId || batch.chamber
      ? {
          id: batch.chamberId || batch.chamber,
          name: batch.chamber || batch.chamberId,
          temp: batch.currentTemp || batch.optimalTemp || '4°C',
          humidity: batch.humidity || '88%',
        }
      : null)
  );
}

export default function QualityMonitorView({
  batches = [],
  chambers = [],
  onRefresh,
  onDispatchLot,
  onShowToast,
}) {
  const [previewDays, setPreviewDays] = useState(0);
  const [clockNowMs, setClockNowMs] = useState(() => Date.now());
  const [activeFilter, setActiveFilter] = useState('ALL');

  useEffect(() => {
    const timer = setInterval(() => setClockNowMs(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);

  // Check modal state
  const [checkingTarget, setCheckingTarget] = useState(null);
  const [condition, setCondition] = useState('GOOD');
  const [observedFreshness, setObservedFreshness] = useState(85);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState(null);

  const storedLots = useMemo(
    () => batches.filter((b) => b.status === 'IN_STORAGE'),
    [batches]
  );

  const monitoredItems = useMemo(() => {
    const toneRank = { red: 0, amber: 1, emerald: 2 };

    return storedLots
      .map((batch) => {
        const chamber = resolveChamberForBatch(batch, chambers);
        const liveQuality = getBatchQualityStatus(batch, chamber, 0, clockNowMs);
        const previewQuality =
          previewDays === 0
            ? liveQuality
            : getBatchQualityStatus(batch, chamber, previewDays, clockNowMs);
        const cropRule = getCropThermalRule(batch.cropName || batch.cropType);

        return {
          batch,
          chamber,
          cropRule,
          liveQuality,
          quality: previewQuality,
        };
      })
      .sort((a, b) => {
        const rankDiff =
          (toneRank[a.quality.status.tone] ?? 2) -
          (toneRank[b.quality.status.tone] ?? 2);
        if (rankDiff !== 0) return rankDiff;

        if (a.quality.checkStatus.checkedRecently !== b.quality.checkStatus.checkedRecently) {
          return a.quality.checkStatus.checkedRecently ? 1 : -1;
        }
        return a.quality.currentFreshness - b.quality.currentFreshness;
      });
  }, [storedLots, chambers, previewDays, clockNowMs]);

  const counts = useMemo(() => {
    let dueCount = 0;
    let verifiedTodayCount = 0;
    let freshCount = 0;
    let watchCount = 0;
    let urgentCount = 0;

    monitoredItems.forEach(({ quality }) => {
      if (quality.checkStatus.checkedRecently) verifiedTodayCount += 1;
      else dueCount += 1;

      if (quality.status.tone === 'red') urgentCount += 1;
      else if (quality.status.tone === 'amber') watchCount += 1;
      else freshCount += 1;
    });

    return {
      dueCount,
      verifiedTodayCount,
      freshCount,
      watchCount,
      urgentCount,
    };
  }, [monitoredItems]);

  const filteredItems = useMemo(() => {
    return monitoredItems.filter(({ batch, quality }) => {
      if (activeFilter === 'ALL') return true;
      if (activeFilter === 'DUE') return !quality.checkStatus.checkedRecently;
      return quality.cropName.toLowerCase() === activeFilter.toLowerCase();
    });
  }, [monitoredItems, activeFilter]);

  useEffect(() => {
    if (!checkingTarget) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !saving) {
        setCheckingTarget(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [checkingTarget, saving]);

  const openCheckModal = (item) => {
    const { batch, chamber, liveQuality } = item;
    setCheckingTarget({ batch, chamber, liveQuality });
    setObservedFreshness(liveQuality.currentFreshness);
    if (liveQuality.status.tone === 'red') {
      setCondition('URGENT');
    } else if (liveQuality.status.tone === 'amber') {
      setCondition('MONITOR');
    } else {
      setCondition('GOOD');
    }
    setNotes(batch.lastQualityCheck?.notes || '');
    setFormError(null);
  };

  const handleSelectCondition = (nextCond) => {
    setCondition(nextCond);
    if (!checkingTarget) return;
    const liveEstimate = checkingTarget.liveQuality.currentFreshness;
    const currentVal =
      observedFreshness !== '' && observedFreshness !== null && Number.isFinite(Number(observedFreshness))
        ? Number(observedFreshness)
        : liveEstimate;
    if (nextCond === 'URGENT' && currentVal >= 68) {
      setObservedFreshness(65);
    } else if (nextCond === 'MONITOR' && (currentVal >= 85 || currentVal < 68)) {
      setObservedFreshness(76);
    } else if (nextCond === 'GOOD') {
      setObservedFreshness(Math.max(80, liveEstimate));
    }
  };

  const handleFreshnessChange = (rawVal) => {
    setObservedFreshness(rawVal);
    const num = Number(rawVal);
    if (!Number.isFinite(num) || num < 10 || num > 100) return;
    if (num >= 80) setCondition('GOOD');
    else if (num >= 68) setCondition('MONITOR');
    else setCondition('URGENT');
  };

  const handleSubmitCheck = async (e) => {
    e.preventDefault();
    if (!checkingTarget || saving) return;

    const hasNumericInput =
      observedFreshness !== '' && observedFreshness !== null && observedFreshness !== undefined;
    const numericFreshness = hasNumericInput ? Number(observedFreshness) : NaN;
    if (!Number.isFinite(numericFreshness) || numericFreshness < 10 || numericFreshness > 100) {
      setFormError('Observed freshness must be between 10% and 100%.');
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      await api.logBatchQualityCheck(checkingTarget.batch.id, {
        observedFreshness: Math.round(numericFreshness),
        condition,
        notes: notes.trim(),
      });
      await onRefresh?.();
      setClockNowMs(Date.now());
      onShowToast?.(
        `Quality check saved for ${checkingTarget.batch.id} (${Math.round(numericFreshness)}%)`
      );
      setCheckingTarget(null);
    } catch (err) {
      setFormError(err.message || 'Failed to save quality check');
    } finally {
      setSaving(false);
    }
  };

  const evaluatedClockMs = clockNowMs + previewDays * 86400000;
  const evaluatedClockLabel = formatClockHeader(evaluatedClockMs);

  return (
    <div className="space-y-5">
      {/* A. Top Control Card */}
      <section className="glass-card rounded-xl p-5 space-y-4 overflow-visible">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-xl font-bold text-[#11140F] tracking-tight leading-snug">
              Cold-Storage Quality Monitor
            </h1>
            <p className="text-sm text-[#5A5E64] mt-1 leading-relaxed">
              Live date/time spoilage tracking, day-by-day shelf-life forecast, and physical APMC checks.
            </p>
          </div>

          <div className="flex flex-col items-start sm:items-end gap-2 shrink-0">
            {/* Active Inspection Clock Badge */}
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-md bg-[#F7F8F5] border border-[#E2E7E3] text-xs font-mono-nums text-[#11140F]">
              <Clock className="w-3.5 h-3.5 text-[#0B5D2A] shrink-0" strokeWidth={1.75} />
              <span className="font-semibold">
                {evaluatedClockLabel} (
                {previewDays === 0
                  ? 'Live'
                  : previewDays === 1
                  ? '+1 Day'
                  : `+${previewDays} Days`}
                )
              </span>
            </div>

            {/* Day-by-Day Stepper + Quick Presets */}
            <div
              className="inline-flex flex-wrap items-center bg-[#F4F4EF] border border-[#E5E7E7] p-1 !rounded-[8px] gap-1"
              role="group"
              aria-label="Step quality evaluation date"
            >
              <button
                type="button"
                onClick={() => setPreviewDays(0)}
                className={`px-2.5 h-8 !rounded-[6px] text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  previewDays === 0
                    ? 'bg-[#0B5D2A] text-white'
                    : 'text-[#5A5E64] hover:text-[#11140F]'
                }`}
              >
                Today (Live)
              </button>
              <button
                type="button"
                disabled={previewDays <= 0}
                onClick={() => setPreviewDays((d) => Math.max(0, d - 1))}
                className="px-2.5 h-8 !rounded-[6px] text-xs font-medium text-[#11140F] bg-white border border-[#E5E7E7] hover:border-[#0B5D2A] disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
              >
                <ChevronLeft className="w-3.5 h-3.5" strokeWidth={1.75} />
                <span>-1 Day</span>
              </button>
              <button
                type="button"
                onClick={() => setPreviewDays((d) => d + 1)}
                className="px-2.5 h-8 !rounded-[6px] text-xs font-medium text-[#11140F] bg-white border border-[#E5E7E7] hover:border-[#0B5D2A] inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
              >
                <span>Next Day (+1d)</span>
                <ChevronRight className="w-3.5 h-3.5" strokeWidth={1.75} />
              </button>
              {QUICK_PRESETS.map((opt) => {
                const active = previewDays === opt.days;
                return (
                  <button
                    key={opt.days}
                    type="button"
                    onClick={() => setPreviewDays(opt.days)}
                    className={`px-2.5 h-8 !rounded-[6px] text-xs font-mono-nums font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-[#0B5D2A] text-white'
                        : 'text-[#5A5E64] hover:text-[#11140F]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {previewDays > 0 && (
          <div className="rounded-lg bg-[#EFF6F1] border border-[#C6DEC9] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#11140F]">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="font-semibold text-[#0B5D2A] font-mono-nums">
                Forecast Preview: Evaluating {evaluatedClockLabel} (+{previewDays}{' '}
                {previewDays === 1 ? 'day' : 'days'} ahead).
              </span>
              <span className="text-[#5A5E64]">
                Logging a physical check records Today&apos;s live reading.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setPreviewDays(0)}
              className="font-semibold text-[#0B5D2A] hover:underline cursor-pointer shrink-0"
            >
              Back to Live Today
            </button>
          </div>
        )}
      </section>

      {/* B. 4-Stat Operational Health Rail */}
      <section className="glass-card rounded-xl grid grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[#E2E7E3]">
        <div className="p-4 sm:px-5 space-y-1">
          <span className="text-[13px] font-medium text-[#5A5E64] block">
            Due for Check
          </span>
          <p
            className={`font-mono-nums text-[26px] font-semibold leading-none ${
              counts.dueCount > 0 ? 'text-[#B45309]' : 'text-[#0B5D2A]'
            }`}
          >
            {counts.dueCount}
          </p>
          <p className="text-xs text-[#5A5E64] font-mono-nums pt-0.5">
            {counts.verifiedTodayCount} verified today
          </p>
        </div>

        <div className="p-4 sm:px-5 space-y-1">
          <span className="text-[13px] font-medium text-[#5A5E64] block">
            Fresh &amp; Stable
          </span>
          <p className="font-mono-nums text-[26px] font-semibold leading-none text-[#0B5D2A]">
            {counts.freshCount}
          </p>
          <p className="text-xs text-[#5A5E64] pt-0.5">
            Holding ≥ 78% in optimal bay
          </p>
        </div>

        <div className="p-4 sm:px-5 space-y-1">
          <span className="text-[13px] font-medium text-[#5A5E64] block">
            Monitor Closely
          </span>
          <p className="font-mono-nums text-[26px] font-semibold leading-none text-[#B45309]">
            {counts.watchCount}
          </p>
          <p className="text-xs text-[#5A5E64] pt-0.5">
            68–77% or bay zone mismatch
          </p>
        </div>

        <div className="p-4 sm:px-5 space-y-1">
          <span className="text-[13px] font-medium text-[#5A5E64] block">
            Dispatch Urgent
          </span>
          <p className="font-mono-nums text-[26px] font-semibold leading-none text-[#B91C1C]">
            {counts.urgentCount}
          </p>
          <p className="text-xs text-[#5A5E64] pt-0.5">
            Below 68% or flagged urgent
          </p>
        </div>
      </section>

      {/* C. Filter Bar */}
      <section className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {LOT_FILTERS.map((f) => {
            const active = activeFilter === f.id;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => setActiveFilter(f.id)}
                className={`px-3 h-8 !rounded-[8px] text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#0B5D2A] text-white'
                    : 'bg-white border border-[#E5E7E7] text-[#5A5E64] hover:text-[#11140F]'
                }`}
              >
                {f.label}
              </button>
            );
          })}
        </div>

        <p className="text-xs text-[#B8C7BC] font-mono-nums">
          Showing {filteredItems.length === 1 ? '1 stored lot' : `${filteredItems.length} stored lots`}{' '}
          · Urgent &amp; unchecked first
        </p>
      </section>

      {/* D. Crisp Lot Inspection Cards */}
      {filteredItems.length === 0 ? (
        <div className="glass-card rounded-xl p-10 text-center space-y-2">
          <ShieldCheck className="w-7 h-7 text-[#0B5D2A] mx-auto" strokeWidth={1.75} />
          <p className="text-sm font-semibold text-[#11140F]">
            {storedLots.length === 0
              ? 'No active lots in cold storage'
              : activeFilter === 'DUE'
              ? 'All stored lots verified today'
              : 'No stored lots match this commodity filter'}
          </p>
          <p className="text-xs text-[#5A5E64]">
            {storedLots.length === 0
              ? 'Lots assigned to cold storage bays will appear here for daily quality checks.'
              : 'Switch filters above to inspect other active lots.'}
          </p>
        </div>
      ) : (
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filteredItems.map((item) => {
            const { batch, chamber, cropRule, quality } = item;
            const tone = quality.status.tone;
            const chamberLabel =
              chamber?.name || chamber?.id || batch.chamber || batch.chamberId || 'Assigned Bay';
            const liveTelemetry = getLiveChamberTelemetry(
              chamber || {
                id: chamberLabel,
                temp: batch.currentTemp || batch.optimalTemp || '4°C',
                humidity: batch.humidity || '88%',
              },
              new Date(evaluatedClockMs)
            );
            const qty = Number(batch.quantityQuintals || 0);
            const lastCheck = batch.lastQualityCheck;
            const statusLabel = quality.isWrongZone
              ? 'Zone Mismatch'
              : quality.conditionLabel;

            return (
              <article
                key={batch.id}
                className="glass-card rounded-xl p-5 card-interactive flex flex-col justify-between gap-4"
              >
                {/* 1. Top Row (Identity + Compact Status Badges) */}
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <img
                      src={batch.photoUrl || getCropImage(quality.cropName)}
                      alt={quality.cropName}
                      onError={(e) => handleImageFallback(e, quality.cropName)}
                      className="w-12 h-12 rounded-lg object-cover border border-[#E5E7E7] shrink-0 bg-[#F7F8F5]"
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${cropRule.dotClass}`} />
                        <h2 className="text-base font-semibold text-[#11140F]">
                          {quality.cropName}
                        </h2>
                        <span className="font-mono-nums text-xs text-[#5A5E64]">{batch.id}</span>
                      </div>
                      <p className="text-xs text-[#5A5E64] font-mono-nums mt-0.5 truncate">
                        {chamberLabel} · {liveTelemetry.tempLabel} · {liveTelemetry.humidityLabel} · {qty} Qtl ·{' '}
                        <span className="font-sans">{formatName(batch.farmerName)}</span>
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <span
                      className={`inline-flex items-center !rounded-[6px] px-2 py-0.5 text-xs font-medium border ${TONE_BADGE_CLS[tone]}`}
                    >
                      {statusLabel}
                    </span>
                    {quality.checkStatus.checkedRecently ? (
                      <span className="inline-flex items-center gap-1 !rounded-[6px] px-2 py-0.5 text-xs font-medium bg-emerald-50 text-[#0B5D2A] border border-emerald-200">
                        <CheckCircle2 className="w-3 h-3" strokeWidth={2} />
                        <span>Verified Today</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 !rounded-[6px] px-2 py-0.5 text-xs font-medium bg-[#F7F8F5] text-amber-900 border border-amber-200">
                        <Clock className="w-3 h-3" strokeWidth={1.75} />
                        <span>Due for Check</span>
                      </span>
                    )}
                  </div>
                </div>

                {/* 2. Middle Block (Clean Freshness Well + Live Timestamps) */}
                <div className="bg-[#F7F8F5] border border-[#ECEEE9] rounded-lg p-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono-nums text-[#5A5E64] pb-2 border-b border-[#E5E7E7]">
                    <span>
                      <strong className="font-semibold text-[#11140F]">Stored:</strong>{' '}
                      {formatCheckTime(quality.storedAt)}
                    </span>
                    <span>
                      <strong className="font-semibold text-[#11140F]">Current:</strong>{' '}
                      {formatCheckTime(quality.effectiveDate)} (Day {quality.daysElapsed})
                    </span>
                  </div>

                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div className="flex flex-wrap items-baseline gap-2">
                      <span
                        className={`font-mono-nums text-2xl font-bold leading-none ${TONE_TEXT_CLS[tone]}`}
                      >
                        {quality.currentFreshness}%
                      </span>
                      {quality.qualityDrop > 0 ? (
                        <span className="px-2 py-0.5 rounded-md bg-white border border-[#E5E7E7] text-[11px] font-mono-nums font-medium text-[#5A5E64]">
                          -{quality.qualityDrop}% from {quality.initialFreshness}% scan
                        </span>
                      ) : (
                        <span className="text-xs text-[#5A5E64] font-mono-nums">
                          {quality.initialFreshness}% initial scan
                        </span>
                      )}
                    </div>

                    <span className="font-mono-nums text-xs text-[#5A5E64]">
                      {quality.projectedGrade} ·{' '}
                      {quality.safeDaysRemaining === 1
                        ? '1 safe day left'
                        : `${quality.safeDaysRemaining} safe days left`}
                    </span>
                  </div>

                  <div className="h-2 w-full bg-[#E5E7E7] rounded-sm overflow-hidden">
                    <div
                      className={`h-full rounded-sm transition-all duration-700 ease-out ${TONE_BAR_CLS[tone]}`}
                      style={{ width: `${quality.currentFreshness}%` }}
                    />
                  </div>

                  <div className="pt-1.5 border-t border-[#E5E7E7] flex flex-wrap items-center justify-between gap-2 text-xs font-mono-nums">
                    <span className="text-[#5A5E64]">
                      Without cooling: {quality.ambientFreshness}%
                    </span>
                    <span className="font-medium text-[#0B5D2A]">
                      Saved +{quality.savedByColdStorage}%
                    </span>
                  </div>
                </div>

                {/* 3. Bottom Row (Concise Inspection Note + Crisp 8px Actions) */}
                <div className="space-y-3">
                  {(lastCheck || quality.isWrongZone || tone === 'red') && (
                    <div className="space-y-1.5">
                      {lastCheck && (
                        <p className="text-xs text-[#5A5E64] truncate">
                          Verified {formatCheckTime(lastCheck.checkedAt)}:{' '}
                          <span className="font-mono-nums font-medium text-[#11140F]">
                            {lastCheck.observedFreshness}%
                          </span>
                          {lastCheck.notes ? ` — "${lastCheck.notes}"` : ''}
                        </p>
                      )}
                      {(quality.isWrongZone || tone === 'red') && (
                        <p
                          className={`text-xs flex items-center gap-1.5 font-medium ${
                            tone === 'red' ? 'text-[#B91C1C]' : 'text-[#B45309]'
                          }`}
                        >
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
                          <span className="truncate">{quality.status.advice}</span>
                        </p>
                      )}
                    </div>
                  )}

                  <div className="pt-3 border-t border-[#ECEEE9] flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openCheckModal(item)}
                        className={
                          quality.checkStatus.checkedRecently
                            ? 'btn-secondary !h-9 px-3.5 text-xs !rounded-[8px]'
                            : 'btn-primary !h-9 px-3.5 text-xs !rounded-[8px]'
                        }
                      >
                        <ClipboardCheck className="w-3.5 h-3.5" strokeWidth={1.75} />
                        <span>{quality.checkStatus.checkedRecently ? 'Re-check' : 'Log Check'}</span>
                      </button>

                      {batch.status === 'IN_STORAGE' && onDispatchLot && (
                        <button
                          type="button"
                          onClick={() => onDispatchLot(batch)}
                          className="btn-secondary !h-9 px-3 text-xs !rounded-[8px]"
                        >
                          <Truck className="w-3.5 h-3.5" strokeWidth={1.75} />
                          <span>Dispatch</span>
                          <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.75} />
                        </button>
                      )}
                    </div>

                    <Link
                      to={`/trace/${encodeURIComponent(batch.id)}`}
                      className="btn-ghost !h-9 px-2.5 text-xs !rounded-[8px]"
                    >
                      <span>Trace</span>
                      <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.75} />
                    </Link>
                  </div>
                </div>
              </article>
            );
          })}
        </section>
      )}

      {/* E. Smart & Crop-Aware Log Quality Check Modal */}
      {checkingTarget && (() => {
        const cropPresets = getCropPresetNotes(checkingTarget.liveQuality.cropName);
        const activeConditionObj =
          CONDITIONS.find((c) => c.id === condition) || CONDITIONS[0];
        const modalChamberName =
          checkingTarget.chamber?.name ||
          checkingTarget.chamber?.id ||
          checkingTarget.batch.chamber ||
          'Cold Bay';
        const modalChamberTemp = formatTemp(
          checkingTarget.chamber?.temp ?? checkingTarget.batch.currentTemp
        );
        const aiInsight = generateQualityAiInsight(
          checkingTarget.batch,
          checkingTarget.chamber,
          checkingTarget.liveQuality,
          observedFreshness
        );
        const aiBoxCls =
          aiInsight.tone === 'red'
            ? 'bg-red-50/80 border-red-200 text-red-950'
            : aiInsight.tone === 'amber'
            ? 'bg-amber-50/80 border-amber-200 text-amber-950'
            : 'bg-[#EFF6F1] border-[#C6DEC9] text-[#11140F]';
        const aiIconCls =
          aiInsight.tone === 'red'
            ? 'text-[#B91C1C]'
            : aiInsight.tone === 'amber'
            ? 'text-[#B45309]'
            : 'text-[#0B5D2A]';
        const aiBadgeCls =
          aiInsight.tone === 'red'
            ? 'bg-white text-red-900 border border-red-200'
            : aiInsight.tone === 'amber'
            ? 'bg-white text-amber-900 border border-amber-200'
            : 'bg-white text-[#0B5D2A] border border-[#C6DEC9]';
        const needsAiSync =
          condition !== aiInsight.recommendedCondition ||
          Math.round(Number(observedFreshness) || 0) !== aiInsight.recommendedFreshness ||
          notes.trim() !== aiInsight.recommendedNote;

        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40"
            onClick={() => !saving && setCheckingTarget(null)}
            role="dialog"
            aria-modal="true"
            aria-labelledby="log-quality-check-title"
          >
            <div
              className="max-w-lg w-full max-h-[90vh] overflow-y-auto bg-white border border-[#E5E7E7] rounded-xl"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header */}
              <div className="px-5 py-4 border-b border-[#ECEEE9] bg-[#FAFBFA] flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <h2
                    id="log-quality-check-title"
                    className="text-base font-semibold text-[#11140F]"
                  >
                    Log Quality Check
                  </h2>
                  <p className="text-xs text-[#5A5E64] mt-0.5 flex items-center gap-1.5 font-mono-nums truncate">
                    <Thermometer className="w-3.5 h-3.5 text-[#0284C7] shrink-0" strokeWidth={1.75} />
                    <span>
                      {checkingTarget.liveQuality.cropName} · {checkingTarget.batch.id} ·{' '}
                      {modalChamberName} ({modalChamberTemp})
                    </span>
                  </p>
                </div>

                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setCheckingTarget(null)}
                  aria-label="Close modal"
                  className="w-8 h-8 !rounded-[8px] border border-[#E5E7E7] bg-white hover:bg-[#F7F8F5] text-[#5A5E64] hover:text-[#11140F] inline-flex items-center justify-center transition-colors cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" strokeWidth={1.75} />
                </button>
              </div>

              <form onSubmit={handleSubmitCheck}>
                <div className="p-5 space-y-4">
                  {/* Automated Cold-Chain Assessment Box */}
                  <div className={`!rounded-[8px] border p-3.5 space-y-2 ${aiBoxCls}`}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-[0.06em] text-[#687068]">
                        <Activity className={`w-4 h-4 shrink-0 ${aiIconCls}`} strokeWidth={1.75} />
                        <span>Cold-Chain Assessment</span>
                      </span>
                      <span
                        className={`!rounded-[6px] text-xs font-medium px-2 py-0.5 ${aiBadgeCls}`}
                      >
                        Suggested: {aiInsight.recommendedLabel}
                      </span>
                    </div>

                    <p className="text-[13px] leading-relaxed">{aiInsight.summary}</p>

                    {needsAiSync && (
                      <div>
                        <button
                          type="button"
                          onClick={() => {
                            setCondition(aiInsight.recommendedCondition);
                            setObservedFreshness(aiInsight.recommendedFreshness);
                            setNotes(aiInsight.recommendedNote);
                          }}
                          className="btn-secondary !h-7 px-2.5 text-xs !rounded-[6px]"
                        >
                          Apply AI Suggestion
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Section 1 — Inspection Status */}
                  <div>
                    <label className="block text-sm font-medium text-[#11140F] mb-2">
                      1. Inspection Status
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      {CONDITIONS.map((opt) => {
                        const active = condition === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => handleSelectCondition(opt.id)}
                            className={`!rounded-[8px] border p-2.5 text-left transition-colors cursor-pointer ${
                              active
                                ? opt.activeCls
                                : 'border-[#E5E7E7] bg-[#F7F8F5] text-[#11140F] hover:border-[#A8BFB4]'
                            }`}
                          >
                            <span className="text-xs font-semibold block">{opt.label}</span>
                            <span className="text-[11px] opacity-80 block mt-0.5">{opt.sub}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Section 2 — Observed Freshness (%) */}
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <label
                        htmlFor="observed-freshness-input"
                        className="text-sm font-medium text-[#11140F]"
                      >
                        2. Observed Freshness (%)
                      </label>
                      <span className="text-xs text-[#5A5E64] font-mono-nums">
                        Expected: {checkingTarget.liveQuality.currentFreshness}%
                      </span>
                    </div>

                    <div className="flex items-center gap-3">
                      <input
                        id="observed-freshness-input"
                        type="number"
                        min={10}
                        max={100}
                        required
                        value={observedFreshness}
                        onChange={(e) => handleFreshnessChange(e.target.value)}
                        className="w-20 h-10 !rounded-[8px] border border-[#D5D9D6] bg-white px-2 text-sm font-mono-nums text-center font-semibold text-[#11140F] focus:outline-none focus:border-[#0B5D2A]"
                      />
                      <input
                        type="range"
                        min={20}
                        max={100}
                        value={Math.min(100, Math.max(20, Number(observedFreshness) || 20))}
                        onChange={(e) => handleFreshnessChange(Number(e.target.value))}
                        className="flex-1 accent-[#0B5D2A] cursor-pointer"
                        aria-label="Observed freshness percentage slider"
                      />
                    </div>
                  </div>

                  {/* Section 3 — Inspector Note (Crop-Specific Presets) */}
                  <div>
                    <label
                      htmlFor="inspector-check-notes"
                      className="block text-sm font-medium text-[#11140F] mb-1.5"
                    >
                      3. Inspector Note
                    </label>
                    <input
                      id="inspector-check-notes"
                      type="text"
                      maxLength={240}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder={`Note on ${checkingTarget.liveQuality.cropName.toLowerCase()} skin, firmness, or bay airflow...`}
                      className="w-full h-10 !rounded-[8px] border border-[#D5D9D6] bg-white px-3 text-sm text-[#11140F] placeholder:text-[#8E9490] focus:outline-none focus:border-[#0B5D2A]"
                    />
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      {cropPresets.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setNotes(preset)}
                          className="!rounded-[6px] bg-[#F7F8F5] hover:bg-[#EFF6F1] border border-[#E5E7E7] hover:border-[#A8BFB4] px-2.5 py-1 text-xs text-[#5A5E64] hover:text-[#11140F] transition-colors cursor-pointer"
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                  </div>

                  {formError && (
                    <div className="!rounded-[8px] bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-900">
                      {formError}
                    </div>
                  )}
                </div>

                {/* Footer */}
                <div className="px-5 py-4 bg-[#FAFBFA] border-t border-[#ECEEE9] flex flex-wrap items-center justify-between gap-3">
                  <span className="text-xs font-mono-nums text-[#5A5E64]">
                    Saving: {Math.round(Number(observedFreshness) || 0)}% ·{' '}
                    {activeConditionObj.label}
                  </span>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => setCheckingTarget(null)}
                      className="btn-secondary !h-10 px-4 text-sm !rounded-[8px]"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={saving}
                      className="btn-primary !h-10 px-5 text-sm !rounded-[8px]"
                    >
                      {saving ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Saving Check...</span>
                        </>
                      ) : (
                        <>
                          <CheckCircle2 className="w-4 h-4" strokeWidth={1.75} />
                          <span>Save Quality Check</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </form>
            </div>
          </div>
        );
      })()}
    </div>
  );
}

