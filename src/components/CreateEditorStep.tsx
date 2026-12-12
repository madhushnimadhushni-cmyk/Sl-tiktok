import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Music,
  Scissors,
  Smile,
  Sparkles,
  Type,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { MusicTrack } from '../types';
import {
  CAMERA_FILTERS,
  clampTrimRange,
  computeMixedVolumes,
  getCameraFilterClass,
  PlacedSticker,
} from '../utils/creationHelpers';

const EDIT_STICKERS = ['🔥', '❤️', '😂', '🇱🇰', '✨', '🎵', '💯', '👑', '🌴', '🏏', '🎉', '💥'];

type EditToolTab = 'text' | 'stickers' | 'volume' | 'filters' | 'trim';

interface CreateEditorStepProps {
  previewUrl: string | null;
  selectedIsImage: boolean;
  initialDurationSec: number;
  selectedTrack: MusicTrack | null;
  textOverlay: string;
  textOverlayPos: 'top' | 'center' | 'bottom';
  stickers: PlacedSticker[];
  filterName: string;
  beautyOn: boolean;
  muteOriginalAudio: boolean;
  originalAudioVolume: number;
  soundVolume: number;
  trimStartSec: number;
  trimEndSec: number;
  playbackSpeed: number;
  onChangeTextOverlay: (val: string) => void;
  onChangeTextOverlayPos: (pos: 'top' | 'center' | 'bottom') => void;
  onChangeStickers: (next: PlacedSticker[]) => void;
  onChangeFilterName: (name: string) => void;
  onChangeMuteOriginal: (mute: boolean) => void;
  onChangeOriginalAudioVolume: (v: number) => void;
  onChangeSoundVolume: (v: number) => void;
  onChangeTrimRange: (start: number, end: number) => void;
  onOpenMusicModal: () => void;
  onClearTrack: () => void;
  onBack: () => void;
  onNext: () => void;
}

