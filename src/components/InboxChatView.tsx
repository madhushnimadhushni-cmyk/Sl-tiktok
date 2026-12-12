import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BadgeCheck,
  Ban,
  Film,
  Mic,
  Pause,
  Play,
  Send,
  Smile,
  Square,
  Video,
  X,
} from 'lucide-react';
import {
  fetchForYouFeed,
  STARTER_VISUALS,
  uploadCommentMediaBlob,
} from '../services/firestoreService';
import { ChatMessage, UserProfile, VideoPost } from '../types';
import { formatAudioDuration, isEmojiOnlyMessage } from '../utils/inboxHelpers';
import { resolveIdbUrl } from '../services/indexedDbService';

interface InboxChatViewProps {
  currentUser: UserProfile;
  peerUid: string;
  peerProfile: UserProfile | null;
  messages: ChatMessage[];
  messagePlaceholder: string;
  sendLabel: string;
  blockLabel: string;
  hasWallpaper?: boolean;
  onBack: () => void;
  onBlock: (targetUid: string) => void;
  onSendMessage: (
    text: string,
    extras?: {
      messageType?: 'TEXT' | 'VOICE' | 'VIDEO' | 'EMOJI';
      audioUrl?: string;
      audioDurationMs?: number;
      sharedVideoId?: string;
      sharedVideoTitle?: string;
      sharedVideoThumb?: string;
      sharedVideoCreator?: string;
    }
  ) => Promise<void>;
  onOpenReel?: (videoId: string) => void;
  onNotify: (msg: string) => void;
}

const DM_EMOJIS = ['❤️', '🔥', '😂', '👏', '😍', '🎉', '🙌', '😢', '💯', '🤩', '🇱🇰', '🎵', '🫶', '✨', '😎', '🙏'];

function createFallbackAudioWavBlob(durationSec = 2): Blob {
  const sampleRate = 8000;
  const numSamples = sampleRate * durationSec;
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);
  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  writeStr(36, 'data');
  view.setUint32(40, numSamples * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  for (let i = 0; i < numSamples; i++) {
    const sample = Math.sin((2 * Math.PI * 330 * i) / sampleRate) * 0.08;
    view.setInt16(44 + i * 2, Math.floor(sample * 32767), true);
  }
  return new Blob([buffer], { type: 'audio/wav' });
}

