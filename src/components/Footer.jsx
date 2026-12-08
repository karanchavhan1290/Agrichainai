import React from 'react';
import { ShieldCheck } from 'lucide-react';

export default function Footer() {
  return (
    <footer className="relative z-10 w-full py-4 px-6 border-t border-[#E3E6DF] bg-white text-[#6B7280] text-xs">
      <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-[#14532D] shrink-0" strokeWidth={1.75} />
          <span className="font-semibold text-[#111827]">AgriChain</span>
          <span>·</span>
          <span>Real-time Agricultural Product Storage and Transportation Monitoring System</span>
        </div>
        <div className="text-[#6B7280] font-mono-nums text-[11px] shrink-0">
          WH-HUB-01 · Hubballi–Dharwad APMC
        </div>
      </div>
    </footer>
  );
}
