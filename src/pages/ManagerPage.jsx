import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  CheckCircle2,
  Truck,
  Award,
  Eye,
  Loader2,
  ClipboardCheck,
  Warehouse,
  ArrowRight,
  ShieldCheck,
  ScanLine,
  AlertTriangle,
  X,
} from 'lucide-react';
import { useAgriStore } from '../context/AgriStoreContext.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { handleImageFallback, getCropImage } from '../lib/cropImages.js';
import { getBatchQualityStatus } from '../lib/qualityDecay.js';
import { evaluateChamberCompatibility } from '../lib/thermalGuard.js';
import { analyzeCropImage } from '../lib/cropVisionAnalyzer.js';
import Layout from '../components/Layout.jsx';
import ChamberStatusGrid from '../components/ChamberStatusGrid.jsx';
import ManagerDispatchPanel from '../components/ManagerDispatchPanel.jsx';
import QualityMonitorView from '../components/QualityMonitorView.jsx';
import SlideOverDrawer from '../components/SlideOverDrawer.jsx';

function normalizeGradeLabel(rawGrade) {
  const cleaned = String(rawGrade || 'Grade A').trim();
  if (/^grade\s+[abc]/i.test(cleaned)) {
    return `Grade ${cleaned.replace(/^grade\s+/i, '').charAt(0).toUpperCase()}`;
  }
  if (/^[abc]$/i.test(cleaned)) {
    return `Grade ${cleaned.toUpperCase()}`;
  }
  return 'Grade A';
}

function getDefaultInspectorNote(grade) {
  if (grade === 'Grade B') {
    return 'Physical inspection confirmed Grade B quality. Minor surface blemishes or early wear observed — standard cold storage recommended.';
  }
  if (grade === 'Grade C') {
    return 'Physical inspection confirmed Grade C quality. Noticeable blemishes/sprouting detected — short-term holding and prompt mandi sale advised.';
  }
  return 'Physical inspection confirmed Grade A quality. Firm skin, uniform coloration, suitable for extended cold storage.';
}

