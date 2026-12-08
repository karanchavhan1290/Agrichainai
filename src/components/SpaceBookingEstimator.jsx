import React, { useState } from 'react';
import { useAgriStore } from '../context/AgriStoreContext.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import {
  ArrowRight,
  ArrowLeft,
  ShieldCheck,
  Loader2,
  Minus,
  Plus,
  AlertTriangle,
  Warehouse,
  Lock,
} from 'lucide-react';
import { handleImageFallback } from '../lib/cropImages.js';
import { getCropConfig } from '../config/crops.js';

const WEIGHT_PRESETS = [10, 25, 50, 100];
const DURATION_PRESETS = [1, 2, 3, 6];

export default function SpaceBookingEstimator({ scanData, onBookingSubmitted, onBackToScan }) {
  const { requestStorage } = useAgriStore();
  const { user } = useAuth();

  const cropConfig = getCropConfig(scanData?.cropType || scanData?.crop || scanData?.cropName || 'Pomegranate');
  const cropName = cropConfig.name;
  const variety = scanData?.variety || cropConfig.variety;
  const grade = scanData?.grade || scanData?.aiGrade || 'Grade A';
  const freshnessScore = scanData?.freshnessScore || 92;
  const blemishPct = scanData?.blemishPct || 2.0;
  const optimalTemp = scanData?.optimalTemp || cropConfig.optimalTemp;
  const humidity = scanData?.humidity || cropConfig.humidity;
  const shelfLifeDays = scanData?.shelfLifeCold || scanData?.shelfLifeDays || cropConfig.coldShelfDays;
  const photoUrl = scanData?.photoDataUrl || scanData?.photoUrl || cropConfig.image;

  const [weightQuintals, setWeightQuintals] = useState(15);
  const [durationMonths, setDurationMonths] = useState(1);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState(null);

  const parsedWeight = weightQuintals === '' ? NaN : Number(weightQuintals);
  const parsedMonths = durationMonths === '' ? NaN : Number(durationMonths);
  const isWeightValid = Number.isFinite(parsedWeight) && parsedWeight >= 1 && parsedWeight <= 200;
  const isMonthsValid = Number.isFinite(parsedMonths) && parsedMonths >= 1 && parsedMonths <= 12;

  const clampedWeight = isWeightValid ? Math.round(parsedWeight) : 0;
  const clampedMonths = isMonthsValid ? Math.round(parsedMonths) : 0;

  const metricTons = (clampedWeight / 10).toFixed(2);
  const totalKg = clampedWeight * 100;
  const volumeM3 = (totalKg * 0.0022).toFixed(1);
  const monthlyRent = Math.round(clampedWeight * 125);
  const totalRent = Math.round(monthlyRent * clampedMonths);

  const recommendedMaxMonths = Math.max(1, Math.ceil(shelfLifeDays / 30));
  const exceedsShelfLife = clampedMonths > recommendedMaxMonths;

  const handleWeightInputChange = (e) => {
    setError(null);
    setWeightQuintals(e.target.value);
  };

  const isScanVerified = Boolean(
    scanData?.accepted &&
      scanData?.isCrop &&
      scanData?.isSupportedCrop !== false &&
      scanData?.isValidCrop !== false &&
      scanData?.photoDataUrl
  );

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;
    if (!isScanVerified) {
      setError('Upload and verify a Pomegranate, Grapes, or Onion photo in Step 1 first.');
      return;
    }
    if (!isWeightValid) {
      setError('Enter a valid harvest weight between 1 and 200 Quintals.');
      return;
    }
    if (!isMonthsValid) {
      setError('Storage duration must be between 1 and 12 Months.');
      return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
      const payload = {
        cropType: cropName,
        cropName,
        variety,
        aiGrade: grade,
        freshnessScore,
        blemishPct,
        optimalTemp,
        humidity,
        shelfLifeDays,
        detectedCrop: scanData.detectedCrop || cropName,
        accepted: true,
        isSupportedCrop: true,
        photoDataUrl: scanData.photoDataUrl,
        quantityQuintals: clampedWeight,
        durationMonths: clampedMonths,
        estimatedRent: monthlyRent,
      };

      const created = await requestStorage(payload);
      if (onBookingSubmitted) onBookingSubmitted(created);
    } catch (err) {
      setError(err.message || 'Failed to submit cold storage booking');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <form noValidate onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* ═══ LEFT COLUMN (lg:col-span-7) ═══ */}
      <div className="lg:col-span-7 glass-card rounded-xl p-6 space-y-5">
        <div>
          <h2 className="text-base font-semibold text-[#11140F]">Reserve cold storage</h2>
          <p className="text-sm text-[#5A5E64] mt-0.5">
            Select harvest weight in Quintals and storage duration in Months to calculate
            subsidized cold-bay fees.
          </p>
        </div>

        {/* Verified Lot Summary Bar */}
        <div className="bg-[#F7F8F5] border border-[#E5E7E7] rounded-lg p-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src={photoUrl}
              alt={cropName}
              onError={(e) => handleImageFallback(e)}
              className="w-12 h-12 rounded-lg object-cover border border-[#E5E7E7] shrink-0"
            />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold text-[#11140F]">{cropName}</span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white border border-[#E5E7E7] text-xs font-medium text-[#5A5E64]">
                  <Lock className="w-3 h-3 text-[#0B5D2A]" strokeWidth={1.75} />
                  <span>AI-Verified Crop</span>
                </span>
                <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-900 border border-emerald-200 text-xs font-medium">
                  {grade}
                </span>
                <span className="text-xs font-mono-nums font-medium text-[#0B5D2A]">
                  {freshnessScore}% Fresh
                </span>
              </div>
              <p className="text-xs text-[#5A5E64] font-mono-nums mt-0.5">
                {optimalTemp} · {humidity} RH
              </p>
            </div>
          </div>

          {onBackToScan && (
            <button type="button" onClick={onBackToScan} className="btn-ghost text-xs shrink-0">
              <ArrowLeft className="w-3.5 h-3.5" strokeWidth={1.75} />
              <span>Change photo</span>
            </button>
          )}
        </div>

        {error && (
          <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-800 text-xs font-medium">
            {error}
          </div>
        )}

        {/* Harvest Weight Control */}
        <div className="space-y-3.5 pb-5 border-b border-[#E5E7E7]">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <label className="text-sm font-medium text-[#11140F]">
              Harvest weight (Quintals)
            </label>
            <div className="font-mono-nums text-right">
              <span className="text-lg font-bold text-[#11140F]">{clampedWeight} Qtl</span>
              <span className="text-xs text-[#0B5D2A] font-medium ml-2">· {metricTons} Tons</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {WEIGHT_PRESETS.map((preset) => {
              const isActive = clampedWeight === preset;
              return (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setWeightQuintals(preset)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-mono-nums font-medium transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-[#0B5D2A] text-white'
                      : 'bg-[#F7F8F5] border border-[#E5E7E7] text-[#11140F] hover:border-[#0B5D2A]'
                  }`}
                >
                  {preset} Qtl
                </button>
              );
            })}
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-4">
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setWeightQuintals(Math.max(1, clampedWeight - 1))}
                disabled={clampedWeight <= 1}
                aria-label="Decrease weight"
                className="w-9 h-9 rounded-lg bg-white hover:bg-[#F7F8F5] disabled:opacity-35 border border-[#D5D9D6] flex items-center justify-center text-[#11140F] transition-colors cursor-pointer"
              >
                <Minus className="w-3.5 h-3.5" strokeWidth={1.75} />
              </button>
              <input
                type="number"
                min={1}
                max={200}
                value={weightQuintals}
                onChange={handleWeightInputChange}
                aria-label="Harvest weight in quintals"
                className="w-20 h-9 px-2 text-center font-mono-nums text-sm font-semibold"
              />
              <button
                type="button"
                onClick={() => setWeightQuintals(Math.min(200, clampedWeight + 1))}
                disabled={clampedWeight >= 200}
                aria-label="Increase weight"
                className="w-9 h-9 rounded-lg bg-white hover:bg-[#F7F8F5] disabled:opacity-35 border border-[#D5D9D6] flex items-center justify-center text-[#11140F] transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" strokeWidth={1.75} />
              </button>
            </div>

            <div className="flex-1 space-y-1">
              <input
                type="range"
                min={1}
                max={200}
                step={1}
                value={clampedWeight}
                onChange={(e) => setWeightQuintals(Number(e.target.value))}
                className="w-full accent-[#0B5D2A] cursor-pointer"
              />
              <div className="flex justify-between text-xs font-mono-nums text-[#5A5E64]">
                <span>1 Qtl</span>
                <span>{totalKg.toLocaleString()} kg</span>
                <span>200 Qtl</span>
              </div>
            </div>
          </div>
        </div>

        {/* Storage Duration Control */}
        <div className="space-y-3.5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <label className="text-sm font-medium text-[#11140F]">
              Storage duration (Months)
            </label>
            <span className="text-lg font-bold font-mono-nums text-[#11140F]">
              {clampedMonths} {clampedMonths === 1 ? 'Month' : 'Months'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {DURATION_PRESETS.map((mo) => {
              const isActive = clampedMonths === mo;
              return (
                <button
                  key={mo}
                  type="button"
                  onClick={() => setDurationMonths(mo)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-mono-nums font-medium transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-[#0B5D2A] text-white'
                      : 'bg-[#F7F8F5] border border-[#E5E7E7] text-[#11140F] hover:border-[#0B5D2A]'
                  }`}
                >
                  {mo} {mo === 1 ? 'Month' : 'Months'}
                </button>
              );
            })}
          </div>

          <div className="space-y-1">
            <input
              type="range"
              min={1}
              max={12}
              step={1}
              value={clampedMonths}
              onChange={(e) => setDurationMonths(Number(e.target.value))}
              className="w-full accent-[#0B5D2A] cursor-pointer"
            />
            <div className="flex justify-between text-xs font-mono-nums text-[#5A5E64]">
              <span>1 Month</span>
              <span>6 Months</span>
              <span>12 Months</span>
            </div>
          </div>

          {exceedsShelfLife && (
            <div className="flex items-start gap-2.5 bg-amber-50 border border-amber-200 text-amber-900 rounded-lg p-3 text-xs">
              <AlertTriangle
                className="w-4 h-4 text-amber-700 shrink-0 mt-0.5"
                strokeWidth={1.75}
              />
              <p className="leading-relaxed">
                Recommended maximum cold storage for {cropName} is ~{shelfLifeDays}{' '}
                {shelfLifeDays === 1 ? 'day' : 'days'} to preserve {grade} quality.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* ═══ RIGHT COLUMN (lg:col-span-5 — Sticky Frosted APMC Summary Slip) ═══ */}
      <aside className="lg:col-span-5 glass-card rounded-xl overflow-hidden lg:sticky lg:top-20">
        <div className="bg-[#11140F] text-white px-5 py-3.5 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Warehouse className="w-4 h-4 text-[#A8BFB4]" strokeWidth={1.75} />
            <span className="text-sm font-semibold">APMC Booking Summary</span>
          </div>
          <span className="text-xs font-mono-nums text-[#A8BFB4]">
            WH-HUB-01 · {user?.terminal ? user.terminal.split(' ')[0] : 'Hubballi'}
          </span>
        </div>

        <div className="p-5 space-y-3 text-sm">
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#E5E7E7]">
            <span className="text-[#5A5E64]">Crop &amp; Grade</span>
            <span className="font-medium text-[#11140F] font-mono-nums">
              {cropName} · {grade}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#E5E7E7]">
            <span className="text-[#5A5E64]">Weight</span>
            <span className="font-mono-nums font-medium text-[#11140F]">
              {clampedWeight} Qtl ({metricTons} Tons)
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#E5E7E7]">
            <span className="text-[#5A5E64]">Chamber Space</span>
            <span className="font-mono-nums font-medium text-[#11140F]">{volumeM3} m³</span>
          </div>
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#E5E7E7]">
            <span className="text-[#5A5E64]">Target Zone</span>
            <span className="font-mono-nums font-medium text-[#11140F]">
              {optimalTemp} · {humidity} RH
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#E5E7E7]">
            <span className="text-[#5A5E64]">Standard Rate</span>
            <span className="font-mono-nums text-[#5A5E64]">₹250 / qtl / mo</span>
          </div>
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#E5E7E7]">
            <span className="text-[#5A5E64]">50% Karnataka State Subsidy</span>
            <span className="font-mono-nums text-[#0B5D2A] font-medium">-₹125 / qtl / mo</span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[#5A5E64]">Monthly Subsidized Rent</span>
            <span className="font-mono-nums font-medium text-[#11140F]">
              ₹{monthlyRent.toLocaleString('en-IN')} / mo
            </span>
          </div>

          <div className="border-t border-[#E5E7E7] my-3" />

          <div className="flex items-end justify-between gap-3 pt-1">
            <div>
              <p className="text-sm font-medium text-[#11140F]">Total Estimated Rent</p>
              <p className="text-xs text-[#5A5E64]">Payable on APMC auction settlement</p>
            </div>
            <p className="kpi-value">
              ₹{totalRent.toLocaleString('en-IN')}
            </p>
          </div>

          <div className="pt-2 space-y-2">
            <button type="submit" disabled={isSubmitting || !isScanVerified} className="btn-primary w-full">
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Confirming booking...</span>
                </>
              ) : (
                <>
                  <span>Confirm Cold Storage Booking</span>
                  <ArrowRight className="w-4 h-4" strokeWidth={1.75} />
                </>
              )}
            </button>
            <p className="text-xs text-center text-[#5A5E64] flex items-center justify-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-[#0B5D2A]" strokeWidth={1.75} />
              <span>Submitted to Hubballi APMC Manager for bay assignment</span>
            </p>
          </div>
        </div>
      </aside>
    </form>
  );
}
