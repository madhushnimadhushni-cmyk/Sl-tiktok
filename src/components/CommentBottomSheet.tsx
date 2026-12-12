import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Heart,
  Loader2,
  Mic,
  Pause,
  Play,
  Send,
  Square,
  Trash2,
  Upload,
  Video,
  X,
} from 'lucide-react';
import {
  getUserLikedCommentIds,
  postVideoComment,
  RichCommentPayload,
  STARTER_VISUALS,
  toggleCommentLike,
  uploadCommentMediaBlob,
} from '../services/firestoreService';
import { CommentItem, UserProfile } from '../types';
import { resolveIdbUrl } from '../services/indexedDbService';
import { useResolvedMediaUrl } from '../hooks/useResolvedMediaUrl';

interface CommentBottomSheetProps {
  videoId: string;
  currentUser: UserProfile;
  comments: CommentItem[];
  commentsCount: number;
  commentsAllowed: boolean;
  commentsTitle: string;
  noCommentsLabel: string;
  addCommentPlaceholder: string;
  onCommentPosted: () => void;
  onNotify: (msg: string) => void;
  onClose: () => void;
}

const WAVEFORM_PATTERN = [35, 60, 85, 50, 95, 70, 45, 80, 100, 65, 55, 90, 75, 40, 85, 60, 50, 75];

