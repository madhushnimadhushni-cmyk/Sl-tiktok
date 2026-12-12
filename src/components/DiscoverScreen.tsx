import { useEffect, useState } from 'react';
import { MessageSquare, Play, Radio, Search, UserPlus } from 'lucide-react';
import {
  fetchActiveLiveRooms,
  getUserFollowingIds,
  observePlatformConfig,
  searchCreatorsAndTags,
  STARTER_VISUALS,
  toggleFollowCreator,
} from '../services/firestoreService';
import { LanguageCode, LiveRoom, UserProfile, VideoPost } from '../types';
import { TRANSLATIONS } from '../i18n/translations';
import { BannerAdSlot } from './BannerAdSlot';

interface DiscoverScreenProps {
  currentUser: UserProfile | null;
  language: LanguageCode;
  initialTag?: string | null;
  onJoinLive: (roomId: string, isHost: boolean) => void;
  onStartChat: (otherUser: UserProfile) => void;
  onOpenReel: (videoId: string) => void;
  onRequireAuth: (reason?: string) => void;
  onNotify?: (msg: string) => void;
}

const TRENDING_TAGS = ['srilanka', 'colombo', 'music', 'dance', 'comedy', 'cricket'];

export function DiscoverScreen({
  currentUser,
  language,
  initialTag,
  onJoinLive,
  onStartChat,
  onOpenReel,
  onRequireAuth,
  onNotify,
}: DiscoverScreenProps) {
  const t = TRANSLATIONS[language];
  const [queryText, setQueryText] = useState(initialTag ? `#${initialTag}` : '');
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [videos, setVideos] = useState<VideoPost[]>([]);
  const [liveRooms, setLiveRooms] = useState<LiveRoom[]>([]);
  const [followingIds, setFollowingIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [adsGlobalEnabled, setAdsGlobalEnabled] = useState(true);

  const runSearch = async (q: string) => {
    setLoading(true);
    try {
      const [res, rooms, following] = await Promise.all([
        searchCreatorsAndTags(q),
        fetchActiveLiveRooms(),
        currentUser ? getUserFollowingIds(currentUser.uid) : Promise.resolve(new Set<string>()),
      ]);
      setUsers(res.users);
      setVideos(res.videos);
      setLiveRooms(rooms);
      setFollowingIds(following);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    runSearch(initialTag ? `#${initialTag}` : '');
  }, [initialTag, currentUser?.uid]);

  useEffect(() => {
    return observePlatformConfig((cfg) => setAdsGlobalEnabled(cfg.adsGlobalEnabled));
  }, []);

  const handleToggleFollow = async (targetUid: string) => {
    if (!currentUser) {
      onRequireAuth('Sign in to follow creators');
      return;
    }
    const nowFollowing = await toggleFollowCreator(currentUser, targetUid);
    setFollowingIds((prev) => {
      const next = new Set(prev);
      if (nowFollowing) next.add(targetUid);
      else next.delete(targetUid);
      return next;
    });
  };

  return (
    <div className="h-full w-full overflow-y-auto bg-[#09090B] text-white p-4 md:p-8 pb-24 md:pb-8">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Search & Go LIVE Bar */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[#A1A1AA] absolute left-4 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={queryText}
              onChange={(e) => {
                setQueryText(e.target.value);
                runSearch(e.target.value);
              }}
              placeholder={t.discoverPlaceholder}
              className="w-full min-h-[44px] bg-[#141418] border border-white/10 rounded-xl pl-11 pr-4 text-sm text-white placeholder:text-[#A1A1AA] focus:outline-none focus:border-[#E51937]"
            />
          </div>
          <button
            type="button"
            onClick={() => {
              if (!currentUser) {
                onRequireAuth('Sign in to start a LIVE stream');
                return;
              }
              onJoinLive(`live_${Date.now()}`, true);
            }}
            className="min-h-[44px] px-5 py-2.5 bg-[#E51937] hover:bg-[#FF3B5C] text-white text-sm font-semibold rounded-xl flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Radio className="w-4 h-4" />
            <span>{t.goLive}</span>
          </button>
        </div>

        {/* Interactive Hashtag Filter Buttons */}
        <div className="flex flex-wrap items-center gap-2">
          {TRENDING_TAGS.map((tag) => {
            const active = queryText.replace(/^#/, '').toLowerCase() === tag;
            return (
              <button
                key={tag}
                type="button"
                onClick={() => {
                  const next = active ? '' : `#${tag}`;
                  setQueryText(next);
                  runSearch(next);
                }}
                className={`min-h-[36px] px-3.5 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#E51937] border-[#E51937] text-white'
                    : 'bg-[#141418] border-white/10 text-[#A1A1AA] hover:text-white'
                }`}
              >
                #{tag}
              </button>
            );
          })}
        </div>

        {/* Google AdSense / AdMob Banner Slot */}
        {adsGlobalEnabled && <BannerAdSlot onNotify={onNotify || (() => {})} />}

        {/* LIVE Now Section */}
        {liveRooms.length > 0 && (
          <section className="space-y-3">
            <h2 className="font-display text-base font-bold text-[#FF3B5C]">{t.liveNow}</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {liveRooms.map((room) => (
                <button
                  key={room.id}
                  type="button"
                  onClick={() => onJoinLive(room.id, false)}
                  className="text-left bg-[#141418] hover:bg-[#1E1E24] border border-white/10 rounded-xl p-4 flex items-center justify-between gap-4 transition-colors cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-[#E51937] animate-pulse shrink-0" />
                      <span className="text-sm font-bold text-white truncate">@{room.hostUsername}</span>
                    </div>
                    <p className="text-xs text-[#A1A1AA] truncate mt-1">{room.title}</p>
                  </div>
                  <span className="text-xs font-semibold text-[#FF3B5C] tabular-nums shrink-0">
                    {room.viewerCount} {t.watching}
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* Creators Section */}
        {users.length > 0 && (
          <section className="space-y-3">
            <h2 className="font-display text-base font-bold text-white">{t.creators}</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {users.map((u) => {
                const isMe = Boolean(currentUser && u.uid === currentUser.uid);
                const isFollowing = followingIds.has(u.uid);
                return (
                  <div
                    key={u.uid}
                    className="bg-[#141418] border border-white/10 rounded-xl p-4 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <img
                        src={u.avatarUrl || STARTER_VISUALS.avatar}
                        alt={u.username}
                        referrerPolicy="no-referrer"
                        className="w-11 h-11 rounded-full object-cover bg-[#1E1E24] shrink-0"
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-white truncate">@{u.username}</p>
                        <p className="text-xs text-[#A1A1AA] tabular-nums">
                          {u.followersCount} {t.followersLabel.toLowerCase()}
                        </p>
                      </div>
                    </div>
                    {!isMe && (
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleToggleFollow(u.uid)}
                          aria-label={isFollowing ? t.following : t.follow}
                          className={`min-h-[36px] px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                            isFollowing
                              ? 'bg-[#1E1E24] text-white border border-white/15'
                              : 'bg-[#E51937] text-white'
                          }`}
                        >
                          {isFollowing ? t.following : <UserPlus className="w-3.5 h-3.5" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (!currentUser) {
                              onRequireAuth('Sign in to message creators');
                              return;
                            }
                            onStartChat(u);
                          }}
                          aria-label={t.messageBtn}
                          className="min-h-[36px] min-w-[36px] bg-[#1E1E24] hover:bg-white/15 text-white rounded-lg flex items-center justify-center cursor-pointer"
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Trending Reels Grid */}
        <section className="space-y-3">
          <h2 className="font-display text-base font-bold text-white">{t.trending}</h2>
          {loading ? (
            <div className="py-12 flex justify-center">
              <div className="w-7 h-7 rounded-full border-2 border-[#E51937] border-t-transparent animate-spin" />
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
              {videos.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => onOpenReel(v.id)}
                  className="group relative aspect-[9/16] rounded-xl overflow-hidden bg-[#141418] border border-white/10 text-left cursor-pointer"
                >
                  <img
                    src={v.thumbnailUrl || STARTER_VISUALS.colombo}
                    alt={v.caption || v.creatorUsername}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/20 to-transparent" />
                  <div className="absolute bottom-3 left-3 right-3 space-y-1">
                    <div className="flex items-center justify-between text-xs text-white/80 tabular-nums">
                      <span className="font-semibold text-white truncate">@{v.creatorUsername}</span>
                      <span className="flex items-center gap-1 shrink-0">
                        <Play className="w-3 h-3 fill-current" />
                        {v.viewsCount}
                      </span>
                    </div>
                    <p className="text-xs text-white/90 line-clamp-2">{v.caption}</p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
