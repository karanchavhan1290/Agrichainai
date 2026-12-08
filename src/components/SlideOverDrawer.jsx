import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X,
  ShieldCheck,
  Thermometer,
  Droplets,
  Clock,
  CheckCircle2,
  ArrowUpRight,
  Copy,
  Check,
  Maximize2,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { handleImageFallback, getCropImage } from '../lib/cropImages.js';
import { getStatusLabel } from '../context/AgriStoreContext.jsx';

export default function SlideOverDrawer({ batch, onClose }) {
  const [copied, setCopied] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const copyTimerRef = useRef(null);

  useEffect(() => {
    setLightboxOpen(false);
  }, [batch?.id]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!lightboxOpen) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setLightboxOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxOpen]);

  const handleCopy = () => {
    if (!batch?.id) return;
    navigator.clipboard?.writeText(batch.id);
    setCopied(true);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => {
      setCopied(false);
      copyTimerRef.current = null;
    }, 1800);
  };

  const history = batch?.activityHistory || batch?.timeline || [];

  return (
    <AnimatePresence>
      {batch && (
        <>
          {/* Subtle Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/25 z-50"
          />

          {/* Crisp Modular Drawer */}
          <motion.div
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', damping: 30, stiffness: 300 }}
            className="fixed inset-y-0 right-0 z-50 w-full max-w-xl bg-white text-[#11140F] border-l border-[#E5E7E7] flex flex-col overflow-hidden"
          >
            {/* Header */}
            <div className="p-6 border-b border-[#E5E7E7] bg-[#F7F8F5] flex items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-2 mb-1.5">
                  <span className="text-xs font-mono-nums font-semibold px-2.5 py-0.5 rounded-md bg-emerald-50 text-[#0B5D2A] border border-[#A8BFB4]">
                    {batch.id}
                  </span>
                  <span className="text-xs px-2.5 py-0.5 rounded-md font-medium bg-white text-[#5A5E64] border border-[#D5D9D6]">
                    {getStatusLabel(batch.status)}
                  </span>
                </div>
                <h2 className="text-xl font-bold tracking-tight text-[#11140F]">
                  {batch.cropName || batch.cropType || 'Produce'}{' '}
                  {batch.variety && (
                    <span className="text-sm font-normal text-[#5A5E64]">({batch.variety})</span>
                  )}
                </h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="p-2 rounded-lg bg-[#F4F4EF] border border-[#E5E7E7] text-[#5A5E64] hover:text-[#11140F] transition-colors cursor-pointer"
                aria-label="Close drawer"
              >
                <X className="w-4 h-4" strokeWidth={1.75} />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto p-6 space-y-5" data-lenis-prevent>
              {/* Full-Width Click-to-Enlarge Harvest Photo */}
              <button
                type="button"
                onClick={() => setLightboxOpen(true)}
                aria-label="Enlarge harvest photo"
                className="w-full aspect-[16/10] !rounded-[8px] overflow-hidden border border-[#E5E7E7] bg-[#F7F8F5] relative group cursor-zoom-in block p-0"
              >
                <img
                  src={batch.photoUrl || getCropImage(batch.cropName)}
                  alt={batch.cropName}
                  onError={(e) => handleImageFallback(e, batch.cropName)}
                  className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                />
                <span className="absolute bottom-2.5 right-2.5 inline-flex items-center gap-1.5 !rounded-[6px] bg-[#11140F]/85 text-white border border-white/15 px-2.5 py-1 text-xs font-medium">
                  <Maximize2 className="w-3 h-3" strokeWidth={1.75} />
                  <span>Click to enlarge</span>
                </span>
              </button>

              {/* Producer & Lot Summary */}
              <div className="p-3.5 rounded-lg bg-[#F7F8F5] border border-[#E5E7E7] flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5 min-w-0">
                  <p className="text-sm font-bold text-[#11140F] truncate">{batch.farmerName}</p>
                  <p className="text-xs text-[#5A5E64]">{batch.mandi || 'Hubballi APMC Yard'}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold px-2 py-0.5 !rounded-[6px] bg-emerald-50 text-[#0B5D2A] border border-[#A8BFB4]">
                    {batch.grade || batch.aiGrade}
                  </span>
                  <span className="text-xs font-mono-nums font-medium text-[#11140F]">
                    {batch.quantityQuintals} Qtl
                  </span>
                  {batch.chamber && (
                    <span className="text-xs font-mono-nums text-[#0B5D2A] font-medium">
                      {batch.chamber}
                    </span>
                  )}
                </div>
              </div>

              {/* Batch ID & Share Strip */}
              <div className="p-3.5 rounded-lg bg-[#F7F8F5] border border-[#E5E7E7] flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-mono-nums font-semibold text-[#0B5D2A]">
                  {batch.id}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="btn-secondary text-xs h-9 px-3"
                  >
                    {copied ? (
                      <Check className="w-3.5 h-3.5 text-[#0B5D2A]" strokeWidth={1.75} />
                    ) : (
                      <Copy className="w-3.5 h-3.5" strokeWidth={1.75} />
                    )}
                    <span>{copied ? 'Copied' : 'Copy Batch ID'}</span>
                  </button>
                  <Link
                    to={`/trace/${batch.id}`}
                    onClick={onClose}
                    className="btn-primary text-xs h-9 px-3.5"
                  >
                    <span>Open Public Trace</span>
                    <ArrowUpRight className="w-3.5 h-3.5" strokeWidth={1.75} />
                  </Link>
                </div>
              </div>

              {/* Storage Telemetry Grid */}
              <div className="grid grid-cols-3 gap-3">
                <div className="p-3.5 rounded-lg bg-[#F7F8F5] border border-[#E5E7E7]">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-[#5A5E64]">
                    <Thermometer className="w-3.5 h-3.5 text-[#0284C7]" strokeWidth={1.75} />
                    <span>Temp</span>
                  </div>
                  <p className="text-base font-bold font-mono-nums text-[#11140F] mt-1">
                    {batch.currentTemp || batch.optimalTemp || '11.2°C'}
                  </p>
                </div>
                <div className="p-3.5 rounded-lg bg-[#F7F8F5] border border-[#E5E7E7]">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-[#5A5E64]">
                    <Droplets className="w-3.5 h-3.5 text-[#0B5D2A]" strokeWidth={1.75} />
                    <span>Humidity</span>
                  </div>
                  <p className="text-base font-bold font-mono-nums text-[#11140F] mt-1">
                    {batch.humidity || '88% RH'}
                  </p>
                </div>
                <div className="p-3.5 rounded-lg bg-[#F7F8F5] border border-[#E5E7E7]">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-[#5A5E64]">
                    <Clock className="w-3.5 h-3.5 text-[#D97706]" strokeWidth={1.75} />
                    <span>Shelf Life</span>
                  </div>
                  <p className="text-base font-bold font-mono-nums text-[#11140F] mt-1">
                    {batch.shelfLifeDays || 21} Days
                  </p>
                </div>
              </div>

              {/* Verified Quality & Storage Record Banner */}
              <div className="p-4 rounded-lg bg-emerald-50 border border-[#A8BFB4] flex items-center gap-3">
                <ShieldCheck className="w-5 h-5 text-[#0B5D2A] shrink-0" strokeWidth={1.75} />
                <div>
                  <p className="text-xs font-bold text-[#0B5D2A]">
                    Verified Quality &amp; Storage Record
                  </p>
                  <p className="text-xs text-[#11140F]/80 mt-0.5">
                    Freshness {batch.freshnessScore ?? 92}% · {batch.blemishPct ?? 1.8}% surface blemish
                  </p>
                </div>
              </div>

              {/* Plain-English Batch Activity History */}
              <div className="space-y-3">
                <h3 className="text-xs font-semibold text-[#5A5E64]">Batch Activity History</h3>
                <div className="space-y-2.5">
                  {history.map((item, idx) => (
                    <div
                      key={idx}
                      className="flex gap-3 p-3.5 rounded-lg bg-[#F7F8F5] border border-[#E5E7E7]"
                    >
                      <div className="mt-0.5 shrink-0">
                        {item.completed ? (
                          <CheckCircle2 className="w-4 h-4 text-[#0B5D2A]" strokeWidth={1.75} />
                        ) : (
                          <Clock className="w-4 h-4 text-[#8E9490]" strokeWidth={1.75} />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <p
                            className={`text-xs font-bold ${
                              item.completed ? 'text-[#11140F]' : 'text-[#5A5E64]'
                            }`}
                          >
                            {item.title}
                          </p>
                          <span className="text-xs font-mono-nums text-[#5A5E64] shrink-0">
                            {item.time}
                          </span>
                        </div>
                        <p className="text-xs text-[#5A5E64] mt-1 leading-relaxed">{item.detail}</p>
                        {item.actor && (
                          <p className="text-xs text-[#0B5D2A] mt-1 font-medium">{item.actor}</p>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </motion.div>

          {/* Full-Resolution Harvest Photo Lightbox */}
          {lightboxOpen && (
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Full resolution harvest photo"
              onClick={() => setLightboxOpen(false)}
              className="fixed inset-0 z-[60] bg-[#11140F]/85 flex items-center justify-center p-6"
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className="relative max-w-[90vw] flex flex-col items-center gap-3"
              >
                <button
                  type="button"
                  onClick={() => setLightboxOpen(false)}
                  aria-label="Close full-size photo"
                  className="self-end w-9 h-9 !rounded-[8px] bg-white/10 hover:bg-white/20 border border-white/20 text-white inline-flex items-center justify-center transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" strokeWidth={1.75} />
                </button>
                <img
                  src={batch.photoUrl || getCropImage(batch.cropName)}
                  alt={batch.cropName}
                  onError={(e) => handleImageFallback(e, batch.cropName)}
                  className="max-h-[82vh] max-w-[90vw] !rounded-[8px] border border-white/15 object-contain bg-[#11140F]"
                />
                <div className="!rounded-[8px] bg-[#11140F]/90 border border-white/15 px-4 py-2 text-xs text-stone-200 font-mono-nums flex flex-wrap items-center gap-2">
                  <span className="font-sans font-semibold text-white">
                    {batch.cropName || batch.cropType}
                  </span>
                  <span>·</span>
                  <span>{batch.id}</span>
                  <span>·</span>
                  <span>Freshness {batch.freshnessScore ?? 92}%</span>
                  <span>·</span>
                  <span>{batch.quantityQuintals} Qtl</span>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </AnimatePresence>
  );
}