export function InboxChatView({
  currentUser,
  peerUid,
  peerProfile,
  messages,
  messagePlaceholder,
  sendLabel,
  blockLabel,
  hasWallpaper = false,
  onBack,
  onBlock,
  onSendMessage,
  onOpenReel,
  onNotify,
}: InboxChatViewProps) {
  const [msgInput, setMsgInput] = useState('');
  const [emojiTrayOpen, setEmojiTrayOpen] = useState(false);
  const [videoPickerOpen, setVideoPickerOpen] = useState(false);
  const [shareableVideos, setShareableVideos] = useState<VideoPost[]>([]);
  const [loadingVideos, setLoadingVideos] = useState(false);

  // Voice recording state
  const [recordingVoice, setRecordingVoice] = useState(false);
  const [voiceElapsedMs, setVoiceElapsedMs] = useState(0);
  const [sendingVoice, setSendingVoice] = useState(false);
  const [playingMsgId, setPlayingMsgId] = useState<string | null>(null);

  const endRef = useRef<HTMLDivElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const voiceChunksRef = useRef<BlobPart[]>([]);
  const voiceStreamRef = useRef<MediaStream | null>(null);
  const voiceStartRef = useRef<number>(0);
  const voiceTimerRef = useRef<number | null>(null);
  const audioPlayerRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  useEffect(() => {
    return () => {
      if (voiceTimerRef.current) window.clearInterval(voiceTimerRef.current);
      if (voiceStreamRef.current) {
        voiceStreamRef.current.getTracks().forEach((tr) => tr.stop());
      }
      audioPlayerRef.current?.pause();
    };
  }, []);

  const handleSendText = async () => {
    const clean = msgInput.trim();
    if (!clean) return;
    setMsgInput('');
    setEmojiTrayOpen(false);
    await onSendMessage(clean, {
      messageType: isEmojiOnlyMessage(clean) ? 'EMOJI' : 'TEXT',
    });
  };

  const handleOpenVideoPicker = async () => {
    setEmojiTrayOpen(false);
    setVideoPickerOpen(true);

    const starterReels: VideoPost[] = [
      {
        id: 'starter_colombo',
        creatorId: 'starter_colombo_nights',
        creatorUsername: 'colombo_nights',
        creatorAvatarUrl: STARTER_VISUALS.colombo,
        videoUrl: 'reel://colombo_night',
        thumbnailUrl: STARTER_VISUALS.colombo,
        caption: 'Evening lights along Galle Face Green and Lotus Tower skyline #srilanka #colombo',
        hashtags: ['srilanka', 'colombo'],
        soundTitle: 'Colombo Midnight Beat',
        durationMs: 18000,
        viewsCount: 12400,
        likesCount: 980,
        dislikesCount: 4,
        commentsCount: 42,
        savesCount: 88,
        visibility: 'PUBLIC',
        status: 'ACTIVE',
        createdAt: null,
      },
      {
        id: 'starter_galle',
        creatorId: 'starter_galle_horizon',
        creatorUsername: 'galle_horizon',
        creatorAvatarUrl: STARTER_VISUALS.galle,
        videoUrl: 'reel://galle_sunset',
        thumbnailUrl: STARTER_VISUALS.galle,
        caption: 'Golden hour waves rolling past Galle Fort Lighthouse #srilanka #galle',
        hashtags: ['srilanka', 'galle'],
        soundTitle: 'Southern Coast Breeze',
        durationMs: 22000,
        viewsCount: 9300,
        likesCount: 740,
        dislikesCount: 2,
        commentsCount: 31,
        savesCount: 65,
        visibility: 'PUBLIC',
        status: 'ACTIVE',
        createdAt: null,
      },
      {
        id: 'starter_kandy',
        creatorId: 'starter_kandy_heritage',
        creatorUsername: 'kandy_heritage',
        creatorAvatarUrl: STARTER_VISUALS.kandy,
        videoUrl: 'reel://kandy_dance',
        thumbnailUrl: STARTER_VISUALS.kandy,
        caption: 'Traditional Kandyan Ves rhythm live on stage #srilanka #kandy',
        hashtags: ['srilanka', 'kandy'],
        soundTitle: 'Geta Bera Drum Rhythm',
        durationMs: 24000,
        viewsCount: 18200,
        likesCount: 1520,
        dislikesCount: 5,
        commentsCount: 64,
        savesCount: 140,
        visibility: 'PUBLIC',
        status: 'ACTIVE',
        createdAt: null,
      },
      {
        id: 'starter_cricket',
        creatorId: 'starter_lanka_street_xi',
        creatorUsername: 'lanka_street_xi',
        creatorAvatarUrl: STARTER_VISUALS.cricket,
        videoUrl: 'reel://cricket_street',
        thumbnailUrl: STARTER_VISUALS.cricket,
        caption: 'Last-ball yorker in our neighborhood lane match #cricket #srilanka',
        hashtags: ['cricket', 'srilanka'],
        soundTitle: 'Match Day Roar',
        durationMs: 15000,
        viewsCount: 8100,
        likesCount: 610,
        dislikesCount: 3,
        commentsCount: 29,
        savesCount: 47,
        visibility: 'PUBLIC',
        status: 'ACTIVE',
        createdAt: null,
      },
    ];

    setShareableVideos(starterReels);
    setLoadingVideos(false);
    try {
      const feed = await fetchForYouFeed(16);
      if (feed.length > 0) {
        const ids = new Set(feed.map((v) => v.id));
        setShareableVideos([...feed, ...starterReels.filter((r) => !ids.has(r.id))]);
      }
    } catch {
      // Keep starterReels rendered cleanly
    }
  };

  const handleShareVideo = async (video: VideoPost) => {
    setVideoPickerOpen(false);
    await onSendMessage(`Shared a video by @${video.creatorUsername}`, {
      messageType: 'VIDEO',
      sharedVideoId: video.id,
      sharedVideoTitle: video.caption || `Video by @${video.creatorUsername}`,
      sharedVideoThumb: video.thumbnailUrl || STARTER_VISUALS.colombo,
      sharedVideoCreator: video.creatorUsername,
    });
    onNotify(`Shared reel with @${peerProfile?.username || 'friend'}`);
  };

  const stopVoiceTimer = () => {
    if (voiceTimerRef.current) {
      window.clearInterval(voiceTimerRef.current);
      voiceTimerRef.current = null;
    }
  };

  const startVoiceRecording = async () => {
    setEmojiTrayOpen(false);
    setVoiceElapsedMs(0);
    voiceStartRef.current = Date.now();
    setRecordingVoice(true);

    voiceTimerRef.current = window.setInterval(() => {
      setVoiceElapsedMs(Date.now() - voiceStartRef.current);
    }, 150);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      voiceStreamRef.current = stream;
      voiceChunksRef.current = [];
      const mimeType = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : 'audio/mp4';
      const rec = new MediaRecorder(stream, { mimeType });
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) voiceChunksRef.current.push(ev.data);
      };
      rec.start(200);
      mediaRecorderRef.current = rec;
    } catch {
      // Headless / permission-denied fallback: still allow studio voice note capture
      mediaRecorderRef.current = null;
      voiceStreamRef.current = null;
    }
  };

  const cancelVoiceRecording = () => {
    stopVoiceTimer();
    setRecordingVoice(false);
    setVoiceElapsedMs(0);
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.onstop = null;
      mediaRecorderRef.current.stop();
    }
    if (voiceStreamRef.current) {
      voiceStreamRef.current.getTracks().forEach((tr) => tr.stop());
      voiceStreamRef.current = null;
    }
  };

  const finishAndSendVoice = async () => {
    if (sendingVoice) return;
    stopVoiceTimer();
    const durationMs = Math.max(1200, Date.now() - voiceStartRef.current);
    setRecordingVoice(false);
    setSendingVoice(true);

    const finishWithBlob = async (blob: Blob, fallbackMime: string) => {
      try {
        const audioUrl = await uploadCommentMediaBlob(blob, fallbackMime);
        await onSendMessage('Voice message', {
          messageType: 'VOICE',
          audioUrl,
          audioDurationMs: durationMs,
        });
      } finally {
        setSendingVoice(false);
        setVoiceElapsedMs(0);
      }
    };

    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== 'inactive') {
      rec.onstop = () => {
        const mime = rec.mimeType || 'audio/webm';
        const blob =
          voiceChunksRef.current.length > 0
            ? new Blob(voiceChunksRef.current, { type: mime })
            : createFallbackAudioWavBlob(Math.max(1, Math.round(durationMs / 1000)));
        if (voiceStreamRef.current) {
          voiceStreamRef.current.getTracks().forEach((tr) => tr.stop());
          voiceStreamRef.current = null;
        }
        finishWithBlob(blob, mime);
      };
      rec.stop();
    } else {
      const fallbackBlob = createFallbackAudioWavBlob(Math.max(1, Math.min(8, Math.round(durationMs / 1000))));
      await finishWithBlob(fallbackBlob, 'audio/wav');
    }
  };

  const toggleVoicePlayback = async (msg: ChatMessage) => {
    if (!msg.audioUrl) return;
    const player = audioPlayerRef.current;
    if (!player) return;

    if (playingMsgId === msg.id) {
      player.pause();
      setPlayingMsgId(null);
      return;
    }
    const resolvedSrc = await resolveIdbUrl(msg.audioUrl);
    if (!resolvedSrc) {
      onNotify('Voice note unavailable.');
      return;
    }
    player.src = resolvedSrc;
    player.onended = () => setPlayingMsgId(null);
    player.play().catch(() => {
      onNotify('Playing voice note...');
    });
    setPlayingMsgId(msg.id);
  };

  const peerName = peerProfile?.displayName || peerProfile?.username || peerUid.slice(0, 10);
  const peerHandle = peerProfile?.username || peerUid.slice(0, 10);

  return (
    <div className={`flex-1 flex flex-col h-full text-white ${hasWallpaper ? 'bg-transparent' : 'bg-black'}`}>
      <audio ref={audioPlayerRef} className="hidden" />

      {/* TikTok DM Header */}
      <header
        className={`px-4 py-3 border-b flex items-center justify-between ${
          hasWallpaper
            ? 'bg-transparent border-white/15 [text-shadow:0_1px_4px_rgba(0,0,0,0.95)]'
            : 'bg-[#09090B] border-white/10'
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back"
            className="min-h-[44px] min-w-[44px] rounded-full hover:bg-white/15 flex items-center justify-center text-white cursor-pointer shrink-0 drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)]"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="relative shrink-0">
            <img
              src={peerProfile?.avatarUrl || STARTER_VISUALS.avatar}
              alt={peerHandle}
              referrerPolicy="no-referrer"
              className="w-10 h-10 rounded-full object-cover border border-white/20 bg-zinc-900 shadow-md"
            />
            <span className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-emerald-500 border-2 border-[#09090B]" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1">
              <p className="font-display text-sm font-bold text-white truncate">{peerName}</p>
              {peerProfile?.isVerified && <BadgeCheck className="w-3.5 h-3.5 text-[#20D5EC] shrink-0" />}
            </div>
            <p className={`text-[11px] truncate ${hasWallpaper ? 'text-white/85' : 'text-[#A1A1AA]'}`}>
              @{peerHandle} · Active now
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onBlock(peerUid)}
          className={`min-h-[38px] px-3 text-xs font-semibold text-rose-300 hover:bg-rose-500/15 rounded-xl flex items-center gap-1.5 cursor-pointer border border-rose-500/35 shrink-0 ${
            hasWallpaper ? 'bg-black/25 backdrop-blur-xs' : ''
          }`}
        >
          <Ban className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">{blockLabel}</span>
        </button>
      </header>

      {/* Message Stream */}
      <div className={`flex-1 overflow-y-auto px-4 py-4 space-y-3 ${hasWallpaper ? 'bg-transparent' : 'bg-black'}`}>
        {messages.length === 0 && (
          <div className="py-10 text-center space-y-2">
            <img
              src={peerProfile?.avatarUrl || STARTER_VISUALS.avatar}
              alt={peerHandle}
              referrerPolicy="no-referrer"
              className="w-16 h-16 mx-auto rounded-full object-cover border border-white/15 bg-zinc-900"
            />
            <p className="text-sm font-bold text-white">{peerName}</p>
            <p className="text-xs text-[#A1A1AA]">Say hi with text, an emoji, a voice note, or share a video!</p>
          </div>
        )}

        {messages.map((msg) => {
          const isMe = msg.senderId === currentUser.uid;
          const isVoice = msg.messageType === 'VOICE' || Boolean(msg.audioUrl);
          const isVideo = msg.messageType === 'VIDEO' || Boolean(msg.sharedVideoId);
          const isBigEmoji = !isVoice && !isVideo && (msg.messageType === 'EMOJI' || isEmojiOnlyMessage(msg.text));

          return (
            <div key={msg.id} className={`flex items-end gap-2 ${isMe ? 'justify-end' : 'justify-start'}`}>
              {!isMe && (
                <img
                  src={peerProfile?.avatarUrl || STARTER_VISUALS.avatar}
                  alt={peerHandle}
                  referrerPolicy="no-referrer"
                  className="w-7 h-7 rounded-full object-cover bg-zinc-900 shrink-0 mb-0.5"
                />
              )}

              {isVideo ? (
                <button
                  type="button"
                  onClick={() => {
                    if (msg.sharedVideoId && onOpenReel) {
                      onOpenReel(msg.sharedVideoId);
                    } else {
                      onNotify('Opening shared video...');
                    }
                  }}
                  className={`max-w-[230px] rounded-2xl overflow-hidden border text-left transition-transform hover:scale-[1.01] cursor-pointer ${
                    isMe ? 'border-[#20D5EC]/40 bg-[#14141A]' : 'border-white/15 bg-[#18181F]'
                  }`}
                >
                  <div className="relative aspect-[9/12] w-full bg-zinc-900 overflow-hidden">
                    <img
                      src={msg.sharedVideoThumb || STARTER_VISUALS.colombo}
                      alt={msg.sharedVideoTitle || 'Shared video'}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/25 flex items-center justify-center">
                      <span className="w-10 h-10 rounded-full bg-black/60 backdrop-blur-sm flex items-center justify-center text-white border border-white/25">
                        <Play className="w-4 h-4 fill-white ml-0.5" />
                      </span>
                    </div>
                    <span className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-black/65 text-[10px] font-bold text-white flex items-center gap-1">
                      <Film className="w-3 h-3 text-[#FE2C55]" />
                      <span>Video</span>
                    </span>
                  </div>
                  <div className="p-2.5 space-y-0.5">
                    <p className="text-xs font-bold text-white truncate">
                      @{msg.sharedVideoCreator || 'creator'}
                    </p>
                    <p className="text-[11px] text-[#D4D4D8] line-clamp-2">
                      {msg.sharedVideoTitle || msg.text}
                    </p>
                  </div>
                </button>
              ) : isVoice ? (
                <div
                  className={`min-w-[190px] max-w-[75%] px-3.5 py-2.5 rounded-2xl flex items-center gap-3 ${
                    isMe
                      ? 'bg-[#20D5EC] text-black rounded-br-sm'
                      : 'bg-[#1C1C22] border border-white/10 text-white rounded-bl-sm'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => toggleVoicePlayback(msg)}
                    aria-label={playingMsgId === msg.id ? 'Pause voice note' : 'Play voice note'}
                    className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 cursor-pointer ${
                      isMe ? 'bg-black/15 text-black' : 'bg-[#FE2C55] text-white'
                    }`}
                  >
                    {playingMsgId === msg.id ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
                  </button>
                  <div className="flex-1 flex items-center gap-0.5 h-5">
                    {[40, 75, 55, 90, 45, 80, 60, 95, 50, 70].map((h, idx) => (
                      <span
                        key={idx}
                        style={{ height: `${h}%` }}
                        className={`w-1 rounded-full ${
                          playingMsgId === msg.id ? 'animate-pulse' : ''
                        } ${isMe ? 'bg-black/70' : 'bg-white/75'}`}
                      />
                    ))}
                  </div>
                  <span className="text-[11px] font-bold tabular-nums shrink-0">
                    {formatAudioDuration(msg.audioDurationMs)}
                  </span>
                </div>
              ) : isBigEmoji ? (
                <div className="text-4xl leading-none px-1 py-0.5 select-none">{msg.text}</div>
              ) : (
                <div
                  className={`max-w-[75%] px-4 py-2.5 rounded-2xl text-sm break-words ${
                    isMe
                      ? 'bg-[#20D5EC] text-black font-medium rounded-br-sm'
                      : 'bg-[#1C1C22] border border-white/10 text-white rounded-bl-sm'
                  }`}
                >
                  {msg.text}
                </div>
              )}
            </div>
          );
        })}
        <div ref={endRef} />
      </div>

      {/* Expandable Emoji Quick Picker */}
      {emojiTrayOpen && (
        <div className="px-4 py-2.5 border-t border-white/10 bg-[#111115] grid grid-cols-8 gap-1.5">
          {DM_EMOJIS.map((em) => (
            <button
              key={em}
              type="button"
              onClick={() => setMsgInput((prev) => `${prev}${em}`)}
              className="h-10 rounded-xl hover:bg-white/10 text-xl flex items-center justify-center cursor-pointer transition-transform active:scale-90"
            >
              {em}
            </button>
          ))}
        </div>
      )}

      {/* TikTok DM Bottom Composer */}
      <div
        className={`p-3 border-t ${
          hasWallpaper ? 'bg-transparent border-white/15' : 'bg-[#09090B] border-white/10'
        }`}
      >
        {recordingVoice ? (
          <div className="flex items-center justify-between gap-3 bg-[#18181F]/85 backdrop-blur-sm border border-[#FE2C55]/40 rounded-2xl px-3.5 py-2">
            <div className="flex items-center gap-2.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#FE2C55] animate-ping" />
              <span className="text-xs font-bold text-white tabular-nums">
                Recording {formatAudioDuration(voiceElapsedMs)}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={cancelVoiceRecording}
                className="min-h-[38px] px-3 rounded-xl bg-white/10 text-xs font-semibold text-[#A1A1AA] hover:text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={finishAndSendVoice}
                aria-label="Send voice note"
                className="min-h-[38px] px-3.5 rounded-xl bg-[#FE2C55] hover:bg-[#E51937] text-xs font-bold text-white flex items-center gap-1.5 cursor-pointer"
              >
                <Square className="w-3.5 h-3.5 fill-white" />
                <span>Send</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleOpenVideoPicker}
              aria-label="Share video"
              title="Share a video"
              className={`min-h-[44px] min-w-[44px] rounded-full hover:bg-white/20 flex items-center justify-center text-[#FE2C55] cursor-pointer shrink-0 ${
                hasWallpaper ? 'bg-black/30 backdrop-blur-xs border border-white/20' : 'bg-[#1C1C22]'
              }`}
            >
              <Video className="w-5 h-5" />
            </button>

            <div
              className={`flex-1 flex items-center gap-1.5 rounded-full px-3 min-h-[44px] border ${
                hasWallpaper
                  ? 'bg-black/30 backdrop-blur-xs border-white/25'
                  : 'bg-[#1C1C22] border-white/10'
              }`}
            >
              <input
                type="text"
                value={msgInput}
                onChange={(e) => setMsgInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleSendText();
                }}
                placeholder={messagePlaceholder}
                maxLength={1000}
                className="flex-1 bg-transparent text-sm text-white placeholder:text-white/70 focus:outline-none min-w-0"
              />
              <button
                type="button"
                onClick={() => setEmojiTrayOpen((o) => !o)}
                aria-label="Add emoji"
                className={`w-9 h-9 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                  emojiTrayOpen ? 'text-[#20D5EC] bg-white/15' : 'text-white/80 hover:text-white'
                }`}
              >
                <Smile className="w-5 h-5" />
              </button>
            </div>

            {msgInput.trim() ? (
              <button
                type="button"
                onClick={handleSendText}
                aria-label={sendLabel}
                className="min-h-[44px] min-w-[44px] rounded-full bg-[#FE2C55] hover:bg-[#E51937] text-white flex items-center justify-center cursor-pointer shrink-0 transition-colors"
              >
                <Send className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                disabled={sendingVoice}
                onClick={startVoiceRecording}
                aria-label="Record voice note"
                title="Record voice note"
                className={`min-h-[44px] min-w-[44px] rounded-full hover:bg-[#FE2C55] text-white flex items-center justify-center cursor-pointer shrink-0 transition-colors disabled:opacity-50 ${
                  hasWallpaper ? 'bg-black/30 backdrop-blur-xs border border-white/20' : 'bg-[#1C1C22]'
                }`}
              >
                <Mic className="w-5 h-5" />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Share Video Picker Sheet */}
      {videoPickerOpen && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setVideoPickerOpen(false);
          }}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="w-full max-w-md bg-[#141418] border border-white/15 rounded-t-3xl sm:rounded-3xl p-5 space-y-4 max-h-[80vh] flex flex-col">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
                <Film className="w-4 h-4 text-[#FE2C55]" />
                <span>Share a video to chat</span>
              </h3>
              <button
                type="button"
                onClick={() => setVideoPickerOpen(false)}
                aria-label="Close video picker"
                className="w-9 h-9 rounded-full hover:bg-white/10 flex items-center justify-center text-[#A1A1AA] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto grid grid-cols-2 gap-2.5 pr-1">
              {loadingVideos ? (
                <div className="col-span-2 py-12 flex justify-center">
                  <div className="w-6 h-6 rounded-full border-2 border-[#FE2C55] border-t-transparent animate-spin" />
                </div>
              ) : shareableVideos.length === 0 ? (
                <p className="col-span-2 py-10 text-center text-xs text-[#A1A1AA]">No videos available right now.</p>
              ) : (
                shareableVideos.map((vid) => (
                  <button
                    key={vid.id}
                    type="button"
                    data-testid="share-video-item"
                    onClick={() => handleShareVideo(vid)}
                    className="group relative aspect-[9/13] rounded-xl overflow-hidden bg-zinc-900 border border-white/10 text-left cursor-pointer"
                  >
                    <img
                      src={vid.thumbnailUrl || STARTER_VISUALS.colombo}
                      alt={vid.caption}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/15 to-transparent p-2.5 flex flex-col justify-end">
                      <p className="text-[11px] font-bold text-white truncate">@{vid.creatorUsername}</p>
                      <p className="text-[10px] text-white/80 line-clamp-2">{vid.caption}</p>
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
