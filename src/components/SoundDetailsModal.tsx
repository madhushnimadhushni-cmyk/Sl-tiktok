import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Disc3, Music, Pause, Play, Share2, X } from 'lucide-react';
import { STARTER_VISUALS } from '../services/firestoreService';
import { getLocalPublishedVideos } from '../services/localVideoService';
import { MusicTrack, VideoPost } from '../types';

interface SoundDetailsModalProps {
  sourcePost: VideoPost;
  allVideos: VideoPost[];
  onUseSound: (track: MusicTrack) => void;
  onSelectVideo: (videoId: string) => void;
  onNotify: (msg: string) => void;
  onClose: () => void;
}

export function SoundDetailsModal({
  sourcePost,
  allVideos,
  onUseSound,
  onSelectVideo,
  onNotify,
  onClose,
}: SoundDetailsModalProps) {
  const [playingPreview, setPlayingPreview] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const videoAudioRef = useRef<HTMLVideoElement | null>(null);

  const normalizedTargetTitle = sourcePost.soundTitle.trim().toLowerCase();

  const matchingVideos = useMemo(() => {
    const local = getLocalPublishedVideos();
    const seen = new Set<string>();
    const results: VideoPost[] = [];

    for (const v of [sourcePost, ...allVideos, ...local]) {
      if (!v || !v.id || seen.has(v.id)) continue;
      const sameTitle = v.soundTitle.trim().toLowerCase() === normalizedTargetTitle;
      const sameUrl =
        Boolean(sourcePost.soundUrl) &&
        Boolean(v.soundUrl) &&
        v.soundUrl === sourcePost.soundUrl;
      if (v.id === sourcePost.id || sameTitle || sameUrl) {
        seen.add(v.id);
        results.push(v);
      }
    }
    return results;
  }, [sourcePost, allVideos, normalizedTargetTitle]);

  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
      if (videoAudioRef.current) {
        videoAudioRef.current.pause();
      }
    };
  }, []);

  const hasDirectAudio = Boolean(sourcePost.soundUrl);
  const hasVideoAudioFallback =
    !hasDirectAudio &&
    Boolean(sourcePost.videoUrl) &&
    !sourcePost.videoUrl.startsWith('reel://') &&
    !sourcePost.muteOriginalAudio;

  const toggleAudioPreview = () => {
    if (playingPreview) {
      audioRef.current?.pause();
      videoAudioRef.current?.pause();
      setPlayingPreview(false);
      return;
    }

    if (hasDirectAudio && sourcePost.soundUrl) {
      if (!audioRef.current) {
        audioRef.current = new Audio(sourcePost.soundUrl);
        audioRef.current.onended = () => setPlayingPreview(false);
      }
      audioRef.current
        .play()
        .then(() => setPlayingPreview(true))
        .catch(() => onNotify('Tap again to preview audio'));
      return;
    }

    if (hasVideoAudioFallback && videoAudioRef.current) {
      videoAudioRef.current
        .play()
        .then(() => setPlayingPreview(true))
        .catch(() => onNotify('Audio preview unavailable for this clip'));
      return;
    }

    onNotify('This reel uses ambient audio — tap Use this sound to record with it!');
  };

  const handleUseThisSound = () => {
    audioRef.current?.pause();
    videoAudioRef.current?.pause();
    const track: MusicTrack = {
      id: `sound_${sourcePost.id}`,
      title: sourcePost.soundTitle,
      artist: `@${sourcePost.creatorUsername}`,
      coverUrl: sourcePost.soundCoverUrl || sourcePost.thumbnailUrl || STARTER_VISUALS.colombo,
      previewUrl: sourcePost.soundUrl || '',
      durationMs: sourcePost.durationMs || 15000,
      genre: 'Original Sound',
    };
    onUseSound(track);
    onClose();
  };

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-end md:items-center justify-center p-0 md:p-4"
    >
      {hasVideoAudioFallback && (
        <video
          ref={videoAudioRef}
          src={sourcePost.videoUrl}
          onEnded={() => setPlayingPreview(false)}
          playsInline
          className="hidden"
        />
      )}

      <div className="w-full max-w-md h-[88vh] md:h-[82vh] bg-[#0B0B0E] border border-white/10 rounded-t-3xl md:rounded-3xl flex flex-col overflow-hidden animate-sheet-up shadow-2xl">
        {/* Top Bar */}
        <div className="px-4 py-3.5 border-b border-white/10 flex items-center justify-between">
          <button
            type="button"
            onClick={onClose}
            aria-label="Back"
            className="w-9 h-9 rounded-full hover:bg-white/10 flex items-center justify-center text-white cursor-pointer"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <span className="font-display text-sm font-bold text-white flex items-center gap-1.5">
            <Music className="w-4 h-4 text-[#FE2C55]" />
            <span>Sound Details</span>
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                const url = `${window.location.origin}/?reel=${encodeURIComponent(sourcePost.id)}`;
                navigator.clipboard?.writeText(url).catch(() => {});
                onNotify('Sound link copied!');
              }}
              aria-label="Share sound"
              className="w-9 h-9 rounded-full hover:bg-white/10 flex items-center justify-center text-white cursor-pointer"
            >
              <Share2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="w-9 h-9 rounded-full hover:bg-white/10 flex items-center justify-center text-[#A1A1AA] hover:text-white cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Sound Header & Grid */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={toggleAudioPreview}
              aria-label={playingPreview ? 'Pause sound preview' : 'Play sound preview'}
              className="relative w-24 h-24 rounded-2xl overflow-hidden bg-[#18181D] border border-white/15 shrink-0 group cursor-pointer"
            >
              {sourcePost.soundCoverUrl || sourcePost.thumbnailUrl ? (
                <img
                  src={sourcePost.soundCoverUrl || sourcePost.thumbnailUrl}
                  alt={sourcePost.soundTitle}
                  referrerPolicy="no-referrer"
                  className={`w-full h-full object-cover transition-transform ${
                    playingPreview ? 'scale-105' : ''
                  }`}
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center">
                  <Disc3 className={`w-10 h-10 text-[#FE2C55] ${playingPreview ? 'animate-spin-disc' : ''}`} />
                </div>
              )}
              <div className="absolute inset-0 bg-black/40 flex items-center justify-center">
                <span className="w-10 h-10 rounded-full bg-black/65 border border-white/25 flex items-center justify-center text-white">
                  {playingPreview ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5 fill-current" />}
                </span>
              </div>
            </button>

            <div className="min-w-0 flex-1 space-y-1.5">
              <h2 className="font-display text-base font-extrabold text-white line-clamp-2">
                {sourcePost.soundTitle}
              </h2>
              <p className="text-xs text-[#A1A1AA] truncate">
                Original audio · @{sourcePost.creatorUsername}
              </p>
              <p className="text-xs font-semibold text-white/80 tabular-nums">
                {matchingVideos.length} {matchingVideos.length === 1 ? 'video' : 'videos'} using this sound
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleUseThisSound}
            className="w-full min-h-[46px] py-3 rounded-xl bg-[#FE2C55] hover:bg-[#E51937] text-white text-sm font-extrabold flex items-center justify-center gap-2 transition-colors cursor-pointer shadow-lg shadow-[#FE2C55]/20"
          >
            <Music className="w-4 h-4" />
            <span>Use this sound</span>
          </button>

          {/* Videos Using This Sound */}
          <div className="space-y-3 pt-2 border-t border-white/10">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#A1A1AA]">
              Videos with this audio
            </h3>

            <div className="grid grid-cols-3 gap-1.5">
              {matchingVideos.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => {
                    onSelectVideo(v.id);
                    onClose();
                  }}
                  className="relative aspect-[9/16] rounded-lg overflow-hidden bg-[#141418] border border-white/10 group cursor-pointer text-left"
                >
                  <img
                    src={v.thumbnailUrl || STARTER_VISUALS.colombo}
                    alt={v.caption || v.creatorUsername}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent" />
                  {v.id === sourcePost.id && (
                    <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/70 text-[9px] font-bold text-white">
                      Original
                    </span>
                  )}
                  <div className="absolute bottom-1.5 left-1.5 flex items-center gap-1 text-[11px] font-semibold text-white tabular-nums">
                    <Play className="w-3 h-3 fill-current" />
                    <span>{v.viewsCount}</span>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
