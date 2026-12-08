import React, { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import { api } from '../lib/api.js';
import { handleImageFallback, getCropImage } from '../lib/cropImages.js';
import { getStatusLabel } from '../context/AgriStoreContext.jsx';
import { getReeferTelemetry } from '../lib/transitTelemetry.js';
import { getBatchQualityStatus } from '../lib/qualityDecay.js';
import {
  Search,
  ShieldCheck,
  CheckCircle2,
  Clock,
  ArrowRight,
  Warehouse,
  Thermometer,
  Droplets,
  User,
  Truck,
  Copy,
  Check,
  Scale,
  Loader2,
  Sprout,
  Route,
  Printer,
} from 'lucide-react';

function formatName(name) {
  if (!name) return '';
  return String(name)
    .trim()
    .split(/\s+/)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function formatTraceTimestamp(value) {
  if (value === undefined || value === null || value === '') return 'Pending';
  const str = String(value).trim();
  if (/^(pending|awaiting)/i.test(str)) return 'Pending';

  const parsed = new Date(str);
  if (!Number.isNaN(parsed.getTime()) && (str.includes('T') || /\d{4}/.test(str))) {
    return new Intl.DateTimeFormat('en-IN', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    })
      .format(parsed)
      .replace(/\b(am|pm)\b/gi, (m) => m.toUpperCase());
  }
  return str.replace(/\b(am|pm)\b/gi, (m) => m.toUpperCase());
}

function resolveHistorySourceTime(idx, item, batch, dispatchDetails) {
  if (item && item.completed === false) return 'Pending';
  if (item?.timestamp) return item.timestamp;
  if (idx === 0 && batch?.requestedAt) return batch.requestedAt;
  if (idx === 1 && batch?.approvedAt) return batch.approvedAt;
  if (idx === 2 && batch?.storedAt) return batch.storedAt;
  if (idx === 3 && batch?.dispatchedAt) return batch.dispatchedAt;
  if (idx >= 4 && dispatchDetails?.deliveredAt) return dispatchDetails.deliveredAt;
  return item?.time || 'Pending';
}

export default function TracePage() {
  const { batchId } = useParams();
  const navigate = useNavigate();

  const [batchData, setBatchData] = useState(null);
  const [notFoundError, setNotFoundError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [searchId, setSearchId] = useState('');
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function loadBatch() {
      setLoading(true);
      setNotFoundError(null);
      try {
        const idToFetch = batchId || 'TOM-HUB-2026-0041';
        const data = await api.getBatch(idToFetch);
        if (!cancelled) setBatchData(data.batch);
      } catch (err) {
        if (cancelled) return;
        if (batchId) {
          setNotFoundError(`Batch '${batchId}' not found.`);
          setBatchData(null);
        } else {
          try {
            const fallback = await api.getBatches();
            if (cancelled) return;
            if (fallback.length > 0) setBatchData(fallback[0]);
            else setNotFoundError('No verified batches available yet.');
          } catch {
            if (!cancelled) setNotFoundError('Unable to retrieve batch records.');
          }
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    loadBatch();
    return () => {
      cancelled = true;
    };
  }, [batchId]);

  const handleSearch = (e) => {
    e.preventDefault();
    if (!searchId.trim()) return;
    navigate(`/trace/${encodeURIComponent(searchId.trim().toUpperCase())}`);
    setSearchId('');
  };

  const handleCopyBatchId = (id) => {
    navigator.clipboard?.writeText(id);
    setCopied(true);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => {
      setCopied(false);
      copyTimerRef.current = null;
    }, 1800);
  };

  if (loading) {
    return (
      <div className="min-h-[55vh] flex items-center justify-center">
        <div className="flex flex-col items-center gap-2.5">
          <Loader2 className="w-6 h-6 text-[#0B5D2A] animate-spin" strokeWidth={1.75} />
          <p className="text-sm font-medium text-[#5A5E64]">
            Retrieving verification passport...
          </p>
        </div>
      </div>
    );
  }

  const batch = batchData;
  const history = batch ? batch.activityHistory || batch.timeline || [] : [];
  const dispatchDetails = batch?.dispatchDetails || {};
  const dispatchBuyer = dispatchDetails.buyerName || batch?.buyerName;
  const dispatchMandi = dispatchDetails.destinationMandi || batch?.destinationMandi;
  const dispatchPrice = dispatchDetails.finalPricePerQuintal || batch?.finalPricePerQuintal;
  const dispatchVehicle =
    dispatchDetails.vehicleNumber || batch?.vehicleNumber || 'KA-25-AB-4821';
  const dispatchGatePass = dispatchDetails.dispatchId || batch?.id;
  const dispatchGross = Number(
    dispatchDetails.grossSettlementValue ||
      (dispatchPrice
        ? Math.round(Number(batch?.quantityQuintals || 0) * Number(dispatchPrice))
        : 0)
  );
  const isDelivered = dispatchDetails.deliveryStatus === 'DELIVERED';

  const qtyQuintals = Number(batch?.quantityQuintals || 0);
  const shelfLifeDays = Number(batch?.shelfLifeDays ?? 21);
  const reeferTelemetry = batch ? getReeferTelemetry(batch) : null;
  const traceChamber =
    batch && (batch.chamberId || batch.chamber)
      ? {
          id: batch.chamberId || batch.chamber,
          name: batch.chamber || batch.chamberId,
          temp: batch.currentTemp || batch.optimalTemp,
        }
      : null;
  const qualityStatus = batch ? getBatchQualityStatus(batch, traceChamber) : null;
  const qualityToneCls =
    qualityStatus?.status?.tone === 'red'
      ? 'text-[#B91C1C]'
      : qualityStatus?.status?.tone === 'amber'
      ? 'text-[#B45309]'
      : 'text-[#0B5D2A]';

  const headerStatusText =
    batch?.status === 'DISPATCHED'
      ? isDelivered
        ? 'Delivered & Verified'
        : 'In Transit'
      : batch?.status === 'IN_STORAGE'
      ? 'In Cold Storage'
      : batch?.status === 'GRADED'
      ? 'Officially Graded'
      : 'Pending Approval';

  const headerBadgeStyle =
    batch?.status === 'DISPATCHED' && isDelivered
      ? 'bg-emerald-500/15 text-[#A8BFB4] border-[#A8BFB4]/30'
      : batch?.status === 'DISPATCHED'
      ? 'bg-amber-500/15 text-amber-200 border-amber-400/30'
      : 'bg-white/10 text-stone-200 border-white/15';

  const stage1Time = formatTraceTimestamp(
    batch?.requestedAt || history[0]?.timestamp || history[0]?.time
  );
  const stage2Done = ['GRADED', 'IN_STORAGE', 'DISPATCHED'].includes(batch?.status);
  const stage2Time = stage2Done
    ? formatTraceTimestamp(batch?.approvedAt || history[1]?.timestamp || history[1]?.time)
    : 'Pending';
  const stage3Done = ['IN_STORAGE', 'DISPATCHED'].includes(batch?.status);
  const stage3Time = stage3Done
    ? formatTraceTimestamp(batch?.storedAt || history[2]?.timestamp || history[2]?.time)
    : 'Pending';
  const stage4Done = batch?.status === 'DISPATCHED';
  const stage4SourceTime =
    dispatchDetails.deliveredAt ||
    batch?.dispatchedAt ||
    (history.length >= 4
      ? history[history.length - 1]?.timestamp || history[history.length - 1]?.time
      : null);
  const stage4Time = stage4Done ? formatTraceTimestamp(stage4SourceTime) : 'Pending';

  const stages = [
    {
      title: '1. Harvest & AI Scan',
      done: true,
      metric: `${batch?.freshnessScore ?? 94}% Fresh · ${qtyQuintals} Qtl`,
      sub: `${batch?.cropName || 'Produce'} photo verified`,
      time: stage1Time,
    },
    {
      title: '2. APMC Official Grade',
      done: stage2Done,
      metric: stage2Done ? batch?.grade || batch?.aiGrade || 'Grade A' : 'Awaiting Inspection',
      sub: batch?.inspectorName || 'APMC Inspector',
      time: stage2Time,
    },
    {
      title: '3. Cold Storage Bay',
      done: stage3Done,
      metric: stage3Done
        ? `${batch?.chamberId || batch?.chamber || 'Assigned'} · ${
            batch?.currentTemp || batch?.optimalTemp || '—'
          }`
        : 'Awaiting Bay Allocation',
      sub: stage3Done ? `Humidity ${batch?.humidity || '—'}` : 'Hubballi APMC Cold Storage',
      time: stage3Time,
    },
    {
      title: '4. Transit & Delivery',
      done: stage4Done,
      metric: stage4Done ? dispatchGatePass : 'Awaiting Dispatch',
      vehicleLine: stage4Done ? dispatchVehicle : null,
      sub: stage4Done
        ? `${reeferTelemetry?.corridor?.mandi || dispatchMandi || 'Destination Mandi'} · ${
            isDelivered ? 'Delivered' : 'In Transit'
          }`
        : 'Ready on buyer confirmation',
      time: stage4Time,
    },
  ];

  return (
    <div className="space-y-5 max-w-5xl mx-auto">
      {/* ═══ TOP FLAT LOOKUP BAR ═══ */}
      <form
        onSubmit={handleSearch}
        className="no-print glass-card rounded-xl p-3 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5"
      >
        <div className="relative flex-1">
          <Search
            className="w-4 h-4 text-[#5A5E64] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            strokeWidth={1.75}
          />
          <input
            type="text"
            value={searchId}
            onChange={(e) => setSearchId(e.target.value)}
            placeholder="Enter Batch ID (e.g. TOM-HUB-2026-0041)"
            className="w-full h-10 rounded-lg border border-[#D5D9D6] bg-[#F7F8F5] focus:bg-white focus:border-[#0B5D2A] pl-9 pr-3 text-sm font-mono-nums text-[#11140F] placeholder:font-sans placeholder:text-[#8E9490] focus:outline-none"
          />
        </div>
        <button type="submit" className="btn-primary h-10 px-5 rounded-lg shrink-0">
          <span>Verify Batch</span>
          <ArrowRight className="w-4 h-4" strokeWidth={1.75} />
        </button>
      </form>

      {notFoundError || !batch ? (
        /* Clean Frosted Batch Not Found State */
        <div className="glass-card rounded-xl p-8 text-center space-y-4">
          <ShieldCheck className="w-8 h-8 text-[#8E9490] mx-auto" strokeWidth={1.75} />
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-[#11140F]">Batch Not Found</h2>
            <p className="text-sm text-[#5A5E64]">
              {notFoundError || 'No batch record found.'} Try a verified Hubballi APMC sample lot:
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            {[
              'TOM-HUB-2026-0041',
              'ONI-DHW-2026-0042',
              'GRP-BLG-2026-0043',
              'TOM-HUB-2026-0039',
            ].map((sampleId) => (
              <button
                key={sampleId}
                type="button"
                onClick={() => navigate(`/trace/${sampleId}`)}
                className="btn-secondary !h-9 px-3.5 text-xs font-mono-nums rounded-lg"
              >
                {sampleId}
              </button>
            ))}
          </div>
        </div>
      ) : (
        /* ═══ FLEXPORT-STYLE VERIFICATION PASSPORT DOCUMENT ═══ */
        <article className="glass-card rounded-xl overflow-hidden">
          {/* A. Deep Botanical Header */}
          <header className="bg-[#11140F] text-white px-6 py-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-xs text-[#A8BFB4]">
                Real-time Agricultural Product Storage &amp; Transportation Monitoring · WH-HUB-01
              </p>
              <h1 className="font-mono-nums text-2xl font-bold text-white tracking-tight mt-0.5">
                {batch.id}
              </h1>
              <p className="text-sm text-stone-300 mt-1">
                {batch.cropName}
                {batch.variety ? ` (${batch.variety})` : ''} ·{' '}
                <span className="font-mono-nums">
                  {qtyQuintals} {qtyQuintals === 1 ? 'Quintal' : 'Quintals'}
                </span>{' '}
                · Producer: {formatName(batch.farmerName)}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <div className="bg-white border border-[#E5E7E7] rounded-lg p-2 flex flex-col items-center gap-1 shrink-0">
                <QRCodeSVG
                  value={
                    typeof window !== 'undefined'
                      ? `${window.location.origin}/trace/${encodeURIComponent(batch.id)}`
                      : `/trace/${encodeURIComponent(batch.id)}`
                  }
                  size={68}
                  fgColor="#11140F"
                  bgColor="#FFFFFF"
                  level="M"
                />
                <span className="text-[10px] font-medium uppercase tracking-[0.06em] text-[#687068]">
                  Scan to verify batch
                </span>
              </div>

              <div className="flex flex-col items-end gap-2 shrink-0">
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-medium ${headerBadgeStyle}`}
                >
                  <ShieldCheck className="w-3.5 h-3.5" strokeWidth={1.75} />
                  <span>{headerStatusText}</span>
                </span>
                <div className="no-print flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleCopyBatchId(batch.id)}
                    className="h-8 px-3 rounded-md bg-white/10 hover:bg-white/[0.18] border border-white/15 text-xs font-medium text-white inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    {copied ? (
                      <Check className="w-3.5 h-3.5 text-[#A8BFB4]" strokeWidth={1.75} />
                    ) : (
                      <Copy className="w-3.5 h-3.5" strokeWidth={1.75} />
                    )}
                    <span>{copied ? 'Copied' : 'Copy ID'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md bg-white text-[#11140F] hover:bg-[#F4F4EF] text-xs font-medium transition-colors cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" strokeWidth={1.75} />
                    <span>
                      {batch.status === 'DISPATCHED' ? 'Print Gate Pass' : 'Print Certificate'}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          </header>

          {/* B. Flat 4-Stage Hairline Progress Strip */}
          <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[#E5E7E7] border-b border-[#E5E7E7] bg-[#F7F8F5]">
            {stages.map((stage) => (
              <div key={stage.title} className="p-4 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`text-xs font-semibold ${
                      stage.done ? 'text-[#11140F]' : 'text-[#747C6B]'
                    }`}
                  >
                    {stage.title}
                  </span>
                  {stage.done ? (
                    <CheckCircle2 className="w-4 h-4 text-[#0B5D2A] shrink-0" strokeWidth={1.75} />
                  ) : (
                    <Clock className="w-4 h-4 text-[#8E9490] shrink-0" strokeWidth={1.75} />
                  )}
                </div>
                <p
                  className={`font-mono-nums text-sm font-semibold ${
                    stage.done ? 'text-[#11140F]' : 'text-[#747C6B]'
                  }`}
                >
                  {stage.metric}
                </p>
                {stage.vehicleLine && (
                  <p className="font-mono-nums text-[13px] font-medium text-[#11140F]">
                    {stage.vehicleLine}
                  </p>
                )}
                <p className="text-xs text-[#5A5E64] break-words">{stage.sub}</p>
                <p className="text-xs font-mono-nums text-[#5A5E64] pt-0.5">{stage.time}</p>
              </div>
            ))}
          </section>

          {/* C. Balanced 2-Column Evidence Grid */}
          <section className="p-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left (lg:col-span-5): Photo + Producer & Quality Spec List */}
            <div className="lg:col-span-5 space-y-4">
              <div className="rounded-lg border border-[#E5E7E7] overflow-hidden aspect-[4/3] bg-[#F7F8F5]">
                <img
                  src={batch.photoUrl || getCropImage(batch.cropName)}
                  alt={batch.cropName}
                  onError={(e) => handleImageFallback(e, batch.cropName)}
                  className="w-full h-full object-cover"
                />
              </div>

              <div className="rounded-lg border border-[#E5E7E7] divide-y divide-[#E5E7E7] bg-white text-[13px]">
                <div className="px-4 py-2.5 flex items-center justify-between gap-3">
                  <span className="text-[#5A5E64] inline-flex items-center gap-1.5">
                    <User className="w-3.5 h-3.5 text-[#0B5D2A]" strokeWidth={1.75} />
                    Producer / Farmer
                  </span>
                  <span className="font-medium text-[#11140F] text-right">
                    {formatName(batch.farmerName)}
                  </span>
                </div>
                <div className="px-4 py-2.5 flex items-center justify-between gap-3">
                  <span className="text-[#5A5E64] inline-flex items-center gap-1.5">
                    <Scale className="w-3.5 h-3.5 text-[#0B5D2A]" strokeWidth={1.75} />
                    Official APMC Grade
                  </span>
                  <span className="font-semibold text-[#0B5D2A] text-right">
                    {batch.grade || batch.aiGrade}
                  </span>
                </div>
                <div className="px-4 py-2.5 flex items-center justify-between gap-3">
                  <span className="text-[#5A5E64] inline-flex items-center gap-1.5">
                    <Sprout className="w-3.5 h-3.5 text-[#0B5D2A]" strokeWidth={1.75} />
                    AI Freshness &amp; Blemish
                  </span>
                  <span className="font-mono-nums font-medium text-[#11140F] text-right">
                    {qualityStatus.initialFreshness}% Fresh · {batch.blemishPct ?? 1.8}% Blemish
                  </span>
                </div>
                <div className="px-4 py-2.5 flex items-center justify-between gap-3">
                  <span className="text-[#5A5E64] inline-flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-[#0B5D2A]" strokeWidth={1.75} />
                    {batch.status === 'DISPATCHED'
                      ? 'Quality at Dispatch'
                      : 'Current Live Quality'}
                  </span>
                  <span className={`font-mono-nums font-medium text-right ${qualityToneCls}`}>
                    {qualityStatus.currentFreshness}% (Day {qualityStatus.daysElapsed} ·{' '}
                    {qualityStatus.conditionLabel})
                  </span>
                </div>
                <div className="px-4 py-2.5 flex items-center justify-between gap-3">
                  <span className="text-[#5A5E64]">Harvest Weight</span>
                  <span className="font-mono-nums font-medium text-[#11140F] text-right">
                    {qtyQuintals} {qtyQuintals === 1 ? 'Quintal' : 'Quintals'}
                  </span>
                </div>
              </div>
            </div>

            {/* Right (lg:col-span-7): Telemetry Rail + Transportation & Settlement + Inspector Notes */}
            <div className="lg:col-span-7 space-y-4">
              {/* 4-Metric Cold Telemetry Hairline Rail */}
              <div className="rounded-lg border border-[#E5E7E7] bg-[#F7F8F5] grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[#E5E7E7]">
                <div className="p-3.5">
                  <span className="text-xs text-[#5A5E64] inline-flex items-center gap-1">
                    <Warehouse className="w-3.5 h-3.5 text-[#0B5D2A]" strokeWidth={1.75} />
                    Chamber
                  </span>
                  <p className="text-[15px] font-semibold font-mono-nums text-[#11140F] mt-1 truncate">
                    {batch.chamberId || batch.chamber || 'Pending'}
                  </p>
                </div>
                <div className="p-3.5">
                  <span className="text-xs text-[#5A5E64] inline-flex items-center gap-1">
                    <Thermometer className="w-3.5 h-3.5 text-[#0284C7]" strokeWidth={1.75} />
                    Temperature
                  </span>
                  <p className="text-[15px] font-semibold font-mono-nums text-[#11140F] mt-1">
                    {batch.currentTemp || batch.optimalTemp || '11.2°C'}
                  </p>
                </div>
                <div className="p-3.5">
                  <span className="text-xs text-[#5A5E64] inline-flex items-center gap-1">
                    <Droplets className="w-3.5 h-3.5 text-[#0B5D2A]" strokeWidth={1.75} />
                    Humidity
                  </span>
                  <p className="text-[15px] font-semibold font-mono-nums text-[#11140F] mt-1">
                    {batch.humidity || '88%'}
                  </p>
                </div>
                <div className="p-3.5">
                  <span className="text-xs text-[#5A5E64] inline-flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5 text-amber-700" strokeWidth={1.75} />
                    Cold Shelf Life
                  </span>
                  <p className="text-[15px] font-semibold font-mono-nums text-[#11140F] mt-1">
                    {shelfLifeDays} {shelfLifeDays === 1 ? 'Day' : 'Days'}
                  </p>
                </div>
              </div>

              {/* Transportation & Reefer Telemetry Card */}
              <div className="rounded-lg border border-[#E5E7E7] bg-white overflow-hidden">
                <div className="px-4 py-2.5 bg-[#F7F8F5] border-b border-[#E5E7E7] flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2 text-[13px] font-semibold text-[#11140F]">
                    <Truck className="w-4 h-4 text-[#0B5D2A]" strokeWidth={1.75} />
                    <span>Transportation &amp; Reefer Telemetry</span>
                  </span>
                  {batch.status === 'DISPATCHED' ? (
                    <span
                      className={`rounded-md px-2 py-0.5 text-xs font-medium border ${
                        isDelivered
                          ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
                          : 'bg-amber-50 text-amber-900 border-amber-200'
                      }`}
                    >
                      {isDelivered ? 'Delivered' : 'In Transit'}
                    </span>
                  ) : (
                    <span className="rounded-md px-2 py-0.5 text-xs font-medium border bg-white text-[#5A5E64] border-[#E5E7E7]">
                      In Cold Storage
                    </span>
                  )}
                </div>

                {batch.status === 'DISPATCHED' && dispatchBuyer && reeferTelemetry ? (
                  <>
                    {/* Embedded Route Corridor Progress Strip */}
                    <div className="px-4 py-3.5 border-b border-[#E5E7E7] bg-[#FAFBFA]">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-medium text-[#11140F]">
                          Hubballi APMC (WH-HUB-01)
                        </span>
                        <span className="font-mono-nums text-[#5A5E64] inline-flex items-center gap-1">
                          <Route className="w-3.5 h-3.5 text-[#0B5D2A]" strokeWidth={1.75} />
                          <span>
                            {reeferTelemetry.corridor.highway} ·{' '}
                            {reeferTelemetry.corridor.distanceKm} km
                          </span>
                        </span>
                        <span className="font-medium text-[#11140F]">
                          {reeferTelemetry.corridor.mandi}
                        </span>
                      </div>

                      <div className="w-full h-1.5 rounded-sm bg-[#E5E7E7] overflow-hidden mt-2.5">
                        <div
                          className="h-full bg-[#0B5D2A] transition-all duration-500"
                          style={{ width: `${reeferTelemetry.progressPct}%` }}
                        />
                      </div>

                      <div className="flex flex-wrap items-center gap-2 mt-3">
                        <span className="rounded-md bg-white border border-[#E5E7E7] px-2.5 py-1 text-xs font-mono-nums text-[#11140F]">
                          Reefer: {reeferTelemetry.liveTemp}°C
                        </span>
                        <span className="rounded-md bg-white border border-[#E5E7E7] px-2.5 py-1 text-xs font-mono-nums text-[#11140F]">
                          Humidity: {reeferTelemetry.humidity}%
                        </span>
                        <span className="rounded-md bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-xs font-medium text-[#0B5D2A]">
                          {reeferTelemetry.complianceLabel}
                        </span>
                      </div>
                    </div>

                    {/* Non-Truncating Settlement Details Grid */}
                    <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3 text-sm">
                      <div className="space-y-0.5">
                        <span className="text-xs text-[#5A5E64] block">Gate Pass ID</span>
                        <p className="font-mono-nums font-medium text-[#11140F]">
                          {dispatchGatePass}
                        </p>
                      </div>

                      <div className="space-y-0.5">
                        <span className="text-xs text-[#5A5E64] block">
                          Destination APMC Mandi
                        </span>
                        <p className="font-medium text-[#11140F] break-words">
                          {reeferTelemetry.corridor.mandi}
                        </p>
                      </div>

                      <div className="space-y-0.5">
                        <span className="text-xs text-[#5A5E64] block">Reefer Vehicle No.</span>
                        <p className="font-mono-nums font-medium text-[#11140F]">
                          {dispatchVehicle}
                        </p>
                      </div>

                      <div className="space-y-0.5">
                        <span className="text-xs text-[#5A5E64] block">Settlement Rate</span>
                        <p className="font-mono-nums font-medium text-[#11140F]">
                          {dispatchPrice
                            ? `₹${Number(dispatchPrice).toLocaleString('en-IN')} / qtl`
                            : 'Settled'}
                        </p>
                      </div>

                      <div className="space-y-0.5">
                        <span className="text-xs text-[#5A5E64] block">Wholesale Buyer</span>
                        <p className="font-medium text-[#11140F] break-words">{dispatchBuyer}</p>
                      </div>

                      <div className="space-y-0.5">
                        <span className="text-xs text-[#5A5E64] block">
                          Gross Settlement Value
                        </span>
                        <p className="font-mono-nums text-base font-semibold text-[#0B5D2A]">
                          ₹{dispatchGross.toLocaleString('en-IN')}
                        </p>
                      </div>
                    </div>
                  </>
                ) : (
                  <p className="px-4 py-3 text-sm text-[#5A5E64]">
                    This lot is currently monitored in {batch.mandi || 'Hubballi APMC'} cold
                    storage ({getStatusLabel(batch.status)}). Live reefer corridor telemetry and
                    settlement details activate upon market dispatch.
                  </p>
                )}
              </div>

              {/* APMC Inspector Notes */}
              {batch.inspectorNotes && (
                <div className="rounded-lg border border-[#E5E7E7] border-l-2 border-l-[#0B5D2A] bg-[#F7F8F5] px-4 py-3 text-xs text-[#11140F]">
                  <span className="font-semibold text-[#11140F]">APMC Inspector Notes: </span>
                  <span className="text-[#5A5E64]">{batch.inspectorNotes}</span>
                </div>
              )}
            </div>
          </section>

          {/* D. Clean Vertical Batch Activity History */}
          <section className="border-t border-[#E5E7E7] px-6 py-5">
            <h2 className="text-sm font-semibold text-[#11140F] mb-4">
              Batch Activity History
            </h2>

            <div className="relative pl-6 space-y-5 before:content-[''] before:absolute before:left-[7px] before:top-2 before:bottom-2 before:w-px before:bg-[#E5E7E7]">
              {history.map((item, idx) => {
                const syncTime = formatTraceTimestamp(
                  resolveHistorySourceTime(idx, item, batch, dispatchDetails)
                );
                return (
                  <div
                    key={idx}
                    className="relative flex flex-col sm:flex-row sm:items-start sm:justify-between gap-1 sm:gap-4"
                  >
                    <span
                      className={`absolute -left-6 top-0.5 w-4 h-4 rounded-full flex items-center justify-center border ${
                        item.completed
                          ? 'bg-[#0B5D2A] border-[#0B5D2A] text-white'
                          : 'bg-white border-[#D5D9D6] text-[#8E9490]'
                      }`}
                    >
                      {item.completed && <Check className="w-2.5 h-2.5" strokeWidth={2.5} />}
                    </span>

                    <div className="min-w-0 space-y-0.5">
                      <h3
                        className={`text-sm font-semibold ${
                          item.completed ? 'text-[#11140F]' : 'text-[#747C6B]'
                        }`}
                      >
                        {item.title}
                      </h3>
                      <p className="text-[13px] text-[#5A5E64] leading-relaxed">{item.detail}</p>
                      {item.actor && (
                        <p className="text-xs text-[#747C6B] pt-0.5">{item.actor}</p>
                      )}
                    </div>

                    <span className="text-xs font-mono-nums text-[#5A5E64] shrink-0 sm:pt-0.5">
                      {syncTime}
                    </span>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Official Print Verification Footer */}
          <div className="print-only border-t border-[#E5E7E7] px-6 py-4 text-xs text-[#5A5E64]">
            <div className="flex items-center justify-between gap-4">
              <span>
                Verified Digital Record · Hubballi–Dharwad APMC Cold Terminal (WH-HUB-01)
              </span>
              <span className="font-mono-nums">
                Printed on {formatTraceTimestamp(new Date().toISOString())}
              </span>
            </div>
          </div>
        </article>
      )}
    </div>
  );
}
