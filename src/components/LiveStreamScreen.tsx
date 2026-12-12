import { useEffect, useRef, useState } from 'react';
import { Gift, Radio, Send, Sparkles, Users, X } from 'lucide-react';
import {
  endLiveRoom,
  joinOrCreateLiveRoom,
  observeLiveComments,
  observeLiveRoom,
  sendLiveComment,
  STARTER_VISUALS,
} from '../services/firestoreService';
import { LanguageCode, LiveComment, LiveRoom, UserProfile, VideoPost } from '../types';
import { TRANSLATIONS } from '../i18n/translations';
import { GiftDrawer } from './GiftDrawer';

interface LiveStreamScreenProps {
  roomId: string;
  isHost: boolean;
  currentUser: UserProfile;
  language: LanguageCode;
  onOpenRecharge?: () => void;
  onNotify?: (msg: string) => void;
  onExit: () => void;
}

export function LiveStreamScreen({
  roomId,
  isHost,
  currentUser,
  language,
  onOpenRecharge,
  onNotify,
  onExit,
}: LiveStreamScreenProps) {
  const t = TRANSLATIONS[language];
  const [room, setRoom] = useState<LiveRoom | null>(null);
  const [comments, setComments] = useState<LiveComment[]>([]);
  const [commentText, setCommentText] = useState('');
  const [cameraReady, setCameraReady] = useState(false);
  const [giftDrawerOpen, setGiftDrawerOpen] = useState(false);
  const [liveGiftBanner, setLiveGiftBanner] = useState<{
    sender: string;
    giftText: string;
  } | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    joinOrCreateLiveRoom(roomId, currentUser, isHost, `@${currentUser.username} Live`);
    const unsubRoom = observeLiveRoom(roomId, setRoom);
    const unsubComments = observeLiveComments(roomId, setComments);

    if (isHost) {
      navigator.mediaDevices
        ?.getUserMedia({ video: { facingMode: 'user' }, audio: true })
        .then((stream) => {
          streamRef.current = stream;
          if (videoRef.current) videoRef.current.srcObject = stream;
          setCameraReady(true);
        })
        .catch(() => {
          setCameraReady(false);
        });
    }

    return () => {
      unsubRoom();
      unsubComments();
      streamRef.current?.getTracks().forEach((tr) => tr.stop());
    };
  }, [roomId, isHost, currentUser.uid]);

  const handleClose = async () => {
    if (isHost) {
      await endLiveRoom(roomId);
    }
    streamRef.current?.getTracks().forEach((tr) => tr.stop());
    onExit();
  };

  const handleSend = async () => {
    if (!commentText.trim()) return;
    const msg = commentText;
    setCommentText('');
    await sendLiveComment(roomId, currentUser, msg);
  };

  const giftTargetPost: VideoPost = {
    id: roomId,
    creatorId: room?.hostId || currentUser.uid,
    creatorUsername: room?.hostUsername || currentUser.username,
    creatorAvatarUrl: STARTER_VISUALS.avatar,
    caption: room?.title || 'SL TIKTOK LIVE',
    soundTitle: 'LIVE Stream Audio',
    hashtags: [],
    durationMs: 0,
    videoUrl: '',
    thumbnailUrl: STARTER_VISUALS.colombo,
    likesCount: 0,
    dislikesCount: 0,
    commentsCount: 0,
    savesCount: 0,
    viewsCount: room?.viewerCount ?? 1,
    visibility: 'PUBLIC',
    status: 'ACTIVE',
    createdAt: null,
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#09090B] text-white flex flex-col md:flex-row">
      {/* Live Stage */}
      <div className="relative flex-1 bg-black flex items-center justify-center overflow-hidden">
        {isHost && cameraReady ? (
          <video ref={videoRef} autoPlay muted playsInline className="w-full h-full object-cover" />
        ) : (
          <img
            src={STARTER_VISUALS.colombo}
            alt="Live broadcast stage"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover opacity-80"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-transparent to-black/60" />

        {/* Top Bar */}
        <div className="absolute top-4 left-4 right-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="px-3 py-1.5 bg-[#E51937] rounded-lg text-xs font-bold flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
              <span>{t.liveRoomLabel}</span>
            </div>
            <div className="px-3 py-1.5 bg-black/60 backdrop-blur-md rounded-lg text-xs font-semibold flex items-center gap-1.5 tabular-nums">
              <Users className="w-3.5 h-3.5" />
              <span>{room?.viewerCount ?? 1}</span>
            </div>
            <span className="hidden sm:inline text-sm font-semibold text-white truncate">
              @{room?.hostUsername || currentUser.username}
            </span>
          </div>

          <button
            type="button"
            onClick={handleClose}
            className="min-h-[44px] px-4 py-2 bg-black/60 hover:bg-[#E51937] backdrop-blur-md rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
            <span>{isHost ? t.endLive : t.leaveLive}</span>
          </button>
        </div>

        {/* Live Gift Alert Overlay */}
        {liveGiftBanner && (
          <div className="absolute left-4 bottom-6 z-20 px-4 py-2.5 rounded-2xl bg-gradient-to-r from-[#FE2C55]/90 to-amber-500/90 backdrop-blur-md shadow-xl flex items-center gap-2.5 animate-fade-in">
            <Sparkles className="w-5 h-5 text-white shrink-0" />
            <div className="text-xs">
              <p className="font-bold text-white">@{liveGiftBanner.sender}</p>
              <p className="text-white/95 font-semibold">{liveGiftBanner.giftText}</p>
            </div>
          </div>
        )}

        {!cameraReady && isHost && (
          <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center pointer-events-none">
            <Radio className="w-12 h-12 text-[#E51937] mb-3" />
            <p className="text-sm font-semibold text-white">Live Room Active</p>
          </div>
        )}
      </div>

      {/* Live Chat Panel */}
      <div className="w-full md:w-96 h-72 md:h-full bg-[#141418] border-t md:border-t-0 md:border-l border-white/10 flex flex-col">
        <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-2">
          <span className="text-sm font-bold truncate">{room?.title || 'SL TIKTOK LIVE'}</span>
          <button
            type="button"
            onClick={() => setGiftDrawerOpen(true)}
            className="px-3 py-1.5 rounded-lg bg-[#FE2C55]/15 border border-[#FE2C55]/40 text-[#FE2C55] text-xs font-bold flex items-center gap-1.5 hover:bg-[#FE2C55] hover:text-white transition-colors cursor-pointer shrink-0"
          >
            <Gift className="w-3.5 h-3.5" />
            <span>Send Gift</span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 flex flex-col-reverse gap-2.5">
          {comments.map((c) => (
            <div key={c.id} className="text-sm">
              <span className="font-bold text-[#FF3B5C] mr-2">@{c.username}</span>
              <span className="text-white/95 break-words">{c.text}</span>
            </div>
          ))}
        </div>

        <div className="p-3 border-t border-white/10 flex items-center gap-2">
          <input
            type="text"
            value={commentText}
            onChange={(e) => setCommentText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleSend();
            }}
            placeholder={t.sayHi}
            maxLength={300}
            className="flex-1 min-h-[44px] bg-[#09090B] border border-white/10 rounded-xl px-4 text-sm text-white placeholder:text-[#A1A1AA] focus:outline-none focus:border-[#E51937]"
          />
          <button
            type="button"
            onClick={() => setGiftDrawerOpen(true)}
            aria-label="Send Live Gift"
            className="min-h-[44px] min-w-[44px] bg-amber-500/15 hover:bg-amber-500 text-amber-400 hover:text-black border border-amber-400/30 rounded-xl flex items-center justify-center transition-colors cursor-pointer"
          >
            <Gift className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleSend}
            disabled={!commentText.trim()}
            aria-label={t.send}
            className="min-h-[44px] min-w-[44px] bg-[#E51937] hover:bg-[#FF3B5C] disabled:opacity-40 text-white rounded-xl flex items-center justify-center transition-colors cursor-pointer"
          >
            <Send className="w-4 h-4" />
          </button>
        </div>
      </div>

      {giftDrawerOpen && (
        <GiftDrawer
          post={giftTargetPost}
          currentUser={currentUser}
          onClose={() => setGiftDrawerOpen(false)}
          onOpenRecharge={() => {
            setGiftDrawerOpen(false);
            onOpenRecharge?.();
          }}
          onGiftSent={(giftName, coins) => {
            const text = `🎁 Sent ${giftName} (${coins} Coins) LIVE!`;
            setLiveGiftBanner({ sender: currentUser.username, giftText: text });
            window.setTimeout(() => setLiveGiftBanner(null), 3500);
            sendLiveComment(roomId, currentUser, text).catch(() => {});
          }}
          onNotify={onNotify || (() => {})}
        />
      )}
    </div>
  );
}
