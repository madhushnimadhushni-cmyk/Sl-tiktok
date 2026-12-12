import { useState } from 'react';
import { X } from 'lucide-react';

export function BannerAdSlot({ onNotify }: { onNotify: (msg: string) => void }) {
  const [dismissed, setDismissed] = useState(false);

  if (dismissed) return null;

  return (
    <aside
      aria-label="Sponsored Advertisement"
      className="relative w-full max-w-md mx-auto my-2 px-3 py-2.5 bg-[#141418] border border-white/10 rounded-xl flex items-center justify-between gap-3 shadow-md z-20"
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <span className="px-1.5 py-0.5 rounded bg-[#FE2C55]/20 text-[#FE2C55] text-[10px] font-bold uppercase tracking-wider shrink-0">
          Ad
        </span>
        <div className="min-w-0 text-left">
          <p className="text-xs font-bold text-white truncate">Discover Ceylon Luxury Resorts &amp; Tours</p>
          <p className="text-[11px] text-[#A1A1AA] truncate">Sponsored by Google AdSense / AdMob</p>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={() => onNotify('Redirecting to sponsor partner...')}
          className="px-3 py-1 bg-[#FE2C55] hover:bg-[#E51937] text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer"
        >
          Explore
        </button>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label="Close ad"
          className="w-7 h-7 flex items-center justify-center text-[#A1A1AA] hover:text-white cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </aside>
  );
}
