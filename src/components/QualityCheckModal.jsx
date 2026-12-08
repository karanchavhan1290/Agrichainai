import React, { useEffect, useState } from 'react';
import { X, ShieldCheck, AlertTriangle, Clock } from 'lucide-react';
import { getBatchQualityStatus } from '../lib/qualityDecay.js';

const PREVIEW_OFFSETS = [
  { days: 0, label: 'Today' },
  { days: 7, label: '+7 Days' },
  { days: 14, label: '+14 Days' },
  { days: 30, label: '+30 Days' },
];

const TONE_BADGE_MAP = {
  emerald: 'bg-emerald-50 text-[#0B5D2A] border-emerald-200',
  amber: 'bg-amber-50 text-amber-900 border-amber-200',
  red: 'bg-red-50 text-red-900 border-red-200',
};

const TONE_TEXT_MAP = {
  emerald: 'text-[#0B5D2A]',
  amber: 'text-[#B45309]',
  red: 'text-[#B91C1C]',
};

const TONE_BAR_MAP = {
  emerald: 'bg-[#0B5D2A]',
  amber: 'bg-[#D97706]',
  red: 'bg-[#DC2626]',
};

const TONE_ALERT_MAP = {
  emerald: 'bg-emerald-50 border-emerald-200 text-emerald-950',
  amber: 'bg-amber-50 border-amber-200 text-amber-950',
  red: 'bg-red-50 border-red-200 text-red-950',
};

function formatChamberTemp(rawTemp) {
  if (rawTemp === undefined || rawTemp === null || rawTemp === '') return null;
  const cleaned = String(rawTemp).trim().replace(/°C$/i, '');
  return `${cleaned}°C`;
}

