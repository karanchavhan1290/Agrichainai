import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  ComposedChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import {
  RefreshCw,
  Download,
  Search,
  ArrowRight,
  ShieldCheck,
  AlertTriangle,
  Warehouse,
  MapPin,
  Layers,
  Sprout,
} from 'lucide-react';
import { api } from '../lib/api.js';
import { useAgriStore, getStatusLabel } from '../context/AgriStoreContext.jsx';
import { getCropImage, handleImageFallback } from '../lib/cropImages.js';

const CROP_FILTERS = ['All', 'Pomegranate', 'Onion', 'Grapes'];

const STATUS_FILTERS = [
  { id: 'ALL', label: 'All' },
  { id: 'PENDING_APPROVAL', label: 'Pending' },
  { id: 'GRADED', label: 'Graded' },
  { id: 'IN_STORAGE', label: 'In Storage' },
  { id: 'DISPATCHED', label: 'Dispatched' },
];

function getStatusBadgeClass(status) {
  switch (status) {
    case 'PENDING_APPROVAL':
    case 'PENDING':
      return 'bg-amber-50 text-amber-900 border-amber-200';
    case 'GRADED':
      return 'bg-sky-50 text-sky-900 border-sky-200';
    case 'IN_STORAGE':
      return 'bg-emerald-50 text-emerald-900 border-emerald-200';
    case 'DISPATCHED':
      return 'bg-[#F4F4EF] text-[#5A5E64] border-[#E5E7E7]';
    default:
      return 'bg-[#F4F4EF] text-[#5A5E64] border-[#E5E7E7]';
  }
}

function getCompactStatusText(status) {
  switch (status) {
    case 'IN_STORAGE':
      return 'Stored';
    case 'DISPATCHED':
      return 'Dispatched';
    case 'GRADED':
      return 'Graded';
    case 'PENDING_APPROVAL':
    case 'PENDING':
      return 'Pending';
    default:
      return getStatusLabel(status);
  }
}

function getZoneKey(chamber) {
  const targetNum = parseFloat(chamber?.targetTemp ?? chamber?.temp ?? '4');
  const humNum = parseFloat(chamber?.humidity ?? chamber?.currentHumidity ?? '70');
  const zoneText = String(chamber?.zone || '').toLowerCase();
  if (zoneText.includes('pomegranate') || targetNum >= 4) return 'Pomegranate';
  if (zoneText.includes('grape') || (Number.isFinite(humNum) && humNum >= 80)) return 'Grapes';
  return 'Onion';
}

