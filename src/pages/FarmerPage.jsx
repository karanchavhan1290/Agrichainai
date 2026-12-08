import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Camera,
  Warehouse,
  Layers,
  Copy,
  Check,
  Truck,
  ArrowRight,
  Lock,
  AlertTriangle,
  Bell,
  CheckCircle2,
  X,
} from 'lucide-react';
import { api } from '../lib/api.js';
import { useAgriStore, getStatusLabel } from '../context/AgriStoreContext.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { handleImageFallback, getCropImage } from '../lib/cropImages.js';
import { evaluateChamberCompatibility, getCropThermalRule } from '../lib/thermalGuard.js';
import { getBatchQualityStatus } from '../lib/qualityDecay.js';
import { getReeferTelemetry } from '../lib/transitTelemetry.js';
import { warmupCropVisionModel } from '../lib/cropVisionAnalyzer.js';
import Layout from '../components/Layout.jsx';
import CropAiScanner from '../components/CropAiScanner.jsx';
import SpaceBookingEstimator from '../components/SpaceBookingEstimator.jsx';
import SlideOverDrawer from '../components/SlideOverDrawer.jsx';

const LOT_STATUS_FILTERS = [
  { id: 'ALL', label: 'All' },
  { id: 'IN_STORAGE', label: 'In Storage' },
  { id: 'PENDING_OR_GRADED', label: 'Pending / Graded' },
  { id: 'DISPATCHED', label: 'Dispatched' },
];

function formatGrade(rawGrade) {
  if (!rawGrade) return 'Pending Grade';
  const cleaned = String(rawGrade).trim();
  if (!cleaned) return 'Pending Grade';
  if (/^grade\s+/i.test(cleaned)) return cleaned;
  if (/^[a-z]$/i.test(cleaned)) return `Grade ${cleaned.toUpperCase()}`;
  return cleaned;
}

