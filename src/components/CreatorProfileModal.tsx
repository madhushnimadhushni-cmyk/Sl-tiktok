import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, BadgeCheck, Check, Crown, Play, Plus, Sparkles, X } from 'lucide-react';
import {
  DEFAULT_PLATFORM_CONFIG,
  fetchMyVideos,
  fetchUserProfile,
  observePlatformConfig,
  STARTER_VISUALS,
} from '../services/firestoreService';
import {
  cancelCreatorSubscription,
  DEFAULT_SUBSCRIPTION_TIER,
  isSubscribedToCreator,
  subscribeToCreator,
  SUBSCRIPTIONS_UPDATED_EVENT,
} from '../services/subscriptionService';
import { PlatformConfig, UserProfile, VideoPost } from '../types';
import { useResolvedMediaUrl } from '../hooks/useResolvedMediaUrl';

interface CreatorProfileModalProps {
  creatorPost: VideoPost;
  currentUser: UserProfile | null;
  allFeedVideos: VideoPost[];
  isFollowing: boolean;
  followerDelta: number;
  onToggleFollow: () => void;
  onSelectVideo: (videoId: string) => void;
  onRequireAuth?: (reason?: string) => void;
  onOpenRecharge?: () => void;
  onNotify?: (msg: string) => void;
  onClose: () => void;
}