function formatRelativeTime(c: CommentItem): string {
  const tsMs =
    typeof c.createdAtMs === 'number'
      ? c.createdAtMs
      : c.createdAt && typeof c.createdAt.toMillis === 'function'
      ? c.createdAt.toMillis()
      : Date.now();
  const diffSec = Math.max(0, Math.floor((Date.now() - tsMs) / 1000));
  if (diffSec < 45) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h`;
  if (diffSec < 604800) return `${Math.floor(diffSec / 86400)}d`;
  return new Date(tsMs).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function formatDurationClock(ms?: number): string {
  const totalSec = Math.max(1, Math.round((ms || 0) / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

async function captureVideoThumbnailBlob(videoSrc: string): Promise<Blob | null> {
  return new Promise((resolve) => {
    const vid = document.createElement('video');
    vid.src = videoSrc;
    vid.muted = true;
    vid.playsInline = true;
    vid.crossOrigin = 'anonymous';
    const cleanup = () => {
      vid.src = '';
    };
    const timer = window.setTimeout(() => {
      cleanup();
      resolve(null);
    }, 3500);

    vid.onloadeddata = () => {
      try {
        vid.currentTime = Math.min(0.4, (vid.duration || 1) / 3);
      } catch {
        // Ignore seek error
      }
    };
    vid.onseeked = () => {
      window.clearTimeout(timer);
      try {
        const w = 240;
        const h = vid.videoWidth && vid.videoHeight ? Math.round((w * vid.videoHeight) / vid.videoWidth) : 426;
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = Math.min(480, Math.max(180, h));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          cleanup();
          resolve(null);
          return;
        }
        ctx.drawImage(vid, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(
          (blob) => {
            cleanup();
            resolve(blob);
          },
          'image/jpeg',
          0.78
        );
      } catch {
        cleanup();
        resolve(null);
      }
    };
    vid.onerror = () => {
      window.clearTimeout(timer);
      cleanup();
      resolve(null);
    };
  });
}

export function CommentBottomSheet({
  videoId,
  currentUser,
  comments,
  commentsCount,
  commentsAllowed,
  commentsTitle,
  noCommentsLabel,
  addCommentPlaceholder,
  onCommentPosted,
  onNotify,
  onClose,
}: CommentBottomSheetProps) {
  const [textInput, setTextInput] = useState('');
  const [posting, setPosting] = useState(false);
  const [replyTarget, setReplyTarget] = useState<{ id: string; username: string } | null>(null);
  const [likedCommentIds, setLikedCommentIds] = useState<Set<string>>(new Set());
  const [likeDeltas, setLikeDeltas] = useState<Record<string, number>>({});

  // Voice recording state
  const [voiceRecording, setVoiceRecording] = useState(false);
  const [voiceElapsedMs, setVoiceElapsedMs] = useState(0);
  const [voiceLevels, setVoiceLevels] = useState<number[]>(new Array(14).fill(22));
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const voiceStartMsRef = useRef<number>(0);
  const voiceTimerRef = useRef<number | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const micHoldStartRef = useRef<number>(0);
  const cancelRecordingFlagRef = useRef(false);

  // Voice playback state
  const [playingAudioId, setPlayingAudioId] = useState<string | null>(null);
  const [audioProgress, setAudioProgress] = useState<Record<string, number>>({});
  const playbackAudioRef = useRef<HTMLAudioElement | null>(null);

  // Video comment composer & preview state
  const [videoComposerOpen, setVideoComposerOpen] = useState(false);
  const [videoComposerMode, setVideoComposerMode] = useState<'record' | 'upload'>('record');
  const [videoRecording, setVideoRecording] = useState(false);
  const [videoRecordSec, setVideoRecordSec] = useState(0);
  const [selectedVideoBlob, setSelectedVideoBlob] = useState<Blob | null>(null);
  const [selectedVideoUrl, setSelectedVideoUrl] = useState<string | null>(null);
  const [videoCaption, setVideoCaption] = useState('');
  const [expandedVideoComment, setExpandedVideoComment] = useState<CommentItem | null>(null);

  const liveCamVideoRef = useRef<HTMLVideoElement | null>(null);
  const camStreamRef = useRef<MediaStream | null>(null);
  const camRecorderRef = useRef<MediaRecorder | null>(null);
  const camChunksRef = useRef<Blob[]>([]);
  const camTimerRef = useRef<number | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const ids = comments.map((c) => c.id);
    if (ids.length === 0) return;
    getUserLikedCommentIds(videoId, currentUser.uid, ids).then((set) => {
      setLikedCommentIds(set);
    });
  }, [videoId, currentUser.uid, comments.length]);

  useEffect(() => {
    return () => {
      stopVoiceResources(true);
      stopCameraStream();
      if (playbackAudioRef.current) {
        playbackAudioRef.current.pause();
        playbackAudioRef.current = null;
      }
      if (selectedVideoUrl && selectedVideoUrl.startsWith('blob:')) {
        URL.revokeObjectURL(selectedVideoUrl);
      }
    };
  }, []);

  const { topLevelComments, repliesByParent } = useMemo(() => {
    const idSet = new Set(comments.map((c) => c.id));
    const parents: CommentItem[] = [];
    const replies: Record<string, CommentItem[]> = {};

    for (const c of comments) {
      if (c.replyToId && idSet.has(c.replyToId)) {
        if (!replies[c.replyToId]) replies[c.replyToId] = [];
        replies[c.replyToId].push(c);
      } else {
        parents.push(c);
      }
    }
    Object.values(replies).forEach((arr) => {
      arr.sort((a, b) => (a.createdAtMs || 0) - (b.createdAtMs || 0));
    });
    return { topLevelComments: parents, repliesByParent: replies };
  }, [comments]);

  const stopVoiceResources = (discard: boolean) => {
    if (discard) cancelRecordingFlagRef.current = true;
    if (voiceTimerRef.current) {
      window.clearInterval(voiceTimerRef.current);
      voiceTimerRef.current = null;
    }
    if (rafRef.current) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // Ignore stop errors
      }
    }
    if (audioStreamRef.current) {
      audioStreamRef.current.getTracks().forEach((t) => t.stop());
      audioStreamRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    analyserRef.current = null;
    setVoiceRecording(false);
  };

  const stopCameraStream = () => {
    if (camTimerRef.current) {
      window.clearInterval(camTimerRef.current);
      camTimerRef.current = null;
    }
    if (camRecorderRef.current && camRecorderRef.current.state !== 'inactive') {
      try {
        camRecorderRef.current.stop();
      } catch {
        // Ignore
      }
    }
    if (camStreamRef.current) {
      camStreamRef.current.getTracks().forEach((t) => t.stop());
      camStreamRef.current = null;
    }
    if (liveCamVideoRef.current) {
      liveCamVideoRef.current.srcObject = null;
    }
    setVideoRecording(false);
  };

  const submitComment = async (text: string, extras: RichCommentPayload = {}) => {
    setPosting(true);
    try {
      const payload: RichCommentPayload = {
        ...extras,
        ...(replyTarget ? { replyToId: replyTarget.id, replyToUsername: replyTarget.username } : {}),
      };
      const created = await postVideoComment(videoId, currentUser, text, payload);
      if (created) {
        onCommentPosted();
        setReplyTarget(null);
      }
    } finally {
      setPosting(false);
    }
  };

  const handleSendText = async () => {
    const trimmed = textInput.trim();
    if (!trimmed || posting) return;
    setTextInput('');
    await submitComment(trimmed, { commentType: 'TEXT' });
  };

  const startVoiceRecording = async () => {
    if (voiceRecording || posting) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      onNotify('Voice recording is not supported in this browser.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      audioStreamRef.current = stream;
      audioChunksRef.current = [];
      cancelRecordingFlagRef.current = false;

      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : MediaRecorder.isTypeSupported('audio/mp4')
        ? 'audio/mp4'
        : '';
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        const shouldDiscard = cancelRecordingFlagRef.current;
        const durationMs = Math.max(800, Date.now() - voiceStartMsRef.current);
        const chunks = audioChunksRef.current;
        const recType = recorder.mimeType || 'audio/webm';
        if (audioStreamRef.current) {
          audioStreamRef.current.getTracks().forEach((t) => t.stop());
          audioStreamRef.current = null;
        }
        if (shouldDiscard || chunks.length === 0) return;

        const blob = new Blob(chunks, { type: recType });
        setPosting(true);
        try {
          const uploadedUrl = await uploadCommentMediaBlob(blob, 'audio/webm');
          const caption = textInput.trim();
          setTextInput('');
          await submitComment(caption || 'Voice comment', {
            commentType: 'VOICE',
            audioUrl: uploadedUrl,
            audioDurationMs: durationMs,
          });
          onNotify('Voice comment posted!');
        } catch {
          onNotify('Could not upload voice comment.');
        } finally {
          setPosting(false);
        }
      };

      // Live audio waveform analyser
      try {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          const src = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 32;
          src.connect(analyser);
          audioCtxRef.current = ctx;
          analyserRef.current = analyser;
          const bins = new Uint8Array(analyser.frequencyBinCount);
          const tickWave = () => {
            if (!analyserRef.current) return;
            analyserRef.current.getByteFrequencyData(bins);
            const bars: number[] = [];
            for (let i = 0; i < 14; i++) {
              const v = bins[i % bins.length] || 0;
              bars.push(Math.max(18, Math.min(100, Math.round((v / 255) * 100))));
            }
            setVoiceLevels(bars);
            rafRef.current = window.requestAnimationFrame(tickWave);
          };
          rafRef.current = window.requestAnimationFrame(tickWave);
        }
      } catch {
        // Fallback animated bars handled below
      }

      voiceStartMsRef.current = Date.now();
      setVoiceElapsedMs(0);
      setVoiceRecording(true);
      voiceTimerRef.current = window.setInterval(() => {
        const elapsed = Date.now() - voiceStartMsRef.current;
        setVoiceElapsedMs(elapsed);
        if (!analyserRef.current) {
          setVoiceLevels(
            Array.from({ length: 14 }, () => Math.floor(25 + Math.random() * 75))
          );
        }
        if (elapsed >= 60000) {
          finishAndSendVoice();
        }
      }, 150);

      recorder.start(120);
    } catch {
      onNotify('Allow microphone access to record voice comments.');
    }
  };

  const finishAndSendVoice = () => {
    if (!voiceRecording) return;
    cancelRecordingFlagRef.current = false;
    if (voiceTimerRef.current) {
      window.clearInterval(voiceTimerRef.current);
      voiceTimerRef.current = null;
    }
    if (rafRef.current) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    setVoiceRecording(false);
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  };

  const toggleVoicePlayback = async (comment: CommentItem) => {
    if (!comment.audioUrl) return;
    if (playingAudioId === comment.id && playbackAudioRef.current) {
      playbackAudioRef.current.pause();
      setPlayingAudioId(null);
      return;
    }

    if (playbackAudioRef.current) {
      playbackAudioRef.current.pause();
      playbackAudioRef.current = null;
    }

    const resolvedSrc = await resolveIdbUrl(comment.audioUrl);
    if (!resolvedSrc) {
      onNotify('Unable to play this voice clip.');
      return;
    }

    const audio = new Audio(resolvedSrc);
    playbackAudioRef.current = audio;
    audio.ontimeupdate = () => {
      const dur = audio.duration && Number.isFinite(audio.duration) ? audio.duration : (comment.audioDurationMs || 1000) / 1000;
      const pct = dur > 0 ? Math.min(1, audio.currentTime / dur) : 0;
      setAudioProgress((prev) => ({ ...prev, [comment.id]: pct }));
    };
    audio.onended = () => {
      setPlayingAudioId(null);
      setAudioProgress((prev) => ({ ...prev, [comment.id]: 0 }));
    };
    audio.onerror = () => {
      setPlayingAudioId(null);
      onNotify('Unable to play this voice clip.');
    };
    audio
      .play()
      .then(() => setPlayingAudioId(comment.id))
      .catch(() => onNotify('Tap play again to listen to voice comment.'));
  };

  const handleOpenVideoComposer = () => {
    setSelectedVideoBlob(null);
    if (selectedVideoUrl && selectedVideoUrl.startsWith('blob:')) {
      URL.revokeObjectURL(selectedVideoUrl);
    }
    setSelectedVideoUrl(null);
    setVideoCaption('');
    setVideoComposerMode('record');
    setVideoComposerOpen(true);
    startCameraPreview();
  };

  const startCameraPreview = async () => {
    stopCameraStream();
    if (!navigator.mediaDevices?.getUserMedia) {
      setVideoComposerMode('upload');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user' },
        audio: true,
      });
      camStreamRef.current = stream;
      if (liveCamVideoRef.current) {
        liveCamVideoRef.current.srcObject = stream;
        liveCamVideoRef.current.play().catch(() => {});
      }
    } catch {
      setVideoComposerMode('upload');
      onNotify('Camera unavailable — pick a video from your gallery instead.');
    }
  };

  const startVideoReplyRecording = () => {
    const stream = camStreamRef.current;
    if (!stream || typeof MediaRecorder === 'undefined') {
      onNotify('Camera stream not ready. You can upload a video instead.');
      return;
    }
    camChunksRef.current = [];
    const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus')
      ? 'video/webm;codecs=vp8,opus'
      : MediaRecorder.isTypeSupported('video/webm')
      ? 'video/webm'
      : MediaRecorder.isTypeSupported('video/mp4')
      ? 'video/mp4'
      : '';
    const rec = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
    camRecorderRef.current = rec;
    rec.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) camChunksRef.current.push(ev.data);
    };
    rec.onstop = () => {
      if (camTimerRef.current) {
        window.clearInterval(camTimerRef.current);
        camTimerRef.current = null;
      }
      setVideoRecording(false);
      if (camChunksRef.current.length === 0) return;
      const blob = new Blob(camChunksRef.current, { type: rec.mimeType || 'video/webm' });
      const previewUrl = URL.createObjectURL(blob);
      setSelectedVideoBlob(blob);
      setSelectedVideoUrl(previewUrl);
      stopCameraStream();
    };
    setVideoRecordSec(0);
    setVideoRecording(true);
    camTimerRef.current = window.setInterval(() => {
      setVideoRecordSec((s) => {
        if (s + 1 >= 30) {
          stopVideoReplyRecording();
          return 30;
        }
        return s + 1;
      });
    }, 1000);
    rec.start(150);
  };

  const stopVideoReplyRecording = () => {
    if (camRecorderRef.current && camRecorderRef.current.state !== 'inactive') {
      camRecorderRef.current.stop();
    }
  };

  const handleVideoFileSelected = (file: File) => {
    if (!file.type.startsWith('video/')) {
      onNotify('Please select a valid video file.');
      return;
    }
    if (file.size > 28 * 1024 * 1024) {
      onNotify('Video reply must be under 28 MB.');
      return;
    }
    stopCameraStream();
    if (selectedVideoUrl && selectedVideoUrl.startsWith('blob:')) {
      URL.revokeObjectURL(selectedVideoUrl);
    }
    const url = URL.createObjectURL(file);
    setSelectedVideoBlob(file);
    setSelectedVideoUrl(url);
  };

  const handlePostVideoReply = async () => {
    if (!selectedVideoBlob || !selectedVideoUrl || posting) return;
    setPosting(true);
    try {
      const [uploadedVideoUrl, thumbBlob] = await Promise.all([
        uploadCommentMediaBlob(selectedVideoBlob, 'video/mp4'),
        captureVideoThumbnailBlob(selectedVideoUrl),
      ]);
      let uploadedThumbUrl: string | undefined;
      if (thumbBlob) {
        uploadedThumbUrl = await uploadCommentMediaBlob(thumbBlob, 'image/jpeg');
      }
      await submitComment(videoCaption.trim() || 'Video reply', {
        commentType: 'VIDEO',
        videoUrl: uploadedVideoUrl,
        videoThumbnailUrl: uploadedThumbUrl,
      });
      setVideoComposerOpen(false);
      setSelectedVideoBlob(null);
      setSelectedVideoUrl(null);
      setVideoCaption('');
      onNotify('Video reply posted!');
    } catch {
      onNotify('Failed to post video reply.');
    } finally {
      setPosting(false);
    }
  };

  const handleToggleCommentLike = async (comment: CommentItem) => {
    const wasLiked = likedCommentIds.has(comment.id);
    const optimisticNext = !wasLiked;
    setLikedCommentIds((prev) => {
      const next = new Set(prev);
      if (optimisticNext) next.add(comment.id);
      else next.delete(comment.id);
      return next;
    });
    setLikeDeltas((prev) => ({
      ...prev,
      [comment.id]: (prev[comment.id] || 0) + (optimisticNext ? 1 : -1),
    }));

    const res = await toggleCommentLike(videoId, comment.id, currentUser.uid);
    if (res.liked !== optimisticNext) {
      setLikedCommentIds((prev) => {
        const next = new Set(prev);
        if (res.liked) next.add(comment.id);
        else next.delete(comment.id);
        return next;
      });
      setLikeDeltas((prev) => ({
        ...prev,
        [comment.id]: (prev[comment.id] || 0) + (res.liked ? 1 : -1) - (optimisticNext ? 1 : -1),
      }));
    }
  };

  const renderCommentRow = (c: CommentItem, isReply = false) => {
    const liked = likedCommentIds.has(c.id);
    const displayLikes = Math.max(0, (c.likesCount || 0) + (likeDeltas[c.id] || 0));
    const isVoice = c.commentType === 'VOICE' || Boolean(c.audioUrl);
    const isVideo = c.commentType === 'VIDEO' || Boolean(c.videoUrl);
    const isPlaying = playingAudioId === c.id;
    const progress = audioProgress[c.id] || 0;

    return (
      <div key={c.id} className={`flex items-start gap-2.5 ${isReply ? 'pt-2' : ''}`}>
        <img
          src={c.avatarUrl || STARTER_VISUALS.avatar}
          alt={c.username}
          referrerPolicy="no-referrer"
          className={`${isReply ? 'w-7 h-7' : 'w-8 h-8'} rounded-full object-cover bg-[#1C1C21] shrink-0 mt-0.5`}
        />
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs font-bold text-[#D4D4D8]">@{c.username}</span>
            {c.replyToUsername && (
              <span className="text-[11px] text-[#A1A1AA]">
                ▸ @{c.replyToUsername}
              </span>
            )}
            <span className="text-[11px] text-[#71717A]">{formatRelativeTime(c)}</span>
          </div>

          {/* Voice Comment Bubble */}
          {isVoice && c.audioUrl && (
            <div className="bg-[#1E1E24] border border-white/10 rounded-2xl px-3 py-2.5 max-w-[260px] flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => toggleVoicePlayback(c)}
                aria-label={isPlaying ? 'Pause voice comment' : 'Play voice comment'}
                className="w-8 h-8 rounded-full bg-[#FE2C55] hover:bg-[#E51937] text-white flex items-center justify-center shrink-0 cursor-pointer transition-transform active:scale-95"
              >
                {isPlaying ? <Pause className="w-3.5 h-3.5 fill-current" /> : <Play className="w-3.5 h-3.5 fill-current ml-0.5" />}
              </button>
              <div className="flex-1 flex items-center gap-[3px] h-6">
                {WAVEFORM_PATTERN.map((pct, idx) => {
                  const barFraction = (idx + 1) / WAVEFORM_PATTERN.length;
                  const activeBar = isPlaying ? progress >= barFraction : false;
                  return (
                    <span
                      key={idx}
                      style={{ height: `${Math.max(22, pct)}%` }}
                      className={`w-[3px] rounded-full transition-colors ${
                        activeBar
                          ? 'bg-[#FE2C55]'
                          : isPlaying
                          ? 'bg-[#20D5EC]/80 animate-pulse'
                          : 'bg-white/40'
                      }`}
                    />
                  );
                })}
              </div>
              <span className="text-[11px] font-semibold text-[#A1A1AA] tabular-nums shrink-0">
                {formatDurationClock(c.audioDurationMs)}
              </span>
            </div>
          )}

          {/* Video Comment Thumbnail Card */}
          {isVideo && c.videoUrl && (
            <button
              type="button"
              onClick={() => setExpandedVideoComment(c)}
              className="group relative w-28 aspect-[9/16] rounded-xl overflow-hidden bg-black border border-white/15 cursor-pointer block text-left"
            >
              {c.videoThumbnailUrl ? (
                <ResolvedMediaImg
                  src={c.videoThumbnailUrl}
                  alt="Video reply thumbnail"
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                />
              ) : (
                <ResolvedMediaVideo
                  src={c.videoUrl}
                  muted
                  playsInline
                  preload="metadata"
                  className="w-full h-full object-cover"
                />
              )}
              <div className="absolute inset-0 bg-black/30 flex items-center justify-center">
                <span className="w-9 h-9 rounded-full bg-black/65 border border-white/30 flex items-center justify-center text-white group-hover:scale-110 transition-transform">
                  <Play className="w-4 h-4 fill-current ml-0.5" />
                </span>
              </div>
              <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/75 text-[9px] font-bold text-white flex items-center gap-1">
                <Video className="w-2.5 h-2.5 text-[#FE2C55]" />
                Video reply
              </span>
            </button>
          )}

          {/* Text / Caption */}
          {(!isVoice || c.text !== 'Voice comment') && (!isVideo || c.text !== 'Video reply') && (
            <p className="text-sm text-white/95 break-words leading-snug">{c.text}</p>
          )}

          {/* Comment Footer: Reply + Like */}
          <div className="flex items-center gap-4 pt-0.5">
            <button
              type="button"
              onClick={() => {
                setReplyTarget({ id: c.id, username: c.username });
                inputRef.current?.focus();
              }}
              className="text-[11px] font-semibold text-[#A1A1AA] hover:text-white cursor-pointer"
            >
              Reply
            </button>
            <button
              type="button"
              onClick={() => handleToggleCommentLike(c)}
              aria-label={`Like comment by @${c.username}`}
              className="flex items-center gap-1 text-[11px] font-semibold cursor-pointer group"
            >
              <Heart
                className={`w-3.5 h-3.5 transition-transform group-active:scale-125 ${
                  liked ? 'fill-[#FE2C55] text-[#FE2C55]' : 'text-[#A1A1AA] group-hover:text-white'
                }`}
              />
              <span className={`tabular-nums ${liked ? 'text-[#FE2C55]' : 'text-[#A1A1AA]'}`}>
                {displayLikes}
              </span>
            </button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          stopVoiceResources(true);
          stopCameraStream();
          onClose();
        }
      }}
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end justify-center"
    >
      <div className="w-full max-w-md h-[78vh] bg-[#141418] border-t border-white/15 rounded-t-3xl flex flex-col animate-sheet-up shadow-2xl relative overflow-hidden">
        <div className="w-12 h-1.5 bg-white/20 rounded-full mx-auto mt-2.5 shrink-0" />

        {/* Header */}
        <div className="px-5 py-3.5 border-b border-white/10 flex items-center justify-between shrink-0">
          <h3 className="font-display text-sm font-bold text-white tabular-nums">
            {Math.max(comments.length, commentsCount)} {commentsTitle}
          </h3>
          <button
            type="button"
            onClick={() => {
              stopVoiceResources(true);
              stopCameraStream();
              onClose();
            }}
            aria-label="Close comments"
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-full text-[#A1A1AA] hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Comments List */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {topLevelComments.length === 0 ? (
            <div className="text-center py-12 space-y-2">
              <p className="text-sm font-semibold text-white/80">{noCommentsLabel}</p>
              <p className="text-xs text-[#A1A1AA]">
                Leave a text, voice note, or video reply below!
              </p>
            </div>
          ) : (
            topLevelComments.map((parent) => {
              const childReplies = repliesByParent[parent.id] || [];
              return (
                <div key={parent.id} className="space-y-2">
                  {renderCommentRow(parent, false)}
                  {childReplies.length > 0 && (
                    <div className="ml-8 pl-3 border-l border-white/10 space-y-2.5">
                      {childReplies.map((r) => renderCommentRow(r, true))}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Input Composer */}
        {commentsAllowed ? (
          <div className="p-3.5 border-t border-white/10 space-y-2.5 bg-[#0E0E12] shrink-0">
            {replyTarget && (
              <div className="flex items-center justify-between px-3 py-1.5 rounded-xl bg-[#1C1C23] border border-white/10 text-xs">
                <span className="text-[#A1A1AA]">
                  Replying to <strong className="text-white">@{replyTarget.username}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => setReplyTarget(null)}
                  aria-label="Cancel reply"
                  className="text-[#A1A1AA] hover:text-white cursor-pointer p-0.5"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Quick Emoji Row */}
            {!voiceRecording && (
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
                {['❤️', '🔥', '😂', '😍', '👏', '🇱🇰'].map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => setTextInput((prev) => `${prev}${emoji}`)}
                    className="px-2.5 py-1 rounded-full bg-white/5 hover:bg-white/15 text-base cursor-pointer shrink-0"
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            )}

            {/* Live Voice Recording Bar OR Standard Input Bar */}
            {voiceRecording ? (
              <div className="flex items-center gap-2.5 bg-[#1B1B22] border border-[#FE2C55]/40 rounded-full px-3 py-2">
                <button
                  type="button"
                  onClick={() => stopVoiceResources(true)}
                  aria-label="Cancel voice recording"
                  className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-[#A1A1AA] hover:text-white flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
                <span className="w-2.5 h-2.5 rounded-full bg-[#FE2C55] animate-ping shrink-0" />
                <span className="text-xs font-bold text-white tabular-nums shrink-0">
                  {formatDurationClock(voiceElapsedMs)}
                </span>
                <div className="flex-1 flex items-center justify-center gap-[3px] h-6 overflow-hidden">
                  {voiceLevels.map((lvl, idx) => (
                    <span
                      key={idx}
                      style={{ height: `${lvl}%` }}
                      className="w-[3px] rounded-full bg-[#FE2C55] transition-all duration-100"
                    />
                  ))}
                </div>
                <button
                  type="button"
                  onClick={finishAndSendVoice}
                  aria-label="Send voice comment"
                  className="px-3.5 h-8 rounded-full bg-[#FE2C55] hover:bg-[#E51937] text-white text-xs font-bold flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Send</span>
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <img
                  src={currentUser.avatarUrl || STARTER_VISUALS.avatar}
                  alt={currentUser.username}
                  referrerPolicy="no-referrer"
                  className="w-8 h-8 rounded-full object-cover bg-[#1C1C21] shrink-0"
                />
                <div className="flex-1 flex items-center bg-black border border-white/15 rounded-full pl-3.5 pr-1.5 min-h-[42px] focus-within:border-[#FE2C55]">
                  <input
                    ref={inputRef}
                    type="text"
                    value={textInput}
                    onChange={(e) => setTextInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleSendText();
                    }}
                    placeholder={replyTarget ? `Reply to @${replyTarget.username}...` : addCommentPlaceholder}
                    maxLength={400}
                    className="flex-1 min-w-0 bg-transparent text-sm text-white placeholder:text-[#A1A1AA] focus:outline-none"
                  />
                  {/* Voice Comment Mic Button (Tap or Hold) */}
                  <button
                    type="button"
                    onPointerDown={() => {
                      micHoldStartRef.current = Date.now();
                    }}
                    onPointerUp={() => {
                      if (voiceRecording && Date.now() - micHoldStartRef.current >= 650) {
                        finishAndSendVoice();
                      }
                    }}
                    onClick={startVoiceRecording}
                    disabled={posting}
                    aria-label="Record voice comment"
                    title="Record voice comment"
                    className="w-8 h-8 rounded-full hover:bg-white/10 text-[#A1A1AA] hover:text-[#FE2C55] flex items-center justify-center shrink-0 cursor-pointer"
                  >
                    <Mic className="w-4 h-4" />
                  </button>
                  {/* Video Reply Camera Button */}
                  <button
                    type="button"
                    onClick={handleOpenVideoComposer}
                    disabled={posting}
                    aria-label="Add video comment"
                    title="Record or upload video reply"
                    className="w-8 h-8 rounded-full hover:bg-white/10 text-[#A1A1AA] hover:text-[#20D5EC] flex items-center justify-center shrink-0 cursor-pointer"
                  >
                    <Video className="w-4 h-4" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleSendText}
                  disabled={!textInput.trim() || posting}
                  aria-label="Send comment"
                  className="min-h-[42px] min-w-[42px] bg-[#FE2C55] hover:bg-[#E51937] disabled:opacity-40 text-white rounded-full flex items-center justify-center transition-colors cursor-pointer shrink-0"
                >
                  {posting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="p-4 border-t border-white/10 text-center text-xs text-[#A1A1AA]">
            Comments are turned off for this post.
          </div>
        )}

        {/* Video Reply Composer Overlay */}
        {videoComposerOpen && (
          <div className="absolute inset-0 z-20 bg-[#0B0B0F] flex flex-col">
            <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between">
              <span className="font-display text-sm font-bold text-white flex items-center gap-2">
                <Video className="w-4 h-4 text-[#20D5EC]" />
                <span>Video Reply</span>
              </span>
              <button
                type="button"
                onClick={() => {
                  stopCameraStream();
                  setVideoComposerOpen(false);
                }}
                aria-label="Close video reply"
                className="w-8 h-8 rounded-full hover:bg-white/10 flex items-center justify-center text-[#A1A1AA] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {!selectedVideoUrl && (
              <div className="px-4 pt-3 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setVideoComposerMode('record');
                    startCameraPreview();
                  }}
                  className={`py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                    videoComposerMode === 'record'
                      ? 'bg-[#FE2C55] text-white'
                      : 'bg-[#18181F] text-[#A1A1AA] hover:text-white'
                  }`}
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>Record Camera</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    stopCameraStream();
                    setVideoComposerMode('upload');
                  }}
                  className={`py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                    videoComposerMode === 'upload'
                      ? 'bg-[#FE2C55] text-white'
                      : 'bg-[#18181F] text-[#A1A1AA] hover:text-white'
                  }`}
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Upload Gallery</span>
                </button>
              </div>
            )}

            <div className="flex-1 p-4 flex flex-col justify-between gap-3 overflow-y-auto">
              {selectedVideoUrl ? (
                <div className="flex-1 flex flex-col gap-3">
                  <div className="relative flex-1 min-h-[220px] rounded-2xl overflow-hidden bg-black border border-white/10 flex items-center justify-center">
                    <video
                      src={selectedVideoUrl}
                      controls
                      autoPlay
                      loop
                      playsInline
                      className="max-h-[300px] w-full object-contain"
                    />
                  </div>
                  <input
                    type="text"
                    value={videoCaption}
                    onChange={(e) => setVideoCaption(e.target.value)}
                    placeholder="Add a text caption for your video reply (optional)"
                    maxLength={200}
                    className="min-h-[40px] bg-black border border-white/15 rounded-xl px-3.5 text-xs text-white placeholder:text-[#A1A1AA] focus:outline-none focus:border-[#FE2C55]"
                  />
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedVideoBlob(null);
                        setSelectedVideoUrl(null);
                        if (videoComposerMode === 'record') startCameraPreview();
                      }}
                      className="min-h-[42px] rounded-xl bg-[#1E1E26] hover:bg-[#2A2A34] text-xs font-bold text-white cursor-pointer"
                    >
                      Retake / Change
                    </button>
                    <button
                      type="button"
                      onClick={handlePostVideoReply}
                      disabled={posting}
                      className="min-h-[42px] rounded-xl bg-[#FE2C55] hover:bg-[#E51937] disabled:opacity-60 text-xs font-bold text-white flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      {posting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                      <span>{posting ? 'Posting...' : 'Post Video Reply'}</span>
                    </button>
                  </div>
                </div>
              ) : videoComposerMode === 'record' ? (
                <div className="flex-1 flex flex-col justify-between gap-3">
                  <div className="relative flex-1 min-h-[240px] rounded-2xl overflow-hidden bg-black border border-white/10 flex items-center justify-center">
                    <video
                      ref={liveCamVideoRef}
                      autoPlay
                      muted
                      playsInline
                      className="w-full h-full object-cover -scale-x-100"
                    />
                    {videoRecording && (
                      <div className="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-black/75 border border-[#FE2C55]/50 flex items-center gap-1.5 text-xs font-bold text-white tabular-nums">
                        <span className="w-2 h-2 rounded-full bg-[#FE2C55] animate-ping" />
                        <span>0:{videoRecordSec.toString().padStart(2, '0')} / 0:30</span>
                      </div>
                    )}
                  </div>
                  <div className="flex justify-center">
                    {!videoRecording ? (
                      <button
                        type="button"
                        onClick={startVideoReplyRecording}
                        className="px-6 min-h-[44px] rounded-full bg-[#FE2C55] hover:bg-[#E51937] text-white text-xs font-bold flex items-center gap-2 cursor-pointer"
                      >
                        <Camera className="w-4 h-4" />
                        <span>Start Recording</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={stopVideoReplyRecording}
                        className="px-6 min-h-[44px] rounded-full bg-white text-black text-xs font-bold flex items-center gap-2 cursor-pointer"
                      >
                        <Square className="w-3.5 h-3.5 fill-current text-[#FE2C55]" />
                        <span>Stop Recording</span>
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <label className="flex-1 min-h-[240px] rounded-2xl border-2 border-dashed border-white/20 hover:border-[#20D5EC] bg-[#14141A] flex flex-col items-center justify-center gap-3 p-6 text-center cursor-pointer transition-colors">
                  <input
                    type="file"
                    accept="video/mp4,video/webm,video/quicktime,video/*"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) handleVideoFileSelected(file);
                    }}
                  />
                  <div className="w-14 h-14 rounded-2xl bg-[#20D5EC]/15 border border-[#20D5EC]/30 flex items-center justify-center text-[#20D5EC]">
                    <Upload className="w-7 h-7" />
                  </div>
                  <div className="space-y-1">
                    <p className="text-sm font-bold text-white">Choose a video from gallery</p>
                    <p className="text-xs text-[#A1A1AA]">MP4, WebM, MOV up to 28 MB</p>
                  </div>
                </label>
              )}
            </div>
          </div>
        )}

        {/* Full Video Comment Player Modal */}
        {expandedVideoComment && expandedVideoComment.videoUrl && (
          <div
            onClick={(e) => {
              if (e.target === e.currentTarget) setExpandedVideoComment(null);
            }}
            className="absolute inset-0 z-30 bg-black/95 flex flex-col"
          >
            <div className="px-4 py-3 flex items-center justify-between border-b border-white/10">
              <div className="flex items-center gap-2">
                <img
                  src={expandedVideoComment.avatarUrl || STARTER_VISUALS.avatar}
                  alt={expandedVideoComment.username}
                  referrerPolicy="no-referrer"
                  className="w-7 h-7 rounded-full object-cover"
                />
                <span className="text-xs font-bold text-white">
                  @{expandedVideoComment.username}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setExpandedVideoComment(null)}
                aria-label="Close video player"
                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 flex items-center justify-center p-3">
              <ResolvedMediaVideo
                src={expandedVideoComment.videoUrl}
                controls
                autoPlay
                playsInline
                className="max-h-full w-full rounded-2xl object-contain"
              />
            </div>
            {expandedVideoComment.text && expandedVideoComment.text !== 'Video reply' && (
              <p className="px-4 pb-4 text-xs text-white/90 text-center">
                {expandedVideoComment.text}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function ResolvedMediaImg({ src, alt, className }: { src: string; alt: string; className?: string }) {
  const resolved = useResolvedMediaUrl(src);
  return <img src={resolved || src} alt={alt} referrerPolicy="no-referrer" className={className} />;
}

function ResolvedMediaVideo({
  src,
  className,
  controls,
  autoPlay,
  muted,
  playsInline,
  preload,
}: {
  src: string;
  className?: string;
  controls?: boolean;
  autoPlay?: boolean;
  muted?: boolean;
  playsInline?: boolean;
  preload?: 'none' | 'metadata' | 'auto';
}) {
  const resolved = useResolvedMediaUrl(src);
  return (
    <video
      src={resolved || undefined}
      controls={controls}
      autoPlay={autoPlay}
      muted={muted}
      playsInline={playsInline}
      preload={preload}
      className={className}
    />
  );
}