export function CreateEditorStep({
  previewUrl,
  selectedIsImage,
  initialDurationSec,
  selectedTrack,
  textOverlay,
  textOverlayPos,
  stickers,
  filterName,
  beautyOn,
  muteOriginalAudio,
  originalAudioVolume,
  soundVolume,
  trimStartSec,
  trimEndSec,
  playbackSpeed,
  onChangeTextOverlay,
  onChangeTextOverlayPos,
  onChangeStickers,
  onChangeFilterName,
  onChangeMuteOriginal,
  onChangeOriginalAudioVolume,
  onChangeSoundVolume,
  onChangeTrimRange,
  onOpenMusicModal,
  onClearTrack,
  onBack,
  onNext,
}: CreateEditorStepProps) {
  const [activeTool, setActiveTool] = useState<EditToolTab>('text');
  const [mediaDurationSec, setMediaDurationSec] = useState<number>(Math.max(3, initialDurationSec || 15));
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const musicAudioRef = useRef<HTMLAudioElement | null>(null);

  const filterCss = getCameraFilterClass(filterName, beautyOn);
  const { videoVolume, musicVolume } = computeMixedVolumes(
    originalAudioVolume,
    soundVolume,
    muteOriginalAudio
  );
  const clampedTrim = clampTrimRange(trimStartSec, trimEndSec, mediaDurationSec, 1);

  useEffect(() => {
    const vid = videoRef.current;
    if (!vid) return;
    vid.volume = videoVolume;
    vid.muted = muteOriginalAudio || videoVolume === 0;
    vid.playbackRate = playbackSpeed || 1;
  }, [videoVolume, muteOriginalAudio, playbackSpeed]);

  useEffect(() => {
    const aud = musicAudioRef.current;
    if (!aud) return;
    if (selectedTrack?.previewUrl) {
      if (aud.src !== selectedTrack.previewUrl) {
        aud.src = selectedTrack.previewUrl;
      }
      aud.loop = true;
      aud.volume = musicVolume;
      aud.muted = musicVolume === 0;
      aud.play().catch(() => {});
    } else {
      aud.pause();
    }
    return () => {
      aud.pause();
    };
  }, [selectedTrack?.previewUrl, musicVolume]);

  const handleVideoLoadedMetadata = () => {
    const vid = videoRef.current;
    if (!vid || !Number.isFinite(vid.duration) || vid.duration <= 0) return;
    const total = Math.max(2, Number(vid.duration.toFixed(1)));
    setMediaDurationSec(total);
    if (trimEndSec > total || trimEndSec === 0) {
      const next = clampTrimRange(0, total, total, 1);
      onChangeTrimRange(next.startSec, next.endSec);
    }
  };

  const handleVideoTimeUpdate = () => {
    const vid = videoRef.current;
    if (!vid) return;
    if (vid.currentTime < clampedTrim.startSec || vid.currentTime >= clampedTrim.endSec) {
      vid.currentTime = clampedTrim.startSec;
    }
  };

  const handleAddSticker = (emoji: string) => {
    if (stickers.length >= 10) return;
    const offset = (stickers.length % 4) * 10;
    const next: PlacedSticker = {
      id: `stk_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      emoji,
      xPct: 35 + offset,
      yPct: 30 + ((stickers.length % 3) * 14),
    };
    onChangeStickers([...stickers, next]);
  };

  const handleRemoveSticker = (id: string) => {
    onChangeStickers(stickers.filter((s) => s.id !== id));
  };

  const textPosClass =
    textOverlayPos === 'top'
      ? 'top-16'
      : textOverlayPos === 'bottom'
      ? 'bottom-16'
      : 'top-1/2 -translate-y-1/2';

  return (
    <div className="flex-1 flex flex-col md:flex-row bg-black text-white overflow-hidden">
      <audio ref={musicAudioRef} className="hidden" />

      {/* Left/Center 9:16 Live Preview Stage */}
      <div className="flex-1 relative flex flex-col items-center justify-center bg-[#09090B] p-3 sm:p-5 overflow-hidden">
        {/* Top Sound & Back Row */}
        <div className="w-full max-w-sm flex items-center justify-between gap-2 mb-3 z-20">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to camera"
            className="min-h-[40px] min-w-[40px] rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white cursor-pointer"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          <div className="flex items-center gap-1.5 min-w-0">
            <button
              type="button"
              onClick={onOpenMusicModal}
              className="min-h-[38px] px-3.5 rounded-full bg-[#1C1C22] hover:bg-white/15 border border-white/15 text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer max-w-[210px] truncate"
            >
              <Music className="w-3.5 h-3.5 text-[#FE2C55] shrink-0" />
              <span className="truncate">
                {selectedTrack ? `${selectedTrack.title} · ${selectedTrack.artist}` : 'Add sound'}
              </span>
            </button>
            {selectedTrack && (
              <button
                type="button"
                onClick={onClearTrack}
                aria-label="Remove sound"
                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="w-10" />
        </div>

        {/* 9:16 Media Canvas */}
        <div className="relative rounded-2xl overflow-hidden aspect-[9/16] h-full max-h-[56vh] md:max-h-[76vh] w-auto bg-black border border-white/15 shadow-2xl">
          {selectedIsImage && previewUrl ? (
            <img
              src={previewUrl}
              alt="Edited creation preview"
              className={`w-full h-full object-cover ${filterCss}`}
            />
          ) : (
            <video
              ref={videoRef}
              src={previewUrl || undefined}
              autoPlay
              loop
              playsInline
              onLoadedMetadata={handleVideoLoadedMetadata}
              onTimeUpdate={handleVideoTimeUpdate}
              muted={muteOriginalAudio || videoVolume === 0}
              className={`w-full h-full object-cover ${filterCss}`}
            />
          )}

          {/* Placed Stickers */}
          {stickers.map((stk) => (
            <button
              key={stk.id}
              type="button"
              onClick={() => handleRemoveSticker(stk.id)}
              title="Tap to remove sticker"
              style={{ left: `${stk.xPct}%`, top: `${stk.yPct}%` }}
              className="absolute -translate-x-1/2 -translate-y-1/2 text-4xl drop-shadow-[0_3px_10px_rgba(0,0,0,0.7)] hover:scale-110 transition-transform cursor-pointer z-20"
            >
              {stk.emoji}
            </button>
          ))}

          {/* Text Overlay */}
          {textOverlay.trim() && (
            <div className={`pointer-events-none absolute inset-x-4 flex justify-center z-20 ${textPosClass}`}>
              <span className="px-4 py-2 rounded-xl bg-black/75 border border-white/15 text-white font-display text-base font-bold text-center break-words shadow-lg">
                {textOverlay}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Right / Bottom TikTok Editor Controls Panel */}
      <div className="w-full md:w-[400px] bg-[#121216] border-t md:border-t-0 md:border-l border-white/10 p-4 sm:p-5 flex flex-col justify-between gap-4 overflow-y-auto max-h-[44vh] md:max-h-full">
        <div className="space-y-4">
          {/* Edit Tool Selector Tabs */}
          <div className="grid grid-cols-5 gap-1.5 bg-black/70 p-1 rounded-2xl border border-white/10">
            {(
              [
                { id: 'text', label: 'Text', icon: <Type className="w-4 h-4" /> },
                { id: 'stickers', label: 'Stickers', icon: <Smile className="w-4 h-4" /> },
                { id: 'volume', label: 'Audio', icon: <Volume2 className="w-4 h-4" /> },
                { id: 'filters', label: 'Filters', icon: <Sparkles className="w-4 h-4" /> },
                { id: 'trim', label: 'Trim', icon: <Scissors className="w-4 h-4" /> },
              ] as const
            ).map((tool) => {
              const active = activeTool === tool.id;
              return (
                <button
                  key={tool.id}
                  type="button"
                  onClick={() => setActiveTool(tool.id)}
                  className={`min-h-[44px] rounded-xl flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                    active ? 'bg-[#FE2C55] text-white' : 'text-[#A1A1AA] hover:text-white'
                  }`}
                >
                  {tool.icon}
                  <span>{tool.label}</span>
                </button>
              );
            })}
          </div>

          {/* Active Tool Panel */}
          {activeTool === 'text' && (
            <div className="space-y-3">
              <label className="block text-xs font-semibold text-[#A1A1AA]">Text overlay on video</label>
              <input
                type="text"
                value={textOverlay}
                onChange={(e) => onChangeTextOverlay(e.target.value)}
                placeholder="Type text to show on screen..."
                maxLength={140}
                className="w-full min-h-[44px] bg-black border border-white/15 rounded-xl px-3.5 text-sm text-white placeholder:text-[#71717A] focus:outline-none focus:border-[#FE2C55]"
              />
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-[#A1A1AA]">Position</span>
                <div className="flex gap-1.5">
                  {(['top', 'center', 'bottom'] as const).map((pos) => (
                    <button
                      key={pos}
                      type="button"
                      onClick={() => onChangeTextOverlayPos(pos)}
                      className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold capitalize border cursor-pointer ${
                        textOverlayPos === pos
                          ? 'bg-white text-black border-white'
                          : 'bg-black text-[#A1A1AA] border-white/15 hover:text-white'
                      }`}
                    >
                      {pos}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {activeTool === 'stickers' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#A1A1AA]">
                  Tap a sticker to add ({stickers.length}/10)
                </span>
                {stickers.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onChangeStickers([])}
                    className="text-xs font-semibold text-[#FE2C55] hover:underline cursor-pointer"
                  >
                    Clear all
                  </button>
                )}
              </div>
              <div className="grid grid-cols-6 gap-2">
                {EDIT_STICKERS.map((em) => (
                  <button
                    key={em}
                    type="button"
                    onClick={() => handleAddSticker(em)}
                    className="min-h-[44px] rounded-xl bg-black hover:bg-white/10 border border-white/10 text-2xl flex items-center justify-center cursor-pointer active:scale-90 transition-transform"
                  >
                    {em}
                  </button>
                ))}
              </div>
              {stickers.length > 0 && (
                <p className="text-[11px] text-[#A1A1AA]">Tip: Tap any sticker on the preview to remove it.</p>
              )}
            </div>
          )}

          {activeTool === 'volume' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-white">Background music</span>
                <button
                  type="button"
                  onClick={onOpenMusicModal}
                  className="min-h-[34px] px-3 rounded-xl bg-[#1C1C22] hover:bg-white/15 border border-white/15 text-xs font-semibold text-[#20D5EC] cursor-pointer"
                >
                  {selectedTrack ? 'Change sound' : 'Select sound'}
                </button>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#A1A1AA] font-medium">Original sound</span>
                  <div className="flex items-center gap-2">
                    <span className="text-white font-bold tabular-nums">
                      {muteOriginalAudio ? 'Muted' : `${originalAudioVolume}%`}
                    </span>
                    <button
                      type="button"
                      onClick={() => onChangeMuteOriginal(!muteOriginalAudio)}
                      aria-label="Toggle original audio mute"
                      className="text-xs text-[#FE2C55] cursor-pointer flex items-center gap-1"
                    >
                      {muteOriginalAudio ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  aria-label="Original sound volume"
                  value={muteOriginalAudio ? 0 : originalAudioVolume}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    if (val > 0 && muteOriginalAudio) onChangeMuteOriginal(false);
                    onChangeOriginalAudioVolume(val);
                  }}
                  className="w-full accent-[#FE2C55] cursor-pointer"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#A1A1AA] font-medium">Added sound</span>
                  <span className="text-white font-bold tabular-nums">{soundVolume}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  aria-label="Added sound volume"
                  value={soundVolume}
                  onChange={(e) => onChangeSoundVolume(Number(e.target.value))}
                  className="w-full accent-[#20D5EC] cursor-pointer"
                />
              </div>
            </div>
          )}

          {activeTool === 'filters' && (
            <div className="space-y-2.5">
              <span className="text-xs font-semibold text-[#A1A1AA] block">Color filters</span>
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                {CAMERA_FILTERS.map((preset) => {
                  const selected = filterName === preset.name;
                  return (
                    <button
                      key={preset.name}
                      type="button"
                      onClick={() => onChangeFilterName(preset.name)}
                      className={`min-h-[42px] px-2.5 py-2 rounded-xl text-xs font-semibold border flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                        selected
                          ? 'bg-[#FE2C55] border-[#FE2C55] text-white'
                          : 'bg-black border-white/10 text-[#A1A1AA] hover:text-white'
                      }`}
                    >
                      {selected && <Check className="w-3 h-3 shrink-0" />}
                      <span className="truncate">{preset.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {activeTool === 'trim' && (
            <div className="space-y-3">
              {selectedIsImage ? (
                <p className="text-xs text-[#A1A1AA] bg-black border border-white/10 rounded-xl p-3">
                  Photo posts display for 10 seconds with your chosen filter, stickers, and background sound.
                </p>
              ) : (
                <>
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#A1A1AA]">Trim clip</span>
                    <span className="font-bold text-[#20D5EC] tabular-nums">
                      {clampedTrim.startSec}s – {clampedTrim.endSec}s ({clampedTrim.clippedDurationSec}s)
                    </span>
                  </div>

                  {/* Visual timeline range bar */}
                  <div className="relative h-8 rounded-lg bg-black border border-white/15 overflow-hidden">
                    <div
                      style={{
                        left: `${(clampedTrim.startSec / mediaDurationSec) * 100}%`,
                        width: `${(clampedTrim.clippedDurationSec / mediaDurationSec) * 100}%`,
                      }}
                      className="absolute top-0 bottom-0 bg-[#FE2C55]/35 border-x-2 border-[#FE2C55]"
                    />
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-[11px] text-[#A1A1AA]">
                      <span>Start ({clampedTrim.startSec}s)</span>
                      <span>End ({clampedTrim.endSec}s)</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={Math.max(1, mediaDurationSec - 1)}
                      step={0.5}
                      aria-label="Trim start second"
                      value={clampedTrim.startSec}
                      onChange={(e) => {
                        const next = clampTrimRange(Number(e.target.value), clampedTrim.endSec, mediaDurationSec, 1);
                        onChangeTrimRange(next.startSec, next.endSec);
                      }}
                      className="w-full accent-[#FE2C55] cursor-pointer"
                    />
                    <input
                      type="range"
                      min={1}
                      max={mediaDurationSec}
                      step={0.5}
                      aria-label="Trim end second"
                      value={clampedTrim.endSec}
                      onChange={(e) => {
                        const next = clampTrimRange(clampedTrim.startSec, Number(e.target.value), mediaDurationSec, 1);
                        onChangeTrimRange(next.startSec, next.endSec);
                      }}
                      className="w-full accent-[#20D5EC] cursor-pointer"
                    />
                  </div>
                </>
              )}
            </div>
          )}
        </div>

        {/* Bottom Action Row */}
        <div className="flex items-center gap-2.5 pt-2 border-t border-white/10">
          <button
            type="button"
            onClick={onBack}
            className="min-h-[46px] px-4 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold text-white cursor-pointer"
          >
            Back
          </button>
          <button
            type="button"
            onClick={onNext}
            className="flex-1 min-h-[46px] bg-[#FE2C55] hover:bg-[#E51937] text-white text-sm font-bold rounded-xl transition-colors cursor-pointer shadow-lg"
          >
            Next
          </button>
        </div>
      </div>
    </div>
  );
}
