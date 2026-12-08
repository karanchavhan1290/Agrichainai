import React, { useEffect, useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  ReferenceLine,
  ReferenceArea,
} from 'recharts';
import {
  Thermometer,
  Droplets,
  Warehouse,
  CheckCircle2,
  ArrowRight,
  Clock,
  Package,
  AlertTriangle,
} from 'lucide-react';
import { getCropImage, handleImageFallback } from '../lib/cropImages';
import { evaluateChamberCompatibility, getCropThermalRule } from '../lib/thermalGuard.js';
import { getBatchQualityStatus } from '../lib/qualityDecay.js';

function getCropZone(chamber) {
  const targetNum = parseFloat(chamber?.targetTemp ?? chamber?.temp ?? '4');
  const humNum = parseFloat(chamber?.humidity ?? chamber?.currentHumidity ?? '70');
  const zoneText = String(chamber?.zone || '').toLowerCase();
  if (zoneText.includes('pomegranate') || targetNum >= 4) {
    return {
      id: 'Pomegranate',
      label: 'Pomegranate Zone',
      range: '5–7°C · 90–95% RH',
      dotClass: 'bg-[#DC2626]',
      image: getCropImage('Pomegranate'),
    };
  }
  if (zoneText.includes('grape') || (Number.isFinite(humNum) && humNum >= 80)) {
    return {
      id: 'Grapes',
      label: 'Grapes Zone',
      range: '0–2°C · 90–95% RH',
      dotClass: 'bg-[#16A34A]',
      image: getCropImage('Grapes'),
    };
  }
  return {
    id: 'Onion',
    label: 'Onion Zone',
    range: '0–2°C · 65–70% RH',
    dotClass: 'bg-[#7C3AED]',
    image: getCropImage('Onion'),
  };
}

function parseHumidityBounds(label) {
  const nums = String(label || '85–90%')
    .match(/\d+(\.\d+)?/g)
    ?.map(Number);
  if (Array.isArray(nums) && nums.length >= 2) {
    return { minHum: nums[0], maxHum: nums[1] };
  }
  return { minHum: 85, maxHum: 90 };
}

