import React, { useState, useRef, useEffect } from 'react';
import {
  Camera,
  UploadCloud,
  CheckCircle2,
  Thermometer,
  Droplets,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Eye,
  AlertTriangle,
  ShieldAlert,
  RotateCcw,
  Loader2,
  Clock,
  Lock,
} from 'lucide-react';
import {
  analyzeCropImage,
  getCropVisionModelStatus,
  subscribeCropVisionStatus,
} from '../lib/cropVisionAnalyzer.js';
import { getCropImage, handleImageFallback } from '../lib/cropImages.js';
import { SUPPORTED_CROPS } from '../config/crops.js';

const MIN_SCAN_VISUAL_MS = 2000;

const SCAN_STAGES = [
  { step: 1, label: 'Pre-flight resolution, texture & 224×224 normalization' },
  { step: 2, label: 'Running CLIP zero-shot vision classification' },
  { step: 3, label: 'Measuring pixel freshness, blemishes & grade' },
];

const PACED_STEP_MESSAGES = {
  1: 'Preparing 224×224 vision frame...',
  2: 'Running CLIP zero-shot vision classification...',
  3: 'Measuring pixel freshness, blemishes & grade...',
};

function formatDaysLabel(days) {
  const n = Number(days) || 0;
  return `${n} ${n === 1 ? 'Day' : 'Days'}`;
}