export default function ManagerPage() {
  const { user } = useAuth();
  const {
    batches,
    chambers,
    loading,
    refreshData,
    showToast,
    approveAndStoreBatch,
    assignChamber,
    dispatchBatch,
    confirmDelivery,
    toastMessage,
  } = useAgriStore();

  const [activeTab, setActiveTab] = useState('incoming');
  const [selectedBatchForDrawer, setSelectedBatchForDrawer] = useState(null);
  const [photoLightboxBatch, setPhotoLightboxBatch] = useState(null);

  useEffect(() => {
    if (!photoLightboxBatch) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setPhotoLightboxBatch(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [photoLightboxBatch]);

  const [selectedIntakeBatch, setSelectedIntakeBatch] = useState(null);
  const [officialGrade, setOfficialGrade] = useState('Grade A');
  const [inspectorRemarks, setInspectorRemarks] = useState(getDefaultInspectorNote('Grade A'));
  const [hasCustomRemarks, setHasCustomRemarks] = useState(false);
  const [isGrading, setIsGrading] = useState(false);

  // Tamper-proof 1-Click AI Audit state on farmer's submitted photo
  const auditTokenRef = useRef(0);
  const [isAuditing, setIsAuditing] = useState(false);
  const [auditResult, setAuditResult] = useState(null);
  const [auditError, setAuditError] = useState(null);

  const [targetChamberId, setTargetChamberId] = useState('');
  const [allowThermalOverride, setAllowThermalOverride] = useState(false);
  const [isAssigningBay, setIsAssigningBay] = useState(false);

  const [chamberBatch, setChamberBatch] = useState(null);
  const [dispatchingBatch, setDispatchingBatch] = useState(null);
  const [dispatchSubView, setDispatchSubView] = useState('ready');

  const pendingRequests = batches.filter((b) => b.status === 'PENDING_APPROVAL');
  const officiallyGradedBatches = batches.filter((b) => b.status === 'GRADED');
  const intakeLots = [...pendingRequests, ...officiallyGradedBatches];
  const storedBatches = batches.filter((b) => b.status === 'IN_STORAGE');
  const dispatchedBatches = batches.filter((b) => b.status === 'DISPATCHED');

  const totalUsedTons = chambers.reduce((acc, c) => acc + (c.usedTon || 0), 0);
  const totalCapacityTons = chambers.reduce((acc, c) => acc + (c.capacityTon || 30), 0);
  const utilizationPct =
    totalCapacityTons > 0 ? Math.round((totalUsedTons / totalCapacityTons) * 100) : 0;
  const occupiedBaysCount = chambers.filter(
    (c) =>
      Number(c.usedTon || 0) > 0 ||
      storedBatches.some(
        (b) => b.chamberId === c.id || b.chamber === c.name || b.chamber === c.id
      )
  ).length;
  const standbyBays = Math.max(0, chambers.length - occupiedBaysCount);
  const intakeCount = pendingRequests.length + officiallyGradedBatches.length;
  const qualityAttentionCount = storedBatches.filter((b) => {
    const ch = chambers.find(
      (c) => c.id === b.chamberId || c.name === b.chamber || c.id === b.chamber
    );
    const q = getBatchQualityStatus(b, ch);
    return !q.checkStatus.checkedRecently || q.status.tone === 'red';
  }).length;

  // Keep selected intake lot synced cleanly with latest batch state
  useEffect(() => {
    if (intakeLots.length === 0) {
      setSelectedIntakeBatch(null);
      return;
    }
    const existing = selectedIntakeBatch
      ? intakeLots.find((b) => b.id === selectedIntakeBatch.id)
      : null;
    if (!existing) {
      const first = intakeLots[0];
      const initialGrade = normalizeGradeLabel(first.aiGrade || first.grade || 'Grade A');
      setSelectedIntakeBatch(first);
      setOfficialGrade(initialGrade);
      setHasCustomRemarks(false);
      setInspectorRemarks(getDefaultInspectorNote(initialGrade));
      setAuditResult(null);
      setAuditError(null);
    } else if (existing !== selectedIntakeBatch) {
      setSelectedIntakeBatch(existing);
    }
  }, [batches]);

  // Cancel any in-flight AI audit when leaving ManagerPage
  useEffect(() => {
    return () => {
      auditTokenRef.current += 1;
    };
  }, []);

  // Default cold bay selection when viewing a GRADED lot in Incoming & Grading (prefer compatible thermal zone)
  useEffect(() => {
    if (!selectedIntakeBatch || selectedIntakeBatch.status !== 'GRADED' || chambers.length === 0) {
      return;
    }
    const lotTons = Number(selectedIntakeBatch.quantityQuintals || 0) * 0.1;
    const compatibleBay = chambers.find(
      (c) =>
        Number(c.usedTon || 0) + lotTons <= Number(c.capacityTon || 30) &&
        evaluateChamberCompatibility(selectedIntakeBatch.cropName || selectedIntakeBatch.cropType, c)
          .isCompatible
    );
    const fitBay = chambers.find(
      (c) => Number(c.usedTon || 0) + lotTons <= Number(c.capacityTon || 30)
    );
    setTargetChamberId(compatibleBay ? compatibleBay.id : fitBay ? fitBay.id : chambers[0].id);
    setAllowThermalOverride(false);
  }, [selectedIntakeBatch?.id, selectedIntakeBatch?.status, chambers]);

  const sidebarItems = [
    {
      key: 'incoming',
      label: 'Incoming & Grading',
      icon: ClipboardCheck,
      badge: String(intakeCount),
    },
    {
      key: 'chambers',
      label: 'Cold Chambers',
      icon: Warehouse,
      badge: `${occupiedBaysCount}/${chambers.length || 8}`,
    },
    {
      key: 'quality',
      label: 'Quality Monitor',
      icon: ShieldCheck,
      badge:
        storedBatches.length > 0
          ? String(qualityAttentionCount > 0 ? qualityAttentionCount : storedBatches.length)
          : undefined,
    },
    {
      key: 'dispatch',
      label: 'Dispatch & Transit',
      icon: Truck,
      badge: String(storedBatches.length),
    },
  ];

  const sidebarWidget = (
    <div className="bg-white/[0.05] border border-white/10 rounded-lg p-3 space-y-2">
      <div className="flex items-center justify-between text-xs">
        <span className="text-stone-300 font-medium">Terminal Load</span>
        <span className="font-mono-nums font-semibold text-white">
          {totalUsedTons.toFixed(1)} / {totalCapacityTons} T
        </span>
      </div>
      <div className="w-full h-1.5 rounded-sm bg-white/10 overflow-hidden">
        <div
          className="h-full bg-[#A8BFB4] transition-all duration-500"
          style={{ width: `${Math.max(utilizationPct, totalUsedTons > 0 ? 4 : 0)}%` }}
        />
      </div>
      <p className="text-xs font-mono-nums text-[#A8BFB4]/85">{utilizationPct}% utilized</p>
    </div>
  );

  const handleSelectIntakeLot = (batch) => {
    auditTokenRef.current += 1;
    setIsAuditing(false);
    setAuditResult(null);
    setAuditError(null);
    const nextGrade = normalizeGradeLabel(batch.aiGrade || batch.grade || 'Grade A');
    setSelectedIntakeBatch(batch);
    setOfficialGrade(nextGrade);
    setHasCustomRemarks(false);
    setInspectorRemarks(getDefaultInspectorNote(nextGrade));
  };

  const handleSelectManualGrade = (nextGrade) => {
    setOfficialGrade(nextGrade);
    if (!hasCustomRemarks) {
      setInspectorRemarks(getDefaultInspectorNote(nextGrade));
    }
  };

  const handleRunAiVerification = async () => {
    if (!selectedIntakeBatch || isAuditing) return;

    const token = ++auditTokenRef.current;
    setIsAuditing(true);
    setAuditError(null);

    try {
      const photoSrc =
        selectedIntakeBatch.photoUrl || getCropImage(selectedIntakeBatch.cropName);

      let dataUrl = photoSrc;
      if (!String(photoSrc).startsWith('data:')) {
        const response = await fetch(photoSrc);
        if (!response.ok) {
          throw new Error('Unable to load the farmer-submitted photograph for verification.');
        }
        const blob = await response.blob();
        dataUrl = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onloadend = () => resolve(reader.result);
          reader.onerror = () => reject(new Error('Failed to read submitted harvest photo.'));
          reader.readAsDataURL(blob);
        });
      }

      const [result] = await Promise.all([
        analyzeCropImage(dataUrl),
        new Promise((resolve) => setTimeout(resolve, 950)),
      ]);
      if (token !== auditTokenRef.current) return;

      if (!result.accepted || !result.isCrop || result.isSupportedCrop === false) {
        setAuditResult(null);
        setAuditError(
          result.reason || 'Could not verify submitted photo as Pomegranate, Onion, or Grapes harvest.'
        );
        return;
      }

      const detectedCrop = result.detectedCrop || result.cropType || result.crop || result.cropName || 'Pomegranate';
      const submittedCrop = selectedIntakeBatch.cropName || selectedIntakeBatch.cropType || 'Pomegranate';
      if (detectedCrop.toLowerCase() !== submittedCrop.toLowerCase()) {
        setAuditResult(null);
        setAuditError(
          `Mismatch detected: AI identified ${detectedCrop} on submitted photo (booked as ${submittedCrop}).`
        );
        return;
      }

      const verifiedGrade = normalizeGradeLabel(result.aiGrade || result.grade || 'Grade A');
      setAuditResult({
        cropType: detectedCrop,
        grade: verifiedGrade,
        freshnessScore: result.freshnessScore,
        blemishPct: result.blemishPct,
      });
      setAuditError(null);
      setOfficialGrade(verifiedGrade);
      setHasCustomRemarks(false);
      setInspectorRemarks(getDefaultInspectorNote(verifiedGrade));
    } catch (err) {
      if (token !== auditTokenRef.current) return;
      setAuditResult(null);
      setAuditError(err.message || 'Failed to verify farmer-submitted harvest photograph.');
    } finally {
      if (token === auditTokenRef.current) {
        setIsAuditing(false);
      }
    }
  };

  const handleConfirmGrading = async (e) => {
    e.preventDefault();
    if (!selectedIntakeBatch || isGrading) return;
    setIsGrading(true);
    try {
      const baselineAiGrade = normalizeGradeLabel(
        auditResult?.grade || selectedIntakeBatch.aiGrade || selectedIntakeBatch.grade || 'Grade A'
      );
      const tags = [];
      if (auditResult) {
        tags.push(`[AI Verified: ${auditResult.freshnessScore}% Fresh]`);
      }
      if (officialGrade !== baselineAiGrade) {
        tags.push(`[Manual Override from AI ${baselineAiGrade}]`);
      }
      const baseNote = inspectorRemarks.trim() || getDefaultInspectorNote(officialGrade);
      const finalNotes = tags.length > 0 ? `${tags.join(' ')} ${baseNote}` : baseNote;

      const updated = await approveAndStoreBatch(selectedIntakeBatch.id, {
        officialGrade,
        grade: officialGrade,
        inspectorNotes: finalNotes,
        inspectorName: user?.name || 'Suresh Deshmukh',
      });
      setChamberBatch(updated);
      setSelectedIntakeBatch(updated);
      setAuditResult(null);
      setAuditError(null);
    } catch {
      // Error toast is already surfaced by AgriStoreContext
    } finally {
      setIsGrading(false);
    }
  };

  const handleAssignFromIntake = async (e) => {
    e.preventDefault();
    if (!selectedIntakeBatch || !targetChamberId || isAssigningBay) return;
    setIsAssigningBay(true);
    try {
      await assignChamber(selectedIntakeBatch.id, targetChamberId);
      setChamberBatch(null);
      setActiveTab('chambers');
    } catch {
      // Error toast is already surfaced by AgriStoreContext
    } finally {
      setIsAssigningBay(false);
    }
  };

  const handleConfirmChamber = async (batchId, chamberId) => {
    await assignChamber(batchId, chamberId);
    setChamberBatch(null);
    setActiveTab('chambers');
  };

  return (
    <Layout
      title={
        activeTab === 'quality'
          ? 'Quality Monitor'
          : activeTab === 'dispatch'
          ? 'Dispatch & Transit'
          : 'Terminal Operations'
      }
      subtitle={
        activeTab === 'quality'
          ? 'Hubballi APMC Cold-Storage Inspection'
          : 'Hubballi APMC Cold-Chain'
      }
      sidebarItems={sidebarItems}
      activeSidebarKey={activeTab}
      onSelectSidebarKey={(key) => setActiveTab(key)}
      sidebarWidget={sidebarWidget}
    >
      <div className="space-y-5">
        <AnimatePresence>
          {toastMessage && (
            <motion.div
              initial={{ opacity: 0, y: -12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -12 }}
              className="fixed top-16 right-6 z-50 px-4 py-3 rounded-lg bg-white border border-[#A8BFB4] text-xs font-medium text-[#0B5D2A]"
            >
              {toastMessage}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Photographic Terminal Header Banner */}
        <section className="relative overflow-hidden rounded-xl border border-white/15 shadow-[0_14px_36px_-12px_rgba(0,0,0,0.55)] p-6 mb-6 text-white animate-enter">
          <img
            src="/images/grains-warehouse-bg.jpg"
            alt="Hubballi APMC cold storage facility"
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
          <div className="relative z-10 flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-[#A7F3D0] text-[11px] font-semibold uppercase tracking-[0.08em] font-mono-nums">
                Terminal WH-HUB-01 · {user?.name || 'Suresh Deshmukh'}
              </p>
              <h1 className="text-[24px] sm:text-[26px] text-white font-semibold tracking-tight mt-1">
                APMC Cold-Storage Operations
              </h1>
              <p className="text-[#E2E8E2] text-sm mt-1">
                Intake grading, zoned bay allocation, quality checks, and mandi dispatch.
              </p>
            </div>

            <div className="inline-flex items-center gap-2 rounded-md bg-[#11140F]/75 backdrop-blur-sm border border-white/15 px-3 py-1.5 text-xs font-medium text-emerald-200 shrink-0">
              <span className="relative flex h-2 w-2 shrink-0">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-400" />
              </span>
              <span>Live Telemetry Active</span>
            </div>
          </div>
        </section>

        {/* 4-KPI FROSTED HAIRLINE RAIL (hidden on Quality Monitor tab which renders its own 4-KPI rail) */}
        {activeTab !== 'quality' && (
          <section className="glass-card rounded-xl grid grid-cols-2 xl:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[#E2E7E3]">
            <div className="p-4 sm:px-5 space-y-1.5">
              <span className="micro-label block">Cold Capacity</span>
              <p className="kpi-value">
                {totalUsedTons.toFixed(1)} / {totalCapacityTons} T
              </p>
              <div className="w-full h-1 rounded-sm bg-[#E5E7E7] overflow-hidden">
                <div
                  className="h-full bg-[#0B5D2A] transition-all duration-700 ease-out"
                  style={{ width: `${Math.max(utilizationPct, totalUsedTons > 0 ? 4 : 0)}%` }}
                />
              </div>
              <p className="text-xs font-mono-nums text-[#0B5D2A] font-medium">
                {utilizationPct}% utilized
              </p>
            </div>

            <div className="p-4 sm:px-5 space-y-1.5">
              <span className="micro-label block">Active Bays</span>
              <p className="kpi-value">
                {occupiedBaysCount} / {chambers.length}
              </p>
              <p className="text-xs font-mono-nums text-[#5A5E64]">
                {standbyBays} {standbyBays === 1 ? 'bay' : 'bays'} on standby
              </p>
            </div>

            <div className="p-4 sm:px-5 space-y-1.5">
              <span className="micro-label block">Intake Queue</span>
              <p className="kpi-value">
                {intakeCount === 1 ? '1 Lot' : `${intakeCount} Lots`}
              </p>
              <p className="text-xs font-mono-nums text-[#5A5E64]">
                {officiallyGradedBatches.length} graded awaiting bay
              </p>
            </div>

            <div className="p-4 sm:px-5 space-y-1.5">
              <span className="micro-label block">Dispatched</span>
              <p className="kpi-value">
                {dispatchedBatches.length === 1 ? '1 Lot' : `${dispatchedBatches.length} Lots`}
              </p>
              <p className="text-xs font-mono-nums text-[#5A5E64]">
                {storedBatches.length} ready to dispatch
              </p>
            </div>
          </section>
        )}

        {/* ACTIVE OPERATIONAL VIEW */}
        <div key={`tab-enter-${activeTab}`} className="animate-enter">
          <AnimatePresence mode="wait">
          {activeTab === 'incoming' && (
            <motion.div
              key="tab-incoming"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.18 }}
              className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start"
            >
              {/* LEFT 7 COLS: ENTERPRISE INTAKE & GRADING TABLE */}
              <div className="xl:col-span-7 glass-card rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-[#E5E7E7] flex items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-semibold text-[#11140F]">
                      Farmer intake &amp; grading ({intakeLots.length})
                    </h2>
                    <p className="text-xs text-[#5A5E64] mt-0.5">
                      Select a submitted lot to confirm APMC grade or allocate a cold bay.
                    </p>
                  </div>
                </div>

                {intakeLots.length === 0 ? (
                  <div className="p-10 text-center space-y-3">
                    <div className="w-10 h-10 rounded-lg bg-[#F7F8F5] border border-[#E5E7E7] flex items-center justify-center mx-auto text-[#5A5E64]">
                      <Warehouse className="w-5 h-5" strokeWidth={1.75} />
                    </div>
                    <p className="text-sm text-[#5A5E64]">
                      All incoming farmer lots have been graded and assigned.
                    </p>
                    <div>
                      <button
                        type="button"
                        onClick={() => setActiveTab('chambers')}
                        className="btn-secondary"
                      >
                        <span>View Cold Chambers</span>
                        <ArrowRight className="w-4 h-4" strokeWidth={1.75} />
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-[#F7F8F5] border-b border-[#E5E7E7] text-xs font-medium text-[#5A5E64]">
                          <th className="py-3 px-4">Lot &amp; Crop</th>
                          <th className="py-3 px-3">Farmer</th>
                          <th className="py-3 px-3">AI Freshness</th>
                          <th className="py-3 px-3">Weight</th>
                          <th className="py-3 px-3">Status</th>
                          <th className="py-3 px-4 text-right" />
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E5E7E7] text-[13px]">
                        {intakeLots.map((batch) => {
                          const isSelected = selectedIntakeBatch?.id === batch.id;
                          const isGraded = batch.status === 'GRADED';
                          return (
                            <tr
                              key={batch.id}
                              onClick={() => handleSelectIntakeLot(batch)}
                              className={`cursor-pointer transition-colors ${
                                isSelected
                                  ? 'bg-[#EFF6F1] border-l-2 border-l-[#0B5D2A]'
                                  : 'border-l-2 border-l-transparent hover:bg-[#F7F8F5]'
                              }`}
                            >
                              <td className="py-3 px-4">
                                <div className="flex items-center gap-3 min-w-0">
                                  <img
                                    src={batch.photoUrl || getCropImage(batch.cropName)}
                                    alt={batch.cropName}
                                    onError={(e) => handleImageFallback(e)}
                                    className="w-10 h-10 rounded-lg object-cover border border-[#E5E7E7] shrink-0"
                                  />
                                  <div className="min-w-0">
                                    <p className="font-semibold text-[#11140F] truncate">
                                      {batch.cropName}
                                    </p>
                                    <p className="font-mono-nums text-[#5A5E64] truncate">
                                      {batch.id}
                                    </p>
                                  </div>
                                </div>
                              </td>
                              <td className="py-3 px-3 text-[#11140F] whitespace-nowrap">
                                {batch.farmerName}
                              </td>
                              <td className="py-3 px-3 font-mono-nums text-[#0B5D2A] font-medium whitespace-nowrap">
                                {batch.freshnessScore ?? 90}%
                              </td>
                              <td className="py-3 px-3 font-mono-nums font-medium text-[#11140F] whitespace-nowrap">
                                {batch.quantityQuintals} Qtl
                              </td>
                              <td className="py-3 px-3 whitespace-nowrap">
                                <span
                                  className={`px-2 py-0.5 rounded-md text-xs font-medium border ${
                                    isGraded
                                      ? 'bg-sky-50 text-sky-900 border-sky-200'
                                      : 'bg-amber-50 text-amber-900 border-amber-200'
                                  }`}
                                >
                                  {isGraded ? 'Graded' : 'Pending'}
                                </span>
                              </td>
                              <td className="py-3 px-4 text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedBatchForDrawer(batch);
                                  }}
                                  className="btn-ghost px-2"
                                  title="Inspect full record"
                                >
                                  <Eye className="w-4 h-4" strokeWidth={1.75} />
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* RIGHT 5 COLS: INSPECTION, GRADING, OR BAY ALLOCATION CARD */}
              <div className="xl:col-span-5 glass-card rounded-xl p-5 space-y-4">
                <div className="pb-3.5 border-b border-[#E5E7E7] flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Award className="w-4 h-4 text-[#0B5D2A]" strokeWidth={1.75} />
                    <h2 className="text-base font-semibold text-[#11140F]">
                      {selectedIntakeBatch?.status === 'GRADED'
                        ? 'Allocate Cold Bay'
                        : 'Official APMC Grading'}
                    </h2>
                  </div>
                  {selectedIntakeBatch && (
                    <span className="text-xs font-mono-nums text-[#5A5E64]">
                      {selectedIntakeBatch.id}
                    </span>
                  )}
                </div>

                {selectedIntakeBatch ? (
                  selectedIntakeBatch.status === 'GRADED' ? (() => {
                    const selectedBayObj = chambers.find((c) => c.id === targetChamberId) || null;
                    const bayCompat = selectedBayObj
                      ? evaluateChamberCompatibility(
                          selectedIntakeBatch.cropName || selectedIntakeBatch.cropType,
                          selectedBayObj
                        )
                      : { isCompatible: true, cropRule: null };

                    return (
                      <form onSubmit={handleAssignFromIntake} className="space-y-4">
                        <div className="flex items-center gap-3 p-3 rounded-lg bg-[#F7F8F5] border border-[#E5E7E7]">
                          <img
                            src={
                              selectedIntakeBatch.photoUrl ||
                              getCropImage(selectedIntakeBatch.cropName)
                            }
                            alt={selectedIntakeBatch.cropName}
                            onError={(e) => handleImageFallback(e)}
                            className="w-12 h-12 rounded-lg object-cover border border-[#E5E7E7] shrink-0"
                          />
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-[#11140F]">
                              {selectedIntakeBatch.cropName} · {selectedIntakeBatch.grade}
                            </p>
                            <p className="text-xs font-mono-nums text-[#5A5E64] mt-0.5">
                              {selectedIntakeBatch.quantityQuintals} Qtl (
                              {(Number(selectedIntakeBatch.quantityQuintals || 0) * 0.1).toFixed(1)} T) ·{' '}
                              {selectedIntakeBatch.farmerName}
                            </p>
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <label className="block text-sm font-medium text-[#11140F]">
                            Select target cold chamber
                          </label>
                          <select
                            value={targetChamberId}
                            onChange={(e) => {
                              setTargetChamberId(e.target.value);
                              setAllowThermalOverride(false);
                            }}
                            className="w-full h-10 px-3"
                          >
                            {chambers.map((c) => {
                              const free = Math.max(0, Number(c.capacityTon || 30) - Number(c.usedTon || 0));
                              const compat = evaluateChamberCompatibility(
                                selectedIntakeBatch.cropName || selectedIntakeBatch.cropType,
                                c
                              );
                              return (
                                <option key={c.id} value={c.id}>
                                  {c.id} ({c.temp} · {free.toFixed(1)} T free ·{' '}
                                  {compat.isCompatible ? 'Recommended' : 'Mismatch'})
                                </option>
                              );
                            })}
                          </select>
                        </div>

                        {!bayCompat.isCompatible && selectedBayObj && (
                          <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 text-xs text-amber-900 space-y-2">
                            <div className="flex items-start gap-2">
                              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" strokeWidth={1.75} />
                              <p className="leading-relaxed">
                                <strong className="font-semibold">Thermal / Humidity Mismatch:</strong>{' '}
                                {selectedIntakeBatch.cropName} prefers{' '}
                                {bayCompat.cropRule.zoneLabel} ({bayCompat.cropRule.targetLabel}),
                                but {selectedBayObj.id} runs at {selectedBayObj.temp} ·{' '}
                                {selectedBayObj.humidity}.
                              </p>
                            </div>
                            <label className="flex items-center gap-2 font-medium cursor-pointer pt-1">
                              <input
                                type="checkbox"
                                checked={allowThermalOverride}
                                onChange={(e) => setAllowThermalOverride(e.target.checked)}
                                className="w-4 h-4 accent-[#0B5D2A] rounded"
                              />
                              <span>Override thermal zone guard and proceed anyway</span>
                            </label>
                          </div>
                        )}

                        <button
                          type="submit"
                          disabled={
                            isAssigningBay || (!bayCompat.isCompatible && !allowThermalOverride)
                          }
                          className="btn-primary w-full !rounded-[8px]"
                        >
                          {isAssigningBay ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <Warehouse className="w-4 h-4" strokeWidth={1.75} />
                          )}
                          <span>{isAssigningBay ? 'Assigning bay...' : 'Assign to Cold Bay'}</span>
                        </button>
                      </form>
                    );
                  })() : (() => {
                    const farmerAiGrade = normalizeGradeLabel(
                      selectedIntakeBatch.aiGrade || selectedIntakeBatch.grade || 'Grade A'
                    );
                    const farmerFreshness = Number(selectedIntakeBatch.freshnessScore ?? 90);
                    const activeAiGrade = auditResult ? auditResult.grade : farmerAiGrade;
                    const activeFreshness = auditResult
                      ? auditResult.freshnessScore
                      : farmerFreshness;
                    const activeBlemish = auditResult
                      ? auditResult.blemishPct
                      : selectedIntakeBatch.blemishPct ?? 1.8;
                    const matchesAi = officialGrade === activeAiGrade;

                    return (
                      <form onSubmit={handleConfirmGrading} className="space-y-4">
                        {/* A. Locked Farmer Photo Preview Card */}
                        <div className="bg-[#F7F8F5] border border-[#E5E7E7] rounded-lg p-3.5 flex flex-wrap items-center justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <button
                              type="button"
                              onClick={() => setPhotoLightboxBatch(selectedIntakeBatch)}
                              title="View full-size harvest photo"
                              className="group relative w-14 h-14 !rounded-[8px] overflow-hidden border border-[#E5E7E7] hover:ring-2 hover:ring-[#0B5D2A] transition shrink-0 cursor-zoom-in"
                            >
                              <img
                                src={
                                  selectedIntakeBatch.photoUrl ||
                                  getCropImage(selectedIntakeBatch.cropName)
                                }
                                alt={selectedIntakeBatch.cropName}
                                onError={(e) => handleImageFallback(e)}
                                className="w-full h-full object-cover"
                              />
                            </button>
                            <div className="min-w-0">
                              <p className="text-base font-semibold text-[#11140F] truncate">
                                {selectedIntakeBatch.cropName}
                              </p>
                              <p className="text-xs font-mono-nums text-[#5A5E64] mt-0.5">
                                Freshness {activeFreshness}% · Blemish {activeBlemish}% ·{' '}
                                {selectedIntakeBatch.quantityQuintals} Qtl
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => setPhotoLightboxBatch(selectedIntakeBatch)}
                              className="btn-secondary !h-8 px-2.5 text-xs !rounded-[8px] shrink-0"
                            >
                              <Eye className="w-3.5 h-3.5 text-[#0B5D2A]" strokeWidth={1.75} />
                              <span>View photo</span>
                            </button>
                            <span className="!rounded-[6px] bg-[#EFF6F1] text-[#0B5D2A] border border-[#C6DEC9] text-xs font-medium px-2.5 py-1 shrink-0 whitespace-nowrap">
                              AI Suggested: {activeAiGrade}
                            </span>
                          </div>
                        </div>

                        {/* B. Tamper-Proof 1-Click AI Audit Row */}
                        <div className="rounded-lg border border-[#E5E7E7] bg-white px-3.5 py-2.5 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="min-w-0 flex-1">
                              {isAuditing ? (
                                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0B5D2A]">
                                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                                  <span>Verifying farmer&apos;s submitted photo with CLIP AI...</span>
                                </span>
                              ) : auditResult ? (
                                <span className="inline-flex items-start gap-1.5 text-xs font-medium text-[#0B5D2A] font-mono-nums">
                                  <CheckCircle2
                                    className="w-3.5 h-3.5 shrink-0 mt-0.5"
                                    strokeWidth={1.75}
                                  />
                                  <span>
                                    AI Verified Submitted Photo: {auditResult.cropType} ·{' '}
                                    {auditResult.grade} ({auditResult.freshnessScore}% fresh ·{' '}
                                    {auditResult.blemishPct}% blemish)
                                  </span>
                                </span>
                              ) : (
                                <span className="text-xs text-[#5A5E64] font-mono-nums">
                                  Submitted harvest photo · AI Pre-Scan: {farmerAiGrade} (
                                  {farmerFreshness}% fresh)
                                </span>
                              )}
                            </div>

                            <button
                              type="button"
                              disabled={isAuditing}
                              onClick={handleRunAiVerification}
                              className="btn-secondary !h-8 px-3 text-xs !rounded-[8px] shrink-0"
                            >
                              <ScanLine className="w-3.5 h-3.5" strokeWidth={1.75} />
                              <span>
                                {auditResult ? 'Re-verify with AI' : 'Run AI Verification'}
                              </span>
                            </button>
                          </div>

                          {auditError && (
                            <div className="bg-red-50 border border-red-200 rounded-lg px-3 py-2 text-xs text-red-800">
                              {auditError}
                            </div>
                          )}
                        </div>

                        {/* C. Manual Official APMC Grade Selector */}
                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <label className="text-sm font-medium text-[#11140F]">
                              Official APMC Grade (Manual Final Sign-Off)
                            </label>
                            <span
                              className={`rounded-md px-2 py-0.5 text-xs font-medium border whitespace-nowrap ${
                                matchesAi
                                  ? 'bg-[#EFF6F1] text-[#0B5D2A] border-[#C6DEC9]'
                                  : 'bg-amber-50 text-amber-800 border-amber-200'
                              }`}
                            >
                              {matchesAi ? 'Matches AI' : 'Manual Override'}
                            </span>
                          </div>

                          <div className="grid grid-cols-3 gap-2">
                            {['Grade A', 'Grade B', 'Grade C'].map((g) => {
                              const active = officialGrade === g;
                              return (
                                <button
                                  key={g}
                                  type="button"
                                  onClick={() => handleSelectManualGrade(g)}
                                  className={`h-10 !rounded-[8px] text-sm font-medium transition-colors cursor-pointer ${
                                    active
                                      ? 'bg-[#0B5D2A] text-white border border-[#0B5D2A]'
                                      : 'bg-white text-[#11140F] border border-[#D5D9D6] hover:border-[#0B5D2A]'
                                  }`}
                                >
                                  {g}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* D. Smart Grade-Matched Inspector Notes */}
                        <div className="space-y-1.5">
                          <label
                            htmlFor="inspector-grading-notes"
                            className="block text-sm font-medium text-[#11140F]"
                          >
                            Inspector notes
                          </label>
                          <textarea
                            id="inspector-grading-notes"
                            rows={3}
                            value={inspectorRemarks}
                            onChange={(e) => {
                              setHasCustomRemarks(true);
                              setInspectorRemarks(e.target.value);
                            }}
                            className="w-full p-3 rounded-lg"
                          />
                        </div>

                        {/* E. Primary CTA */}
                        <button
                          type="submit"
                          disabled={isGrading || isAuditing}
                          className="btn-primary w-full !h-11 !rounded-[8px]"
                        >
                          {isGrading ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <CheckCircle2 className="w-4 h-4" strokeWidth={1.75} />
                          )}
                          <span>
                            {isGrading ? 'Approving grade...' : 'Approve & Assign Grade'}
                          </span>
                        </button>
                      </form>
                    );
                  })()
                ) : (
                  <div className="py-10 text-center text-sm text-[#5A5E64]">
                    Select a lot from the intake table to review quality metrics and assign an
                    official grade.
                  </div>
                )}
              </div>
            </motion.div>
          )}

          {activeTab === 'chambers' && (
            <motion.div
              key="tab-chambers"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.18 }}
            >
              <ChamberStatusGrid
                chambers={chambers}
                batches={batches}
                chamberBatch={chamberBatch}
                officiallyGradedBatches={officiallyGradedBatches}
                onSelectBatchToAssign={(b) => setChamberBatch(b)}
                onAssignChamber={handleConfirmChamber}
                onJumpToDispatch={(b) => {
                  setDispatchingBatch(b);
                  setDispatchSubView('ready');
                  setActiveTab('dispatch');
                }}
              />
            </motion.div>
          )}

          {activeTab === 'quality' && (
            <motion.div
              key="tab-quality"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.18 }}
            >
              <QualityMonitorView
                batches={batches}
                chambers={chambers}
                onRefresh={refreshData}
                onShowToast={showToast}
                onDispatchLot={(b) => {
                  setDispatchingBatch(b);
                  setDispatchSubView('ready');
                  setActiveTab('dispatch');
                }}
              />
            </motion.div>
          )}

          {activeTab === 'dispatch' && (
            <motion.div
              key="tab-dispatch"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.18 }}
            >
              <ManagerDispatchPanel
                subView={dispatchSubView}
                onChangeSubView={setDispatchSubView}
                storedBatches={storedBatches}
                dispatchedBatches={dispatchedBatches}
                selectedBatch={dispatchingBatch}
                onSelectBatch={setDispatchingBatch}
                onDispatch={dispatchBatch}
                onConfirmDelivery={confirmDelivery}
                onRefresh={refreshData}
              />
            </motion.div>
          )}
        </AnimatePresence>
        </div>

        <SlideOverDrawer
          batch={
            selectedBatchForDrawer
              ? batches.find((b) => b.id === selectedBatchForDrawer.id) || selectedBatchForDrawer
              : null
          }
          onClose={() => setSelectedBatchForDrawer(null)}
        />

        {photoLightboxBatch && (
          <div
            className="fixed inset-0 z-[60] bg-[#11140F]/85 flex items-center justify-center p-4 sm:p-6"
            onClick={() => setPhotoLightboxBatch(null)}
            role="dialog"
            aria-modal="true"
            aria-label={`${photoLightboxBatch.cropName} full-size photo`}
          >
            <div
              className="relative max-w-4xl w-full flex flex-col items-center gap-3"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={() => setPhotoLightboxBatch(null)}
                className="self-end inline-flex items-center gap-1.5 px-3 py-1.5 !rounded-[8px] bg-[#11140F] border border-[#2A312B] text-white text-xs font-medium hover:bg-[#1E231C] cursor-pointer transition-colors"
                aria-label="Close full-size photo"
              >
                <X className="w-4 h-4" strokeWidth={1.75} />
                <span>Close</span>
              </button>
              <div className="w-full bg-[#11140F] border border-[#2A312B] !rounded-[8px] overflow-hidden">
                <img
                  src={photoLightboxBatch.photoUrl || getCropImage(photoLightboxBatch.cropName)}
                  alt={`${photoLightboxBatch.cropName} harvest batch`}
                  onError={(e) => handleImageFallback(e)}
                  className="max-h-[82vh] max-w-[90vw] w-full object-contain mx-auto bg-[#11140F]"
                />
                <div className="px-4 py-2.5 bg-white border-t border-[#E5E7E7] flex flex-wrap items-center justify-between gap-2 text-xs text-[#5A5E64]">
                  <span className="font-semibold text-[#11140F]">
                    {photoLightboxBatch.cropName} ·{' '}
                    <span className="font-mono-nums">{photoLightboxBatch.id}</span>
                  </span>
                  <span className="font-mono-nums">
                    Freshness {photoLightboxBatch.freshnessScore ?? photoLightboxBatch.freshness ?? photoLightboxBatch.aiResult?.freshness ?? 92}% ·{' '}
                    {photoLightboxBatch.quantityQuintals} Qtl
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </Layout>
  );
}