export function CreatorProfileModal({
  creatorPost,
  currentUser,
  allFeedVideos,
  isFollowing,
  followerDelta,
  onToggleFollow,
  onSelectVideo,
  onRequireAuth,
  onOpenRecharge,
  onNotify,
  onClose,
}: CreatorProfileModalProps) {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [remoteVideos, setRemoteVideos] = useState<VideoPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [config, setConfig] = useState<PlatformConfig>(DEFAULT_PLATFORM_CONFIG);
  const [vipPanelOpen, setVipPanelOpen] = useState(false);
  const [subscribing, setSubscribing] = useState(false);
  const [isVipSubscribed, setIsVipSubscribed] = useState(() =>
    currentUser ? isSubscribedToCreator(currentUser.uid, creatorPost.creatorId) : false
  );

  const isSelf = Boolean(currentUser && creatorPost.creatorId === currentUser.uid);

  useEffect(() => {
    const syncSub = () => {
      setIsVipSubscribed(
        currentUser ? isSubscribedToCreator(currentUser.uid, creatorPost.creatorId) : false
      );
    };
    syncSub();
    window.addEventListener(SUBSCRIPTIONS_UPDATED_EVENT, syncSub);
    const unsubCfg = observePlatformConfig(setConfig);
    return () => {
      window.removeEventListener(SUBSCRIPTIONS_UPDATED_EVENT, syncSub);
      unsubCfg();
    };
  }, [currentUser?.uid, creatorPost.creatorId]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    Promise.all([
      isSelf ? Promise.resolve(currentUser) : fetchUserProfile(creatorPost.creatorId),
      fetchMyVideos(creatorPost.creatorId),
    ])
      .then(([prof, vids]) => {
        if (!active) return;
        setProfile(prof);
        setRemoteVideos(vids);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [creatorPost.creatorId, isSelf, currentUser]);

  const creatorVideos = useMemo(() => {
    const seen = new Set<string>();
    const combined: VideoPost[] = [];
    const matchingLocal = allFeedVideos.filter(
      (v) =>
        v.creatorId === creatorPost.creatorId ||
        v.creatorUsername.toLowerCase() === creatorPost.creatorUsername.toLowerCase()
    );
    for (const v of [creatorPost, ...matchingLocal, ...remoteVideos]) {
      if (!v || !v.id || seen.has(v.id)) continue;
      if (v.visibility === 'PRIVATE' && !isSelf) continue;
      seen.add(v.id);
      combined.push(v);
    }
    return combined;
  }, [creatorPost, allFeedVideos, remoteVideos, isSelf]);

  const displayName = profile?.displayName || creatorPost.creatorUsername;
  const username = profile?.username || creatorPost.creatorUsername;
  const avatarUrl = profile?.avatarUrl || creatorPost.creatorAvatarUrl || STARTER_VISUALS.avatar;
  const followersCount = Math.max(0, (profile?.followersCount ?? 0) + followerDelta);
  const followingCount = profile?.followingCount ?? 0;
  const totalLikesCount = Math.max(
    profile?.totalLikesCount ?? 0,
    creatorVideos.reduce((acc, v) => acc + (v.likesCount || 0), 0)
  );

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-end md:items-center justify-center p-0 md:p-4"
    >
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
          <div className="flex items-center gap-1 min-w-0">
            <span className="font-display text-sm font-bold text-white truncate">@{username}</span>
            {profile?.isVerified && <BadgeCheck className="w-4 h-4 text-[#20D5EC] shrink-0" />}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close creator profile"
            className="w-9 h-9 rounded-full hover:bg-white/10 flex items-center justify-center text-[#A1A1AA] hover:text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Profile Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          <div className="flex flex-col items-center text-center space-y-3">
            <img
              src={avatarUrl}
              alt={username}
              referrerPolicy="no-referrer"
              className="w-24 h-24 rounded-full object-cover border-2 border-white/20 bg-[#1C1C21]"
            />
            <div>
              <div className="flex items-center justify-center gap-1.5">
                <h2 className="font-display text-lg font-extrabold text-white">{displayName}</h2>
                {profile?.isVerified && <BadgeCheck className="w-4 h-4 text-[#20D5EC]" />}
              </div>
              <p className="text-xs text-[#A1A1AA]">@{username}</p>
            </div>

            {/* Stats Row */}
            <div className="grid grid-cols-3 gap-4 w-full max-w-xs pt-1">
              <div>
                <p className="font-display text-base font-extrabold text-white tabular-nums">
                  {followingCount}
                </p>
                <p className="text-[11px] text-[#A1A1AA]">Following</p>
              </div>
              <div>
                <p className="font-display text-base font-extrabold text-white tabular-nums">
                  {followersCount}
                </p>
                <p className="text-[11px] text-[#A1A1AA]">Followers</p>
              </div>
              <div>
                <p className="font-display text-base font-extrabold text-white tabular-nums">
                  {totalLikesCount}
                </p>
                <p className="text-[11px] text-[#A1A1AA]">Likes</p>
              </div>
            </div>

            {/* Follow & VIP Subscription Buttons */}
            {!isSelf && (
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={onToggleFollow}
                  className={`min-h-[42px] px-6 py-2 rounded-xl text-sm font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                    isFollowing
                      ? 'bg-[#1C1C21] hover:bg-[#27272E] border border-white/20 text-white'
                      : 'bg-[#FE2C55] hover:bg-[#E51937] text-white'
                  }`}
                >
                  {isFollowing ? (
                    <>
                      <Check className="w-4 h-4 text-[#20D5EC]" />
                      <span>Following</span>
                    </>
                  ) : (
                    <>
                      <Plus className="w-4 h-4" />
                      <span>Follow</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (!currentUser) {
                      onRequireAuth?.('Sign in to join this creator VIP Fan Club');
                      return;
                    }
                    setVipPanelOpen((prev) => !prev);
                  }}
                  className={`min-h-[42px] px-4 py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 border transition-colors cursor-pointer ${
                    isVipSubscribed
                      ? 'bg-amber-400/15 border-amber-400/40 text-amber-300'
                      : 'bg-[#141418] hover:bg-[#1E1E24] border-amber-400/40 text-amber-300'
                  }`}
                >
                  <Crown className="w-4 h-4" />
                  <span>
                    {isVipSubscribed
                      ? 'VIP Subscribed ★'
                      : `Subscribe (${DEFAULT_SUBSCRIPTION_TIER.coinsPerMonth} Coins/mo)`}
                  </span>
                </button>
              </div>
            )}

            {!isSelf && vipPanelOpen && currentUser && (
              <div className="w-full max-w-xs bg-[#141418] border border-amber-400/35 rounded-2xl p-4 text-left space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-amber-400" />
                    <p className="text-xs font-bold text-white">
                      {DEFAULT_SUBSCRIPTION_TIER.tierName}
                    </p>
                  </div>
                  <span className="text-xs font-extrabold text-amber-300">
                    {DEFAULT_SUBSCRIPTION_TIER.coinsPerMonth} Coins/mo
                  </span>
                </div>

                <ul className="space-y-1 text-[11px] text-[#A1A1AA]">
                  {DEFAULT_SUBSCRIPTION_TIER.perks.map((perk) => (
                    <li key={perk} className="flex items-start gap-1.5">
                      <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                      <span>{perk}</span>
                    </li>
                  ))}
                </ul>

                {isVipSubscribed ? (
                  <button
                    type="button"
                    onClick={() => {
                      cancelCreatorSubscription(currentUser.uid, creatorPost.creatorId);
                      setIsVipSubscribed(false);
                      setVipPanelOpen(false);
                      onNotify?.(`Cancelled VIP subscription to @${username}.`);
                    }}
                    className="w-full min-h-[38px] bg-white/10 hover:bg-rose-500/20 border border-white/15 text-xs font-semibold text-white rounded-xl cursor-pointer"
                  >
                    Cancel Auto-Renewal
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={subscribing}
                    onClick={async () => {
                      setSubscribing(true);
                      try {
                        const res = await subscribeToCreator({
                          subscriber: currentUser,
                          creatorUid: creatorPost.creatorId,
                          creatorUsername: username,
                          config,
                        });
                        if (!res.ok) {
                          if (res.error === 'INSUFFICIENT_COINS') {
                            onNotify?.('Not enough coins for VIP subscription. Recharge first!');
                            onOpenRecharge?.();
                          } else {
                            onNotify?.(res.error || 'Unable to subscribe right now.');
                          }
                          return;
                        }
                        setIsVipSubscribed(true);
                        setVipPanelOpen(false);
                        onNotify?.(
                          `Subscribed to @${username} (${DEFAULT_SUBSCRIPTION_TIER.tierName})!`
                        );
                      } finally {
                        setSubscribing(false);
                      }
                    }}
                    className="w-full min-h-[40px] bg-gradient-to-r from-amber-400 to-yellow-500 hover:from-amber-300 hover:to-yellow-400 disabled:opacity-50 text-black text-xs font-extrabold rounded-xl cursor-pointer"
                  >
                    {subscribing
                      ? 'Activating VIP...'
                      : `Confirm Subscription (${DEFAULT_SUBSCRIPTION_TIER.coinsPerMonth} Coins)`}
                  </button>
                )}
              </div>
            )}

            {profile?.bio && (
              <p className="text-xs text-white/85 max-w-xs leading-relaxed whitespace-pre-line">
                {profile.bio}
              </p>
            )}
          </div>

          {/* Videos Grid */}
          <div className="space-y-3 pt-2 border-t border-white/10">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#A1A1AA]">
                Videos ({creatorVideos.length})
              </h3>
              {loading && (
                <div className="w-3.5 h-3.5 rounded-full border-2 border-[#FE2C55] border-t-transparent animate-spin" />
              )}
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              {creatorVideos.map((v) => (
                <CreatorThumbButton
                  key={v.id}
                  video={v}
                  onSelect={() => {
                    onSelectVideo(v.id);
                    onClose();
                  }}
                />
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function CreatorThumbButton({ video, onSelect }: { video: VideoPost; onSelect: () => void }) {
  const thumb = useResolvedMediaUrl(video.thumbnailUrl || STARTER_VISUALS.colombo) || STARTER_VISUALS.colombo;
  return (
    <button
      type="button"
      onClick={onSelect}
      className="relative aspect-[9/16] rounded-lg overflow-hidden bg-[#141418] border border-white/10 group cursor-pointer text-left"
    >
      <img
        src={thumb}
        alt={video.caption || video.creatorUsername}
        referrerPolicy="no-referrer"
        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
      />
      <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent" />
      <div className="absolute bottom-1.5 left-1.5 flex items-center gap-1 text-[11px] font-semibold text-white tabular-nums">
        <Play className="w-3 h-3 fill-current" />
        <span>{video.viewsCount}</span>
      </div>
    </button>
  );
}
