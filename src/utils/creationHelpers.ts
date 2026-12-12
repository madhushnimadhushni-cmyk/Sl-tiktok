export interface PlacedSticker {
  id: string;
  emoji: string;
  xPct: number;
  yPct: number;
}

export type CameraDurationMode = '3m' | '60s' | '15s' | 'PHOTO' | 'TEXT';
export type CameraSpeed = 0.5 | 1 | 2;

export const CAMERA_FILTERS: { name: string; label: string; cssClass: string; swatch: string }[] = [
  { name: 'Original', label: 'Normal', cssClass: '', swatch: 'from-zinc-600 to-zinc-800' },
  { name: 'Beauty', label: 'Beauty', cssClass: 'brightness-108 contrast-95 saturate-110', swatch: 'from-rose-300 to-pink-400' },
  { name: 'Vivid', label: 'Vivid', cssClass: 'contrast-125 saturate-150', swatch: 'from-pink-500 to-amber-400' },
  { name: 'Warm', label: 'Warm', cssClass: 'sepia-[0.25] saturate-125 brightness-105', swatch: 'from-amber-400 to-orange-600' },
  { name: 'Mono', label: 'Mono', cssClass: 'grayscale contrast-125', swatch: 'from-zinc-400 to-zinc-900' },
  { name: 'Cinema', label: 'Cinema', cssClass: 'contrast-115 brightness-90 saturate-75', swatch: 'from-cyan-600 to-slate-900' },
  { name: 'Tropical', label: 'Colombo', cssClass: 'saturate-140 contrast-110 hue-rotate-[-8deg]', swatch: 'from-emerald-400 to-cyan-500' },
];

export function getCameraFilterClass(filterName?: string, beautyOn = false): string {
  const base = CAMERA_FILTERS.find((f) => f.name === filterName)?.cssClass || '';
  if (beautyOn && filterName !== 'Beauty') {
    return `${base} brightness-105 saturate-110`.trim();
  }
  return base;
}

export function getMaxDurationSec(mode: CameraDurationMode): number {
  if (mode === '3m') return 180;
  if (mode === '60s') return 60;
  if (mode === '15s') return 15;
  return 0;
}

export function formatTimerClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function clampTrimRange(
  startSec: number,
  endSec: number,
  totalDurationSec: number,
  minClipSec = 1
): { startSec: number; endSec: number; clippedDurationSec: number } {
  const safeTotal = Math.max(minClipSec, Number.isFinite(totalDurationSec) ? totalDurationSec : 15);
  const clampedStart = Math.max(0, Math.min(safeTotal - minClipSec, Number.isFinite(startSec) ? startSec : 0));
  const rawEnd = Number.isFinite(endSec) ? endSec : safeTotal;
  const clampedEnd = Math.max(clampedStart + minClipSec, Math.min(safeTotal, rawEnd));
  return {
    startSec: Number(clampedStart.toFixed(1)),
    endSec: Number(clampedEnd.toFixed(1)),
    clippedDurationSec: Number((clampedEnd - clampedStart).toFixed(1)),
  };
}

export function computeMixedVolumes(
  originalVol: number,
  soundVol: number,
  muteOriginal: boolean
): { videoVolume: number; musicVolume: number } {
  const clampedOrig = muteOriginal ? 0 : Math.max(0, Math.min(100, originalVol));
  const clampedSound = Math.max(0, Math.min(100, soundVol));
  return {
    videoVolume: Number((clampedOrig / 100).toFixed(2)),
    musicVolume: Number((clampedSound / 100).toFixed(2)),
  };
}

export function insertCaptionToken(caption: string, token: string, maxLen = 500): string {
  const cleanToken = token.trim();
  if (!cleanToken) return caption.slice(0, maxLen);
  const needsSpace = caption.length > 0 && !/\s$/.test(caption);
  const next = `${caption}${needsSpace ? ' ' : ''}${cleanToken} `;
  if (next.length <= maxLen) return next;
  const trimmed = next.trimEnd();
  return trimmed.length <= maxLen ? trimmed : caption.slice(0, maxLen);
}

export function extractHashtags(caption: string): string[] {
  return Array.from(
    new Set(
      (caption.match(/#([^\s#]+)/g) || [])
        .map((tag) => tag.slice(1).toLowerCase().slice(0, 40))
        .filter(Boolean)
    )
  ).slice(0, 10);
}

export function serializeSticker(sticker: PlacedSticker): string {
  const x = Math.max(10, Math.min(90, Math.round(sticker.xPct)));
  const y = Math.max(12, Math.min(85, Math.round(sticker.yPct)));
  return `${sticker.emoji}::${x}::${y}`.slice(0, 64);
}

export function parseStickers(tokens?: string[]): PlacedSticker[] {
  if (!Array.isArray(tokens)) return [];
  return tokens
    .slice(0, 10)
    .map((tok, idx) => {
      const parts = String(tok).split('::');
      const emoji = parts[0] || '✨';
      const xPct = Number(parts[1]);
      const yPct = Number(parts[2]);
      return {
        id: `stk_${idx}_${emoji}`,
        emoji,
        xPct: Number.isFinite(xPct) ? Math.max(10, Math.min(90, xPct)) : 50,
        yPct: Number.isFinite(yPct) ? Math.max(12, Math.min(85, yPct)) : 40,
      };
    });
}
