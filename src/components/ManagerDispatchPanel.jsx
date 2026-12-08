import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Truck,
  ChevronRight,
  ArrowRight,
  CheckCircle2,
  Loader2,
  Package,
  Copy,
  Check,
  Search,
  Clock,
  Thermometer,
  Droplets,
  ShieldCheck,
  Route,
  X,
} from 'lucide-react';
import { api } from '../lib/api.js';
import { getCropImage, handleImageFallback } from '../lib/cropImages.js';
import { getCropConfig, CROP_APMC_PRICE_SERIES } from '../config/crops.js';
import {
  getCorridorInfo,
  getReeferSetpoint,
  getReeferTelemetry,
} from '../lib/transitTelemetry.js';
import { getBatchQualityStatus } from '../lib/qualityDecay.js';

const MANDI_OPTIONS = [
  'Dharwad APMC',
  'Gadag APMC',
  'Belagavi APMC',
  'Davangere APMC',
  'Bengaluru Yeshwanthpur APMC',
  'Mysuru APMC',
  'Hubballi APMC Yard',
];

const CROP_FILTERS = ['All', 'Pomegranate', 'Onion', 'Grapes'];

function formatName(name) {
  if (!name) return '';
  return String(name)
    .trim()
    .split(/\s+/)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function getMandiReferenceRates(cropName, destinationMandi) {
  const cfg = getCropConfig(cropName);
  const series = CROP_APMC_PRICE_SERIES[cfg.name] || CROP_APMC_PRICE_SERIES.Pomegranate;
  const todayRow = series[series.length - 1] || {};
  const d = String(destinationMandi || '').toLowerCase();
  let mandiKey = 'Hubballi';
  if (d.includes('bengaluru')) mandiKey = 'Bengaluru Yeshwanthpur';
  else if (d.includes('dharwad')) mandiKey = 'Dharwad';
  else if (d.includes('belagavi')) mandiKey = 'Belagavi';
  else if (d.includes('mysuru')) mandiKey = 'Bengaluru Yeshwanthpur';
  const modalRate = Number(todayRow[mandiKey] || todayRow.Hubballi || cfg.baseRatePerQuintal || 2200);
  const [minRate, maxRate] = cfg.rateRange || [modalRate - 350, modalRate + 350];
  return { cropName: cfg.name, minRate, modalRate, maxRate };
}

function formatDateTime(iso) {
  if (!iso) return 'Just now';
  try {
    return new Date(iso).toLocaleString('en-IN', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export default function ManagerDispatchPanel({
  subView: controlledSubView,
  onChangeSubView,
  storedBatches = [],
  dispatchedBatches = [],
  selectedBatch,
  onSelectBatch,
  onDispatch,
  onConfirmDelivery,
  onRefresh,
}) {
  const [internalSubView, setInternalSubView] = useState('ready');
  const activeSubView = controlledSubView || internalSubView;
  const setSubView = (nextView) => {
    if (onChangeSubView) onChangeSubView(nextView);
    else setInternalSubView(nextView);
  };

  const [cropFilter, setCropFilter] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');

  const [buyerName, setBuyerName] = useState('Bengaluru Fresh Retailers Ltd');
  const [destinationMandi, setDestinationMandi] = useState('Bengaluru Yeshwanthpur APMC');
  const [vehicleNumber, setVehicleNumber] = useState('KA-25-AB-4821');
  const [dispatchPrice, setDispatchPrice] = useState(2450);
  const [isDispatching, setIsDispatching] = useState(false);
  const [lastDispatched, setLastDispatched] = useState(null);
  const [formError, setFormError] = useState(null);

  const [copiedKey, setCopiedKey] = useState(null);
  const [deliveringId, setDeliveringId] = useState(null);
  const [selectedLogId, setSelectedLogId] = useState(null);
  const [transitNowMs, setTransitNowMs] = useState(() => Date.now());
  const [arrivalBanner, setArrivalBanner] = useState(null);
  const [arrivalToast, setArrivalToast] = useState(null);

  const autoDeliveredRef = useRef(new Set());
  const toastTimerRef = useRef(null);
  const copyTimerRef = useRef(null);
  const isMountedRef = useRef(true);
  const onConfirmDeliveryRef = useRef(onConfirmDelivery);
  const onRefreshRef = useRef(onRefresh);
  onConfirmDeliveryRef.current = onConfirmDelivery;
  onRefreshRef.current = onRefresh;

  useEffect(() => {
    if (activeSubView !== 'ready' || lastDispatched) return;
    if (selectedBatch && storedBatches.some((b) => b.id === selectedBatch.id)) return;
    if (storedBatches.length > 0 && onSelectBatch) {
      onSelectBatch(storedBatches[0]);
    }
  }, [activeSubView, lastDispatched, storedBatches, selectedBatch, onSelectBatch]);

  const refRates = useMemo(
    () => getMandiReferenceRates(selectedBatch?.cropName, destinationMandi),
    [selectedBatch?.cropName, destinationMandi]
  );

  useEffect(() => {
    if (!selectedBatch) return;
    setDispatchPrice(refRates.modalRate);
    setFormError(null);
  }, [selectedBatch?.id, refRates.modalRate]);

  const sortedDispatched = useMemo(() => {
    return [...dispatchedBatches].sort((a, b) => {
      const ta = new Date(a.dispatchDetails?.dispatchedAt || a.dispatchedAt || 0).getTime();
      const tb = new Date(b.dispatchDetails?.dispatchedAt || b.dispatchedAt || 0).getTime();
      return tb - ta;
    });
  }, [dispatchedBatches]);

  const filteredReadyList = useMemo(() => {
    if (cropFilter === 'All') return storedBatches;
    return storedBatches.filter(
      (b) => (b.cropName || '').toLowerCase() === cropFilter.toLowerCase()
    );
  }, [storedBatches, cropFilter]);

  const filteredDispatchedList = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sortedDispatched.filter((b) => {
      if (cropFilter !== 'All' && (b.cropName || '').toLowerCase() !== cropFilter.toLowerCase()) {
        return false;
      }
      if (!q) return true;
      const gatePass = (b.dispatchDetails?.dispatchId || b.id || '').toLowerCase();
      const vehicle = (b.dispatchDetails?.vehicleNumber || b.vehicleNumber || '').toLowerCase();
      const buyer = (b.dispatchDetails?.buyerName || b.buyerName || '').toLowerCase();
      const mandi = (b.dispatchDetails?.destinationMandi || b.destinationMandi || '').toLowerCase();
      const batchId = (b.id || '').toLowerCase();
      return (
        batchId.includes(q) ||
        gatePass.includes(q) ||
        vehicle.includes(q) ||
        buyer.includes(q) ||
        mandi.includes(q)
      );
    });
  }, [sortedDispatched, cropFilter, searchQuery]);

  const logSummary = useMemo(() => {
    let totalTons = 0;
    let totalValue = 0;
    dispatchedBatches.forEach((b) => {
      const qtl = Number(b.quantityQuintals || 0);
      totalTons += qtl / 10;
      const rate = Number(
        b.dispatchDetails?.finalPricePerQuintal || b.finalPricePerQuintal || 0
      );
      const gross = Number(
        b.dispatchDetails?.grossSettlementValue || Math.round(qtl * rate)
      );
      totalValue += gross;
    });
    return {
      count: dispatchedBatches.length,
      tons: totalTons.toFixed(1),
      value: totalValue,
    };
  }, [dispatchedBatches]);

  const numericPrice = Number(dispatchPrice);
  const isPriceValid = !Number.isNaN(numericPrice) && numericPrice > 0;
  const isBuyerValid = buyerName.trim().length > 0;
  const isVehicleValid = vehicleNumber.trim().length >= 4;
  const canSubmit = Boolean(
    selectedBatch && isPriceValid && isBuyerValid && isVehicleValid && !isDispatching
  );

  const dispatchCorridor = useMemo(() => getCorridorInfo(destinationMandi), [destinationMandi]);
  const dispatchReeferSetpoint = useMemo(
    () => getReeferSetpoint(selectedBatch?.cropName),
    [selectedBatch?.cropName]
  );

  useEffect(() => {
    if (activeSubView !== 'transit') return;
    if (filteredDispatchedList.length === 0) {
      setSelectedLogId(null);
      return;
    }
    if (selectedLogId && filteredDispatchedList.some((b) => b.id === selectedLogId)) return;
    const activeTransit = filteredDispatchedList.find(
      (b) => b.dispatchDetails?.deliveryStatus !== 'DELIVERED'
    );
    setSelectedLogId((activeTransit || filteredDispatchedList[0]).id);
  }, [activeSubView, filteredDispatchedList, selectedLogId]);

  const selectedLogBatch = useMemo(() => {
    if (filteredDispatchedList.length === 0) return null;
    return (
      filteredDispatchedList.find((b) => b.id === selectedLogId) || filteredDispatchedList[0]
    );
  }, [filteredDispatchedList, selectedLogId]);

  const selectedLogTelemetry = useMemo(
    () => (selectedLogBatch ? getReeferTelemetry(selectedLogBatch, transitNowMs) : null),
    [selectedLogBatch, transitNowMs]
  );
  const lotTons = selectedBatch
    ? (Number(selectedBatch.quantityQuintals || 0) / 10).toFixed(2)
    : '0.00';
  const grossSettlement =
    selectedBatch && isPriceValid
      ? Math.round(Number(selectedBatch.quantityQuintals || 0) * numericPrice)
      : 0;

  const handleCopy = (value, key) => {
    navigator.clipboard?.writeText(value);
    setCopiedKey(key);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => {
      setCopiedKey((prev) => (prev === key ? null : prev));
      copyTimerRef.current = null;
    }, 2000);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!selectedBatch || isDispatching || !onDispatch) return;
    if (!isBuyerValid) {
      setFormError('Enter a valid buyer or wholesale trader name.');
      return;
    }
    if (!isVehicleValid) {
      setFormError('Enter a valid reefer vehicle registration number (at least 4 characters).');
      return;
    }
    if (!isPriceValid) {
      setFormError('Enter a settlement price greater than ₹0.');
      return;
    }
    setFormError(null);
    setIsDispatching(true);
    try {
      const cleanVehicle = vehicleNumber.trim().toUpperCase();
      const res = await onDispatch(selectedBatch.id, {
        buyerName: buyerName.trim(),
        destinationMandi,
        vehicleNumber: cleanVehicle,
        finalPricePerQuintal: numericPrice,
      });
      const updated = res?.batch || res;
      const d = updated?.dispatchDetails || {};
      setLastDispatched({
        batchId: updated?.id || selectedBatch.id,
        cropName: updated?.cropName || selectedBatch.cropName,
        farmerName: updated?.farmerName || selectedBatch.farmerName,
        dispatchId: d.dispatchId || selectedBatch.id,
        vehicleNumber: d.vehicleNumber || cleanVehicle,
        releasedTons: d.releasedTons ?? lotTons,
        releasedFromChamber:
          d.releasedFromChamber || selectedBatch.chamber || selectedBatch.chamberId || 'Cold Bay',
        buyerName: d.buyerName || buyerName.trim(),
        destinationMandi: d.destinationMandi || destinationMandi,
        finalPricePerQuintal: d.finalPricePerQuintal ?? numericPrice,
        grossSettlementValue: d.grossSettlementValue ?? grossSettlement,
      });
      if (onSelectBatch) onSelectBatch(null);
    } catch (err) {
      setFormError(err?.message || 'Failed to authorize dispatch.');
    } finally {
      setIsDispatching(false);
    }
  };

  const confirmDeliveryApi = async (batchId) => {
    if (onConfirmDeliveryRef.current) return onConfirmDeliveryRef.current(batchId);
    return api.confirmBatchDelivery(batchId);
  };

  const triggerArrivalFeedback = ({ batch, vehicleNumber: veh, mandi, deliveredAt }) => {
    const cropType = batch?.cropName || 'Produce';
    const qty = batch?.quantityQuintals ?? '';
    setArrivalBanner({
      batchId: batch.id,
      vehicleNumber: veh,
      mandi,
      deliveredAt: deliveredAt || new Date().toISOString(),
      breaches: 0,
    });
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setArrivalToast({
      batchId: batch.id,
      vehicleNumber: veh,
      mandi,
      cropType,
      qty,
    });
    toastTimerRef.current = setTimeout(() => {
      setArrivalToast(null);
      toastTimerRef.current = null;
    }, 6000);
  };

  // Cleanup toast and copy timers on unmount
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
    };
  }, []);

  // Gentle 3000ms clock tick for real-time GPS highway progression
  useEffect(() => {
    if (activeSubView !== 'transit') return undefined;
    setTransitNowMs(Date.now());
    const timer = setInterval(() => {
      setTransitNowMs(Date.now());
    }, 3000);
    return () => clearInterval(timer);
  }, [activeSubView]);

  // Natural real-time auto-arrival guard (at most once per batch when progressPct >= 100)
  useEffect(() => {
    if (!Array.isArray(dispatchedBatches) || dispatchedBatches.length === 0) return;

    dispatchedBatches.forEach((b) => {
      if (b.dispatchDetails?.deliveryStatus === 'DELIVERED') {
        autoDeliveredRef.current.add(b.id);
        return;
      }
      if (autoDeliveredRef.current.has(b.id)) return;

      const tel = getReeferTelemetry(b, transitNowMs);
      if (tel.progressPct >= 100) {
        autoDeliveredRef.current.add(b.id);
        (async () => {
          try {
            const res = await confirmDeliveryApi(b.id);
            const updated = res?.batch || res;
            const d = updated?.dispatchDetails || b.dispatchDetails || {};
            await onRefreshRef.current?.();
            if (!isMountedRef.current) return;
            triggerArrivalFeedback({
              batch: updated || b,
              vehicleNumber: d.vehicleNumber || b.vehicleNumber || 'KA-25-AB-4821',
              mandi: d.destinationMandi || tel.corridor.mandi || 'APMC Mandi',
              deliveredAt: d.deliveredAt || new Date().toISOString(),
            });
          } catch {
            autoDeliveredRef.current.delete(b.id);
          }
        })();
      }
    });
  }, [dispatchedBatches, transitNowMs]);

  const handleMarkDelivered = async (batchId) => {
    if (deliveringId) return;
    autoDeliveredRef.current.add(batchId);
    setDeliveringId(batchId);
    try {
      const target = dispatchedBatches.find((b) => b.id === batchId);
      const res = await confirmDeliveryApi(batchId);
      const updated = res?.batch || res;
      const d = updated?.dispatchDetails || target?.dispatchDetails || {};
      const tel = getReeferTelemetry(updated || target, Date.now());
      await onRefreshRef.current?.();
      if (!isMountedRef.current) return;
      triggerArrivalFeedback({
        batch: updated || target,
        vehicleNumber: d.vehicleNumber || target?.vehicleNumber || 'KA-25-AB-4821',
        mandi: d.destinationMandi || tel.corridor.mandi || 'APMC Mandi',
        deliveredAt: d.deliveredAt || new Date().toISOString(),
      });
    } catch {
      autoDeliveredRef.current.delete(batchId);
    } finally {
      if (isMountedRef.current) setDeliveringId(null);
    }
  };

  const handleDispatchNext = () => {
    setLastDispatched(null);
    if (storedBatches.length > 0 && onSelectBatch) {
      onSelectBatch(storedBatches[0]);
    }
  };

  const subTabHeader = (
    <div className="glass-card rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
      <div
        className="inline-flex flex-wrap items-center gap-1.5 bg-[#F4F4EF] border border-[#E5E7E7] p-1 !rounded-[8px]"
        role="tablist"
        aria-label="Dispatch and transit views"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeSubView === 'ready'}
          onClick={() => setSubView('ready')}
          className={`px-3.5 h-8 !rounded-[8px] text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
            activeSubView === 'ready'
              ? 'bg-[#0B5D2A] text-white'
              : 'text-[#5A5E64] hover:text-[#11140F]'
          }`}
        >
          Ready to Dispatch ({storedBatches.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeSubView === 'transit'}
          onClick={() => setSubView('transit')}
          className={`px-3.5 h-8 !rounded-[8px] text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
            activeSubView === 'transit'
              ? 'bg-[#0B5D2A] text-white'
              : 'text-[#5A5E64] hover:text-[#11140F]'
          }`}
        >
          Live Transit &amp; Delivered ({dispatchedBatches.length})
        </button>
      </div>

      <span className="text-xs text-[#5A5E64] font-mono-nums">
        {logSummary.count} dispatches · {logSummary.tons} T shipped
      </span>
    </div>
  );

  const arrivalToastEl = arrivalToast ? (
    <div
      role="status"
      aria-live="polite"
      className="fixed top-5 right-5 z-50 bg-[#11140F] text-white border border-[#2A312B] !rounded-[8px] px-4 py-3 flex items-start gap-3 max-w-sm"
    >
      <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" strokeWidth={1.75} />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-white">Destination Reached</p>
        <p className="text-xs text-[#C7CEC9] mt-0.5 leading-relaxed">
          Truck <span className="font-mono-nums text-white">{arrivalToast.vehicleNumber}</span>{' '}
          arrived at {arrivalToast.mandi} ({arrivalToast.cropType} · {arrivalToast.qty} Qtl).
          Dispatched log updated automatically.
        </p>
      </div>
      <button
        type="button"
        onClick={() => setArrivalToast(null)}
        aria-label="Dismiss arrival notification"
        className="text-[#8E9490] hover:text-white !rounded-[6px] p-0.5 cursor-pointer transition-colors shrink-0"
      >
        <X className="w-4 h-4" strokeWidth={1.75} />
      </button>
    </div>
  ) : null;

  // ══════════════════════════════════════════════════
  // LIVE TRANSIT & DELIVERED VIEW
  // ══════════════════════════════════════════════════
  if (activeSubView === 'transit') {
    const selDetails = selectedLogBatch?.dispatchDetails || {};
    const selGatePass = selDetails.dispatchId || selectedLogBatch?.id;
    const selVehicle =
      selDetails.vehicleNumber || selectedLogBatch?.vehicleNumber || 'KA-25-AB-4821';
    const selBuyer =
      selDetails.buyerName || selectedLogBatch?.buyerName || 'APMC Wholesale Buyer';
    const selMandi =
      selDetails.destinationMandi || selectedLogTelemetry?.corridor?.mandi || 'APMC Mandi';

    const displayProgressPct = selectedLogTelemetry?.progressPct ?? 0;
    const displayIsDelivered = Boolean(selectedLogTelemetry?.isDelivered);
    const displayRemainingKm = displayIsDelivered
      ? 0
      : Number(selectedLogTelemetry?.remainingKm ?? 0).toFixed(1);

    const bannerForSelected =
      selectedLogBatch &&
      (arrivalBanner?.batchId === selectedLogBatch.id
        ? arrivalBanner
        : selectedLogTelemetry?.isDelivered
        ? {
            batchId: selectedLogBatch.id,
            vehicleNumber: selVehicle,
            mandi: selMandi,
            deliveredAt: selDetails.deliveredAt || selDetails.dispatchedAt || selectedLogBatch.dispatchedAt,
            breaches: 0,
          }
        : null);

    return (
      <div className="space-y-4">
        {arrivalToastEl}
        {subTabHeader}
        {/* Active Live Reefer Transit Monitor */}
        {selectedLogBatch && selectedLogTelemetry && (
          <div className="glass-card rounded-xl p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  {!displayIsDelivered && (
                    <span className="relative flex h-2.5 w-2.5 shrink-0">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-500 opacity-75" />
                      <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-[#0B5D2A]" />
                    </span>
                  )}
                  <h2 className="text-base font-semibold text-[#11140F]">
                    Live Reefer Transit Monitor
                  </h2>
                  {displayIsDelivered ? (
                    <span className="inline-flex items-center gap-1 !rounded-[6px] px-2.5 py-0.5 text-xs font-medium bg-emerald-50 text-emerald-900 border border-emerald-200">
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#0B5D2A]" strokeWidth={1.75} />
                      <span>Delivered</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 !rounded-[6px] px-2.5 py-0.5 text-xs font-medium bg-amber-50 text-amber-900 border border-amber-200">
                      <Clock className="w-3.5 h-3.5" strokeWidth={1.75} />
                      <span>In Transit</span>
                    </span>
                  )}
                </div>
                <p className="text-xs text-[#5A5E64] mt-1 font-mono-nums">
                  {selGatePass} · {selVehicle} · {selectedLogBatch.cropName} (
                  {selectedLogBatch.quantityQuintals} Qtl) · Dispatch Quality{' '}
                  {getBatchQualityStatus(selectedLogBatch).currentFreshness}%
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {!displayIsDelivered && selectedLogBatch && (
                  <button
                    type="button"
                    disabled={deliveringId === selectedLogBatch.id}
                    onClick={() => handleMarkDelivered(selectedLogBatch.id)}
                    className="btn-primary !h-9 px-3.5 text-xs !rounded-[8px] shrink-0"
                  >
                    {deliveringId === selectedLogBatch.id ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Confirming...</span>
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                        <span>Confirm Arrival</span>
                      </>
                    )}
                  </button>
                )}
                <Link
                  to={`/trace/${encodeURIComponent(selectedLogBatch.id)}`}
                  className="btn-secondary !h-9 px-3.5 text-xs !rounded-[8px] shrink-0"
                >
                  <span>Open Trace</span>
                  <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.75} />
                </Link>
              </div>
            </div>

            {bannerForSelected && (
              <div className="mt-4 bg-[#EFF6F1] border border-[#C6DEC9] !rounded-[8px] px-4 py-3 flex items-center justify-between gap-3 text-sm text-[#11140F]">
                <div className="flex items-start sm:items-center gap-2.5 min-w-0">
                  <CheckCircle2
                    className="w-4 h-4 text-[#0B5D2A] shrink-0 mt-0.5 sm:mt-0"
                    strokeWidth={1.75}
                  />
                  <p className="text-[13px] leading-snug">
                    <strong className="font-semibold text-[#11140F]">
                      Truck <span className="font-mono-nums">{bannerForSelected.vehicleNumber}</span>{' '}
                      reached {bannerForSelected.mandi}
                    </strong>{' '}
                    — Delivered at{' '}
                    <span className="font-mono-nums">
                      {formatDateTime(bannerForSelected.deliveredAt)}
                    </span>{' '}
                    ·{' '}
                    <span className="font-mono-nums">
                      {bannerForSelected.breaches === 0
                        ? '0 Thermal Breaches'
                        : `${bannerForSelected.breaches} Thermal Breaches`}
                    </span>{' '}
                    · Dispatched log &amp; Public Trace updated automatically.
                  </p>
                </div>
              </div>
            )}

            {/* Route Corridor Bar */}
            <div className="bg-[#F7F8F5] border border-[#E5E7E7] !rounded-[8px] p-4 mt-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[#11140F] font-mono-nums">
                  WH-HUB-01 · Hubballi APMC
                </span>
                <span className="font-mono-nums text-[#5A5E64] inline-flex items-center gap-1.5">
                  <Route className="w-3.5 h-3.5 text-[#0B5D2A]" strokeWidth={1.75} />
                  <span>
                    {selectedLogTelemetry.corridor.highway} ·{' '}
                    {selectedLogTelemetry.corridor.distanceKm} km ·{' '}
                    {displayIsDelivered
                      ? 'Arrived'
                      : `${selectedLogTelemetry.currentSpeedKmh} km/h · ETA ${selectedLogTelemetry.etaLabel}`}
                  </span>
                </span>
                <span className="font-semibold text-[#11140F]">
                  {selectedLogTelemetry.corridor.mandi}{' '}
                  <span className="font-mono-nums text-[#0B5D2A]">
                    (
                    {displayIsDelivered
                      ? '0 km remaining · Delivered'
                      : `${displayRemainingKm} km remaining · ${displayProgressPct.toFixed(1)}%`}
                    )
                  </span>
                </span>
              </div>

              <div className="relative h-2 rounded-sm bg-[#E5E7E7] mt-3.5">
                <div
                  className="h-full rounded-sm bg-[#0B5D2A] transition-all duration-1000 ease-linear"
                  style={{ width: `${displayProgressPct}%` }}
                />
                <div
                  className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-6 h-6 !rounded-[6px] bg-[#11140F] border border-white text-white flex items-center justify-center transition-all duration-1000 ease-linear"
                  style={{
                    left: `clamp(14px, ${displayProgressPct}%, calc(100% - 14px))`,
                  }}
                  title={
                    displayIsDelivered
                      ? 'Arrived & Unloaded at Mandi'
                      : selectedLogTelemetry.stageLabel
                  }
                >
                  <Truck className="w-3.5 h-3.5 text-[#A8BFB4]" strokeWidth={1.75} />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#5A5E64] mt-3">
                {selectedLogTelemetry.corridor.waypoints.map((wp) => (
                  <span key={wp} className="inline-flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#0B5D2A]" />
                    <span>{wp}</span>
                  </span>
                ))}
              </div>
            </div>

            {/* 4-Column Reefer Telemetry Strip */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mt-4">
              <div className="rounded-lg border border-[#E2E7E3] bg-white/80 p-3.5 space-y-1">
                <span className="text-xs text-[#5A5E64] inline-flex items-center gap-1.5">
                  <Thermometer className="w-3.5 h-3.5 text-[#0284C7]" strokeWidth={1.75} />
                  <span>Reefer Box Temp</span>
                </span>
                <p className="font-mono-nums text-lg font-semibold text-[#11140F]">
                  {selectedLogTelemetry.liveTemp}°C
                </p>
                <p className="text-xs text-[#5A5E64]">
                  Target {selectedLogTelemetry.targetRange}
                </p>
              </div>

              <div className="rounded-lg border border-[#E2E7E3] bg-white/80 p-3.5 space-y-1">
                <span className="text-xs text-[#5A5E64] inline-flex items-center gap-1.5">
                  <Droplets className="w-3.5 h-3.5 text-[#0B5D2A]" strokeWidth={1.75} />
                  <span>Reefer Humidity</span>
                </span>
                <p className="font-mono-nums text-lg font-semibold text-[#11140F]">
                  {selectedLogTelemetry.humidity}% RH
                </p>
                <p className="text-xs text-[#5A5E64]">Sealed cargo cabin</p>
              </div>

              <div className="rounded-lg border border-[#E2E7E3] bg-white/80 p-3.5 space-y-1">
                <span className="text-xs text-[#5A5E64] inline-flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#0B5D2A]" strokeWidth={1.75} />
                  <span>Thermal Compliance</span>
                </span>
                <p className="text-lg font-semibold text-[#0B5D2A]">0 Breaches</p>
                <p className="text-xs text-[#5A5E64]">
                  {selectedLogTelemetry.complianceLabel}
                </p>
              </div>

              <div className="rounded-lg border border-[#E2E7E3] bg-white/80 p-3.5 space-y-1">
                <span className="text-xs text-[#5A5E64] inline-flex items-center gap-1.5">
                  <Truck className="w-3.5 h-3.5 text-[#5A5E64]" strokeWidth={1.75} />
                  <span>Reefer &amp; Buyer</span>
                </span>
                <p className="font-mono-nums text-sm font-semibold text-[#11140F] break-words">
                  {selVehicle}
                </p>
                <p className="text-xs text-[#5A5E64] break-words">{selBuyer}</p>
              </div>
            </div>
          </div>
        )}

        {/* Search & Commodity Filter + Full-Width Table */}
        <div className="glass-card rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E5E7E7] flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-[#11140F]">
                Dispatched lots log ({filteredDispatchedList.length})
              </h2>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-[#5A5E64] mt-1">
                <span>
                  {logSummary.count === 1 ? '1 dispatch' : `${logSummary.count} dispatches`}
                </span>
                <span>·</span>
                <span className="font-mono-nums">{logSummary.tons} Tons moved</span>
                <span>·</span>
                <span>
                  Total Settled:{' '}
                  <strong className="font-mono-nums font-semibold text-[#0B5D2A]">
                    ₹{logSummary.value.toLocaleString('en-IN')}
                  </strong>
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search
                  className="w-3.5 h-3.5 text-[#5A5E64] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  strokeWidth={1.75}
                />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Batch ID, Gate Pass, Vehicle, Buyer, Mandi..."
                  className="h-9 pl-8 pr-3 w-64 sm:w-72 text-xs !rounded-[8px]"
                />
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {CROP_FILTERS.map((crop) => {
                  const active = cropFilter === crop;
                  return (
                    <button
                      key={crop}
                      type="button"
                      onClick={() => setCropFilter(crop)}
                      className={`px-3 py-1.5 !rounded-[8px] text-xs font-medium transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#0B5D2A] text-white'
                          : 'bg-white border border-[#D5D9D6] text-[#11140F] hover:bg-[#F7F8F5]'
                      }`}
                    >
                      {crop}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {filteredDispatchedList.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <Truck className="w-7 h-7 text-[#8E9490] mx-auto" strokeWidth={1.75} />
              <p className="text-sm font-medium text-[#11140F]">No dispatched lots found</p>
              <p className="text-xs text-[#5A5E64]">
                Authorized market dispatches will appear here with Gate Pass IDs and delivery
                status.
              </p>
            </div>
          ) : (
            <table className="w-full table-fixed text-left border-collapse">
              <thead>
                <tr className="bg-[#F7F8F5] border-b border-[#E5E7E7] text-xs font-medium text-[#5A5E64]">
                  <th className="py-2.5 px-3.5 w-[21%]">Gate Pass &amp; Vehicle</th>
                  <th className="py-2.5 px-3.5 w-[20%]">Lot &amp; Farmer</th>
                  <th className="py-2.5 px-3.5 w-[25%]">Mandi &amp; Buyer</th>
                  <th className="py-2.5 px-3.5 w-[13%]">Settlement</th>
                  <th className="py-2.5 px-3.5 w-[14%]">Status</th>
                  <th className="py-2.5 px-3.5 w-[7%] text-right" />
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7E7] text-[13px]">
                {filteredDispatchedList.map((batch) => {
                  const d = batch.dispatchDetails || {};
                  const gatePass = d.dispatchId || batch.id;
                  const vehicle = d.vehicleNumber || batch.vehicleNumber || 'KA-25-AB-4821';
                  const isDelivered = d.deliveryStatus === 'DELIVERED';
                  const buyer = d.buyerName || batch.buyerName || 'APMC Wholesale Buyer';
                  const mandi = d.destinationMandi || batch.destinationMandi || 'Karnataka APMC';
                  const rate = Number(d.finalPricePerQuintal || batch.finalPricePerQuintal || 0);
                  const gross = Number(
                    d.grossSettlementValue || Math.round(Number(batch.quantityQuintals || 0) * rate)
                  );
                  const dispatchedTime = formatDateTime(d.dispatchedAt || batch.dispatchedAt);
                  const deliveredTime = d.deliveredAt ? formatDateTime(d.deliveredAt) : null;
                  const isRowSelected = selectedLogBatch?.id === batch.id;

                  return (
                    <tr
                      key={batch.id}
                      onClick={() => setSelectedLogId(batch.id)}
                      className={`cursor-pointer transition-colors ${
                        isRowSelected
                          ? 'bg-[#EFF6F1] border-l-2 border-l-[#0B5D2A]'
                          : 'border-l-2 border-l-transparent hover:bg-[#F7F8F5]'
                      }`}
                    >
                      <td className="px-3.5 py-3">
                        <div className="min-w-0">
                          <span className="inline-block rounded-md px-2 py-0.5 text-xs font-semibold font-mono-nums bg-emerald-50 text-[#0B5D2A] border border-emerald-200">
                            {gatePass}
                          </span>
                          <p className="font-mono-nums text-xs text-[#5A5E64] mt-1 break-words">
                            {vehicle}
                          </p>
                        </div>
                      </td>

                      <td className="px-3.5 py-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <img
                            src={batch.photoUrl || getCropImage(batch.cropName)}
                            alt={batch.cropName}
                            onError={(e) => handleImageFallback(e, batch.cropName)}
                            className="w-8 h-8 rounded-md object-cover border border-[#E5E7E7] shrink-0 hidden sm:block"
                          />
                          <div className="min-w-0">
                            <p className="font-semibold text-[#11140F] truncate">
                              {batch.cropName} · {batch.quantityQuintals} Qtl
                            </p>
                            <p className="text-xs text-[#5A5E64] truncate">
                              {formatName(batch.farmerName)}
                            </p>
                          </div>
                        </div>
                      </td>

                      <td className="px-3.5 py-3">
                        <div className="min-w-0">
                          <p className="font-medium text-[#11140F] break-words">
                            {mandi}
                          </p>
                          <p className="text-xs text-[#5A5E64] break-words">
                            {buyer} · <span className="font-mono-nums">{dispatchedTime}</span>
                          </p>
                        </div>
                      </td>

                      <td className="px-3.5 py-3 font-mono-nums">
                        <p className="font-bold text-[#11140F] truncate">
                          ₹{gross.toLocaleString('en-IN')}
                        </p>
                        <p className="text-xs text-[#0B5D2A] truncate">
                          ₹{rate.toLocaleString('en-IN')}/qtl
                        </p>
                      </td>

                      <td className="px-3.5 py-3">
                        {isDelivered ? (
                          <span
                            title={deliveredTime ? `Delivered ${deliveredTime}` : 'Delivered'}
                            className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium bg-emerald-50 text-emerald-900 border border-emerald-200"
                          >
                            <CheckCircle2 className="w-3 h-3 text-[#0B5D2A]" strokeWidth={1.75} />
                            <span>Delivered</span>
                          </span>
                        ) : (
                          <div className="flex flex-col items-start gap-1.5">
                            <span className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium bg-amber-50 text-amber-900 border border-amber-200">
                              <Clock className="w-3 h-3" strokeWidth={1.75} />
                              <span>In Transit</span>
                            </span>
                            <button
                              type="button"
                              disabled={deliveringId === batch.id}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleMarkDelivered(batch.id);
                              }}
                              className="btn-secondary !h-8 px-2.5 text-xs !rounded-[8px] whitespace-nowrap"
                            >
                              {deliveringId === batch.id ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <span>Mark Delivered</span>
                              )}
                            </button>
                          </div>
                        )}
                      </td>

                      <td className="px-3.5 py-3 text-right">
                        <Link
                          to={`/trace/${encodeURIComponent(batch.id)}`}
                          onClick={(e) => e.stopPropagation()}
                          className="btn-ghost h-8 px-2 text-xs !rounded-[8px] whitespace-nowrap"
                        >
                          <span>Track</span>
                          <ArrowRight className="w-3 h-3" strokeWidth={1.75} />
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    );
  }

  // ══════════════════════════════════════════════════
  // READY TO DISPATCH VIEW (7-COL QUEUE + 5-COL MANIFEST)
  // ══════════════════════════════════════════════════
  return (
    <div className="space-y-4">
      {arrivalToastEl}
      {subTabHeader}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
      {/* LEFT 7 COLS: QUIET SELECTABLE QUEUE TABLE */}
      <div className="xl:col-span-7 glass-card rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E5E7E7] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#11140F]">
              Ready to dispatch ({storedBatches.length === 1 ? '1 Lot' : `${storedBatches.length} Lots`})
            </h2>
            <p className="text-xs text-[#5A5E64] mt-0.5">
              Select a cold-storage lot to authorize buyer dispatch and release its bay.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {CROP_FILTERS.map((crop) => {
              const active = cropFilter === crop;
              return (
                <button
                  key={crop}
                  type="button"
                  onClick={() => setCropFilter(crop)}
                  className={`px-3 py-1 !rounded-[8px] text-xs font-medium transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#0B5D2A] text-white'
                      : 'bg-white border border-[#D5D9D6] text-[#11140F] hover:bg-[#F7F8F5]'
                  }`}
                >
                  {crop}
                </button>
              );
            })}
          </div>
        </div>

        <div className="hidden sm:grid grid-cols-12 px-5 py-2.5 text-xs font-medium text-[#5A5E64] border-b border-[#E5E7E7] bg-[#F7F8F5]">
          <div className="col-span-5">Lot &amp; Crop</div>
          <div className="col-span-3">Cold Bay &amp; Farmer</div>
          <div className="col-span-3">Weight &amp; Grade</div>
          <div className="col-span-1" />
        </div>

        {filteredReadyList.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <Package className="w-7 h-7 text-[#8E9490] mx-auto" strokeWidth={1.75} />
            <p className="text-sm font-medium text-[#11140F]">
              No cold-storage lots match this filter
            </p>
            <p className="text-xs text-[#5A5E64]">
              Assign graded farmer batches to a cold bay first, or clear the crop filter.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#E5E7E7]">
            {filteredReadyList.map((batch) => {
              const isSelected = selectedBatch?.id === batch.id;
              const tons = (Number(batch.quantityQuintals || 0) / 10).toFixed(1);
              const qStatus = getBatchQualityStatus(batch, {
                id: batch.chamberId || batch.chamber,
                temp: batch.currentTemp || batch.optimalTemp,
                humidity: batch.humidity,
              });
              return (
                <button
                  key={batch.id}
                  type="button"
                  onClick={() => {
                    setLastDispatched(null);
                    if (onSelectBatch) onSelectBatch(batch);
                  }}
                  className={`w-full text-left px-5 py-3.5 grid grid-cols-1 sm:grid-cols-12 items-center gap-3 transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[#EFF6F1] border-l-2 border-l-[#0B5D2A]'
                      : 'border-l-2 border-l-transparent hover:bg-[#F7F8F5]'
                  }`}
                >
                  <div className="sm:col-span-5 flex items-center gap-3 min-w-0">
                    <img
                      src={batch.photoUrl || getCropImage(batch.cropName)}
                      alt={batch.cropName}
                      onError={(e) => handleImageFallback(e, batch.cropName)}
                      className="w-10 h-10 rounded-lg object-cover border border-[#E5E7E7] shrink-0"
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#11140F] truncate">
                        {batch.cropName}
                      </p>
                      <p className="font-mono-nums text-xs text-[#5A5E64] truncate">{batch.id}</p>
                    </div>
                  </div>

                  <div className="sm:col-span-3 min-w-0 space-y-1">
                    <span className="inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium bg-sky-50 text-sky-900 border border-sky-200 font-mono-nums">
                      {batch.chamberId || batch.chamber || 'Assigned'}
                    </span>
                    <p className="text-xs text-[#5A5E64] truncate">{formatName(batch.farmerName)}</p>
                  </div>

                  <div className="sm:col-span-3 flex sm:flex-col items-center sm:items-start gap-2 sm:gap-1">
                    <span className="font-mono-nums text-xs font-semibold text-[#11140F]">
                      {batch.quantityQuintals} Qtl · {tons} T
                    </span>
                    <span className="inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium bg-emerald-50 text-[#0B5D2A] border border-emerald-200 font-mono-nums">
                      {batch.grade || batch.aiGrade || 'Grade A'} · {qStatus.currentFreshness}%
                    </span>
                  </div>

                  <div className="sm:col-span-1 flex items-center justify-end">
                    <ChevronRight
                      className={`w-4 h-4 ${isSelected ? 'text-[#0B5D2A]' : 'text-[#8E9490]'}`}
                      strokeWidth={1.75}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* RIGHT 5 COLS: STICKY WHITE DISPATCH MANIFEST OR GATE PASS RECEIPT */}
      <aside className="xl:col-span-5 xl:sticky xl:top-20">
        {lastDispatched ? (
          <div className="glass-card !border-2 !border-[#0B5D2A]/50 rounded-xl overflow-hidden">
            <div className="bg-[#EFF6F1] border-b border-[#C6DEC9] px-5 py-4 flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="w-5 h-5 text-[#0B5D2A] shrink-0 mt-0.5" strokeWidth={1.75} />
                <div>
                  <h2 className="text-base font-bold text-[#11140F]">Dispatch Authorized</h2>
                  <p className="text-xs font-mono-nums text-[#0B5D2A] font-semibold mt-0.5">
                    Gate Pass {lastDispatched.dispatchId}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => handleCopy(lastDispatched.dispatchId, 'receipt-gp')}
                className="btn-secondary h-8 px-2.5 text-xs"
              >
                {copiedKey === 'receipt-gp' ? (
                  <>
                    <Check className="w-3 h-3 text-[#0B5D2A]" strokeWidth={1.75} />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" strokeWidth={1.75} />
                    <span>Copy Gate Pass</span>
                  </>
                )}
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="rounded-lg bg-[#F7F8F5] border border-[#E5E7E7] p-4 space-y-2.5 text-xs">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[#5A5E64]">Lot &amp; Farmer</span>
                  <span className="font-medium text-[#11140F] text-right">
                    <span className="font-mono-nums">{lastDispatched.batchId}</span> ·{' '}
                    {formatName(lastDispatched.farmerName)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[#5A5E64]">Cold Bay Released</span>
                  <span className="font-mono-nums font-medium text-[#0B5D2A] text-right">
                    +{lastDispatched.releasedTons} T freed ({lastDispatched.releasedFromChamber})
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[#5A5E64]">Reefer Vehicle</span>
                  <span className="font-mono-nums font-semibold text-[#11140F]">
                    {lastDispatched.vehicleNumber}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[#5A5E64]">Buyer &amp; Destination</span>
                  <span className="font-medium text-[#11140F] text-right">
                    {lastDispatched.buyerName} · {lastDispatched.destinationMandi}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[#5A5E64]">Settlement Rate</span>
                  <span className="font-mono-nums font-medium text-[#11140F]">
                    ₹{Number(lastDispatched.finalPricePerQuintal).toLocaleString('en-IN')}/qtl
                  </span>
                </div>
                <div className="flex items-baseline justify-between gap-3 pt-2.5 border-t border-[#E5E7E7]">
                  <span className="text-[#11140F] font-semibold">Total Settlement Value</span>
                  <span className="text-xl font-bold font-mono-nums text-[#11140F]">
                    ₹{Number(lastDispatched.grossSettlementValue).toLocaleString('en-IN')}
                  </span>
                </div>
              </div>

              <div className="space-y-2.5">
                <Link
                  to={`/trace/${encodeURIComponent(lastDispatched.batchId)}`}
                  className="btn-primary w-full"
                >
                  <span>Track Dispatch</span>
                  <ArrowRight className="w-4 h-4" strokeWidth={1.75} />
                </Link>

                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setLastDispatched(null);
                      setSubView('transit');
                    }}
                    className="btn-secondary text-xs !rounded-[8px]"
                  >
                    View Live Transit
                  </button>
                  <button type="button" onClick={handleDispatchNext} className="btn-ghost text-xs">
                    Dispatch Next Lot
                  </button>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="glass-card rounded-xl overflow-hidden">
            {/* Dark Botanical Header Strip */}
            <div className="bg-[#11140F] text-white px-5 py-3.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Truck className="w-4 h-4 text-[#A8BFB4]" strokeWidth={1.75} />
                <span className="text-sm font-semibold">Authorize Market Dispatch</span>
              </div>
              <span className="text-xs font-mono-nums text-[#A8BFB4]">
                {selectedBatch ? selectedBatch.id : 'WH-HUB-01'}
              </span>
            </div>

            <div className="p-5">
              {selectedBatch ? (
                <form noValidate onSubmit={handleSubmit} className="space-y-4">
                  {/* Selected Lot Summary */}
                  <div className="rounded-lg bg-[#F7F8F5] border border-[#E5E7E7] p-3 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <img
                        src={selectedBatch.photoUrl || getCropImage(selectedBatch.cropName)}
                        alt={selectedBatch.cropName}
                        onError={(e) => handleImageFallback(e, selectedBatch.cropName)}
                        className="w-10 h-10 rounded-lg object-cover border border-[#E5E7E7] shrink-0"
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#11140F] truncate">
                          {selectedBatch.cropName} ·{' '}
                          <span className="text-[#0B5D2A]">
                            {selectedBatch.grade || selectedBatch.aiGrade || 'Grade A'}
                          </span>
                        </p>
                        <p className="font-mono-nums text-xs text-[#5A5E64] truncate">
                          {formatName(selectedBatch.farmerName)} · {selectedBatch.quantityQuintals} Qtl ·{' '}
                          {(() => {
                            const selQ = getBatchQualityStatus(selectedBatch, {
                              id: selectedBatch.chamberId || selectedBatch.chamber,
                              temp: selectedBatch.currentTemp || selectedBatch.optimalTemp,
                              humidity: selectedBatch.humidity,
                            });
                            return `${selQ.currentFreshness}% (${selQ.conditionLabel})`;
                          })()}
                        </p>
                      </div>
                    </div>

                    <span className="shrink-0 rounded-md px-2 py-0.5 text-xs font-medium bg-white text-[#11140F] border border-[#E5E7E7] font-mono-nums">
                      {selectedBatch.chamberId || selectedBatch.chamber || 'Bay'}
                    </span>
                  </div>

                  {formError && (
                    <div className="rounded-lg bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-800">
                      {formError}
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <label className="block text-sm font-medium text-[#11140F]">
                      Buyer / Wholesale Trader
                    </label>
                    <input
                      type="text"
                      required
                      value={buyerName}
                      onChange={(e) => setBuyerName(e.target.value)}
                      placeholder="e.g. Bengaluru Fresh Retailers Ltd"
                      className="w-full h-10 px-3"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-sm font-medium text-[#11140F]">
                      Destination APMC Mandi
                    </label>
                    <select
                      value={destinationMandi}
                      onChange={(e) => setDestinationMandi(e.target.value)}
                      className="w-full h-10 px-3 font-medium"
                    >
                      {MANDI_OPTIONS.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-sm font-medium text-[#11140F]">
                      Reefer Vehicle No.
                    </label>
                    <input
                      type="text"
                      required
                      value={vehicleNumber}
                      onChange={(e) => setVehicleNumber(e.target.value.toUpperCase())}
                      placeholder="e.g. KA-25-AB-4821"
                      className="w-full h-10 px-3 font-mono-nums uppercase"
                    />
                    {!isVehicleValid && (
                      <p className="text-xs text-red-700">
                        Enter a valid vehicle registration number.
                      </p>
                    )}
                  </div>

                  {/* Live Corridor & Reefer Preview Strip */}
                  <div className="bg-[#F7F8F5] border border-[#E5E7E7] rounded-lg px-3.5 py-2.5 text-[13px] space-y-1">
                    <p className="text-[#11140F] font-medium">
                      Route: Hubballi → {dispatchCorridor.mandi}{' '}
                      <span className="font-mono-nums text-[#5A5E64]">
                        ({dispatchCorridor.distanceKm} km · {dispatchCorridor.highway})
                      </span>
                    </p>
                    <p className="text-[#5A5E64]">
                      Target Reefer Setpoint:{' '}
                      <span className="font-mono-nums font-medium text-[#0B5D2A]">
                        {dispatchReeferSetpoint.targetRange}
                      </span>{' '}
                      · Est. {dispatchCorridor.estDurationLabel}
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-sm font-medium text-[#11140F]">
                      Settlement Rate (₹ / Quintal)
                    </label>
                    <div className="rounded-lg bg-[#F7F8F5] border border-[#E5E7E7] px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="text-[#5A5E64]">
                        {destinationMandi} APMC ({refRates.cropName})
                      </span>
                      <span className="font-mono-nums font-medium text-[#11140F]">
                        Min ₹{refRates.minRate.toLocaleString('en-IN')} –{' '}
                        <span className="text-[#0B5D2A] font-semibold">
                          Modal ₹{refRates.modalRate.toLocaleString('en-IN')}
                        </span>{' '}
                        – Max ₹{refRates.maxRate.toLocaleString('en-IN')}
                      </span>
                    </div>
                    <div className="relative flex items-center">
                      <span className="absolute left-3 text-sm font-medium text-[#5A5E64] font-mono-nums pointer-events-none">
                        ₹
                      </span>
                      <input
                        type="number"
                        min="1"
                        step="1"
                        required
                        value={dispatchPrice}
                        onChange={(e) => setDispatchPrice(e.target.value)}
                        className="w-full h-10 pl-7 pr-14 font-mono-nums font-semibold"
                      />
                      <span className="absolute right-3 text-xs text-[#5A5E64] font-mono-nums pointer-events-none">
                        / qtl
                      </span>
                    </div>
                    {!isPriceValid && (
                      <p className="text-xs text-red-700">
                        Enter a settlement price greater than ₹0.
                      </p>
                    )}
                  </div>

                  <div className="border-t border-[#E5E7E7] pt-3.5 space-y-2 text-sm">
                    <div className="flex items-center justify-between">
                      <span className="text-[#5A5E64]">Cold Bay Released</span>
                      <span className="font-mono-nums font-medium text-[#0B5D2A]">
                        +{lotTons} T freed
                      </span>
                    </div>
                    <div className="flex items-baseline justify-between pt-1">
                      <span className="text-[#11140F] font-semibold">Gross Settlement Value</span>
                      <span className="text-xl font-bold font-mono-nums text-[#11140F]">
                        ₹{grossSettlement.toLocaleString('en-IN')}
                      </span>
                    </div>
                  </div>

                  <button type="submit" disabled={!canSubmit} className="btn-primary w-full">
                    {isDispatching ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Authorizing dispatch...</span>
                      </>
                    ) : (
                      <>
                        <span>Authorize Dispatch &amp; Release Bay</span>
                        <ArrowRight className="w-4 h-4" strokeWidth={1.75} />
                      </>
                    )}
                  </button>
                </form>
              ) : (
                <div className="py-10 text-center space-y-2">
                  <Truck className="w-7 h-7 text-[#8E9490] mx-auto" strokeWidth={1.75} />
                  <p className="text-sm text-[#5A5E64]">
                    Select a stored lot from the queue on the left to authorize market dispatch.
                  </p>
                </div>
              )}
            </div>
          </div>
        )}
      </aside>
      </div>
    </div>
  );
}
