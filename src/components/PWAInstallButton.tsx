import { useState } from 'react';
import { Copy, Download, ExternalLink, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { LanguageCode } from '../types';
import { useBackHandler } from '../utils/backNavigation';

interface PWAInstallButtonProps {
  language: LanguageCode;
  compact?: boolean;
  hideWhenUnavailable?: boolean;
  onNotify?: (msg: string) => void;
}

export function PWAInstallButton({
  language,
  compact = false,
  hideWhenUnavailable = false,
  onNotify,
}: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [copied, setCopied] = useState(false);

  useBackHandler(showGuide, () => setShowGuide(false), 55);

  const isInIframe =
    typeof window !== 'undefined' &&
    (() => {
      try {
        return window.self !== window.top;
      } catch {
        return true;
      }
    })();

  const appUrl = typeof window !== 'undefined' ? window.location.origin : '/';

  if (isInstalled || (hideWhenUnavailable && !isInstallable && !isIOS)) {
    return null;
  }

  const label = language === 'si' ? 'App එක Download / Install කරන්න' : 'Install Standalone App';

  const handleClick = async () => {
    if (isInstallable) {
      const ok = await install();
      if (ok) {
        onNotify?.(language === 'si' ? 'SL TIKTOK install වෙමින් පවතී!' : 'Installing SL TIKTOK...');
      }
    } else {
      setShowGuide(true);
    }
  };

  const handleCopyUrl = () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard
        .writeText(appUrl)
        .then(() => {
          setCopied(true);
          onNotify?.(language === 'si' ? 'App link එක copy විය!' : 'App link copied!');
          setTimeout(() => setCopied(false), 2000);
        })
        .catch(() => {});
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className={`flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-[#141418] hover:bg-[#1E1E24] text-white font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
          compact ? 'min-h-[38px] px-3 py-1.5 text-xs' : 'min-h-[44px] w-full px-4 py-2 text-xs'
        }`}
      >
        <Download className="w-4 h-4 text-[#FE2C55] shrink-0" />
        <span>{compact ? (language === 'si' ? 'Install App' : 'Install App') : label}</span>
      </button>

      {showGuide && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowGuide(false);
          }}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md bg-[#141418] border border-white/15 rounded-2xl p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <img
                  src="/pwa-192x192.png?v=3"
                  alt="SL TIKTOK"
                  className="w-9 h-9 rounded-xl object-cover border border-white/15 shrink-0"
                />
                <h3 className="font-display text-base font-bold text-white truncate">
                  {language === 'si'
                    ? 'SL TIKTOK තනි App එකක් ලෙස Download කරන්න'
                    : 'Install SL TIKTOK as a Standalone App'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Close"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center text-[#A1A1AA] hover:text-white cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {isInIframe && (
              <div className="rounded-xl bg-[#FE2C55]/10 border border-[#FE2C55]/30 p-3.5 space-y-2.5">
                <p className="text-xs text-white/95 leading-relaxed">
                  {language === 'si'
                    ? 'ඔබ දැනට Preview කොටුව ඇතුළත සිටින බැවින්, තනි App එකක් ලෙස Install කිරීමට පහත button එකෙන් වෙනම Browser Tab එකක Open කරන්න:'
                    : 'You are viewing inside an embedded preview frame. Open the app in its own browser tab first to install it cleanly:'}
                </p>
                <div className="flex flex-col sm:flex-row gap-2">
                  <a
                    href={appUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1 min-h-[40px] px-3 py-2 rounded-xl bg-[#FE2C55] hover:bg-[#E51937] text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {language === 'si' ? 'Standalone Tab එකක Open කරන්න' : 'Open Standalone Tab'}
                    </span>
                  </a>
                  <button
                    type="button"
                    onClick={handleCopyUrl}
                    className="min-h-[40px] px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5 shrink-0" />
                    <span>{copied ? (language === 'si' ? 'Copied!' : 'Copied!') : 'Copy Link'}</span>
                  </button>
                </div>
              </div>
            )}

            {isIOS ? (
              <div className="text-xs sm:text-sm text-[#A1A1AA] space-y-2 leading-relaxed">
                <p>
                  1. Safari browser එකේ පහළ ඇති <strong className="text-white">Share</strong> button එක tap කරන්න.
                </p>
                <p>
                  2. පහළට scroll කර <strong className="text-white">Add to Home Screen</strong> තෝරන්න.
                </p>
                <p>
                  3. දකුණු ඉහළ <strong className="text-white">Add</strong> tap කරන්න — SL TIKTOK icon එක Home Screen එකට එයි!
                </p>
              </div>
            ) : (
              <div className="text-xs sm:text-sm text-[#A1A1AA] space-y-2.5 leading-relaxed">
                <p>
                  <strong className="text-white">Android (Chrome):</strong> Chrome menu (⋮) විවෘත කර{' '}
                  <strong className="text-white">Install app</strong> හෝ{' '}
                  <strong className="text-white">Add to Home screen</strong> තෝරන්න.
                </p>
                <p>
                  <strong className="text-white">iPhone / iPad (Safari):</strong>{' '}
                  <strong className="text-white">Share</strong> icon →{' '}
                  <strong className="text-white">Add to Home Screen</strong> තෝරන්න.
                </p>
                <p>
                  <strong className="text-white">PC / Mac (Chrome / Edge):</strong> Address bar එකේ දකුණු පස ඇති{' '}
                  <strong className="text-white">Install (⊕ / computer)</strong> icon එක click කරන්න.
                </p>
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full min-h-[44px] bg-[#1C1C21] hover:bg-[#27272E] border border-white/15 text-white text-sm font-semibold rounded-xl transition-colors cursor-pointer"
            >
              {language === 'si' ? 'හරි' : 'Got it'}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
