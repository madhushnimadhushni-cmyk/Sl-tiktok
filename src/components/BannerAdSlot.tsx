import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import {
  ADSENSE_BANNER_SLOT_ID,
  ADSENSE_CLIENT_ID,
  ensureAdSenseScriptLoaded,
  isAdSenseConfigured,
} from '../lib/adsense';

export function BannerAdSlot({ onNotify }: { onNotify: (msg: string) => void }) {
  const [dismissed, setDismissed] = useState(false);
  const pushedRef = useRef(false);
  const liveAdReady = isAdSenseConfigured() && Boolean(ADSENSE_BANNER_SLOT_ID);

  useEffect(() => {
    if (!liveAdReady || dismissed || pushedRef.current) return;
    let active = true;
    ensureAdSenseScriptLoaded().then((loaded) => {
      if (!active || !loaded || pushedRef.current) return;
      try {
        (window.adsbygoogle = window.adsbygoogle || []).push({});
        pushedRef.current = true;
      } catch {
        // Ignore ad blocker or duplicate push
      }
    });
    return () => {
      active = false;
    };
  }, [liveAdReady, dismissed]);

  if (dismissed) return null;

  return (
    <aside
      aria-label="Sponsored Advertisement"
      className="relative w-full max-w-md mx-auto my-2 px-3 py-2.5 bg-[#141418] border border-white/10 rounded-xl flex items-center justify-between gap-3 shadow-md z-20"
    >
      {liveAdReady ? (
        <div className="flex-1 min-w-0">
          <ins
            className="adsbygoogle block w-full min-h-[56px]"
            data-ad-client={ADSENSE_CLIENT_ID}
            data-ad-slot={ADSENSE_BANNER_SLOT_ID}
            data-ad-format="horizontal"
            data-full-width-responsive="true"
          />
        </div>
      ) : (
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <span className="px-1.5 py-0.5 rounded bg-[#FE2C55]/20 text-[#FE2C55] text-[10px] font-bold uppercase tracking-wider shrink-0">
            Ad
          </span>
          <div className="min-w-0 text-left">
            <p className="text-xs font-bold text-white truncate">
              Discover Ceylon Luxury Resorts &amp; Tours
            </p>
            <p className="text-[11px] text-[#A1A1AA] truncate">
              AdSense Banner Slot · Preview Placement
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNotify('Ad placement active. Add AdSense IDs in .env for live ads.')}
            className="px-3 py-1 bg-[#FE2C55] hover:bg-[#E51937] text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer shrink-0"
          >
            Explore
          </button>
        </div>
      )}

      <button
        type="button"
        onClick={() => setDismissed(true)}
        aria-label="Close ad"
        className="w-7 h-7 flex items-center justify-center text-[#A1A1AA] hover:text-white cursor-pointer shrink-0"
      >
        <X className="w-4 h-4" />
      </button>
    </aside>
  );
}