function formatRelativeAlertTime(iso) {
  if (!iso) return 'Just now';
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (!Number.isFinite(diffSec)) return 'Recently';
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

function getStatusBadge(status) {
  switch (status) {
    case 'PENDING_APPROVAL':
      return {
        label: 'Pending Approval',
        cls: 'bg-amber-50 text-amber-900 border-amber-200',
      };
    case 'GRADED':
      return {
        label: 'Officially Graded',
        cls: 'bg-sky-50 text-sky-900 border-sky-200',
      };
    case 'IN_STORAGE':
      return {
        label: 'In Cold Storage',
        cls: 'bg-emerald-50 text-emerald-900 border-emerald-200',
      };
    case 'DISPATCHED':
      return {
        label: 'Dispatched',
        cls: 'bg-[#EFF6F1] text-[#0B5D2A] border-[#C6DEC9]',
      };
    default:
      return {
        label: getStatusLabel(status),
        cls: 'bg-[#F7F8F5] text-[#5A5E64] border-[#E5E7E7]',
      };
  }
}

export default function FarmerPage() {
  const { user } = useAuth();
  const { batches, chambers, toastMessage } = useAgriStore();

  const [currentStep, setCurrentStep] = useState(1);
  const [scanResult, setScanResult] = useState(null);
  const [stepLockMessage, setStepLockMessage] = useState(null);
  const [selectedBatchForDrawer, setSelectedBatchForDrawer] = useState(null);
  const [lotFilter, setLotFilter] = useState('ALL');
  const [copiedId, setCopiedId] = useState(null);
  const [notifications, setNotifications] = useState([]);
  const [showAllAlerts, setShowAllAlerts] = useState(false);
  const [markingNotifId, setMarkingNotifId] = useState(null);
  const [markingAllRead, setMarkingAllRead] = useState(false);
  const copyTimerRef = useRef(null);
  const isMountedRef = useRef(true);

  const loadNotifications = useCallback(async () => {
    if (!user) return;
    try {
      const list = await api.getNotifications();
      if (isMountedRef.current && Array.isArray(list)) {
        setNotifications(list);
      }
    } catch {
      // Ignore transient background fetch errors
    }
  }, [user]);

  // Silent background warmup of split CLIP vision + unmount cleanup
  useEffect(() => {
    isMountedRef.current = true;
    warmupCropVisionModel();
    return () => {
      isMountedRef.current = false;
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  // Fetch farmer dispatch/delivery alerts on mount, step change, and every 15s
  useEffect(() => {
    if (!user) return undefined;
    loadNotifications();
    const timer = setInterval(loadNotifications, 15000);
    return () => clearInterval(timer);
  }, [user, currentStep, loadNotifications]);

  const unreadNotifications = useMemo(
    () => notifications.filter((n) => !n.read),
    [notifications]
  );

  const visibleNotifications = useMemo(
    () => (showAllAlerts ? notifications.slice(0, 6) : unreadNotifications),
    [showAllAlerts, notifications, unreadNotifications]
  );

  const handleMarkNotificationRead = async (id) => {
    if (!id || markingNotifId) return;
    setMarkingNotifId(id);
    try {
      await api.markNotificationRead(id);
      if (isMountedRef.current) {
        setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
      }
    } catch {
      // ignore
    } finally {
      if (isMountedRef.current) setMarkingNotifId(null);
    }
  };

  const handleMarkAllRead = async () => {
    if (markingAllRead || unreadNotifications.length === 0) return;
    setMarkingAllRead(true);
    try {
      const res = await api.markAllNotificationsRead();
      if (isMountedRef.current) {
        if (Array.isArray(res?.notifications)) {
          setNotifications(res.notifications);
        } else {
          setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
        }
      }
    } catch {
      // ignore
    } finally {
      if (isMountedRef.current) setMarkingAllRead(false);
    }
  };

  const isScanVerified = Boolean(
    scanResult && scanResult.accepted === true && scanResult.isCrop === true && scanResult.photoDataUrl
  );

  const farmerBatches = batches.filter((b) => {
    if (!user) return false;
    if (b.farmerId && b.farmerId === user.id) return true;
    if (b.farmerEmail && b.farmerEmail.toLowerCase() === user.email.toLowerCase()) return true;
    return false;
  });

  const activeCount = farmerBatches.filter((b) => b.status === 'IN_STORAGE').length;
  const avgFreshness =
    farmerBatches.length > 0
      ? Math.round(
          farmerBatches.reduce((sum, b) => {
            const matchedBay =
              (Array.isArray(chambers) &&
                chambers.find(
                  (c) => c.id === b.chamberId || c.name === b.chamber || c.id === b.chamber
                )) ||
              (b.chamberId || b.chamber
                ? {
                    id: b.chamberId || b.chamber,
                    name: b.chamber || b.chamberId,
                    temp: b.currentTemp || b.optimalTemp,
                  }
                : null);
            return sum + getBatchQualityStatus(b, matchedBay).currentFreshness;
          }, 0) / farmerBatches.length
        )
      : 0;
  const dispatchedWithPrice = farmerBatches.filter(
    (b) =>
      b.status === 'DISPATCHED' &&
      Number(b.dispatchDetails?.finalPricePerQuintal || b.finalPricePerQuintal || 0) > 0
  );
  const avgArbitrage =
    dispatchedWithPrice.length > 0
      ? Math.round(
          dispatchedWithPrice.reduce(
            (sum, b) =>
              sum +
              (Number(b.dispatchDetails?.finalPricePerQuintal || b.finalPricePerQuintal || 0) - 2100),
            0
          ) / dispatchedWithPrice.length
        )
      : 350;

  const handleScanCleared = () => {
    setScanResult(null);
    setStepLockMessage(null);
    if (currentStep === 2) {
      setCurrentStep(1);
    }
  };

  const handleScanComplete = (result) => {
    if (!result?.accepted || !result?.isCrop) {
      setScanResult(null);
      return;
    }
    setScanResult(result);
    setStepLockMessage(null);
  };

  const handleProceedToBooking = (result) => {
    if (!result?.isCrop || !result?.photoDataUrl) {
      setStepLockMessage('Upload and verify a crop photo in Step 1 first.');
      return;
    }
    setScanResult(result);
    setStepLockMessage(null);
    setCurrentStep(2);
  };

  const handleStepClick = (step) => {
    if (step === 2 && !isScanVerified) {
      setStepLockMessage('Upload and verify a crop photo in Step 1 first.');
      return;
    }
    setStepLockMessage(null);
    setCurrentStep(step);
  };

  const handleBookingSubmitted = (createdBatch) => {
    // Strict single-use scan: clear verified scan & photo immediately before moving to Step 3
    setScanResult(null);
    setStepLockMessage(null);
    setCurrentStep(3);
    setSelectedBatchForDrawer(createdBatch);
  };

  const handleCopyId = (e, batchId) => {
    e.stopPropagation();
    navigator.clipboard?.writeText(batchId);
    setCopiedId(batchId);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => {
      setCopiedId((prev) => (prev === batchId ? null : prev));
      copyTimerRef.current = null;
    }, 1500);
  };

  const filteredLots = useMemo(() => {
    return farmerBatches.filter((b) => {
      if (lotFilter === 'ALL') return true;
      if (lotFilter === 'IN_STORAGE') return b.status === 'IN_STORAGE';
      if (lotFilter === 'PENDING_OR_GRADED') {
        return (
          b.status === 'PENDING_APPROVAL' ||
          b.status === 'PENDING' ||
          b.status === 'GRADED'
        );
      }
      if (lotFilter === 'DISPATCHED') return b.status === 'DISPATCHED';
      return true;
    });
  }, [farmerBatches, lotFilter]);

  const sidebarItems = [
    {
      key: '1',
      label: 'Inspect Harvest',
      icon: Camera,
    },
    {
      key: '2',
      label: 'Book Storage',
      icon: !isScanVerified ? Lock : Warehouse,
      badge: !isScanVerified ? 'Locked' : undefined,
      disabled: !isScanVerified,
    },
    {
      key: '3',
      label: 'My Lots',
      icon: Layers,
      badge: String(farmerBatches.length),
    },
  ];

  const alertBellButton = (
    <button
      type="button"
      onClick={() => setShowAllAlerts((prev) => !prev)}
      aria-label="Toggle dispatch alerts"
      className={`relative h-8 px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
        showAllAlerts
          ? 'bg-[#0B5D2A]/85 text-white border-[#34D399]/30'
          : 'bg-white/[0.06] text-[#B8C7BC] hover:text-white border-white/15 hover:bg-white/10'
      }`}
    >
      <Bell className="w-3.5 h-3.5" strokeWidth={1.75} />
      <span className="hidden sm:inline">Alerts</span>
      {unreadNotifications.length > 0 && (
        <span className="min-w-[18px] h-[18px] px-1 rounded-md bg-emerald-500 text-[#0B1410] font-mono-nums text-[11px] font-bold inline-flex items-center justify-center">
          {unreadNotifications.length}
        </span>
      )}
    </button>
  );

  return (
    <Layout
      title="Farmer Portal"
      subtitle="Hubballi APMC Producer Workspace"
      sidebarItems={sidebarItems}
      activeSidebarKey={String(currentStep)}
      onSelectSidebarKey={(key) => handleStepClick(Number(key))}
      headerActions={alertBellButton}
    >
      <div className="space-y-5">
        {/* Toast Notification */}
        <AnimatePresence>
          {toastMessage && (
            <motion.div
              initial={{ opacity: 0, y: -12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -12 }}
              className="fixed top-16 right-6 z-50 px-4 py-3 rounded-lg bg-white border border-[#A8BFB4] shadow-sm text-xs font-medium text-[#0B5D2A]"
            >
              {toastMessage}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Photographic Editorial Header Banner */}
        <section className="relative overflow-hidden rounded-xl border border-white/15 shadow-[0_14px_36px_-12px_rgba(0,0,0,0.55)] p-6 mb-6 text-white animate-enter">
          <img
            src="/images/apmc-mandi-bg.jpg"
            alt="Hubballi APMC yard produce handling"
            className="absolute inset-0 w-full h-full object-cover z-0 pointer-events-none"
          />
          <div
            className="absolute inset-0 z-[1] pointer-events-none"
            style={{
              background:
                'linear-gradient(95deg, rgba(14, 18, 13, 0.94) 0%, rgba(14, 18, 13, 0.82) 52%, rgba(11, 58, 30, 0.58) 100%)',
            }}
            aria-hidden="true"
          />
          <div className="relative z-10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <p className="text-[#A7F3D0] text-[11px] font-semibold uppercase tracking-[0.08em] font-mono-nums">
                Namaskara, {user?.name || 'Ramesh Patil'} · WH-HUB-01
              </p>
              <h1 className="text-[24px] sm:text-[26px] text-white font-semibold tracking-tight mt-1">
                Farmer Cold-Chain Portal
              </h1>
              <p className="text-[#E2E8E2] text-sm mt-1">
                Hubballi–Dharwad APMC · Pomegranate, Onion &amp; Grapes Storage
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {['Pomegranate', 'Onion', 'Grapes'].map((crop) => (
                <div
                  key={crop}
                  className="bg-[#11140F]/75 backdrop-blur-sm border border-white/15 rounded-lg p-1.5 flex flex-col items-center gap-1"
                >
                  <img
                    src={getCropImage(crop)}
                    alt={crop}
                    onError={(e) => handleImageFallback(e, crop)}
                    className="w-10 h-10 rounded-md object-cover border border-white/15"
                  />
                  <span className="text-[11px] font-medium text-white px-0.5">{crop}</span>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Persistent Market Dispatch & Delivery Alerts (shown when unread alerts exist or bell toggled) */}
        {(unreadNotifications.length > 0 || showAllAlerts) && (
          <section
            aria-label="Market Dispatch Alerts"
            className="glass-card rounded-xl p-4 sm:p-5 space-y-3 animate-enter"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#E2E7E3]">
              <div className="flex items-center gap-2">
                <span className="w-7 h-7 rounded-lg bg-emerald-50 border border-[#C6DEC9] text-[#0B5D2A] inline-flex items-center justify-center shrink-0">
                  <Truck className="w-4 h-4" strokeWidth={1.75} />
                </span>
                <div>
                  <h2 className="text-sm font-semibold text-[#11140F] flex items-center gap-2">
                    <span>Market Dispatch Alerts</span>
                    {unreadNotifications.length > 0 && (
                      <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-[#0B5D2A] border border-[#C6DEC9] font-mono-nums text-[11px] font-semibold">
                        {unreadNotifications.length} unread
                      </span>
                    )}
                  </h2>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {unreadNotifications.length > 0 && (
                  <button
                    type="button"
                    disabled={markingAllRead}
                    onClick={handleMarkAllRead}
                    className="btn-secondary !h-8 px-3 text-xs !rounded-[8px]"
                  >
                    {markingAllRead ? 'Clearing...' : 'Mark all read'}
                  </button>
                )}
                {showAllAlerts && (
                  <button
                    type="button"
                    onClick={() => setShowAllAlerts(false)}
                    aria-label="Collapse alerts panel"
                    className="btn-ghost !h-8 px-2 text-xs !rounded-[8px]"
                  >
                    <X className="w-3.5 h-3.5" strokeWidth={1.75} />
                  </button>
                )}
              </div>
            </div>

            {visibleNotifications.length === 0 ? (
              <p className="text-xs text-[#5A5E64] py-2">
                No recent market dispatch or delivery notifications yet.
              </p>
            ) : (
              <div className="space-y-2.5">
                {visibleNotifications.map((notif) => {
                  const isDelivered = notif.type === 'DELIVERED';
                  return (
                    <div
                      key={notif.id}
                      className={`rounded-lg border p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                        notif.read
                          ? 'bg-[#F7F8F5] border-[#E5E7E7]'
                          : 'bg-emerald-50/75 border-[#C6DEC9]'
                      }`}
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <div className="w-8 h-8 rounded-lg bg-white border border-[#C6DEC9] text-[#0B5D2A] inline-flex items-center justify-center shrink-0 mt-0.5">
                          {isDelivered ? (
                            <CheckCircle2 className="w-4 h-4" strokeWidth={1.75} />
                          ) : (
                            <Truck className="w-4 h-4" strokeWidth={1.75} />
                          )}
                        </div>
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-semibold text-[#11140F]">
                              {notif.title}
                            </span>
                            <span className="text-[11px] font-mono-nums text-[#5A5E64]">
                              {formatRelativeAlertTime(notif.createdAt)}
                            </span>
                          </div>
                          <p className="text-xs text-[#5A5E64] leading-relaxed">
                            {notif.message}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0 sm:self-center">
                        <Link
                          to={`/trace/${encodeURIComponent(notif.batchId)}`}
                          className="btn-secondary !h-8 px-3 text-xs !rounded-[8px]"
                        >
                          <span>Trace Batch</span>
                          <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.75} />
                        </Link>
                        {!notif.read && (
                          <button
                            type="button"
                            disabled={markingNotifId === notif.id}
                            onClick={() => handleMarkNotificationRead(notif.id)}
                            className="btn-ghost !h-8 px-2.5 text-xs !rounded-[8px]"
                          >
                            {markingNotifId === notif.id ? 'Saving...' : 'Mark Read'}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* Unified 3-Metric Hairline Rail */}
        <section className="glass-card rounded-xl grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-[#E2E7E3]">
          <div className="px-5 py-4 space-y-1">
            <span className="micro-label block">Active Stored Lots</span>
            <p className="kpi-value">{activeCount}</p>
            <p className="text-xs font-mono-nums text-[#5A5E64] pt-0.5">
              {activeCount === 1 ? '1 lot in cold storage' : `${activeCount} lots in cold storage`}
            </p>
          </div>

          <div className="px-5 py-4 space-y-1">
            <span className="micro-label block">Average Freshness</span>
            <p className="kpi-value !text-[#0B5D2A]">{avgFreshness}%</p>
            <p className="text-xs text-[#5A5E64] pt-0.5">Verified across tracked lots</p>
          </div>

          <div className="px-5 py-4 space-y-1">
            <span className="micro-label block">
              Est. Cold-Chain Gain
            </span>
            <p className="kpi-value !text-[#B45309]">
              +₹{Math.max(0, avgArbitrage)} / qtl
            </p>
            <p className="text-xs text-[#5A5E64] pt-0.5">Projected off-season mandi upside</p>
          </div>
        </section>

        {/* Quiet Inline Workflow Breadcrumb (Steps 1 & 2) */}
        {(currentStep === 1 || currentStep === 2) && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <button
                type="button"
                onClick={() => handleStepClick(1)}
                className={`px-2.5 py-1 rounded-md transition-colors cursor-pointer ${
                  currentStep === 1
                    ? 'text-white font-semibold bg-[#0B5D2A] border border-[#6EE7B7]/35'
                    : isScanVerified
                    ? 'text-[#6EE7B7] hover:text-white'
                    : 'text-[#B8C7BC] hover:text-white'
                }`}
              >
                01 Harvest Inspection
              </button>
              <ArrowRight className="w-3.5 h-3.5 text-[#B8C7BC]/70" strokeWidth={1.75} />
              <button
                type="button"
                onClick={() => handleStepClick(2)}
                className={`px-2.5 py-1 rounded-md inline-flex items-center gap-1 transition-colors cursor-pointer ${
                  currentStep === 2
                    ? 'text-white font-semibold bg-[#0B5D2A] border border-[#6EE7B7]/35'
                    : !isScanVerified
                    ? 'text-[#B8C7BC]/60'
                    : 'text-[#B8C7BC] hover:text-white'
                }`}
              >
                {!isScanVerified && <Lock className="w-3 h-3" strokeWidth={1.75} />}
                <span>02 Cold Storage Booking</span>
              </button>
              <ArrowRight className="w-3.5 h-3.5 text-[#B8C7BC]/70" strokeWidth={1.75} />
              <button
                type="button"
                onClick={() => handleStepClick(3)}
                className="px-2.5 py-1 rounded-md text-[#B8C7BC] hover:text-white transition-colors cursor-pointer"
              >
                03 My Lots
              </button>
            </div>

            {stepLockMessage && (
              <p className="text-xs font-medium text-amber-300">{stepLockMessage}</p>
            )}
          </div>
        )}

        {/* Active Step View */}
        <div key={`step-enter-${currentStep}`} className="animate-enter">
          <AnimatePresence mode="wait">
          {currentStep === 1 && (
            <motion.div
              key="step-1"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.18 }}
            >
              <CropAiScanner
                onScanComplete={handleScanComplete}
                onScanCleared={handleScanCleared}
                onProceedToBooking={handleProceedToBooking}
              />
            </motion.div>
          )}

          {currentStep === 2 && isScanVerified && (
            <motion.div
              key="step-2"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.18 }}
            >
              <SpaceBookingEstimator
                scanData={scanResult}
                onBookingSubmitted={handleBookingSubmitted}
                onBackToScan={() => setCurrentStep(1)}
              />
            </motion.div>
          )}

          {currentStep === 3 && (
            <motion.div
              key="step-3"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.18 }}
              className="space-y-5"
            >
              {/* My Tracked Harvest Lots */}
              <div className="glass-card rounded-xl p-5 space-y-4">
                <div className="space-y-3 pb-4 border-b border-[#E2E7E3]">
                  <div>
                    <h2 className="text-base font-semibold text-[#11140F]">
                      My Tracked Harvest Lots ({filteredLots.length})
                    </h2>
                    <p className="text-sm text-[#5A5E64] mt-0.5">
                      Monitor live cold-bay conditions, storage weights, and verified
                      dispatches.
                    </p>
                  </div>

                  {/* Compact Sharp Filter Tabs */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {LOT_STATUS_FILTERS.map((tab) => {
                      const active = lotFilter === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setLotFilter(tab.id)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#0B5D2A] text-white'
                              : 'bg-[#F7F8F5] border border-[#E5E7E7] text-[#5A5E64] hover:text-[#11140F]'
                          }`}
                        >
                          {tab.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {filteredLots.length === 0 ? (
                  <div className="py-10 text-center text-sm text-[#5A5E64]">
                    {farmerBatches.length === 0
                      ? 'No harvest lots submitted yet. Upload a harvest photo in Step 1 to book cold storage.'
                      : 'No harvest lots match this status filter.'}
                  </div>
                ) : (
                  <div className="space-y-4">
                    {filteredLots.map((batch) => {
                      const badge = getStatusBadge(batch.status);
                      const cropType = batch.cropName || batch.cropType || 'Pomegranate';
                      const cropRule = getCropThermalRule(cropType);
                      const qtl = Number(batch.quantityQuintals || 0);
                      const tons = (qtl / 10).toFixed(1);
                      const gradeText = formatGrade(batch.grade || batch.aiGrade);
                      const storageMonths = Math.max(1, Number(batch.durationMonths || 1));
                      const storageDays = storageMonths * 30;

                      const matchedChamber =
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
                              temp: batch.currentTemp || batch.optimalTemp || '6.0°C',
                              humidity: batch.humidity || '92%',
                            }
                          : null);

                      const compatibility = matchedChamber
                        ? evaluateChamberCompatibility(cropType, matchedChamber)
                        : { isCompatible: true, chamberTemp: null, cropRule };

                      const quality = getBatchQualityStatus(batch, matchedChamber);
                      const freshnessColor =
                        quality.currentFreshness >= 80
                          ? 'text-[#0B5D2A]'
                          : quality.currentFreshness >= 68
                          ? 'text-[#B45309]'
                          : 'text-[#B91C1C]';
                      const healthTag =
                        quality.currentFreshness >= 78
                          ? {
                              label: quality.conditionLabel,
                              cls: 'bg-[#EFF6F1] text-[#0B5D2A] border-[#C6DEC9]',
                            }
                          : quality.currentFreshness >= 68
                          ? {
                              label: quality.conditionLabel,
                              cls: 'bg-amber-50 text-amber-900 border-amber-200',
                            }
                          : {
                              label: quality.conditionLabel,
                              cls: 'bg-red-50 text-red-900 border-red-200',
                            };

                      const isThermalMismatch =
                        batch.status === 'IN_STORAGE' &&
                        Boolean(matchedChamber) &&
                        !compatibility.isCompatible;
                      const tempClean = String(
                        compatibility.chamberTemp ?? matchedChamber?.temp ?? ''
                      )
                        .replace(/°C$/i, '')
                        .trim();
                      const humClean = String(
                        matchedChamber?.humidity ?? batch.humidity ?? '88'
                      )
                        .replace(/%(\s*RH)?$/i, '')
                        .trim();
                      const idealRange = cropRule.targetLabel;
                      const safeDaysLeft = Math.max(0, Number(quality.safeDaysRemaining ?? 0));
                      const totalColdDays = Math.max(
                        1,
                        quality.maxColdDays || cropRule.totalColdDays || 21
                      );
                      const shelfPct = Math.min(
                        100,
                        Math.max(8, Math.round((safeDaysLeft / totalColdDays) * 100))
                      );

                      const d = batch.dispatchDetails || {};
                      const telemetry =
                        batch.status === 'DISPATCHED' ? getReeferTelemetry(batch) : null;
                      const destinationMandi =
                        telemetry?.corridor?.mandi ||
                        d.destinationMandi ||
                        batch.destinationMandi ||
                        'APMC Mandi';

                      return (
                        <div
                          key={batch.id}
                          onClick={() => setSelectedBatchForDrawer(batch)}
                          className="bg-white/85 border border-[#E2E7E3] rounded-xl p-5 card-interactive cursor-pointer"
                        >
                          {/* 1. Crisp Header Row */}
                          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#ECEEE9]">
                            <div className="flex items-center gap-3.5 min-w-0">
                              <img
                                src={batch.photoUrl || getCropImage(cropType)}
                                alt={cropType}
                                onError={(e) => handleImageFallback(e, cropType)}
                                className="w-12 h-12 rounded-lg object-cover border border-[#E5E7E7] bg-[#F7F8F5] shrink-0"
                              />
                              <div className="min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span
                                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${cropRule.dotClass}`}
                                  />
                                  <span className="text-base font-semibold text-[#11140F]">
                                    {cropType}
                                  </span>
                                  <span className="font-mono-nums text-xs text-[#5A5E64]">
                                    {batch.id}
                                  </span>
                                  <span
                                    className={`px-2 py-0.5 rounded-md text-xs font-medium border ${badge.cls}`}
                                  >
                                    {badge.label}
                                  </span>
                                </div>

                                <div className="text-xs text-[#5A5E64] mt-0.5 flex items-center gap-2 flex-wrap">
                                  <span className="font-medium text-[#11140F]">{gradeText}</span>
                                  <span>·</span>
                                  <span className="font-mono-nums">
                                    {qtl} Qtl ({tons} T)
                                  </span>
                                  <span>·</span>
                                  <span className="font-mono-nums">Day {quality.daysElapsed}</span>
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={(e) => handleCopyId(e, batch.id)}
                                className="btn-ghost !h-8 px-2.5 text-xs !rounded-[8px]"
                              >
                                {copiedId === batch.id ? (
                                  <Check className="w-3.5 h-3.5 text-[#0B5D2A]" strokeWidth={1.75} />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" strokeWidth={1.75} />
                                )}
                                <span>{copiedId === batch.id ? 'Copied' : 'Copy'}</span>
                              </button>
                              <Link
                                to={`/trace/${encodeURIComponent(batch.id)}`}
                                onClick={(e) => e.stopPropagation()}
                                className="btn-secondary !h-8 px-3 text-xs !rounded-[8px]"
                              >
                                <span>Trace</span>
                                <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.75} />
                              </Link>
                            </div>
                          </div>

                          {/* 2. Clean 3-Column Metrics Strip */}
                          <div className="pt-4 grid grid-cols-1 md:grid-cols-3 gap-4">
                            {/* Column 1 — Quality & Freshness */}
                            <div className="bg-[#F7F8F5] border border-[#ECEEE9] rounded-lg p-3.5">
                              <span className="text-xs font-medium text-[#5A5E64] block">
                                {batch.status === 'DISPATCHED'
                                  ? 'Locked at Dispatch'
                                  : 'Live Freshness'}
                              </span>
                              <div className="flex items-center gap-2 mt-1">
                                <span className={`font-mono-nums text-xl font-bold ${freshnessColor}`}>
                                  {quality.currentFreshness}%
                                </span>
                                <span
                                  className={`px-2 py-0.5 rounded-md text-xs font-medium border ${healthTag.cls}`}
                                >
                                  {healthTag.label}
                                </span>
                              </div>
                              <p className="text-xs text-[#5A5E64] mt-1 font-mono-nums">
                                {batch.status === 'DISPATCHED'
                                  ? `Frozen at dispatch (from ${quality.initialFreshness}% scan)`
                                  : quality.freshnessDrop > 0
                                  ? `Down ${quality.freshnessDrop}% from ${quality.initialFreshness}% scan`
                                  : `At ${quality.initialFreshness}% AI scan`}
                              </p>
                            </div>

                            {/* Column 2 — Cold Storage Status */}
                            <div className="bg-[#F7F8F5] border border-[#ECEEE9] rounded-lg p-3.5">
                              <div className="flex items-center justify-between gap-2 text-xs">
                                <span className="font-medium text-[#5A5E64] truncate">
                                  {matchedChamber
                                    ? matchedChamber.name || matchedChamber.id
                                    : 'Cold Bay'}
                                </span>
                                <span className="font-mono-nums text-[#11140F] font-medium shrink-0">
                                  {matchedChamber && tempClean
                                    ? `${tempClean}°C · ${humClean}% RH`
                                    : batch.status === 'DISPATCHED' && telemetry
                                    ? `${telemetry.liveTemp}°C · ${telemetry.humidity}% RH`
                                    : 'Pending'}
                                </span>
                              </div>

                              {batch.status === 'IN_STORAGE' ? (
                                <>
                                  <div className="h-1.5 w-full bg-[#E5E7E7] rounded-sm overflow-hidden mt-2.5">
                                    <div
                                      className={`h-full rounded-sm transition-all duration-700 ease-out ${
                                        isThermalMismatch ? 'bg-[#D97706]' : 'bg-[#0B5D2A]'
                                      }`}
                                      style={{ width: `${shelfPct}%` }}
                                    />
                                  </div>

                                  {isThermalMismatch ? (
                                    <p className="text-xs text-[#B45309] font-medium mt-2 flex items-start gap-1.5">
                                      <AlertTriangle
                                        className="w-3.5 h-3.5 shrink-0 mt-0.5"
                                        strokeWidth={1.75}
                                      />
                                      <span>
                                        Bay is {tempClean}°C — {cropType} needs {idealRange}
                                      </span>
                                    </p>
                                  ) : (
                                    <p className="text-xs text-[#0B5D2A] font-medium mt-2 font-mono-nums">
                                      {safeDaysLeft} safe days left · Optimal zone
                                    </p>
                                  )}
                                </>
                              ) : batch.status === 'DISPATCHED' ? (
                                <>
                                  <div className="h-1.5 w-full bg-[#E5E7E7] rounded-sm overflow-hidden mt-2.5">
                                    <div
                                      className="h-full rounded-sm bg-[#0B5D2A] transition-all duration-700 ease-out"
                                      style={{ width: `${telemetry?.progressPct ?? 100}%` }}
                                    />
                                  </div>
                                  <p className="text-xs text-[#11140F] font-medium mt-2 flex items-center gap-1.5 truncate">
                                    <Truck
                                      className="w-3.5 h-3.5 text-[#0B5D2A] shrink-0"
                                      strokeWidth={1.75}
                                    />
                                    <span className="truncate">
                                      Dispatched to {destinationMandi}
                                    </span>
                                  </p>
                                </>
                              ) : (
                                <>
                                  <p className="text-sm font-semibold text-[#11140F] mt-1.5">
                                    Awaiting Cold Bay
                                  </p>
                                  <p className="text-xs text-[#5A5E64] mt-1 font-mono-nums">
                                    Recommended: {cropType} Zone ({idealRange})
                                  </p>
                                </>
                              )}
                            </div>

                            {/* Column 3 — Storage & Weight */}
                            <div className="bg-[#F7F8F5] border border-[#ECEEE9] rounded-lg p-3.5">
                              <span className="text-xs font-medium text-[#5A5E64] block">
                                Storage &amp; Weight
                              </span>
                              <p className="font-mono-nums text-xl font-bold text-[#11140F] mt-1">
                                {qtl} Qtl{' '}
                                <span className="text-sm font-medium text-[#5A5E64]">({tons} T)</span>
                              </p>
                              <p className="text-xs text-[#5A5E64] mt-1 font-mono-nums">
                                {storageDays} days booked · {gradeText}
                              </p>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
        </div>

        {/* SlideOver Batch Drawer */}
        <SlideOverDrawer
          batch={
            selectedBatchForDrawer
              ? batches.find((b) => b.id === selectedBatchForDrawer.id) || selectedBatchForDrawer
              : null
          }
          onClose={() => setSelectedBatchForDrawer(null)}
        />
      </div>
    </Layout>
  );
}