function formatName(name) {
  if (!name) return '';
  return String(name)
    .trim()
    .split(/\s+/)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function escapeCsvCell(value) {
  const str = String(value ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export default function ManagerAnalyticsPanel() {
  const { batches, chambers, refreshData } = useAgriStore();
  const [analytics, setAnalytics] = useState(null);
  const [loading, setLoading] = useState(true);

  const [cropFilter, setCropFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  const loadAll = async () => {
    setLoading(true);
    try {
      const [analyticsRes] = await Promise.all([
        api.getAnalytics(),
        refreshData ? refreshData() : Promise.resolve(),
      ]);
      setAnalytics(analyticsRes);
    } catch (err) {
      console.error('Failed to load terminal analytics:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const cropScopedBatches = useMemo(() => {
    if (cropFilter === 'All') return batches;
    return batches.filter(
      (b) => (b.cropName || '').toLowerCase() === cropFilter.toLowerCase()
    );
  }, [batches, cropFilter]);

  const cropScopedChambers = useMemo(() => {
    if (cropFilter === 'All') return chambers;
    return chambers.filter((c) => getZoneKey(c) === cropFilter);
  }, [chambers, cropFilter]);

  const kpiMetrics = useMemo(() => {
    const inStorage = cropScopedBatches.filter((b) => b.status === 'IN_STORAGE');
    const dispatched = cropScopedBatches.filter((b) => b.status === 'DISPATCHED');
    const intake = cropScopedBatches.filter(
      (b) => b.status === 'PENDING_APPROVAL' || b.status === 'PENDING' || b.status === 'GRADED'
    );

    const totalSettledValue = dispatched.reduce((sum, b) => {
      const rate = Number(
        b.dispatchDetails?.finalPricePerQuintal || b.finalPricePerQuintal || 0
      );
      const gross = Number(
        b.dispatchDetails?.grossSettlementValue ||
          Math.round(Number(b.quantityQuintals || 0) * rate)
      );
      return sum + gross;
    }, 0);

    const ratedDispatches = dispatched.filter(
      (b) => Number(b.dispatchDetails?.finalPricePerQuintal || b.finalPricePerQuintal || 0) > 0
    );
    const avgRate =
      ratedDispatches.length > 0
        ? Math.round(
            ratedDispatches.reduce(
              (s, b) =>
                s + Number(b.dispatchDetails?.finalPricePerQuintal || b.finalPricePerQuintal || 0),
              0
            ) / ratedDispatches.length
          )
        : 0;

    const storedTonsFromChambers = cropScopedChambers.reduce(
      (s, c) => s + Number(c.usedTon || 0),
      0
    );
    const totalCapacityTons = cropScopedChambers.reduce(
      (s, c) => s + Number(c.capacityTon || 30),
      0
    );
    const activeBays = cropScopedChambers.filter((c) => Number(c.usedTon || 0) > 0).length;
    const totalBays = cropScopedChambers.length;
    const utilizationPct =
      totalCapacityTons > 0 ? Math.round((storedTonsFromChambers / totalCapacityTons) * 100) : 0;

    const safeCount = inStorage.filter((b) => Number(b.shelfLifeDays || 0) > 30).length;
    const moderateCount = inStorage.filter(
      (b) => Number(b.shelfLifeDays || 0) > 15 && Number(b.shelfLifeDays || 0) <= 30
    ).length;
    const spoilageAlertCount = inStorage.filter((b) => Number(b.shelfLifeDays || 0) <= 15).length;

    return {
      totalSettledValue,
      avgRate,
      dispatchedCount: dispatched.length,
      inStorageCount: inStorage.length,
      intakeCount: intake.length,
      storedTons: storedTonsFromChambers,
      totalCapacityTons,
      activeBays,
      totalBays,
      utilizationPct,
      safeCount,
      moderateCount,
      spoilageAlertCount,
    };
  }, [cropScopedBatches, cropScopedChambers]);

  const commodityTonnageData = useMemo(() => {
    const crops = ['Pomegranate', 'Onion', 'Grapes'];
    return crops.map((cropName) => {
      const matching = batches.filter(
        (b) => (b.cropName || '').toLowerCase() === cropName.toLowerCase()
      );
      const inStorageTons = matching
        .filter((b) => b.status === 'IN_STORAGE')
        .reduce((s, b) => s + Number(b.quantityQuintals || 0) / 10, 0);
      const dispatchedTons = matching
        .filter((b) => b.status === 'DISPATCHED')
        .reduce((s, b) => s + Number(b.quantityQuintals || 0) / 10, 0);
      return {
        crop: cropName,
        inStorage: Number(inStorageTons.toFixed(1)),
        dispatched: Number(dispatchedTons.toFixed(1)),
      };
    });
  }, [batches]);

  const trendData = useMemo(() => {
    const handledTons = Number(
      cropScopedBatches
        .filter((b) => b.status === 'IN_STORAGE' || b.status === 'DISPATCHED')
        .reduce((s, b) => s + Number(b.quantityQuintals || 0) / 10, 0)
        .toFixed(1)
    );
    const latestRate = kpiMetrics.avgRate > 0 ? kpiMetrics.avgRate : 2450;

    if (
      cropFilter === 'All' &&
      Array.isArray(analytics?.volumePriceTrends) &&
      analytics.volumePriceTrends.length > 0
    ) {
      return analytics.volumePriceTrends.map((pt, idx, arr) =>
        idx === arr.length - 1
          ? {
              ...pt,
              volumeTon: handledTons > 0 ? handledTons : pt.volumeTon,
              avgPrice: latestRate,
            }
          : pt
      );
    }

    const baseRate = cropFilter === 'Onion' ? 2500 : cropFilter === 'Grapes' ? 6800 : 8200;
    const baseVol = Math.max(2.0, Number((handledTons * 0.55).toFixed(1)));
    const todayVol = handledTons > 0 ? handledTons : Number((baseVol * 1.15).toFixed(1));
    const dayPoints = [
      { day: 'Day 1', ratio: 0.42, priceDelta: -150 },
      { day: 'Day 5', ratio: 0.54, priceDelta: -100 },
      { day: 'Day 10', ratio: 0.65, priceDelta: -40 },
      { day: 'Day 15', ratio: 0.76, priceDelta: 30 },
      { day: 'Day 20', ratio: 0.85, priceDelta: 90 },
      { day: 'Day 25', ratio: 0.93, priceDelta: 140 },
      { day: 'Today', ratio: 1.0, priceDelta: null },
    ];
    return dayPoints.map((pt) => ({
      day: pt.day,
      volumeTon: Number(Math.max(0.8, todayVol * pt.ratio).toFixed(1)),
      avgPrice: pt.priceDelta === null ? latestRate : baseRate + pt.priceDelta,
    }));
  }, [analytics, cropFilter, cropScopedBatches, kpiMetrics.avgRate]);

  const subsidyAndMix = useMemo(() => {
    const subsidySaved = cropScopedBatches.reduce((sum, b) => {
      const qtl = Number(b.quantityQuintals || 0);
      const months = Math.max(1, Number(b.durationMonths || 1));
      const perLotSubsidy = b.monthlyRent
        ? Number(b.monthlyRent) * months
        : Math.round(qtl * months * 125);
      return sum + perLotSubsidy;
    }, 0);

    const avgFreshness =
      cropScopedBatches.length > 0
        ? Math.round(
            cropScopedBatches.reduce(
              (sum, b) => sum + Number(b.freshnessScore ?? 90),
              0
            ) / cropScopedBatches.length
          )
        : 0;

    const mix = [
      { key: 'Pomegranate', label: 'Pomegranate', dot: 'bg-[#DC2626]' },
      { key: 'Onion', label: 'Onion', dot: 'bg-[#7C3AED]' },
      { key: 'Grapes', label: 'Grapes', dot: 'bg-[#16A34A]' },
    ].map((item) => {
      const matching = cropScopedBatches.filter(
        (b) => (b.cropName || '').toLowerCase() === item.key.toLowerCase()
      );
      const tons = matching.reduce((s, b) => s + Number(b.quantityQuintals || 0) / 10, 0);
      return {
        ...item,
        lots: matching.length,
        tons: Number(tons.toFixed(1)),
      };
    });

    return { subsidySaved, avgFreshness, mix };
  }, [cropScopedBatches]);

  const registerBatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return cropScopedBatches.filter((b) => {
      if (statusFilter !== 'ALL') {
        if (statusFilter === 'PENDING_APPROVAL') {
          if (b.status !== 'PENDING_APPROVAL' && b.status !== 'PENDING') return false;
        } else if (b.status !== statusFilter) {
          return false;
        }
      }

      if (!q) return true;
      const buyer = (b.dispatchDetails?.buyerName || b.buyerName || '').toLowerCase();
      const mandi = (
        b.dispatchDetails?.destinationMandi ||
        b.destinationMandi ||
        b.mandi ||
        ''
      ).toLowerCase();
      return (
        (b.id || '').toLowerCase().includes(q) ||
        (b.farmerName || '').toLowerCase().includes(q) ||
        (b.cropName || '').toLowerCase().includes(q) ||
        buyer.includes(q) ||
        mandi.includes(q)
      );
    });
  }, [cropScopedBatches, statusFilter, searchQuery]);

  const coldZones = useMemo(() => {
    const zones = [
      { key: 'Pomegranate', label: 'Pomegranate Zone (5–7°C)', dot: 'bg-[#DC2626]', bar: 'bg-[#DC2626]' },
      { key: 'Grapes', label: 'Grapes Zone (0–2°C · 90–95%)', dot: 'bg-[#16A34A]', bar: 'bg-[#16A34A]' },
      { key: 'Onion', label: 'Onion Zone (0–2°C)', dot: 'bg-[#7C3AED]', bar: 'bg-[#7C3AED]' },
    ];
    return zones.map((z) => {
      const matching = chambers.filter((c) => getZoneKey(c) === z.key);
      const used = matching.reduce((s, c) => s + Number(c.usedTon || 0), 0);
      const cap = matching.reduce((s, c) => s + Number(c.capacityTon || 0), 0);
      const pct = cap > 0 ? Math.min(100, Math.round((used / cap) * 100)) : 0;
      return { ...z, used: Number(used.toFixed(1)), cap, pct };
    });
  }, [chambers]);

  const topMandis = useMemo(() => {
    const map = new Map();
    cropScopedBatches
      .filter((b) => b.status === 'DISPATCHED')
      .forEach((b) => {
        const mandi =
          b.dispatchDetails?.destinationMandi || b.destinationMandi || 'Karnataka APMC';
        const qtl = Number(b.quantityQuintals || 0);
        const rate = Number(
          b.dispatchDetails?.finalPricePerQuintal || b.finalPricePerQuintal || 0
        );
        const gross = Number(
          b.dispatchDetails?.grossSettlementValue || Math.round(qtl * rate)
        );
        const prev = map.get(mandi) || { mandi, lots: 0, tons: 0, value: 0 };
        prev.lots += 1;
        prev.tons += qtl / 10;
        prev.value += gross;
        map.set(mandi, prev);
      });
    return Array.from(map.values()).sort((a, b) => b.value - a.value);
  }, [cropScopedBatches]);

  const handleExportCsv = () => {
    const headers = [
      'Batch ID',
      'Crop',
      'Farmer',
      'Status',
      'Weight Qtl',
      'Official Grade',
      'Cold Bay',
      'Destination Mandi',
      'Gross Settlement INR',
    ];
    const rows = registerBatches.map((b) => {
      const rate = Number(
        b.dispatchDetails?.finalPricePerQuintal || b.finalPricePerQuintal || 0
      );
      const gross =
        b.status === 'DISPATCHED'
          ? Number(
              b.dispatchDetails?.grossSettlementValue ||
                Math.round(Number(b.quantityQuintals || 0) * rate)
            )
          : '';
      const mandi =
        b.dispatchDetails?.destinationMandi || b.destinationMandi || b.mandi || '';
      return [
        b.id,
        b.cropName,
        b.farmerName,
        getStatusLabel(b.status),
        b.quantityQuintals,
        b.grade || b.aiGrade || '',
        b.chamberId || b.chamber || 'Pending',
        mandi,
        gross,
      ]
        .map(escapeCsvCell)
        .join(',');
    });
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'agrichain-apmc-report.csv';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const renderCropSegmentedControl = (extraClass = '') => (
    <div
      className={`inline-flex items-center bg-[#F4F4EF] border border-[#E5E7E7] p-0.5 rounded-lg ${extraClass}`}
      role="group"
      aria-label="Filter analytics by produce commodity"
    >
      {CROP_FILTERS.map((crop) => {
        const active = cropFilter === crop;
        return (
          <button
            key={crop}
            type="button"
            onClick={() => setCropFilter(crop)}
            className={`px-3 h-8 rounded-md text-xs font-medium transition-colors cursor-pointer ${
              active
                ? 'bg-[#0B5D2A] text-white'
                : 'text-[#5A5E64] hover:text-[#11140F]'
            }`}
          >
            {crop}
          </button>
        );
      })}
    </div>
  );

  return (
    <div className="space-y-5">
      {/* Clean Page-Level Analytics Toolbar */}
      <section className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[26px] font-bold text-[#11140F] tracking-tight">
            Analytics &amp; Reports
          </h1>
          <p className="text-sm text-[#5A5E64] mt-0.5">
            Live cold-chain capacity, state subsidies, and Pomegranate, Onion &amp; Grapes
            settlements.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {renderCropSegmentedControl()}

          <button
            type="button"
            onClick={loadAll}
            className="btn-secondary !h-9 px-3 text-xs"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`}
              strokeWidth={1.75}
            />
            <span>Refresh</span>
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            className="btn-primary !h-9 px-3.5 text-xs"
          >
            <Download className="w-3.5 h-3.5" strokeWidth={1.75} />
            <span>Export CSV</span>
          </button>
        </div>
      </section>

      {/* ═══ UNIFIED 4-KPI HAIRLINE RAIL ═══ */}
      <section
        id="manager-analytics-overview"
        className="scroll-mt-20 bg-white border border-[#E5E7E7] rounded-xl grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[#E5E7E7]"
      >
        {/* KPI 1: Gross Auction Settlement */}
        <div className="p-4 sm:px-5 space-y-1.5">
          <span className="text-[13px] font-medium text-[#5A5E64] block">
            Gross Auction Settlement
          </span>
          <p className="kpi-value">
            ₹{kpiMetrics.totalSettledValue.toLocaleString('en-IN')}
          </p>
          <p className="text-xs text-[#5A5E64] font-mono-nums">
            {kpiMetrics.dispatchedCount === 1
              ? '1 settled dispatch'
              : `${kpiMetrics.dispatchedCount} settled dispatches`}{' '}
            · Avg ₹{kpiMetrics.avgRate.toLocaleString('en-IN')}/qtl
          </p>
        </div>

        {/* KPI 2: Cold Storage Load */}
        <div className="p-4 sm:px-5 space-y-1.5">
          <div className="flex items-center justify-between text-[13px]">
            <span className="text-[#5A5E64] font-medium">Cold Storage Load</span>
            <span className="font-mono-nums text-[#0B5D2A] font-semibold">
              {kpiMetrics.utilizationPct}%
            </span>
          </div>
          <p className="kpi-value">
            {kpiMetrics.storedTons.toFixed(1)} / {kpiMetrics.totalCapacityTons} T
          </p>
          <div className="w-full h-1 rounded-sm bg-[#E5E7E7] overflow-hidden">
            <div
              className="h-full rounded-sm bg-[#0B5D2A] transition-all duration-500"
              style={{
                width: `${Math.max(
                  kpiMetrics.utilizationPct,
                  kpiMetrics.storedTons > 0 ? 4 : 0
                )}%`,
              }}
            />
          </div>
          <p className="text-xs text-[#5A5E64] font-mono-nums">
            {kpiMetrics.activeBays} / {kpiMetrics.totalBays}{' '}
            {kpiMetrics.totalBays === 1 ? 'bay' : 'bays'} active ({kpiMetrics.utilizationPct}%)
          </p>
        </div>

        {/* KPI 3: Terminal Throughput */}
        <div className="p-4 sm:px-5 space-y-1.5">
          <span className="text-[13px] font-medium text-[#5A5E64] block">
            Terminal Throughput
          </span>
          <p className="kpi-value">
            {cropScopedBatches.length === 1
              ? '1 Lot'
              : `${cropScopedBatches.length} Lots`}
          </p>
          <p className="text-xs text-[#5A5E64] font-mono-nums">
            {kpiMetrics.inStorageCount} stored · {kpiMetrics.dispatchedCount} dispatched ·{' '}
            {kpiMetrics.intakeCount} intake
          </p>
        </div>

        {/* KPI 4: Spoilage Risk Monitor */}
        <div className="p-4 sm:px-5 space-y-1.5">
          <span className="text-[13px] font-medium text-[#5A5E64] block">
            Spoilage Risk Monitor
          </span>
          {kpiMetrics.spoilageAlertCount > 0 ? (
            <>
              <p className="kpi-value !text-amber-700 inline-flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                <span>
                  {kpiMetrics.spoilageAlertCount === 1
                    ? '1 Alert'
                    : `${kpiMetrics.spoilageAlertCount} Alerts`}
                </span>
              </p>
              <p className="text-xs text-amber-700/90">
                {kpiMetrics.spoilageAlertCount === 1
                  ? '1 stored lot'
                  : `${kpiMetrics.spoilageAlertCount} stored lots`}{' '}
                with ≤ 15 days cold life
              </p>
            </>
          ) : (
            <>
              <p className="kpi-value !text-[#0B5D2A] inline-flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                <span>All Clear · 0</span>
              </p>
              <p className="text-xs text-[#5A5E64]">
                {kpiMetrics.inStorageCount > 0
                  ? 'All stored lots within safe cold life'
                  : 'No active lots in cold storage'}
              </p>
            </>
          )}
        </div>
      </section>

      {/* ═══ 12-COLUMN RESILIENT ANALYTICS ROW ═══ */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        {/* LEFT 5 COLS: COMMODITY TONNAGE & 1-ROW SPOILAGE SUMMARY */}
        <div className="xl:col-span-5 bg-white border border-[#E5E7E7] rounded-xl p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-[#11140F]">
                  Commodity Tonnage
                </h2>
                <p className="text-xs text-[#5A5E64] mt-0.5">
                  In-storage vs. dispatched volume by crop (Tons)
                </p>
              </div>
              <div className="flex items-center gap-3 text-[11px] text-[#5A5E64] shrink-0">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-[2px] bg-[#0B5D2A]" />
                  Stored
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-[2px] bg-[#0284C7]" />
                  Dispatched
                </span>
              </div>
            </div>

            <div className="h-[200px] w-full mt-3">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={commodityTonnageData}
                  margin={{ top: 8, right: 8, left: -20, bottom: 0 }}
                >
                  <CartesianGrid
                    stroke="#E5E7E7"
                    strokeDasharray="3 3"
                    vertical={false}
                  />
                  <XAxis
                    dataKey="crop"
                    tick={{ fill: '#5A5E64', fontSize: 12 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fill: '#5A5E64', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v) => `${v}T`}
                  />
                  <Tooltip
                    cursor={{ fill: '#F7F8F5' }}
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      border: '1px solid #E5E7E7',
                      borderRadius: '8px',
                      fontSize: '12px',
                      color: '#11140F',
                      boxShadow: 'none',
                    }}
                    formatter={(value, name) => [`${value} T`, name]}
                  />
                  <Bar
                    dataKey="inStorage"
                    name="In Storage"
                    fill="#0B5D2A"
                    radius={[4, 4, 0, 0]}
                  />
                  <Bar
                    dataKey="dispatched"
                    name="Dispatched"
                    fill="#0284C7"
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="mt-4 pt-3.5 border-t border-[#E5E7E7] grid grid-cols-3 gap-2">
            <div className="bg-emerald-50/80 border border-emerald-200/80 text-emerald-900 rounded-md px-1.5 py-2 text-center">
              <span className="text-xs font-medium block whitespace-nowrap">
                Safe (&gt;30d)
              </span>
              <span className="text-sm font-semibold font-mono-nums block mt-0.5">
                {kpiMetrics.safeCount}
              </span>
            </div>
            <div className="bg-amber-50/80 border border-amber-200/80 text-amber-900 rounded-md px-1.5 py-2 text-center">
              <span className="text-xs font-medium block whitespace-nowrap">
                Moderate (15–30d)
              </span>
              <span className="text-sm font-semibold font-mono-nums block mt-0.5">
                {kpiMetrics.moderateCount}
              </span>
            </div>
            <div className="bg-red-50/80 border border-red-200/80 text-red-900 rounded-md px-1.5 py-2 text-center">
              <span className="text-xs font-medium block whitespace-nowrap">
                Alert (&lt;15d)
              </span>
              <span className="text-sm font-semibold font-mono-nums block mt-0.5">
                {kpiMetrics.spoilageAlertCount}
              </span>
            </div>
          </div>
        </div>

        {/* RIGHT 7 COLS: 30-DAY SETTLEMENT RATE & THROUGHPUT TREND */}
        <div className="xl:col-span-7 bg-white border border-[#E5E7E7] rounded-xl p-5 flex flex-col justify-between">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-[#11140F]">
                30-Day APMC Settlement Rate &amp; Throughput Trend
              </h2>
              <p className="text-xs text-[#5A5E64] mt-0.5">
                Auction settlement rate (₹/qtl) vs. cumulative handled terminal volume (Tons)
              </p>
            </div>

            <div className="flex items-center gap-4 text-xs text-[#5A5E64]">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <span className="w-2.5 h-2.5 rounded-[2px] bg-[#0B5D2A]" />
                Avg Rate (₹/qtl)
              </span>
              <span className="inline-flex items-center gap-1.5 font-medium">
                <span className="w-2.5 h-2.5 rounded-[2px] bg-[#0284C7]" />
                Handled Volume (T)
              </span>
            </div>
          </div>

          <div className="h-[250px] w-full mt-3">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={trendData}
                margin={{ top: 8, right: 4, left: -4, bottom: 0 }}
              >
                <CartesianGrid
                  stroke="#E5E7E7"
                  strokeDasharray="3 3"
                  vertical={false}
                />
                <XAxis
                  dataKey="day"
                  tick={{ fill: '#5A5E64', fontSize: 12 }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  yAxisId="left"
                  domain={[
                    (dataMin) => Math.max(0, Math.floor((dataMin - 150) / 100) * 100),
                    (dataMax) => Math.ceil((dataMax + 150) / 100) * 100,
                  ]}
                  tick={{ fill: '#5A5E64', fontSize: 12 }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v) => `₹${v}`}
                />
                <YAxis
                  yAxisId="right"
                  orientation="right"
                  domain={[0, (dataMax) => Math.max(5, Math.ceil(dataMax * 1.25))]}
                  tick={{ fill: '#5A5E64', fontSize: 12 }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v) => `${v}T`}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#FFFFFF',
                    border: '1px solid #E5E7E7',
                    borderRadius: '8px',
                    fontSize: '12px',
                    color: '#11140F',
                    boxShadow: 'none',
                  }}
                  formatter={(value, name) =>
                    name.includes('Rate')
                      ? [`₹${Number(value).toLocaleString('en-IN')}/qtl`, name]
                      : [`${value} T`, name]
                  }
                />
                <Bar
                  yAxisId="right"
                  dataKey="volumeTon"
                  name="Handled Volume"
                  fill="#0284C7"
                  fillOpacity={0.22}
                  stroke="#0284C7"
                  strokeWidth={1.2}
                  barSize={20}
                  radius={[3, 3, 0, 0]}
                />
                <Area
                  yAxisId="left"
                  type="monotone"
                  dataKey="avgPrice"
                  name="Avg Settlement Rate"
                  stroke="#0B5D2A"
                  strokeWidth={2}
                  fill="#E8F3EC"
                  fillOpacity={0.6}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>
      </section>

      {/* ═══ BOTTOM 12-COLUMN EXECUTIVE OVERSIGHT ROW ═══ */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* LEFT 8 COLS: READ-ONLY MASTER BATCH REGISTER */}
        <div
          id="manager-analytics-register"
          className="scroll-mt-20 xl:col-span-8 bg-white border border-[#E5E7E7] rounded-xl overflow-hidden"
        >
          <div className="px-5 py-4 border-b border-[#E5E7E7] flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-[#11140F]">
                Master Batch Register ({registerBatches.length})
              </h2>
              <p className="text-xs text-[#5A5E64] mt-0.5">
                Read-only oversight of all harvest, cold storage, and dispatch records
              </p>
            </div>

            <div className="relative">
              <Search
                className="w-3.5 h-3.5 text-[#5A5E64] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                strokeWidth={1.75}
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Batch ID, farmer, buyer..."
                className="h-9 w-56 rounded-lg border border-[#D5D9D6] bg-[#F7F8F5] focus:bg-white pl-8 pr-3 text-xs text-[#11140F] placeholder:text-[#8E9490] focus:outline-none focus:border-[#0B5D2A]"
              />
            </div>
          </div>

          <div className="px-5 py-2.5 bg-[#F7F8F5] border-b border-[#E5E7E7] flex flex-wrap items-center gap-1.5">
            {STATUS_FILTERS.map((st) => {
              const active = statusFilter === st.id;
              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setStatusFilter(st.id)}
                  className={`px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#0B5D2A] text-white'
                      : 'bg-white border border-[#E5E7E7] text-[#5A5E64] hover:text-[#11140F]'
                  }`}
                >
                  {st.label}
                </button>
              );
            })}
          </div>

          {registerBatches.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <Layers className="w-5 h-5 text-[#8E9490] mx-auto" strokeWidth={1.75} />
              <p className="text-sm font-medium text-[#11140F]">
                No terminal batches match the current filters
              </p>
              <p className="text-xs text-[#5A5E64]">
                Adjust the crop filter, status filter, or search query to inspect other lots.
              </p>
            </div>
          ) : (
            <div className="w-full overflow-x-auto">
              <table className="w-full table-auto text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E5E7E7] bg-[#F7F8F5] text-xs font-medium text-[#5A5E64]">
                    <th className="py-2.5 pl-3 pr-1">Lot &amp; Crop</th>
                    <th className="py-2.5 px-1">Farmer</th>
                    <th className="py-2.5 px-1 whitespace-nowrap">Weight</th>
                    <th className="py-2.5 px-1">Status</th>
                    <th className="py-2.5 px-1">Bay / Mandi</th>
                    <th className="py-2.5 px-1 text-right whitespace-nowrap">Settlement</th>
                    <th className="py-2.5 pl-1 pr-3 text-right whitespace-nowrap">Trace</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E7E7] text-[13px]">
                  {registerBatches.map((b) => {
                    const rate = Number(
                      b.dispatchDetails?.finalPricePerQuintal || b.finalPricePerQuintal || 0
                    );
                    const gross =
                      b.status === 'DISPATCHED'
                        ? Number(
                            b.dispatchDetails?.grossSettlementValue ||
                              Math.round(Number(b.quantityQuintals || 0) * rate)
                          )
                        : null;
                    const locationLabel =
                      b.status === 'DISPATCHED'
                        ? b.dispatchDetails?.destinationMandi ||
                          b.destinationMandi ||
                          'Dispatched'
                        : b.chamberId || b.chamber || 'Pending';

                    return (
                      <tr
                        key={b.id}
                        className="hover:bg-[#F7F8F5] transition-colors"
                      >
                        <td className="py-2.5 pl-3 pr-1">
                          <div className="flex items-center gap-2 min-w-0">
                            <img
                              src={b.photoUrl || getCropImage(b.cropName)}
                              alt={b.cropName}
                              onError={(e) => handleImageFallback(e, b.cropName)}
                              className="w-7 h-7 rounded-md object-cover border border-[#E5E7E7] shrink-0"
                            />
                            <div className="min-w-0 max-w-[100px]">
                              <p className="font-semibold text-[#11140F] truncate">
                                {b.cropName}
                              </p>
                              <p className="font-mono-nums text-xs text-[#5A5E64] truncate">
                                {b.id}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="py-2.5 px-1 text-[#5A5E64]">
                          <span
                            className="block truncate max-w-[66px]"
                            title={formatName(b.farmerName)}
                          >
                            {formatName(b.farmerName)}
                          </span>
                        </td>
                        <td className="py-2.5 px-1 font-mono-nums font-medium text-[#11140F] whitespace-nowrap">
                          {b.quantityQuintals} Qtl
                        </td>
                        <td className="py-2.5 px-1">
                          <span
                            className={`inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium border whitespace-nowrap ${getStatusBadgeClass(
                              b.status
                            )}`}
                          >
                            {getCompactStatusText(b.status)}
                          </span>
                        </td>
                        <td className="py-2.5 px-1 text-[#5A5E64]">
                          <span
                            className="block truncate max-w-[68px]"
                            title={locationLabel}
                          >
                            {locationLabel}
                          </span>
                        </td>
                        <td className="py-2.5 px-1 text-right font-mono-nums font-semibold text-[#11140F] whitespace-nowrap">
                          {gross !== null ? `₹${gross.toLocaleString('en-IN')}` : '—'}
                        </td>
                        <td className="py-2.5 pl-1 pr-3 text-right whitespace-nowrap">
                          <Link
                            to={`/trace/${encodeURIComponent(b.id)}`}
                            className="text-[#0B5D2A] hover:underline font-medium inline-flex items-center gap-1 whitespace-nowrap"
                          >
                            <span>Trace</span>
                            <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.75} />
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* RIGHT 4 COLS: COLD ZONE CAPACITY & TOP DESTINATION MANDIS */}
        <div id="manager-analytics-zones" className="scroll-mt-20 xl:col-span-4 space-y-5">
          <div className="bg-white border border-[#E5E7E7] rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#11140F]">
                Cold Zone Capacity
              </h3>
              <Warehouse className="w-4 h-4 text-[#0B5D2A]" strokeWidth={1.75} />
            </div>

            <div className="space-y-3.5">
              {coldZones.map((z) => (
                <div key={z.key} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="inline-flex items-center gap-2 text-[#11140F] font-medium">
                      <span className={`w-1.5 h-1.5 rounded-full ${z.dot}`} />
                      {z.label}
                    </span>
                    <span className="font-mono-nums font-medium text-[#11140F]">
                      {z.used} / {z.cap} T
                    </span>
                  </div>
                  <div className="w-full h-[5px] rounded-sm bg-[#E5E7E7] overflow-hidden">
                    <div
                      className={`h-full rounded-sm transition-all duration-500 ${z.bar}`}
                      style={{ width: `${z.pct}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white border border-[#E5E7E7] rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#11140F]">
                Top Destination Mandis
              </h3>
              <MapPin className="w-4 h-4 text-[#0B5D2A]" strokeWidth={1.75} />
            </div>

            {topMandis.length === 0 ? (
              <p className="text-xs text-[#5A5E64] py-2">
                No completed market dispatches yet. Destination mandi totals appear here once
                lots are dispatched.
              </p>
            ) : (
              <div className="divide-y divide-[#E5E7E7]">
                {topMandis.map((m) => (
                  <div
                    key={m.mandi}
                    className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-[#11140F] truncate">
                        {m.mandi}
                      </p>
                      <p className="text-xs text-[#5A5E64] font-mono-nums mt-0.5">
                        {m.lots === 1 ? '1 lot' : `${m.lots} lots`} · {m.tons.toFixed(1)} T
                      </p>
                    </div>
                    <span className="font-mono-nums text-xs font-semibold text-[#0B5D2A] shrink-0">
                      ₹{m.value.toLocaleString('en-IN')}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white border border-[#E5E7E7] rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#11140F]">
                Karnataka State Subsidy &amp; Commodity Mix
              </h3>
              <Sprout className="w-4 h-4 text-[#0B5D2A]" strokeWidth={1.75} />
            </div>

            <div className="grid grid-cols-2 gap-3 rounded-lg bg-[#F7F8F5] border border-[#E5E7E7] p-3.5">
              <div>
                <span className="text-xs text-[#5A5E64] block">
                  50% State Subsidy Saved
                </span>
                <p className="font-mono-nums text-lg font-semibold text-[#0B5D2A] mt-0.5">
                  ₹{subsidyAndMix.subsidySaved.toLocaleString('en-IN')}
                </p>
              </div>
              <div>
                <span className="text-xs text-[#5A5E64] block">
                  Avg AI Harvest Freshness
                </span>
                <p className="font-mono-nums text-lg font-semibold text-[#11140F] mt-0.5">
                  {subsidyAndMix.avgFreshness}%
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <span className="text-xs font-medium text-[#5A5E64] block">
                Active Commodity Mix
              </span>
              <div className="grid grid-cols-3 gap-2">
                {subsidyAndMix.mix.map((m) => (
                  <div
                    key={m.key}
                    className="rounded-md border border-[#E5E7E7] bg-white px-2.5 py-2"
                  >
                    <div className="flex items-center gap-1.5 text-xs font-medium text-[#11140F]">
                      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${m.dot}`} />
                      <span>{m.label}</span>
                    </div>
                    <p className="font-mono-nums text-xs text-[#5A5E64] mt-1">
                      {m.lots === 1 ? '1 lot' : `${m.lots} lots`}
                    </p>
                    <p className="font-mono-nums text-xs font-semibold text-[#11140F]">
                      {m.tons} T
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