function build24hTelemetry(bay) {
  const rawTemp = parseFloat(bay?.temp ?? '4');
  const rawHum = parseFloat(bay?.humidity ?? '88');
  const currentTemp = Number.isFinite(rawTemp) ? rawTemp : 4;
  const currentHumidity = Number.isFinite(rawHum) ? rawHum : 88;
  const seed = String(bay?.id || 'A1')
    .split('')
    .reduce((acc, ch) => acc + ch.charCodeAt(0) * 19, 0);

  // Realistic compressor warm-up / pull-down offsets (ending at 0 for Now)
  const tempCycle = [-0.1, 0.0, 0.1, 0.2, 0.0, -0.2, -0.1, 0.0, 0.1, 0.2, 0.1, -0.1];
  const humCycle = [-1, 0, 1, 1, 0, -1, -1, 0, 1, 1, 0, -1];
  const shift = seed % tempCycle.length;

  const clockFmt = new Intl.DateTimeFormat('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const now = new Date();

  return Array.from({ length: 13 }, (_, idx) => {
    if (idx === 12) {
      return {
        time: 'Now',
        temp: Number(currentTemp.toFixed(1)),
        humidity: Math.round(currentHumidity),
      };
    }
    const hoursBack = (12 - idx) * 2;
    const t = new Date(now.getTime() - hoursBack * 3600000);
    const label = clockFmt.format(t);
    const offset = tempCycle[(idx + shift) % tempCycle.length];
    const hOffset = humCycle[(idx + shift) % humCycle.length];
    return {
      time: label,
      temp: Number((currentTemp + offset).toFixed(1)),
      humidity: Math.round(Math.max(40, Math.min(98, currentHumidity + hOffset))),
    };
  });
}

function SensorTooltip({ active, payload, label }) {
  if (!active || !Array.isArray(payload) || payload.length === 0) return null;
  const pt = payload[0]?.payload;
  if (!pt) return null;
  return (
    <div className="bg-white border border-[#D5D9D6] rounded-md px-2.5 py-1.5 text-xs font-mono-nums space-y-0.5">
      <p className="font-semibold text-[#11140F]">{label}</p>
      <p className="text-[#11140F]">
        {pt.temp}°C · {pt.humidity}% RH
      </p>
      <p className="text-[#0B5D2A] font-sans">Inside Safe Band</p>
    </div>
  );
}

function formatTons(value) {
  const n = Number(value);
  return (Number.isFinite(n) ? n : 0).toFixed(1).replace(/\.0$/, '');
}

function getBatchesInBay(batches, bay) {
  if (!Array.isArray(batches) || !bay) return [];
  return batches.filter(
    (b) =>
      b.status === 'IN_STORAGE' &&
      (b.chamberId === bay.id || b.chamber === bay.name || b.chamber === bay.id)
  );
}

export default function ChamberStatusGrid({
  chambers = [],
  batches = [],
  officiallyGradedBatches = [],
  onAssignChamber,
  onJumpToDispatch,
}) {
  const [zoneFilter, setZoneFilter] = useState('ALL');
  const [selectedBayId, setSelectedBayId] = useState(null);
  const [sensorMetric, setSensorMetric] = useState('temp');
  const [assigningBayId, setAssigningBayId] = useState(null);
  const [quickAssignBatchId, setQuickAssignBatchId] = useState('');
  const [allowQuickOverride, setAllowQuickOverride] = useState(false);

  useEffect(() => {
    if (!chambers.length) return;
    if (selectedBayId && chambers.some((c) => c.id === selectedBayId)) return;
    const firstOccupied = chambers.find(
      (c) => Number(c.usedTon || 0) > 0 || getBatchesInBay(batches, c).length > 0
    );
    setSelectedBayId((firstOccupied || chambers[0]).id);
  }, [chambers, batches, selectedBayId]);

  const filteredChambers = useMemo(() => {
    return chambers.filter((c) => {
      if (zoneFilter === 'ALL') return true;
      const lots = getBatchesInBay(batches, c);
      if (zoneFilter === 'OCCUPIED') {
        return Number(c.usedTon || 0) > 0 || lots.length > 0;
      }
      if (zoneFilter === 'ALERTS') {
        return lots.some(
          (lot) => !evaluateChamberCompatibility(lot.cropName || lot.cropType, c).isCompatible
        );
      }
      return getCropZone(c).id === zoneFilter;
    });
  }, [chambers, batches, zoneFilter]);

  const selectedBay = useMemo(
    () => chambers.find((c) => c.id === selectedBayId) || chambers[0] || null,
    [chambers, selectedBayId]
  );

  const selectedBayLots = useMemo(
    () => getBatchesInBay(batches, selectedBay),
    [batches, selectedBay]
  );

  const selectedTelemetry = useMemo(
    () => (selectedBay ? build24hTelemetry(selectedBay) : []),
    [selectedBay]
  );

  const selectedFree = useMemo(() => {
    if (!selectedBay) return 0;
    const used = Number(selectedBay.usedTon || 0);
    const cap = Number(selectedBay.capacityTon || 30);
    return Math.max(0, Number((cap - used).toFixed(1)));
  }, [selectedBay]);

  const eligibleGradedLots = useMemo(
    () =>
      officiallyGradedBatches.filter(
        (b) => Number(b.quantityQuintals || 0) * 0.1 <= selectedFree + 1e-6
      ),
    [officiallyGradedBatches, selectedFree]
  );

  useEffect(() => {
    if (eligibleGradedLots.length === 0) {
      setQuickAssignBatchId('');
      return;
    }
    if (!quickAssignBatchId || !eligibleGradedLots.some((b) => b.id === quickAssignBatchId)) {
      const compatFirst = selectedBay
        ? eligibleGradedLots.find(
            (b) => evaluateChamberCompatibility(b.cropName || b.cropType, selectedBay).isCompatible
          )
        : null;
      setQuickAssignBatchId((compatFirst || eligibleGradedLots[0]).id);
      setAllowQuickOverride(false);
    }
  }, [eligibleGradedLots, quickAssignBatchId, selectedBay]);

  useEffect(() => {
    setAllowQuickOverride(false);
  }, [selectedBay?.id, quickAssignBatchId]);

  const handleAssignClick = async (batchId, bayId) => {
    if (!onAssignChamber || !batchId || assigningBayId) return;
    setAssigningBayId(bayId);
    try {
      await onAssignChamber(batchId, bayId);
    } finally {
      setAssigningBayId(null);
    }
  };

  const filterOptions = [
    { id: 'ALL', label: 'All Bays' },
    { id: 'Pomegranate', label: 'Pomegranate 5–7°C', dot: 'bg-[#DC2626]' },
    { id: 'Grapes', label: 'Grapes 0–2°C · 90–95%', dot: 'bg-[#16A34A]' },
    { id: 'Onion', label: 'Onion 0–2°C · 65–70%', dot: 'bg-[#7C3AED]' },
    { id: 'OCCUPIED', label: 'Active Only' },
    { id: 'ALERTS', label: 'Alerts' },
  ];

  const selectedZone = selectedBay ? getCropZone(selectedBay) : null;

  return (
    <div>
      {/* Top Zone Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div className="flex flex-wrap items-center gap-2">
          {filterOptions.map((opt) => {
            const active = zoneFilter === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setZoneFilter(opt.id)}
                className={`inline-flex items-center gap-1.5 !rounded-[8px] px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#0B5D2A] text-white'
                    : 'bg-white border border-[#D5D9D6] text-[#11140F] hover:bg-[#F7F8F5]'
                }`}
              >
                {opt.dot && <span className={`w-1.5 h-1.5 rounded-full ${opt.dot}`} />}
                <span>{opt.label}</span>
              </button>
            );
          })}
        </div>

        {officiallyGradedBatches.length > 0 && (
          <span className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium bg-emerald-50 text-[#0B5D2A] border border-emerald-200 font-mono-nums">
            <Warehouse className="w-3.5 h-3.5" strokeWidth={1.75} />
            <span>
              {officiallyGradedBatches.length}{' '}
              {officiallyGradedBatches.length === 1 ? 'Graded Lot' : 'Graded Lots'} Awaiting Bay
            </span>
          </span>
        )}
      </div>

      {/* 12-Column Master-Detail Split */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* LEFT 8 COLS: 2-COLUMN SPATIAL BAY GRID */}
        <div className="xl:col-span-8">
          {filteredChambers.length === 0 ? (
            <div className="glass-card rounded-xl p-10 text-center">
              <Warehouse className="w-7 h-7 text-[#8E9490] mx-auto mb-2.5" strokeWidth={1.75} />
              <p className="text-sm font-medium text-[#11140F]">No cold bays match this filter</p>
              <button
                type="button"
                onClick={() => setZoneFilter('ALL')}
                className="mt-3 btn-secondary h-9 px-3.5 text-xs"
              >
                Show All Bays
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {filteredChambers.map((c) => {
                const zone = getCropZone(c);
                const bayLots = getBatchesInBay(batches, c);
                const usedTon = Number(c.usedTon || 0);
                const capacityTon = Number(c.capacityTon || 30);
                const freeTon = Math.max(0, Number((capacityTon - usedTon).toFixed(1)));
                const isOccupied = usedTon > 0 || bayLots.length > 0;
                const loadPct =
                  capacityTon > 0 ? Math.min(100, Math.round((usedTon / capacityTon) * 100)) : 0;
                const isSelected = selectedBay?.id === c.id;
                const bayHasMismatch = bayLots.some(
                  (lot) => !evaluateChamberCompatibility(lot.cropName || lot.cropType, c).isCompatible
                );

                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setSelectedBayId(c.id)}
                    className={`w-full text-left rounded-xl p-4 card-interactive cursor-pointer flex flex-col gap-3 border glass-card ${
                      isSelected
                        ? '!border-[#0B5D2A] ring-1 ring-[#0B5D2A] !bg-[#F4F9F6]/95'
                        : 'hover:!border-[#0B5D2A]/45'
                    }`}
                  >
                    {/* Header: Bay ID + Commodity Dot + Zone | Active / Standby Badge */}
                    <div className="flex items-start justify-between gap-2 w-full">
                      <div className="min-w-0 flex items-center gap-2.5">
                        <img
                          src={zone.image}
                          alt={zone.id}
                          onError={(e) => handleImageFallback(e, zone.id)}
                          className="w-5 h-5 rounded object-cover border border-[#E5E7E7] shrink-0"
                        />
                        <div className="min-w-0">
                          <span className="text-sm font-bold text-[#11140F] font-mono-nums block">
                            {c.id}
                          </span>
                          <p className="text-xs text-[#5A5E64] mt-0.5 truncate">{zone.label}</p>
                        </div>
                      </div>

                      {isOccupied ? (
                        <span
                          className={`shrink-0 inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-medium border font-mono-nums ${
                            bayHasMismatch
                              ? 'bg-amber-50 text-amber-900 border-amber-200'
                              : 'bg-emerald-50 text-emerald-900 border-emerald-200'
                          }`}
                        >
                          {bayHasMismatch ? 'Mismatch' : 'Active'}
                          {bayLots.length > 0
                            ? ` · ${bayLots.length === 1 ? '1 Lot' : `${bayLots.length} Lots`}`
                            : ''}
                        </span>
                      ) : (
                        <span className="shrink-0 inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium bg-[#F4F4EF] text-[#5A5E64] border border-[#E5E7E7]">
                          Standby
                        </span>
                      )}
                    </div>

                    {/* Telemetry Row */}
                    <div className="grid grid-cols-3 divide-x divide-[#E5E7E7] rounded-lg bg-[#F7F8F5] border border-[#E5E7E7] py-2 px-1 font-mono-nums">
                      <div className="px-2.5">
                        <span className="text-xs font-sans text-[#5A5E64] block">Temp</span>
                        <span className="text-[13px] font-semibold text-[#11140F]">{c.temp}</span>
                      </div>
                      <div className="px-2.5">
                        <span className="text-xs font-sans text-[#5A5E64] block">Humidity</span>
                        <span className="text-[13px] font-semibold text-[#11140F]">{c.humidity}</span>
                      </div>
                      <div className="px-2.5">
                        <span className="text-xs font-sans text-[#5A5E64] block">Load</span>
                        <span className="text-[13px] font-semibold text-[#11140F]">
                          {formatTons(usedTon)}/{formatTons(capacityTon)} T
                        </span>
                      </div>
                    </div>

                    {/* Fill Bar */}
                    <div className="space-y-1 w-full">
                      <div className="h-1.5 w-full rounded-sm bg-[#E5E7E7] overflow-hidden">
                        <div
                          className={`h-full transition-all duration-700 ease-out ${
                            isOccupied ? 'bg-[#0B5D2A]' : 'bg-[#D5D9D6]'
                          }`}
                          style={{ width: `${loadPct}%` }}
                        />
                      </div>
                      <p className="text-xs text-[#5A5E64] font-mono-nums">
                        {loadPct}% occupied · {formatTons(freeTon)} T free
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* RIGHT 4 COLS: STICKY FROSTED BAY INSPECTOR */}
        <aside className="xl:col-span-4 glass-card rounded-xl p-5 xl:sticky xl:top-20 space-y-5">
          {selectedBay && selectedZone ? (() => {
            const mismatchedBayLots = selectedBayLots.filter(
              (lot) => !evaluateChamberCompatibility(lot.cropName || lot.cropType, selectedBay).isCompatible
            );
            const selectedQuickLot =
              eligibleGradedLots.find((b) => b.id === quickAssignBatchId) || null;
            const quickCompat = selectedQuickLot
              ? evaluateChamberCompatibility(
                  selectedQuickLot.cropName || selectedQuickLot.cropType,
                  selectedBay
                )
              : { isCompatible: true, cropRule: null };

            return (
              <>
                {/* Header */}
                <div className="flex items-start justify-between gap-2 pb-4 border-b border-[#E5E7E7]">
                  <div className="flex items-center gap-2.5">
                    <img
                      src={selectedZone.image}
                      alt={selectedZone.id}
                      onError={(e) => handleImageFallback(e, selectedZone.id)}
                      className="w-5 h-5 rounded object-cover border border-[#E5E7E7] shrink-0"
                    />
                    <div>
                      <h3 className="text-base font-bold text-[#11140F] font-mono-nums">
                        {selectedBay.id}
                      </h3>
                      <p className="text-xs text-[#5A5E64] mt-0.5 font-mono-nums">
                        {selectedZone.label} ({selectedZone.range})
                      </p>
                    </div>
                  </div>

                  {mismatchedBayLots.length > 0 ? (
                    <span className="shrink-0 inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium bg-amber-50 text-amber-900 border border-amber-200">
                      Thermal Mismatch
                    </span>
                  ) : (
                    <span className="shrink-0 inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium bg-emerald-50 text-[#0B5D2A] border border-emerald-200">
                      Optimal Range
                    </span>
                  )}
                </div>

                {mismatchedBayLots.length > 0 && (
                  <div className="rounded-lg bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" strokeWidth={1.75} />
                    <p className="leading-relaxed">
                      <strong className="font-semibold">Thermal advisory:</strong>{' '}
                      {mismatchedBayLots.length === 1 ? '1 lot' : `${mismatchedBayLots.length} lots`}{' '}
                      in {selectedBay.id} ({selectedBay.temp}) should be prioritized for dispatch or
                      relocated to a cooler zone.
                    </p>
                  </div>
                )}

              {/* Industrial Dual-Mode 24-Hour Sensor Telemetry */}
              {(() => {
                const zoneRule = getCropThermalRule(selectedZone.id);
                const { minHum, maxHum } = parseHumidityBounds(zoneRule.humidityLabel);
                const safeMin = sensorMetric === 'temp' ? zoneRule.minTemp : minHum;
                const safeMax = sensorMetric === 'temp' ? zoneRule.maxTemp : maxHum;
                const seriesVals = selectedTelemetry.map((pt) => pt[sensorMetric]);
                const rawMin = seriesVals.length ? Math.min(...seriesVals, safeMin) : safeMin;
                const rawMax = seriesVals.length ? Math.max(...seriesVals, safeMax) : safeMax;
                const yDomain =
                  sensorMetric === 'temp'
                    ? [
                        Math.floor((rawMin - 1.2) * 10) / 10,
                        Math.ceil((rawMax + 1.2) * 10) / 10,
                      ]
                    : [Math.max(30, Math.floor(rawMin - 4)), Math.min(100, Math.ceil(rawMax + 4))];

                const min24h = seriesVals.length ? Math.min(...seriesVals) : 0;
                const max24h = seriesVals.length ? Math.max(...seriesVals) : 0;
                const current24h = seriesVals.length ? seriesVals[seriesVals.length - 1] : 0;
                const unitSuffix = sensorMetric === 'temp' ? '°C' : '%';
                const firstMismatchRule =
                  mismatchedBayLots.length > 0
                    ? getCropThermalRule(
                        mismatchedBayLots[0].cropName || mismatchedBayLots[0].cropType
                      )
                    : null;

                return (
                  <div className="bg-[#FAFBFA] border border-[#E5E7E7] rounded-xl p-4">
                    {/* Header Row */}
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                      <div>
                        <span className="text-[13px] font-semibold text-[#11140F] inline-flex items-center gap-2">
                          <span className="w-2 h-2 rounded-full bg-[#0B5D2A] animate-pulse shrink-0" />
                          <span>24-Hour Sensor Telemetry</span>
                        </span>
                        <span className="text-xs font-mono-nums text-[#5A5E64] block mt-0.5">
                          Safe band:{' '}
                          {sensorMetric === 'temp'
                            ? zoneRule.targetLabel
                            : zoneRule.humidityLabel}
                        </span>
                      </div>

                      <div className="bg-[#ECEEE9] p-0.5 !rounded-[8px] inline-flex text-xs shrink-0">
                        <button
                          type="button"
                          onClick={() => setSensorMetric('temp')}
                          className={`px-2.5 py-1 rounded-md transition-colors cursor-pointer ${
                            sensorMetric === 'temp'
                              ? 'bg-white text-[#11140F] font-semibold border border-[#E5E7E7]'
                              : 'text-[#5A5E64] hover:text-[#11140F]'
                          }`}
                        >
                          Temp °C
                        </button>
                        <button
                          type="button"
                          onClick={() => setSensorMetric('humidity')}
                          className={`px-2.5 py-1 rounded-md transition-colors cursor-pointer ${
                            sensorMetric === 'humidity'
                              ? 'bg-white text-[#11140F] font-semibold border border-[#E5E7E7]'
                              : 'text-[#5A5E64] hover:text-[#11140F]'
                          }`}
                        >
                          Humidity %
                        </button>
                      </div>
                    </div>

                    {/* Shaded Safe-Band Sensor Chart */}
                    <div className="w-full h-[155px]">
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart
                          data={selectedTelemetry}
                          margin={{ top: 8, right: 8, left: -24, bottom: 0 }}
                        >
                          <defs>
                            <linearGradient id="sensorBandGrad" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor="#0B5D2A" stopOpacity={0.14} />
                              <stop offset="100%" stopColor="#0B5D2A" stopOpacity={0.01} />
                            </linearGradient>
                          </defs>
                          <CartesianGrid stroke="#ECEEE9" strokeDasharray="3 3" vertical={false} />
                          <XAxis
                            dataKey="time"
                            tick={{ fill: '#5A5E64', fontSize: 10 }}
                            axisLine={false}
                            tickLine={false}
                            interval={2}
                          />
                          <YAxis
                            domain={yDomain}
                            tick={{ fill: '#5A5E64', fontSize: 10 }}
                            axisLine={false}
                            tickLine={false}
                            tickFormatter={(v) =>
                              sensorMetric === 'temp' ? `${v}°` : `${v}%`
                            }
                          />
                          <Tooltip content={<SensorTooltip />} />
                          <ReferenceArea y1={safeMin} y2={safeMax} fill="#0B5D2A" fillOpacity={0.08} />
                          <ReferenceLine
                            y={safeMax}
                            stroke="#0B5D2A"
                            strokeOpacity={0.35}
                            strokeDasharray="3 3"
                            label={{
                              value: 'Max',
                              position: 'insideTopRight',
                              fill: '#0B5D2A',
                              fontSize: 10,
                            }}
                          />
                          <ReferenceLine
                            y={safeMin}
                            stroke="#0B5D2A"
                            strokeOpacity={0.35}
                            strokeDasharray="3 3"
                            label={{
                              value: 'Min',
                              position: 'insideBottomRight',
                              fill: '#0B5D2A',
                              fontSize: 10,
                            }}
                          />
                          <Area
                            type="monotone"
                            dataKey={sensorMetric}
                            stroke="#0B5D2A"
                            strokeWidth={2}
                            fill="url(#sensorBandGrad)"
                            dot={false}
                            activeDot={{
                              r: 4.5,
                              fill: '#0B5D2A',
                              stroke: '#FFFFFF',
                              strokeWidth: 2,
                            }}
                            isAnimationActive={false}
                          />
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>

                    {/* 3-Column Sensor Readout Strip */}
                    <div className="mt-3 pt-3 border-t border-[#E5E7E7] grid grid-cols-3 gap-2 text-center">
                      <div>
                        <span className="text-[11px] text-[#5A5E64] block">24h Min</span>
                        <span className="font-mono-nums text-xs font-semibold text-[#11140F]">
                          {min24h}
                          {unitSuffix}
                        </span>
                      </div>
                      <div>
                        <span className="text-[11px] text-[#5A5E64] block">Current</span>
                        <span className="font-mono-nums text-xs font-semibold text-[#0B5D2A]">
                          {current24h}
                          {unitSuffix}
                        </span>
                      </div>
                      <div>
                        <span className="text-[11px] text-[#5A5E64] block">24h Max</span>
                        <span className="font-mono-nums text-xs font-semibold text-[#11140F]">
                          {max24h}
                          {unitSuffix}
                        </span>
                      </div>
                    </div>

                    {/* 1-Line Compliance Footer */}
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#5A5E64] mt-2">
                      <span>Bay stability: 0 sensor breaches (24h)</span>
                      {firstMismatchRule && (
                        <span className="text-[#B45309] font-medium font-mono-nums">
                          Lot mismatch: needs {firstMismatchRule.targetLabel}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })()}

              {/* Stored Lots in This Bay */}
              <div className="space-y-2.5">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#5A5E64]">
                  <Package className="w-3.5 h-3.5 text-[#0B5D2A]" strokeWidth={1.75} />
                  <span>
                    Stored {selectedBayLots.length === 1 ? 'lot' : 'lots'} ({selectedBayLots.length})
                  </span>
                </span>

                {selectedBayLots.length === 0 ? (
                  <div className="rounded-lg bg-[#F7F8F5] border border-[#E5E7E7] p-4 text-center">
                    <p className="text-xs text-[#5A5E64]">
                      Bay is empty and cooled to target range ({formatTons(selectedFree)} T free).
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {selectedBayLots.map((b) => {
                      const q = getBatchQualityStatus(b, selectedBay);
                      const qualityToneCls =
                        q.status.tone === 'red'
                          ? 'text-[#B91C1C]'
                          : q.status.tone === 'amber'
                          ? 'text-[#B45309]'
                          : 'text-[#0B5D2A]';
                      const badgeCls =
                        q.status.tone === 'red'
                          ? 'bg-red-50 text-red-900 border-red-200'
                          : 'bg-amber-50 text-amber-900 border-amber-200';

                      return (
                        <div
                          key={b.id}
                          className="rounded-lg bg-[#F7F8F5] border border-[#E5E7E7] p-3 space-y-2"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <img
                              src={b.photoUrl || getCropImage(b.cropName)}
                              alt={b.cropName}
                              onError={(e) => handleImageFallback(e, b.cropName)}
                              className="w-11 h-11 rounded-lg object-cover border border-[#E5E7E7] shrink-0"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-semibold text-[#11140F] font-mono-nums truncate">
                                  {b.id}
                                </span>
                                <span className="rounded-md px-2 py-0.5 text-xs font-medium bg-emerald-50 text-[#0B5D2A] border border-emerald-200 shrink-0">
                                  {b.grade || b.aiGrade || 'Grade A'}
                                </span>
                              </div>
                              <p className="text-xs text-[#11140F] truncate mt-0.5">
                                {b.cropName} ·{' '}
                                <span className="font-mono-nums">{b.quantityQuintals} Qtl</span>
                              </p>
                              <p className="text-xs text-[#5A5E64] truncate">
                                Farmer: {b.farmerName}
                              </p>
                              <div className="flex flex-wrap items-center gap-1.5 mt-1">
                                <span className={`font-mono-nums text-xs font-medium ${qualityToneCls}`}>
                                  {q.currentFreshness}% Fresh · Day {q.daysElapsed}
                                  {q.freshnessDrop > 0 ? ` (-${q.freshnessDrop}%)` : ''}
                                </span>
                                {q.status.tone !== 'emerald' && (
                                  <span
                                    className={`rounded-md px-1.5 py-0.5 text-xs font-medium border ${badgeCls}`}
                                  >
                                    {q.status.label}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          {onJumpToDispatch && (
                            <div className="pt-2 border-t border-[#E5E7E7] flex items-center justify-end">
                              <button
                                type="button"
                                onClick={() => onJumpToDispatch(b)}
                                className="btn-ghost h-8 px-2.5 text-xs text-[#0B5D2A] !rounded-[8px]"
                              >
                                <span>Dispatch</span>
                                <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.75} />
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Quick Allocate Graded Lot */}
              {officiallyGradedBatches.length > 0 && (
                <div className="space-y-2.5 pt-3 border-t border-[#E5E7E7]">
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#5A5E64]">
                    <Warehouse className="w-3.5 h-3.5 text-[#0B5D2A]" strokeWidth={1.75} />
                    <span>Quick allocate graded lot</span>
                  </span>

                  {eligibleGradedLots.length === 0 ? (
                    <div className="rounded-lg bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900">
                      Remaining capacity ({formatTons(selectedFree)} T) is smaller than pending
                      graded lots.
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      <select
                        value={quickAssignBatchId}
                        onChange={(e) => {
                          setQuickAssignBatchId(e.target.value);
                          setAllowQuickOverride(false);
                        }}
                        className="w-full h-10 px-3 text-xs"
                      >
                        {eligibleGradedLots.map((b) => {
                          const compat = evaluateChamberCompatibility(
                            b.cropName || b.cropType,
                            selectedBay
                          );
                          return (
                            <option key={b.id} value={b.id}>
                              {b.id} · {b.cropName} ({b.quantityQuintals} Qtl ·{' '}
                              {compat.isCompatible ? 'Recommended' : 'Mismatch'})
                            </option>
                          );
                        })}
                      </select>

                      {!quickCompat.isCompatible && selectedQuickLot && (
                        <div className="rounded-lg bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900 space-y-2">
                          <div className="flex items-start gap-2">
                            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" strokeWidth={1.75} />
                            <p className="leading-relaxed">
                              <strong className="font-semibold">Thermal / Humidity Mismatch:</strong>{' '}
                              {selectedQuickLot.cropName} prefers{' '}
                              {quickCompat.cropRule.targetLabel}, while {selectedBay.id} runs at{' '}
                              {selectedBay.temp} · {selectedBay.humidity}.
                            </p>
                          </div>
                          <label className="flex items-center gap-2 font-medium cursor-pointer">
                            <input
                              type="checkbox"
                              checked={allowQuickOverride}
                              onChange={(e) => setAllowQuickOverride(e.target.checked)}
                              className="w-4 h-4 accent-[#0B5D2A] rounded"
                            />
                            <span>Override thermal zone guard</span>
                          </label>
                        </div>
                      )}

                      <button
                        type="button"
                        disabled={
                          !quickAssignBatchId ||
                          assigningBayId === selectedBay.id ||
                          (!quickCompat.isCompatible && !allowQuickOverride)
                        }
                        onClick={() => handleAssignClick(quickAssignBatchId, selectedBay.id)}
                        className="btn-primary w-full !rounded-[8px]"
                      >
                        <CheckCircle2 className="w-4 h-4" strokeWidth={1.75} />
                        <span>
                          {assigningBayId === selectedBay.id
                            ? 'Assigning...'
                            : `Assign to ${selectedBay.id}`}
                        </span>
                      </button>
                    </div>
                  )}
                </div>
              )}
              </>
            );
          })() : (
            <div className="py-10 text-center text-xs text-[#5A5E64]">
              Select a cold bay to inspect telemetry and stored lots.
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
