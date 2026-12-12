import { useEffect, useState } from 'react';
import { STARTER_VISUALS } from '../services/firestoreService';
import { TemplateEffect } from '../types';

interface TemplatePlayerProps {
  slideUrls: string[];
  effect: TemplateEffect;
  isActive: boolean;
  paused: boolean;
  overlayQuote?: string;
}

export function TemplatePlayer({
  slideUrls,
  effect,
  isActive,
  paused,
  overlayQuote,
}: TemplatePlayerProps) {
  const safeSlides = slideUrls.length > 0 ? slideUrls : [STARTER_VISUALS.colombo];
  const [slideIdx, setSlideIdx] = useState(0);
  const [beatFlash, setBeatFlash] = useState(false);

  const intervalMs =
    effect === 'beat-sync'
      ? 1800
      : effect === 'quote-reel'
      ? 3200
      : effect === 'slow-mo'
      ? 3500
      : 2800;

  useEffect(() => {
    if (!isActive || paused || safeSlides.length <= 1) return;
    const timer = window.setInterval(() => {
      setSlideIdx((prev) => (prev + 1) % safeSlides.length);
      if (effect === 'beat-sync') {
        setBeatFlash(true);
        window.setTimeout(() => setBeatFlash(false), 180);
      }
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [isActive, paused, safeSlides.length, intervalMs, effect]);

  const currentUrl = safeSlides[slideIdx % safeSlides.length];
  const isVideoSlide = /\.(mp4|webm|mov)(\?|$)/i.test(currentUrl) || currentUrl.startsWith('blob:');

  return (
    <div className="relative w-full h-full bg-black overflow-hidden">
      {isVideoSlide ? (
        <video
          key={currentUrl}
          src={currentUrl}
          autoPlay={isActive && !paused}
          loop
          muted
          playsInline
          className={`w-full h-full object-cover transition-transform duration-700 ${
            effect === 'beat-sync' && beatFlash ? 'scale-110' : 'scale-100'
          }`}
        />
      ) : (
        <img
          key={`${currentUrl}-${slideIdx}`}
          src={currentUrl}
          alt="Template frame"
          referrerPolicy="no-referrer"
          className={`w-full h-full object-cover transition-all ${
            effect === 'beat-sync'
              ? `duration-300 ${beatFlash ? 'scale-110 brightness-125' : 'scale-105'}`
              : effect === 'slow-mo'
              ? `duration-[3400ms] ease-out ${isActive && !paused ? 'scale-112' : 'scale-100'}`
              : effect === 'cinematic'
              ? 'duration-1000 sepia-[0.18] contrast-110 scale-105'
              : 'duration-1000 brightness-90 scale-105'
          }`}
        />
      )}

      {/* Quote Overlay for Motivational Quote Reel */}
      {effect === 'quote-reel' && overlayQuote && (
        <div className="absolute inset-0 bg-black/35 flex items-center justify-center p-8 text-center pointer-events-none">
          <p className="font-display text-xl sm:text-2xl font-extrabold text-white leading-snug drop-shadow-lg text-balance">
            “{overlayQuote}”
          </p>
        </div>
      )}

      {/* Cinematic Letterbox Bars */}
      {effect === 'cinematic' && (
        <>
          <div className="pointer-events-none absolute top-0 left-0 right-0 h-[10%] bg-black" />
          <div className="pointer-events-none absolute bottom-0 left-0 right-0 h-[10%] bg-black" />
        </>
      )}

      {/* Slide Progress Dots (functional sequence indicators) */}
      {safeSlides.length > 1 && (
        <div className="pointer-events-none absolute top-16 left-4 right-4 flex gap-1.5 z-10">
          {safeSlides.map((_, idx) => (
            <div
              key={idx}
              className={`h-0.5 flex-1 rounded-full transition-colors ${
                idx === slideIdx ? 'bg-[#E51937]' : 'bg-white/30'
              }`}
            />
          ))}
        </div>
      )}
    </div>
  );
}