export default function QualityCheckModal({
  isOpen,
  batch,
  chamber = null,
  onClose,
}) {
  const [previewOffsetDays, setPreviewOffsetDays] = useState(0);

  useEffect(() => {
    setPreviewOffsetDays(0);
  }, [batch?.id, isOpen]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        onClose?.();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || !batch) return null;

  const quality = getBatchQualityStatus(batch, chamber, previewOffsetDays);
  const {
    cropName,
    totalDays,
    initialFreshness,
    currentFreshness,
    ambientFreshness,
    freshnessDrop,
    savedByColdChain,
    projectedGrade,
    safeDaysRemaining,
    status,
  } = quality;

  const tone = status.tone;
  const formattedTemp = formatChamberTemp(
    chamber?.temp ?? chamber?.currentTemp ?? batch?.currentTemp
  );
  const bayLabel = chamber?.name || chamber?.id || batch?.chamber || batch?.chamberId;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40"
      onClick={() => onClose?.()}
      role="dialog"
      aria-modal="true"
      aria-labelledby="quality-check-modal-title"
    >
      <div
        className="max-w-lg w-full bg-white border border-[#E5E7E7] rounded-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#E5E7E7] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2
              id="quality-check-modal-title"
              className="text-base font-semibold text-[#11140F] truncate"
            >
              {cropName} Quality Check
            </h2>
            <p className="font-mono-nums text-xs text-[#5A5E64] mt-0.5">
              {batch.id}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span
              className={`inline-flex items-center rounded-md px-2.5 py-1 text-xs font-medium border ${TONE_BADGE_MAP[tone]}`}
            >
              {status.label}
            </span>
            <button
              type="button"
              onClick={() => onClose?.()}
              aria-label="Close quality check"
              className="w-8 h-8 rounded-lg border border-[#E5E7E7] bg-white hover:bg-[#F7F8F5] text-[#5A5E64] hover:text-[#11140F] inline-flex items-center justify-center transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" strokeWidth={1.75} />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          {/* 1. 4-Button Time Preview Bar */}
          <div>
            <span className="text-xs font-medium text-[#5A5E64] mb-2 block">
              Check quality as days pass:
            </span>
            <div className="grid grid-cols-4 gap-2">
              {PREVIEW_OFFSETS.map((opt) => {
                const active = previewOffsetDays === opt.days;
                return (
                  <button
                    key={opt.days}
                    type="button"
                    onClick={() => setPreviewOffsetDays(opt.days)}
                    className={`h-9 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#0B5D2A] text-white'
                        : 'bg-[#F7F8F5] border border-[#E5E7E7] text-[#11140F] hover:border-[#0B5D2A]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. 3-Number Freshness Summary */}
          <div className="bg-[#F7F8F5] border border-[#E5E7E7] rounded-lg grid grid-cols-3 divide-x divide-[#E5E7E7]">
            <div className="p-3.5">
              <span className="text-xs text-[#5A5E64] block">Initial Scan</span>
              <p className="font-mono-nums text-lg font-semibold text-[#11140F] mt-0.5">
                {initialFreshness}%
              </p>
              <p className="text-xs text-[#5A5E64] mt-0.5">Baseline capture</p>
            </div>

            <div className="p-3.5">
              <span className="text-xs text-[#5A5E64] font-mono-nums block">
                Day {totalDays} Quality
              </span>
              <p className={`font-mono-nums text-lg font-semibold mt-0.5 ${TONE_TEXT_MAP[tone]}`}>
                {currentFreshness}%
              </p>
              <p className="text-xs font-mono-nums text-[#5A5E64] mt-0.5">
                -{freshnessDrop}%
              </p>
            </div>

            <div className="p-3.5">
              <span className="text-xs text-[#5A5E64] block">Projected Grade</span>
              <p className="text-lg font-semibold text-[#11140F] mt-0.5">
                {projectedGrade}
              </p>
              <p className="text-xs font-mono-nums text-[#5A5E64] mt-0.5">
                {safeDaysRemaining === 1
                  ? '1 safe day left'
                  : `${safeDaysRemaining} safe days left`}
              </p>
            </div>
          </div>

          {/* 3. Simple Visual Freshness Bar */}
          <div className="space-y-2">
            <div className="h-2.5 w-full bg-[#E5E7E7] rounded-sm overflow-hidden">
              <div
                className={`h-full rounded-sm transition-all duration-300 ${TONE_BAR_MAP[tone]}`}
                style={{ width: `${currentFreshness}%` }}
              />
            </div>
            <p className="text-xs text-[#5A5E64] font-mono-nums leading-relaxed">
              With Cold Storage:{' '}
              <span className="font-semibold text-[#11140F]">{currentFreshness}%</span> vs. Without
              Cooling (Ambient):{' '}
              <span className="font-semibold text-[#11140F]">{ambientFreshness}%</span> (
              <span className="font-semibold text-[#0B5D2A]">
                +{savedByColdChain}% freshness preserved
              </span>
              ).
            </p>
          </div>

          {/* 4. Plain-English Recommendation Box */}
          <div className={`rounded-lg border p-3.5 flex items-start gap-2.5 ${TONE_ALERT_MAP[tone]}`}>
            {tone === 'emerald' ? (
              <ShieldCheck className="w-4 h-4 text-[#0B5D2A] shrink-0 mt-0.5" strokeWidth={1.75} />
            ) : tone === 'amber' ? (
              <Clock className="w-4 h-4 text-[#B45309] shrink-0 mt-0.5" strokeWidth={1.75} />
            ) : (
              <AlertTriangle className="w-4 h-4 text-[#B91C1C] shrink-0 mt-0.5" strokeWidth={1.75} />
            )}
            <div className="space-y-1 text-xs leading-relaxed">
              <p className="font-medium">{status.advice}</p>
              {bayLabel && (
                <p className="font-mono-nums opacity-85">
                  {bayLabel}
                  {formattedTemp ? ` · ${formattedTemp}` : ''}
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-[#F7F8F5] border-t border-[#E5E7E7] flex justify-end">
          <button
            type="button"
            onClick={() => onClose?.()}
            className="btn-secondary !h-9 px-4 text-xs"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