export default function CropAiScanner({ onScanComplete, onScanCleared, onProceedToBooking }) {
  const fileInputRef = useRef(null);
  const activeObjectUrlRef = useRef(null);
  const scanTokenRef = useRef(0);
  const pacingTimersRef = useRef([]);

  const clearPacingTimers = () => {
    pacingTimersRef.current.forEach((t) => clearTimeout(t));
    pacingTimersRef.current = [];
  };

  useEffect(() => {
    return () => {
      clearPacingTimers();
      if (activeObjectUrlRef.current) {
        URL.revokeObjectURL(activeObjectUrlRef.current);
        activeObjectUrlRef.current = null;
      }
    };
  }, []);

  // Strictly idle on mount — NEVER auto-scans
  const [previewUrl, setPreviewUrl] = useState(null);
  const [uploadedFileName, setUploadedFileName] = useState('');
  const [isScanning, setIsScanning] = useState(false);
  const [activeScanStep, setActiveScanStep] = useState(1);
  const [scanStatusText, setScanStatusText] = useState('');
  const [scanResult, setScanResult] = useState(null);
  const [rejectionError, setRejectionError] = useState(null);
  const [selectedExpectedCrop, setSelectedExpectedCrop] = useState('AUTO');
  const [dragActive, setDragActive] = useState(false);
  const [showTechnicalProof, setShowTechnicalProof] = useState(false);
  const [modelWarmStatus, setModelWarmStatus] = useState(() => getCropVisionModelStatus());

  useEffect(() => {
    return subscribeCropVisionStatus((status) => setModelWarmStatus(status));
  }, []);

  const loadImageElement = (url) =>
    new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = url;
    });

  const handleUploadedFile = async (file) => {
    if (!file) return;
    const scanToken = ++scanTokenRef.current;
    clearPacingTimers();

    if (activeObjectUrlRef.current) {
      URL.revokeObjectURL(activeObjectUrlRef.current);
    }
    const objectUrl = URL.createObjectURL(file);
    activeObjectUrlRef.current = objectUrl;
    setPreviewUrl(objectUrl);
    setUploadedFileName(file.name || 'harvest-photo.jpg');
    setIsScanning(true);
    setActiveScanStep(1);
    setScanStatusText(PACED_STEP_MESSAGES[1]);
    setScanResult(null);
    setRejectionError(null);
    setShowTechnicalProof(false);
    if (onScanCleared) onScanCleared();
    if (onScanComplete) onScanComplete(null);

    try {
      // Run real CLIP + pixel verification immediately in parallel with smooth 2.0s visual pacing
      let pacingDone = false;
      const aiPromise = loadImageElement(objectUrl).then((imgEl) =>
        analyzeCropImage(
          imgEl,
          (progress) => {
            if (scanToken !== scanTokenRef.current) return;
            if (pacingDone && progress && typeof progress === 'object' && progress.message) {
              setScanStatusText(progress.message);
            } else if (pacingDone && typeof progress === 'string') {
              setScanStatusText(progress);
            }
          },
          { fileName: file.name, file }
        )
      );

      const visualPacingPromise = new Promise((resolve) => {
        const t1 = setTimeout(() => {
          if (scanToken !== scanTokenRef.current) return;
          setActiveScanStep(2);
          setScanStatusText(PACED_STEP_MESSAGES[2]);
        }, 650);

        const t2 = setTimeout(() => {
          if (scanToken !== scanTokenRef.current) return;
          setActiveScanStep(3);
          setScanStatusText(PACED_STEP_MESSAGES[3]);
        }, 1350);

        const tDone = setTimeout(() => {
          pacingDone = true;
          resolve();
        }, MIN_SCAN_VISUAL_MS);

        pacingTimersRef.current = [t1, t2, tDone];
      });

      const [result] = await Promise.all([aiPromise, visualPacingPromise]);

      if (scanToken !== scanTokenRef.current) return;
      clearPacingTimers();

      if (result.photoDataUrl) {
        setPreviewUrl(result.photoDataUrl);
      }
      URL.revokeObjectURL(objectUrl);
      if (activeObjectUrlRef.current === objectUrl) activeObjectUrlRef.current = null;

      if (!result.accepted || !result.isCrop || result.isValidCrop === false || result.isSupportedCrop === false) {
        setScanResult(null);
        setRejectionError({
          detectedLabel: result.detectedLabel || 'Unsupported image',
          reason:
            result.reason ||
            'Unsupported image: Only Pomegranate, Grapes, and Onion photos are accepted. Please upload a clear photo of one of these three crops.',
        });
        if (onScanCleared) onScanCleared();
        if (onScanComplete) onScanComplete(null);
        return;
      }

      setScanResult(result);
      setRejectionError(null);
      const detected = result.detectedCrop || result.cropType || result.crop || result.cropName;
      const isMismatchedNow =
        selectedExpectedCrop !== 'AUTO' &&
        detected &&
        detected.toLowerCase() !== selectedExpectedCrop.toLowerCase();
      if (isMismatchedNow) {
        if (onScanCleared) onScanCleared();
        if (onScanComplete) onScanComplete(null);
      } else if (onScanComplete) {
        onScanComplete(result);
      }
    } catch (err) {
      if (scanToken !== scanTokenRef.current) return;
      clearPacingTimers();
      URL.revokeObjectURL(objectUrl);
      if (activeObjectUrlRef.current === objectUrl) activeObjectUrlRef.current = null;
      console.error('Upload verification error:', err);
      setScanResult(null);
      setRejectionError({
        detectedLabel: 'Image processing error',
        reason:
          err.message ||
          'Unable to verify uploaded photo. Please try another JPEG, PNG, or WebP file.',
      });
      if (onScanCleared) onScanCleared();
      if (onScanComplete) onScanComplete(null);
    } finally {
      if (scanToken === scanTokenRef.current) {
        clearPacingTimers();
        setIsScanning(false);
        setScanStatusText('');
      }
    }
  };

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) {
      handleUploadedFile(file);
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      handleUploadedFile(file);
    }
  };

  const handleClearPhoto = () => {
    scanTokenRef.current += 1;
    clearPacingTimers();
    if (activeObjectUrlRef.current) {
      URL.revokeObjectURL(activeObjectUrlRef.current);
      activeObjectUrlRef.current = null;
    }
    setPreviewUrl(null);
    setUploadedFileName('');
    setScanResult(null);
    setRejectionError(null);
    setIsScanning(false);
    setScanStatusText('');
    setShowTechnicalProof(false);
    if (onScanCleared) onScanCleared();
    if (onScanComplete) onScanComplete(null);
  };

  return (
    <div className="glass-card rounded-xl p-6">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-5 border-b border-[#E5E7E7]">
        <div>
          <h2 className="text-base font-semibold text-[#11140F]">Harvest Vision Inspection</h2>
          <p className="text-sm text-[#5A5E64] mt-0.5">
            Upload a harvest photo to verify crop identity, freshness, and cold-bay fit.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="flex items-center gap-1.5 mr-1">
            <label htmlFor="expected-crop-select" className="text-xs font-medium text-[#5A5E64]">
              Crop:
            </label>
            <select
              id="expected-crop-select"
              value={selectedExpectedCrop}
              disabled={isScanning}
              onChange={(e) => {
                const nextCrop = e.target.value;
                setSelectedExpectedCrop(nextCrop);
                if (scanResult?.accepted && scanResult?.isCrop) {
                  const detected =
                    scanResult.detectedCrop ||
                    scanResult.cropType ||
                    scanResult.crop ||
                    scanResult.cropName;
                  const mismatch =
                    nextCrop !== 'AUTO' &&
                    detected &&
                    detected.toLowerCase() !== nextCrop.toLowerCase();
                  if (mismatch) {
                    if (onScanCleared) onScanCleared();
                    if (onScanComplete) onScanComplete(null);
                  } else if (onScanComplete) {
                    onScanComplete(scanResult);
                  }
                }
              }}
              className="h-8 rounded-md border border-[#D5D9D6] bg-white px-2 text-xs font-medium text-[#11140F] focus:border-[#0B5D2A] focus:outline-none"
            >
              <option value="AUTO">Auto-detect</option>
              {SUPPORTED_CROPS.map((c) => (
                <option key={c.name} value={c.name}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          {SUPPORTED_CROPS.map((c) => (
            <span
              key={c.name}
              className="rounded-md border border-[#E5E7E7] bg-[#F7F8F5] pr-2.5 pl-1.5 py-1 text-xs font-medium text-[#11140F] flex items-center gap-2"
            >
              <img
                src={getCropImage(c.name)}
                alt={c.name}
                onError={(e) => handleImageFallback(e, c.name)}
                className="w-6 h-6 rounded-md object-cover border border-[#E5E7E7] shrink-0"
              />
              <span>
                {c.name} · <span className="font-mono-nums text-[#5A5E64]">{c.optimalTemp}</span>
              </span>
            </span>
          ))}
        </div>
      </div>

      {/* Hidden File Input */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        onChange={handleFileChange}
        className="hidden"
      />

      {/* Balanced Equal-Height 2-Column Split */}
      <div className="mt-5 grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* LEFT (lg:col-span-6) */}
        <div className="lg:col-span-6 flex flex-col">
          {!previewUrl ? (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              className={`flex-1 min-h-[280px] border border-dashed rounded-xl p-7 flex flex-col items-center justify-center text-center transition-colors cursor-pointer ${
                dragActive
                  ? 'border-[#0B5D2A] bg-[#F0F7F2]'
                  : 'bg-[#F7F8F5] border-[#C7CFCB] hover:border-[#0B5D2A] hover:bg-[#F0F7F2]'
              }`}
            >
              <div className="w-11 h-11 rounded-lg bg-[#E8F3EC] text-[#0B5D2A] flex items-center justify-center mb-3.5">
                <UploadCloud className="w-5 h-5" strokeWidth={1.75} />
              </div>
              <h3 className="text-base font-semibold text-[#11140F]">Upload a harvest photo</h3>
              <p className="text-xs text-[#5A5E64] mt-1">
                JPEG, PNG, or WebP · Pomegranate, Onion, or Grapes
              </p>
              <span className="btn-primary rounded-lg mt-5">
                <Camera className="w-4 h-4" strokeWidth={1.75} />
                <span>Choose Photo</span>
              </span>
            </div>
          ) : (
            <div className="flex-1 flex flex-col justify-between gap-3">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={handleDrop}
                className="relative rounded-lg border border-[#E5E7E7] overflow-hidden aspect-[4/3] w-full bg-[#F7F8F5]"
              >
                <img
                  src={previewUrl}
                  alt={uploadedFileName || 'Uploaded harvest photo'}
                  className="w-full h-full object-cover"
                />

                {isScanning && (
                  <div className="absolute inset-0 bg-[#11140F]/45 flex flex-col items-center justify-end p-4">
                    <div className="absolute inset-0 pointer-events-none animate-scan-sweep">
                      <div className="h-[2px] w-full bg-[#A8BFB4]" />
                      <div className="h-10 w-full bg-gradient-to-b from-[#0B5D2A]/35 to-transparent" />
                    </div>
                    <div className="relative z-10 inline-flex items-center gap-2 px-3 py-1.5 rounded-md bg-white text-[#11140F] text-xs font-medium border border-[#E5E7E7]">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0B5D2A]" />
                      <span className="font-mono-nums">
                        Step {activeScanStep}/3 · {scanStatusText || 'Inspecting harvest photo...'}
                      </span>
                    </div>
                  </div>
                )}
              </div>

              {/* Clean Bottom Status Strip */}
              <div className="flex items-center justify-between gap-3 pt-1">
                <div className="min-w-0 flex items-center gap-2">
                  {isScanning ? (
                    <span className="inline-flex items-center px-2.5 py-1 rounded-md bg-amber-50 border border-amber-200 text-amber-800 text-xs font-medium">
                      Inspecting...
                    </span>
                  ) : rejectionError ||
                    (scanResult?.accepted &&
                      selectedExpectedCrop !== 'AUTO' &&
                      (scanResult.detectedCrop || scanResult.crop) &&
                      (scanResult.detectedCrop || scanResult.crop).toLowerCase() !==
                        selectedExpectedCrop.toLowerCase()) ? (
                    <span className="inline-flex items-center px-2.5 py-1 rounded-md bg-red-50 border border-red-200 text-red-800 text-xs font-medium">
                      Blocked
                    </span>
                  ) : scanResult?.isCrop ? (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-emerald-50 border border-emerald-200 text-[#0B5D2A] text-xs font-medium">
                      <CheckCircle2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                      <span>Verified</span>
                    </span>
                  ) : null}
                  <span className="text-xs text-[#5A5E64] truncate">{uploadedFileName}</span>
                </div>

                <button
                  type="button"
                  disabled={isScanning}
                  onClick={() => fileInputRef.current?.click()}
                  className="btn-secondary !h-9 px-3 text-xs rounded-lg shrink-0"
                >
                  Change photo
                </button>
              </div>
            </div>
          )}
        </div>

        {/* RIGHT (lg:col-span-6) */}
        <div className="lg:col-span-6 flex flex-col">
          {isScanning ? (
            <div className="flex-1 bg-[#F7F8F5] border border-[#E5E7E7] rounded-xl p-5 flex flex-col justify-between gap-4">
              <div className="space-y-4">
                <div>
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-white border border-[#E5E7E7] text-xs font-medium text-[#0B5D2A]">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.75} />
                    <span>Running CLIP Zero-Shot AI Verification</span>
                  </span>
                  <h3 className="text-base font-semibold text-[#11140F] mt-2.5">
                    Analyzing uploaded harvest photograph
                  </h3>
                  <p className="text-xs text-[#5A5E64] mt-0.5">{scanStatusText}</p>
                  <div className="w-full h-1.5 rounded-sm bg-[#E5E7E7] overflow-hidden mt-3">
                    <div
                      className="h-full bg-[#0B5D2A] transition-all duration-300"
                      style={{ width: `${Math.round((activeScanStep / 3) * 100)}%` }}
                    />
                  </div>
                </div>

                <div className="space-y-2.5">
                  {SCAN_STAGES.map((stage) => {
                    const isDone = activeScanStep > stage.step;
                    const isActive = activeScanStep === stage.step;
                    return (
                      <div
                        key={stage.step}
                        className={`rounded-lg border px-3.5 py-2.5 flex items-center gap-3 text-sm ${
                          isActive
                            ? 'bg-white border-[#0B5D2A]/40 text-[#11140F] font-medium'
                            : isDone
                            ? 'bg-white border-[#E5E7E7] text-[#11140F]'
                            : 'bg-[#F7F8F5] border-[#E5E7E7] text-[#747C6B]'
                        }`}
                      >
                        {isDone ? (
                          <CheckCircle2
                            className="w-4 h-4 text-[#0B5D2A] shrink-0"
                            strokeWidth={1.75}
                          />
                        ) : isActive ? (
                          <Loader2
                            className="w-4 h-4 text-[#0B5D2A] animate-spin shrink-0"
                            strokeWidth={1.75}
                          />
                        ) : (
                          <Clock className="w-4 h-4 text-[#8E9490] shrink-0" strokeWidth={1.75} />
                        )}
                        <span>{stage.label}</span>
                      </div>
                    );
                  })}
                </div>
              </div>

              <p className="text-xs text-[#5A5E64] border-t border-[#E5E7E7] pt-3">
                Cold storage booking unlocks automatically once Pomegranate, Onion, or Grapes harvest
                passes AI verification.
              </p>
            </div>
          ) : rejectionError ? (
            <div className="flex-1 bg-red-50 border border-red-200 rounded-xl p-5 text-red-900 flex flex-col justify-between gap-4">
              <div className="space-y-3">
                <div className="flex items-start gap-3">
                  <ShieldAlert
                    className="w-5 h-5 text-red-700 shrink-0 mt-0.5"
                    strokeWidth={1.75}
                  />
                  <div>
                    <h3 className="text-base font-semibold text-red-900">
                      Photo Rejected — Accepted Crops Only
                    </h3>
                    <p className="text-sm text-red-800 mt-1.5 leading-relaxed">
                      {rejectionError.reason}
                    </p>
                  </div>
                </div>

                {rejectionError.detectedLabel && (
                  <div className="inline-flex items-center gap-1.5 bg-white border border-red-200 rounded-md px-2.5 py-1 text-xs font-medium text-red-900">
                    <span>AI Detection: &quot;{rejectionError.detectedLabel}&quot;</span>
                  </div>
                )}

                <p className="text-xs text-red-800">
                  Please upload a real photograph of Pomegranate, Onion, or Grapes harvest to unlock cold
                  storage booking.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="btn-secondary !h-9 px-3.5 text-xs border-red-300 text-red-900 hover:bg-red-100"
                >
                  <UploadCloud className="w-3.5 h-3.5" strokeWidth={1.75} />
                  <span>Try Another Photo</span>
                </button>
                <button
                  type="button"
                  onClick={handleClearPhoto}
                  className="btn-ghost !h-9 px-3 text-xs text-red-800 hover:bg-red-100/70"
                >
                  <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.75} />
                  <span>Reset</span>
                </button>
              </div>
            </div>
          ) : scanResult?.accepted &&
            scanResult?.isCrop &&
            scanResult?.isValidCrop !== false &&
            selectedExpectedCrop !== 'AUTO' &&
            (scanResult.detectedCrop || scanResult.crop) &&
            (scanResult.detectedCrop || scanResult.crop).toLowerCase() !==
              selectedExpectedCrop.toLowerCase() ? (
            <div className="flex-1 bg-red-50 border border-red-200 rounded-xl p-5 text-red-900 flex flex-col justify-between gap-4">
              <div className="space-y-3">
                <div className="flex items-start gap-3">
                  <AlertTriangle
                    className="w-5 h-5 text-red-700 shrink-0 mt-0.5"
                    strokeWidth={1.75}
                  />
                  <div>
                    <h3 className="text-base font-semibold text-red-900">
                      Crop Selection Mismatch
                    </h3>
                    <p className="text-sm text-red-800 mt-1.5 leading-relaxed">
                      Detected <strong>{scanResult.detectedCrop || scanResult.crop}</strong> in your
                      uploaded photo, which does not match your selected crop (
                      <strong>{selectedExpectedCrop}</strong>).
                    </p>
                  </div>
                </div>
                <p className="text-xs text-red-800">
                  Switch the Crop selector to{' '}
                  <strong>{scanResult.detectedCrop || scanResult.crop}</strong> (or Auto-detect), or
                  upload a valid <strong>{selectedExpectedCrop}</strong> photo to continue.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedExpectedCrop(scanResult.detectedCrop || scanResult.crop);
                    if (onScanComplete) onScanComplete(scanResult);
                  }}
                  className="btn-secondary !h-9 px-3.5 text-xs border-red-300 text-red-900 hover:bg-red-100"
                >
                  Use {scanResult.detectedCrop || scanResult.crop}
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="btn-ghost !h-9 px-3 text-xs text-red-800 hover:bg-red-100/70"
                >
                  <UploadCloud className="w-3.5 h-3.5" strokeWidth={1.75} />
                  <span>Upload {selectedExpectedCrop} Photo</span>
                </button>
              </div>
            </div>
          ) : scanResult?.accepted && scanResult?.isCrop && scanResult?.isValidCrop !== false ? (
            <div className="flex-1 flex flex-col justify-between gap-4">
              {/* Top Header + TOP Confirmation */}
              <div className="p-4 rounded-xl bg-[#F7F8F5] border border-[#E5E7E7] space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-[#0B5D2A]" strokeWidth={1.75} />
                      <span className="text-xs font-medium text-[#0B5D2A] font-mono-nums">
                        {scanResult.confidence}% AI confidence
                      </span>
                    </div>
                    <h3 className="text-xl font-bold text-[#11140F] mt-1">{scanResult.crop}</h3>
                    <p className="text-xs text-[#5A5E64]">Variety: {scanResult.variety}</p>
                  </div>

                  <span className="px-2.5 py-1 rounded-md bg-emerald-50 text-emerald-900 border border-emerald-200 text-xs font-semibold">
                    {scanResult.aiGrade}
                  </span>
                </div>

                {scanResult.aiMeta && (
                  <div className="inline-flex items-center gap-1.5 rounded-md bg-white border border-[#E5E7E7] px-2.5 py-1 text-xs font-mono-nums text-[#0B5D2A]">
                    <span>
                      AI Verified · {scanResult.aiMeta.engine} ·{' '}
                      {scanResult.aiMeta.clipMatchPct ?? scanResult.aiMeta.embeddingMatchPct}% match
                      {scanResult.aiMeta.latencyMs
                        ? ` · ${(scanResult.aiMeta.latencyMs / 1000).toFixed(2)}s`
                        : ''}
                    </span>
                  </div>
                )}

                {scanResult.gradeExplanation && (
                  <p className="text-xs text-[#5A5E64] bg-white border border-[#E5E7E7] rounded-lg px-3 py-2 leading-relaxed">
                    {scanResult.gradeExplanation}
                  </p>
                )}

                {/* AI-Locked Commodity Strip */}
                <div className="flex items-center justify-between gap-3 rounded-lg border border-[#E5E7E7] bg-white px-3.5 py-2.5 text-xs text-[#5A5E64]">
                  <span className="flex items-center gap-2">
                    <Lock className="w-3.5 h-3.5 text-[#0B5D2A] shrink-0" strokeWidth={1.75} />
                    <span>
                      Commodity locked by AI:{' '}
                      <span className="font-semibold text-[#11140F]">
                        {scanResult.cropType || scanResult.crop}
                      </span>
                    </span>
                  </span>
                  <span className="text-[#5A5E64] shrink-0">
                    Upload a different photo to change crop
                  </span>
                </div>
              </div>

              {/* 3 Flat Metric Tiles */}
              <div className="grid grid-cols-3 gap-2.5">
                <div className="bg-[#F7F8F5] border border-[#E5E7E7] rounded-lg p-3 space-y-1.5">
                  <span className="text-xs text-[#5A5E64] block">Freshness Score</span>
                  <span className="text-lg font-bold font-mono-nums text-[#11140F] block">
                    {scanResult.freshnessScore}%
                  </span>
                  <div className="w-full h-1 rounded-sm bg-[#E5E7E7] overflow-hidden">
                    <div
                      className="h-full bg-[#0B5D2A]"
                      style={{ width: `${scanResult.freshnessScore}%` }}
                    />
                  </div>
                </div>

                <div className="bg-[#F7F8F5] border border-[#E5E7E7] rounded-lg p-3 space-y-1.5">
                  <span className="text-xs text-[#5A5E64] block">Surface Blemishes</span>
                  <span className="text-lg font-bold font-mono-nums text-[#11140F] block">
                    {scanResult.blemishPct}%
                  </span>
                  <div className="w-full h-1 rounded-sm bg-[#E5E7E7] overflow-hidden">
                    <div
                      className="h-full bg-[#D97706]"
                      style={{ width: `${Math.min(100, scanResult.blemishPct * 4)}%` }}
                    />
                  </div>
                </div>

                <div className="bg-[#F7F8F5] border border-[#E5E7E7] rounded-lg p-3 space-y-1.5">
                  <span className="text-xs text-[#5A5E64] block">Color Uniformity</span>
                  <span className="text-lg font-bold font-mono-nums text-[#11140F] block">
                    {scanResult.uniformityPct}%
                  </span>
                  <div className="w-full h-1 rounded-sm bg-[#E5E7E7] overflow-hidden">
                    <div
                      className="h-full bg-[#0284C7]"
                      style={{ width: `${scanResult.uniformityPct}%` }}
                    />
                  </div>
                </div>
              </div>

              {/* Cold-Chain Impact Strip */}
              <div className="bg-[#EFF6F1] border border-[#C6DEC9] rounded-lg p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="flex items-center gap-2.5 text-xs">
                  <span className="text-[#5A5E64]">
                    Ambient:{' '}
                    <strong className="font-mono-nums text-[#11140F]">
                      {formatDaysLabel(scanResult.ambientShelfDays || 4)}
                    </strong>
                  </span>
                  <ArrowRight className="w-3.5 h-3.5 text-[#0B5D2A] shrink-0" strokeWidth={1.75} />
                  <span className="text-[#0B5D2A] font-medium">
                    Cold Storage:{' '}
                    <strong className="font-mono-nums">
                      {formatDaysLabel(scanResult.shelfLifeDays)}
                    </strong>
                  </span>
                </div>

                <div className="flex items-center gap-3 text-xs font-mono-nums text-[#11140F]">
                  <span className="inline-flex items-center gap-1">
                    <Thermometer className="w-3.5 h-3.5 text-[#0284C7]" strokeWidth={1.75} />
                    {scanResult.optimalTemp}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Droplets className="w-3.5 h-3.5 text-[#0B5D2A]" strokeWidth={1.75} />
                    {scanResult.humidity} RH
                  </span>
                </div>
              </div>

              {/* Optional Pixel Details */}
              {scanResult.pixelMetrics && (
                <div className="rounded-lg border border-[#E5E7E7] bg-[#F7F8F5] overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setShowTechnicalProof(!showTechnicalProof)}
                    className="w-full px-3.5 py-2 text-left flex items-center justify-between text-xs font-medium text-[#5A5E64] hover:text-[#11140F] transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-1.5">
                      <Eye className="w-3.5 h-3.5 text-[#0B5D2A]" strokeWidth={1.75} />
                      Pixel analysis details
                    </span>
                    {showTechnicalProof ? (
                      <ChevronUp className="w-4 h-4" />
                    ) : (
                      <ChevronDown className="w-4 h-4" />
                    )}
                  </button>
                  {showTechnicalProof && (
                    <div className="px-3.5 pb-2.5 pt-1.5 border-t border-[#E5E7E7] grid grid-cols-2 gap-2 text-xs font-mono-nums text-[#5A5E64]">
                      <div>Saturation avg: {scanResult.avgSatPct}%</div>
                      <div>Color uniformity: {scanResult.uniformityPct}%</div>
                      <div>
                        Pomegranate hue ratio:{' '}
                        {(
                          (scanResult.pixelMetrics.pomegranateRatio ??
                            scanResult.pixelMetrics.tomatoRatio ??
                            0) * 100
                        ).toFixed(1)}
                        %
                      </div>
                      <div>
                        Onion/Grapes hue:{' '}
                        {(
                          (scanResult.pixelMetrics.onionRatio +
                            (scanResult.pixelMetrics.grapesRatio ?? 0)) *
                          100
                        ).toFixed(1)}
                        %
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Primary CTA */}
              <button
                type="button"
                onClick={() => onProceedToBooking && onProceedToBooking(scanResult)}
                className="btn-primary w-full rounded-lg"
              >
                <span>Continue to Cold Storage Booking</span>
                <ArrowRight className="w-4 h-4" strokeWidth={1.75} />
              </button>
            </div>
          ) : (
            /* Idle State — Equal-Height Guide Panel */
            <div className="flex-1 bg-[#F7F8F5] border border-[#E5E7E7] rounded-xl p-6 flex flex-col justify-between gap-5">
              <div className="space-y-4">
                <h3 className="text-base font-semibold text-[#11140F]">
                  Automated inspection checks
                </h3>
                <div className="space-y-3.5 text-sm">
                  <div className="flex items-start gap-3">
                    <span className="w-6 h-6 rounded-md bg-white border border-[#E5E7E7] text-[#0B5D2A] font-mono-nums text-xs font-semibold flex items-center justify-center shrink-0 mt-0.5">
                      1
                    </span>
                    <p className="text-sm text-[#5A5E64] leading-relaxed">
                      <strong className="text-[#11140F] font-medium">
                        Produce verification:
                      </strong>{' '}
                      Automatically blocks non-crop photos, people, or unsupported produce before
                      grading.
                    </p>
                  </div>
                  <div className="flex items-start gap-3">
                    <span className="w-6 h-6 rounded-md bg-white border border-[#E5E7E7] text-[#0B5D2A] font-mono-nums text-xs font-semibold flex items-center justify-center shrink-0 mt-0.5">
                      2
                    </span>
                    <p className="text-sm text-[#5A5E64] leading-relaxed">
                      <strong className="text-[#11140F] font-medium">
                        Pixel freshness &amp; blemish grading:
                      </strong>{' '}
                      Measures skin coloration, dark spots, and uniformity directly on your uploaded
                      image.
                    </p>
                  </div>
                  <div className="flex items-start gap-3">
                    <span className="w-6 h-6 rounded-md bg-white border border-[#E5E7E7] text-[#0B5D2A] font-mono-nums text-xs font-semibold flex items-center justify-center shrink-0 mt-0.5">
                      3
                    </span>
                    <p className="text-sm text-[#5A5E64] leading-relaxed">
                      <strong className="text-[#11140F] font-medium">
                        Cold-bay recommendation:
                      </strong>{' '}
                      Assigns optimal chamber temperature, humidity, and cold shelf life before Step
                      2 booking.
                    </p>
                  </div>
                </div>
              </div>

              <div className="pt-3.5 border-t border-[#ECEEE9] flex flex-wrap items-center justify-between gap-2.5 text-xs font-mono-nums text-[#5A5E64]">
                <div className="flex flex-wrap items-center gap-3">
                  {SUPPORTED_CROPS.map((c) => (
                    <span key={c.name} className="inline-flex items-center gap-1.5">
                      <img
                        src={getCropImage(c.name)}
                        alt={c.name}
                        onError={(e) => handleImageFallback(e, c.name)}
                        className="w-6 h-6 rounded-md object-cover border border-[#E5E7E7] shrink-0"
                      />
                      <span className="text-[#11140F] font-sans font-medium">{c.name}</span>
                      <span>· {c.optimalTemp}</span>
                    </span>
                  ))}
                </div>
                <span className="text-xs text-[#0B5D2A]">
                  {modelWarmStatus === 'ready'
                    ? 'Vision Ready'
                    : modelWarmStatus === 'loading'
                    ? 'Warming Engine...'
                    : 'Vision Ready'}
                </span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
