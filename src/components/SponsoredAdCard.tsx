import { useEffect, useRef, useState } from 'react';
import { ExternalLink, ShieldCheck, Volume2, VolumeX } from 'lucide-react';
import { STARTER_VISUALS } from '../services/firestoreService';
import {
  ADSENSE_CLIENT_ID,
  ADSENSE_FEED_SLOT_ID,
  ensureAdSenseScriptLoaded,
  isAdSenseConfigured,
} from '../lib/adsense';

interface SponsoredAdCardProps {
  isActive: boolean;
  onNotify: (msg: string) => void;
}

export function SponsoredAdCard({ isActive, onNotify }: SponsoredAdCardProps) {
  const [muted, setMuted] = useState(true);
  const pushedRef = useRef(false);
  const liveAdReady = isAdSenseConfigured() && Boolean(ADSENSE_FEED_SLOT_ID);

  useEffect(() => {
    if (!isActive || !liveAdReady || pushedRef.current) return;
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
  }, [isActive, liveAdReady]);

  return (
    <div className="relative h-full w-full snap-start snap-always bg-black overflow-hidden select-none flex flex-col items-center justify-center">
      {/* Background Image / Video */}
      <div className="absolute inset-0">
        <img
          src={STARTER_VISUALS.galle}
          alt="Sponsored Ad"
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover filter brightness-90"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/30 to-black/40" />
      </div>

      {/* Mute Toggle */}
      <button
        type="button"
        onClick={() => setMuted((m) => !m)}
        aria-label={muted ? 'Unmute' : 'Mute'}
        className="absolute top-16 right-4 z-20 min-h-[40px] min-w-[40px] rounded-full bg-black/45 backdrop-blur-md border border-white/10 flex items-center justify-center text-white hover:bg-black/75 cursor-pointer"
      >
        {muted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
      </button>

      {/* Center / Bottom Content & Ad Unit */}
      <div className="absolute left-6 right-6 bottom-24 md:bottom-12 z-20 space-y-4 max-w-sm">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-full border-2 border-white overflow-hidden bg-[#1C1C21] shrink-0">
            <img
              src={STARTER_VISUALS.avatar}
              alt="Brand"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>
          <div>
            <div className="flex items-center gap-1">
              <p className="font-display text-sm font-bold text-white">Ceylon Luxury Travels</p>
              <ShieldCheck className="w-4 h-4 text-[#20D5EC]" />
            </div>
            <p className="text-xs text-[#A1A1AA]">
              {liveAdReady ? 'Google AdSense Verified Partner' : 'Sponsored Partner Preview'}
            </p>
          </div>
        </div>

        <p className="text-sm text-white/95 leading-relaxed">
          Experience 5-star beachfront villas, historical tea trails, and wildlife safaris with
          exclusive seasonal discounts! 🌴🌊 #VisitSriLanka #Travel
        </p>

        <div className="bg-black/80 border border-white/15 rounded-xl p-3 text-center space-y-2">
          {liveAdReady ? (
            <ins
              className="adsbygoogle block w-full min-h-[90px]"
              data-ad-client={ADSENSE_CLIENT_ID}
              data-ad-slot={ADSENSE_FEED_SLOT_ID}
              data-ad-format="fluid"
            />
          ) : (
            <>
              <p className="text-[11px] text-[#A1A1AA] uppercase tracking-wider">
                Sponsored Feed Ad Slot · Preview Mode
              </p>
              <button
                type="button"
                onClick={() =>
                  onNotify('Sponsored ad slot active. Set VITE_ADSENSE_CLIENT_ID in .env for live ads.')
                }
                className="w-full min-h-[44px] bg-[#FE2C55] hover:bg-[#E51937] text-white text-xs font-bold rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer shadow-lg"
              >
                <span>Learn More &amp; Book Now</span>
                <ExternalLink className="w-4 h-4" />
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
