import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpCircle,
  Bookmark,
  Check,
  ChevronDown,
  ChevronUp,
  Disc3,
  Download,
  Flag,
  Gauge,
  Headphones,
  Heart,
  HeartCrack,
  Layers,
  Link,
  Maximize2,
  MessageCircle,
  Music,
  Pause,
  PictureInPicture2,
  Play,
  Plus,
  PlusCircle,
  Repeat,
  Search,
  Share2,
  ThumbsDown,
  Tv,
  Type,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { APP_TEMPLATES } from '../lib/templateData';
import {
  fetchFollowingFeed,
  fetchForYouFeed,
  fetchSuggestedUsers,
  getUserFollowingIds,
  getUserReaction,
  getUserSavedVideoIds,
  incrementViewCount,
  observePlatformConfig,
  observeVideoComments,
  sendDirectMessage,
  STARTER_VISUALS,
  submitContentReport,
  toggleFollowCreator,
  toggleReaction,
  toggleSaveVideo,
} from '../services/firestoreService';
import { CommentItem, LanguageCode, MusicTrack, UserProfile, VideoPost } from '../types';
import { TRANSLATIONS } from '../i18n/translations';
import { TemplatePlayer } from './TemplatePlayer';
import { getFilterClass } from './CreateVideoScreen';
import { computeMixedVolumes, parseStickers } from '../utils/creationHelpers';
import { PWAInstallButton } from './PWAInstallButton';
import { GiftDrawer } from './GiftDrawer';
import { RechargeModal } from './RechargeModal';
import { CreatorProfileModal } from './CreatorProfileModal';
import { SoundDetailsModal } from './SoundDetailsModal';
import { CommentBottomSheet } from './CommentBottomSheet';
import { SponsoredAdCard } from './SponsoredAdCard';
import { buildFeedStreamWithAds } from '../utils/monetizationHelpers';
import {
  getRepostedVideoIds,
  subscribeUserReposts,
  syncRepostsFromFirestore,
  toggleRepostVideo,
} from '../services/repostService';
import {
  addVideoToStory,
  appendInboxShareLog,
  getNotInterestedIds,
  markVideoNotInterested,
} from '../services/storyService';
import {
  FEED_REFRESH_EVENT,
  getFilteredKeywords,
  PREFS_UPDATED_EVENT,
} from '../services/preferencesService';
import { mergeFeedVideosPreservingExisting } from '../utils/feedHelpers';
import { resolveIdbUrl } from '../services/indexedDbService';
import { useResolvedMediaUrl } from '../hooks/useResolvedMediaUrl';
import { useBackHandler } from '../utils/backNavigation';

interface VideoFeedScreenProps {
  currentUser: UserProfile | null;
  language: LanguageCode;
  injectedPosts?: VideoPost[];
  onNotify: (msg: string) => void;
  onNavigateCreate: () => void;
  onOpenSearch: () => void;
  onSearchSubmit: (query: string) => void;
  onTryTemplate: (post: VideoPost) => void;
  onUseSound: (track: MusicTrack) => void;
  onRequireAuth: (reason?: string) => void;
  initialVideoId?: string | null;
}

export function VideoFeedScreen({
  currentUser,
  language,
  injectedPosts = [],
  onNotify,
  onNavigateCreate,
  onOpenSearch,
  onSearchSubmit,
  onTryTemplate,
  onUseSound,
  onRequireAuth,
  initialVideoId,
}: VideoFeedScreenProps) {
  const t = TRANSLATIONS[language];
  const [feedTab, setFeedTab] = useState<'forYou' | 'following'>('forYou');
  const [topSearch, setTopSearch] = useState('');
  const [videos, setVideos] = useState<VideoPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeIndex, setActiveIndex] = useState(0);
  const [muted, setMuted] = useState(true);
  const [paused, setPaused] = useState(false);

  const [reactions, setReactions] = useState<Record<string, 'LIKE' | 'DISLIKE' | null>>({});
  const [savedIds, setSavedIds] = useState<Set<string>>(new Set());
  const [followingIds, setFollowingIds] = useState<Set<string>>(new Set());
  const uid = currentUser?.uid || 'guest';
  const [repostedIds, setRepostedIds] = useState<Set<string>>(() =>
    currentUser ? getRepostedVideoIds(currentUser.uid) : new Set()
  );
  const [notInterestedIds, setNotInterestedIds] = useState<Set<string>>(() =>
    getNotInterestedIds(uid)
  );
  const [suggestedFriends, setSuggestedFriends] = useState<UserProfile[]>([]);
  const [filteredKeywords, setFilteredKeywords] = useState<string[]>(() => getFilteredKeywords());

  const [commentVideoId, setCommentVideoId] = useState<string | null>(null);
  const [comments, setComments] = useState<CommentItem[]>([]);
  const [reportVideoId, setReportVideoId] = useState<string | null>(null);
  const [giftVideoPost, setGiftVideoPost] = useState<VideoPost | null>(null);
  const [rechargeOpen, setRechargeOpen] = useState(false);
  const [profileModalPost, setProfileModalPost] = useState<VideoPost | null>(null);
  const [soundModalPost, setSoundModalPost] = useState<VideoPost | null>(null);
  const [shareSheetPost, setShareSheetPost] = useState<VideoPost | null>(null);
  const [shareSentFriendIds, setShareSentFriendIds] = useState<Set<string>>(new Set());
  const [followerDeltas, setFollowerDeltas] = useState<Record<string, number>>({});
  const [adsGlobalEnabled, setAdsGlobalEnabled] = useState(true);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewedRef = useRef<Set<string>>(new Set());

  useBackHandler(Boolean(reportVideoId), () => setReportVideoId(null), 55);
  useBackHandler(rechargeOpen, () => setRechargeOpen(false), 55);
  useBackHandler(Boolean(commentVideoId), () => setCommentVideoId(null), 50);
  useBackHandler(Boolean(shareSheetPost), () => setShareSheetPost(null), 50);
  useBackHandler(Boolean(giftVideoPost), () => setGiftVideoPost(null), 50);
  useBackHandler(Boolean(profileModalPost), () => setProfileModalPost(null), 45);
  useBackHandler(Boolean(soundModalPost), () => setSoundModalPost(null), 45);
  useBackHandler(topSearch.trim().length > 0, () => setTopSearch(''), 20);

  useEffect(() => {
    return observePlatformConfig((cfg) => setAdsGlobalEnabled(cfg.adsGlobalEnabled));
  }, []);

  const loadFeed = async (tab: 'forYou' | 'following') => {
    setLoading(true);
    try {
      const [items, savedSet, followingSet] = await Promise.all([
        tab === 'forYou'
          ? fetchForYouFeed(25)
          : currentUser
          ? fetchFollowingFeed(currentUser.uid, 25)
          : Promise.resolve([]),
        currentUser ? getUserSavedVideoIds(currentUser.uid) : Promise.resolve(new Set<string>()),
        currentUser ? getUserFollowingIds(currentUser.uid) : Promise.resolve(new Set<string>()),
      ]);

      setVideos((prev) => {
        const nextList =
          tab === 'forYou'
            ? mergeFeedVideosPreservingExisting({
                injectedPosts,
                fetchedPosts: items,
                existingPosts: prev,
              })
            : items;
        if (initialVideoId) {
          const idx = nextList.findIndex((v) => v.id === initialVideoId);
          if (idx >= 0) setActiveIndex(idx);
        }
        return nextList;
      });
      setSavedIds(savedSet);
      setFollowingIds(followingSet);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (injectedPosts.length > 0 && feedTab === 'forYou') {
      setVideos((prev) =>
        mergeFeedVideosPreservingExisting({
          injectedPosts,
          fetchedPosts: [],
          existingPosts: prev,
        })
      );
    }
  }, [injectedPosts, feedTab]);

  useEffect(() => {
    const activeUid = currentUser?.uid || '';
    setRepostedIds(activeUid ? getRepostedVideoIds(activeUid) : new Set());
    setNotInterestedIds(getNotInterestedIds(activeUid || 'guest'));
    if (activeUid) {
      syncRepostsFromFirestore(activeUid).catch(() => {});
    }
    const unsubReposts = activeUid
      ? subscribeUserReposts(activeUid, setRepostedIds)
      : () => {};
    fetchSuggestedUsers(activeUid || 'guest', 12).then(setSuggestedFriends);
    loadFeed(feedTab);
    return () => unsubReposts();
  }, [feedTab, currentUser?.uid]);

  useEffect(() => {
    const syncPrefs = () => setFilteredKeywords(getFilteredKeywords());
    const handleRefresh = () => {
      setVideos((prev) => [...prev].sort(() => Math.random() - 0.5));
      setActiveIndex(0);
      if (containerRef.current) containerRef.current.scrollTop = 0;
    };
    window.addEventListener(PREFS_UPDATED_EVENT, syncPrefs);
    window.addEventListener(FEED_REFRESH_EVENT, handleRefresh);
    return () => {
      window.removeEventListener(PREFS_UPDATED_EVENT, syncPrefs);
      window.removeEventListener(FEED_REFRESH_EVENT, handleRefresh);
    };
  }, []);

  const filteredVideos = useMemo(() => {
    const base = videos.filter((v) => {
      if (notInterestedIds.has(v.id)) return false;
      if (filteredKeywords.length === 0) return true;
      const hay = `${v.caption} ${v.soundTitle} ${v.hashtags.join(' ')}`.toLowerCase();
      return !filteredKeywords.some((kw) => hay.includes(kw));
    });
    const ordered = [...base].sort((a, b) => {
      if (initialVideoId) {
        if (a.id === initialVideoId && b.id !== initialVideoId) return -1;
        if (b.id === initialVideoId && a.id !== initialVideoId) return 1;
      }
      return Number(Boolean(b.isFeatured)) - Number(Boolean(a.isFeatured));
    });
    const q = topSearch.trim().toLowerCase();
    if (!q) return ordered;
    const clean = q.replace(/^[#@]/, '');
    return ordered.filter(
      (v) =>
        v.caption.toLowerCase().includes(q) ||
        v.creatorUsername.toLowerCase().includes(clean) ||
        v.soundTitle.toLowerCase().includes(q) ||
        v.hashtags.some((tag) => tag.toLowerCase().includes(clean))
    );
  }, [videos, initialVideoId, topSearch, filteredKeywords, notInterestedIds]);

  const streamItems = useMemo(
    () => buildFeedStreamWithAds(filteredVideos, adsGlobalEnabled && !topSearch.trim(), 3),
    [filteredVideos, adsGlobalEnabled, topSearch]
  );

  useEffect(() => {
    if (loading || !initialVideoId) return;
    const idx = streamItems.findIndex(
      (item) => item.kind === 'video' && item.post.id === initialVideoId
    );
    if (idx >= 0) {
      setActiveIndex(idx);
      setPaused(false);
      if (containerRef.current && containerRef.current.clientHeight > 0) {
        containerRef.current.scrollTop = idx * containerRef.current.clientHeight;
      }
    }
  }, [loading, initialVideoId, streamItems.length]);

  useEffect(() => {
    setActiveIndex(0);
    if (containerRef.current) {
      containerRef.current.scrollTop = 0;
    }
  }, [topSearch]);

  const activeStreamItem = streamItems[activeIndex] || null;
  const activeVideo = activeStreamItem?.kind === 'video' ? activeStreamItem.post : null;

  useEffect(() => {
    if (!activeVideo) return;
    setPaused(false);
    if (!viewedRef.current.has(activeVideo.id)) {
      viewedRef.current.add(activeVideo.id);
      incrementViewCount(activeVideo.id);
    }
    if (currentUser && reactions[activeVideo.id] === undefined) {
      getUserReaction(activeVideo.id, currentUser.uid).then((r) => {
        setReactions((prev) => ({ ...prev, [activeVideo.id]: r }));
      });
    }
  }, [activeVideo?.id, currentUser?.uid]);

  useEffect(() => {
    if (!commentVideoId) {
      setComments([]);
      return;
    }
    const unsub = observeVideoComments(commentVideoId, setComments);
    return () => unsub();
  }, [commentVideoId]);

  const scrollToIndex = (nextIdx: number) => {
    if (nextIdx < 0 || nextIdx >= streamItems.length) return;
    setActiveIndex(nextIdx);
    const container = containerRef.current;
    if (container) {
      container.scrollTo({
        top: nextIdx * container.clientHeight,
        behavior: 'smooth',
      });
    }
  };

  const handleScroll = () => {
    const container = containerRef.current;
    if (!container || container.clientHeight === 0) return;
    const idx = Math.round(container.scrollTop / container.clientHeight);
    if (idx !== activeIndex && idx >= 0 && idx < streamItems.length) {
      setActiveIndex(idx);
    }
  };

  const handleReaction = async (post: VideoPost, type: 'LIKE' | 'DISLIKE') => {
    if (!currentUser) {
      onRequireAuth('Sign in to like and react to videos');
      return;
    }
    const result = await toggleReaction(post.id, currentUser.uid, type, post);
    setReactions((prev) => ({ ...prev, [post.id]: result.reaction }));
    setVideos((prev) =>
      prev.map((v) =>
        v.id === post.id
          ? {
              ...v,
              likesCount: Math.max(0, v.likesCount + result.likesDelta),
              dislikesCount: Math.max(0, v.dislikesCount + result.dislikesDelta),
            }
          : v
      )
    );
  };

  const handleDoubleTapLike = async (post: VideoPost) => {
    if (!currentUser) {
      onRequireAuth('Sign in to like videos');
      return;
    }
    if (reactions[post.id] === 'LIKE') {
      return;
    }
    await handleReaction(post, 'LIKE');
  };

  const handleSave = async (post: VideoPost) => {
    if (!currentUser) {
      onRequireAuth('Sign in to save your favorite videos');
      return;
    }
    const saved = await toggleSaveVideo(post.id, currentUser.uid, post);
    setSavedIds((prev) => {
      const next = new Set(prev);
      if (saved) next.add(post.id);
      else next.delete(post.id);
      return next;
    });
    setVideos((prev) =>
      prev.map((v) =>
        v.id === post.id
          ? { ...v, savesCount: Math.max(0, v.savesCount + (saved ? 1 : -1)) }
          : v
      )
    );
    onNotify(saved ? 'Saved to Favorites!' : 'Removed from Favorites');
  };

  const handleRepost = async (post: VideoPost) => {
    if (!currentUser) {
      onRequireAuth('Sign in to repost videos');
      return;
    }
    const nowReposted = await toggleRepostVideo(currentUser.uid, post);
    setRepostedIds((prev) => {
      const next = new Set(prev);
      if (nowReposted) next.add(post.id);
      else next.delete(post.id);
      return next;
    });
    if (nowReposted) {
      onNotify('Reposted to your feed & followers!');
    } else {
      onNotify('Repost removed');
    }
  };

  const handleNotInterested = (videoId: string) => {
    const updated = markVideoNotInterested(currentUser?.uid || 'guest', videoId);
    setNotInterestedIds(new Set(updated));
    onNotify('Video hidden from your feed');
  };

  const handleFollow = async (targetUid: string, creatorUsername?: string) => {
    if (!currentUser) {
      onRequireAuth('Sign in to follow creators');
      return;
    }
    if (targetUid === currentUser.uid) return;
    const wasFollowing = followingIds.has(targetUid);
    const optimisticNext = !wasFollowing;
    setFollowingIds((prev) => {
      const next = new Set(prev);
      if (optimisticNext) next.add(targetUid);
      else next.delete(targetUid);
      return next;
    });
    setFollowerDeltas((prev) => ({
      ...prev,
      [targetUid]: (prev[targetUid] || 0) + (optimisticNext ? 1 : -1),
    }));

    const nowFollowing = await toggleFollowCreator(currentUser, targetUid);
    if (nowFollowing !== optimisticNext) {
      setFollowingIds((prev) => {
        const next = new Set(prev);
        if (nowFollowing) next.add(targetUid);
        else next.delete(targetUid);
        return next;
      });
      setFollowerDeltas((prev) => ({
        ...prev,
        [targetUid]: (prev[targetUid] || 0) + (nowFollowing ? 1 : -1) - (optimisticNext ? 1 : -1),
      }));
    }
    if (creatorUsername) {
      onNotify(nowFollowing ? `Following @${creatorUsername}` : `Unfollowed @${creatorUsername}`);
    }
  };

  const handleShare = (post: VideoPost) => {
    setShareSentFriendIds(new Set());
    setShareSheetPost(post);
  };

  const handleSendShareFriend = async (post: VideoPost, friend: UserProfile) => {
    if (!currentUser) {
      onRequireAuth('Sign in to send videos to friends');
      return;
    }
    const shareUrl = `${window.location.origin}/?reel=${encodeURIComponent(post.id)}`;
    setShareSentFriendIds((prev) => new Set(prev).add(friend.uid));
    const messageText = `Shared a video by @${post.creatorUsername}: ${
      post.caption ? post.caption.slice(0, 80) : 'Check out this clip'
    } (${shareUrl})`;
    appendInboxShareLog(currentUser.uid, {
      peerUid: friend.uid,
      peerUsername: friend.username,
      peerAvatarUrl: friend.avatarUrl || STARTER_VISUALS.avatar,
      videoId: post.id,
      message: messageText,
    });
    try {
      await sendDirectMessage(currentUser.uid, friend.uid, messageText, {
        messageType: 'VIDEO',
        sharedVideoId: post.id,
        sharedVideoTitle: post.caption || `Clip by @${post.creatorUsername}`,
        sharedVideoThumb: post.thumbnailUrl || STARTER_VISUALS.colombo,
        sharedVideoCreator: post.creatorUsername,
      });
    } catch {
      // Share log saved locally
    }
    onNotify(`Sent video to @${friend.username}!`);
  };

  const handleJumpToVideo = (videoId: string) => {
    const idx = streamItems.findIndex(
      (item) => item.kind === 'video' && item.post.id === videoId
    );
    if (idx >= 0) {
      scrollToIndex(idx);
      setPaused(false);
    } else {
      const candidate = videos.find((v) => v.id === videoId);
      if (candidate) {
        setTopSearch('');
      }
    }
  };

  const handleCommentCountIncrement = (targetId: string) => {
    setVideos((prev) =>
      prev.map((v) => (v.id === targetId ? { ...v, commentsCount: v.commentsCount + 1 } : v))
    );
  };

  const handleReportSubmit = async (reason: string) => {
    if (!reportVideoId || !currentUser) return;
    await submitContentReport(currentUser.uid, 'VIDEO', reportVideoId, reason);
    setReportVideoId(null);
    onNotify(t.reportSubmitted);
  };

  const commentTargetVideo = videos.find((v) => v.id === commentVideoId) || null;
  const commentsAllowed = commentTargetVideo?.allowComments !== false;

  return (
    <div className="relative h-screen w-full bg-black flex flex-col items-center justify-center overflow-hidden">
      {/* Minimalist Transparent Top Header */}
      <header className="absolute top-0 left-0 right-0 z-30 bg-transparent pt-[max(0.75rem,env(safe-area-inset-top))] px-4 pb-2 flex items-center justify-between pointer-events-none">
        <div className="pointer-events-auto min-w-[64px] flex items-center justify-start gap-2">
          {!currentUser ? (
            <button
              type="button"
              onClick={() => onRequireAuth('Log in or create an account')}
              className="md:hidden px-3 py-1.5 rounded-full bg-[#FE2C55] hover:bg-[#E51937] text-white text-xs font-bold shadow-lg cursor-pointer whitespace-nowrap"
            >
              Log in
            </button>
          ) : null}
          <PWAInstallButton language={language} compact hideWhenUnavailable />
        </div>

        <div className="pointer-events-auto flex items-center gap-5">
          <button
            type="button"
            onClick={() => {
              if (!currentUser) {
                onRequireAuth('Sign in to view your Following feed');
                return;
              }
              setFeedTab('following');
            }}
            className={`relative py-1.5 text-sm font-semibold tracking-tight transition-colors whitespace-nowrap cursor-pointer drop-shadow-[0_1px_4px_rgba(0,0,0,0.85)] ${
              feedTab === 'following' ? 'text-white' : 'text-white/70 hover:text-white'
            }`}
          >
            <span>{t.tabFollowing}</span>
            {feedTab === 'following' && (
              <span className="absolute bottom-0 left-1/2 -translate-x-1/2 w-6 h-0.5 rounded-full bg-white shadow-sm" />
            )}
          </button>

          <span aria-hidden="true" className="text-white/30 text-xs select-none">|</span>

          <button
            type="button"
            onClick={() => setFeedTab('forYou')}
            className={`relative py-1.5 text-sm font-semibold tracking-tight transition-colors whitespace-nowrap cursor-pointer drop-shadow-[0_1px_4px_rgba(0,0,0,0.85)] ${
              feedTab === 'forYou' ? 'text-white' : 'text-white/70 hover:text-white'
            }`}
          >
            <span>{t.tabForYou}</span>
            {feedTab === 'forYou' && (
              <span className="absolute bottom-0 left-1/2 -translate-x-1/2 w-6 h-0.5 rounded-full bg-white shadow-sm" />
            )}
          </button>
        </div>

        <div className="pointer-events-auto w-16 flex items-center justify-end gap-1">
          {topSearch.trim() && (
            <button
              type="button"
              onClick={() => setTopSearch('')}
              aria-label="Clear filter"
              className="w-8 h-8 rounded-full bg-black/35 backdrop-blur-sm flex items-center justify-center text-white hover:bg-black/60 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={onOpenSearch}
            aria-label="Search"
            className="w-10 h-10 rounded-full flex items-center justify-center text-white drop-shadow-[0_1px_4px_rgba(0,0,0,0.85)] hover:bg-white/10 transition-colors cursor-pointer"
          >
            <Search className="w-5 h-5" />
          </button>
        </div>
      </header>

      {loading ? (
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 rounded-full border-2 border-[#FE2C55] border-t-transparent animate-spin" />
        </div>
      ) : filteredVideos.length === 0 ? (
        <div className="max-w-md mx-auto p-6 text-center space-y-5">
          <div className="w-16 h-16 mx-auto rounded-2xl bg-[#121212] border border-white/10 flex items-center justify-center">
            <Play className="w-7 h-7 text-[#FE2C55]" />
          </div>
          <div className="space-y-2">
            <h2 className="font-display text-xl font-bold text-white">
              {topSearch.trim() ? 'No matching posts in feed' : t.emptyFeedTitle}
            </h2>
            <p className="text-sm text-[#A1A1AA] leading-relaxed">
              {topSearch.trim()
                ? `Search across all creators and hashtags for "${topSearch.trim()}".`
                : t.emptyFeedBody}
            </p>
          </div>
          <div className="flex flex-col sm:flex-row gap-3 justify-center">
            {topSearch.trim() && (
              <button
                type="button"
                onClick={() => onSearchSubmit(topSearch.trim())}
                className="min-h-[44px] px-5 py-2.5 bg-[#FE2C55] hover:bg-[#E51937] text-white text-sm font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap"
              >
                Search Creators &amp; Tags
              </button>
            )}
            <button
              type="button"
              onClick={onNavigateCreate}
              className="min-h-[44px] px-5 py-2.5 bg-[#FE2C55] hover:bg-[#E51937] text-white text-sm font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap"
            >
              {t.navCreate}
            </button>
          </div>
        </div>
      ) : (
        <div className="relative h-screen w-full flex items-center justify-center">
          <div
            ref={containerRef}
            onScroll={handleScroll}
            className="h-screen w-full md:max-w-[460px] overflow-y-scroll snap-y snap-mandatory no-scrollbar border-0 md:border-x md:border-white/10 bg-black relative"
          >
            {streamItems.map((item, idx) => {
              if (item.kind === 'ad') {
                return (
                  <SponsoredAdCard
                    key={item.adId}
                    isActive={idx === activeIndex}
                    onNotify={onNotify}
                  />
                );
              }
              const post = item.post;
              return (
                <ReelCard
                  key={post.id}
                  post={post}
                  currentUser={currentUser}
                  suggestedFriends={suggestedFriends}
                  isActive={idx === activeIndex}
                  muted={muted}
                  paused={paused}
                  onToggleMute={() => setMuted((m) => !m)}
                  onTogglePause={() => setPaused((p) => !p)}
                  userReaction={reactions[post.id] || null}
                  isSaved={savedIds.has(post.id)}
                  isReposted={repostedIds.has(post.id)}
                  isFollowing={followingIds.has(post.creatorId)}
                  isSelf={Boolean(currentUser && post.creatorId === currentUser.uid)}
                  onLike={() => handleReaction(post, 'LIKE')}
                  onDoubleTapLike={() => handleDoubleTapLike(post)}
                  onDislike={() => handleReaction(post, 'DISLIKE')}
                  onComment={() => {
                    if (!currentUser) {
                      onRequireAuth('Sign in to comment on videos');
                      return;
                    }
                    setCommentVideoId(post.id);
                  }}
                  onSave={() => handleSave(post)}
                  onRepost={() => handleRepost(post)}
                  onNotInterested={() => handleNotInterested(post.id)}
                  onFollow={() => handleFollow(post.creatorId, post.creatorUsername)}
                  onOpenProfile={() => setProfileModalPost(post)}
                  onOpenSoundDetails={() => setSoundModalPost(post)}
                  onShare={() => handleShare(post)}
                  onReport={() => {
                    if (!currentUser) {
                      onRequireAuth('Sign in to report videos');
                      return;
                    }
                    setReportVideoId(post.id);
                  }}
                  onGift={() => {
                    if (!currentUser) {
                      onRequireAuth('Sign in to send gifts to creators');
                      return;
                    }
                    setGiftVideoPost(post);
                  }}
                  onSearchTag={onSearchSubmit}
                  onTryTemplate={() => {
                    if (!currentUser) {
                      onRequireAuth('Sign in to create videos with templates');
                      return;
                    }
                    onTryTemplate(post);
                  }}
                  onRequireAuth={onRequireAuth}
                  onNotify={onNotify}
                  onSkipNext={() => scrollToIndex(activeIndex + 1)}
                  t={t}
                />
              );
            })}
          </div>

          {giftVideoPost && currentUser && (
            <GiftDrawer
              post={giftVideoPost}
              currentUser={currentUser}
              onClose={() => setGiftVideoPost(null)}
              onOpenRecharge={() => {
                setGiftVideoPost(null);
                setRechargeOpen(true);
              }}
              onNotify={onNotify}
            />
          )}

          {rechargeOpen && currentUser && (
            <RechargeModal
              currentUser={currentUser}
              onClose={() => setRechargeOpen(false)}
              onNotify={onNotify}
            />
          )}

          {/* Desktop Controls */}
          <div className="hidden md:flex flex-col gap-3 ml-5">
            <button
              type="button"
              onClick={() => scrollToIndex(activeIndex - 1)}
              disabled={activeIndex === 0}
              aria-label="Previous video"
              className="w-11 h-11 rounded-full bg-[#121212] border border-white/10 flex items-center justify-center text-white hover:bg-[#1C1C21] disabled:opacity-30 transition-colors cursor-pointer"
            >
              <ChevronUp className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => scrollToIndex(activeIndex + 1)}
              disabled={activeIndex >= streamItems.length - 1}
              aria-label="Next video"
              className="w-11 h-11 rounded-full bg-[#121212] border border-white/10 flex items-center justify-center text-white hover:bg-[#1C1C21] disabled:opacity-30 transition-colors cursor-pointer"
            >
              <ChevronDown className="w-5 h-5" />
            </button>
          </div>
        </div>
      )}

      {/* Advanced Slide-Up Comment Bottom Sheet (Text, Voice & Video) */}
      {commentVideoId && currentUser && (
        <CommentBottomSheet
          videoId={commentVideoId}
          currentUser={currentUser}
          comments={comments}
          commentsCount={commentTargetVideo?.commentsCount || 0}
          commentsAllowed={commentsAllowed}
          commentsTitle={t.commentsTitle}
          noCommentsLabel={t.noComments}
          addCommentPlaceholder={t.addComment}
          onCommentPosted={() => handleCommentCountIncrement(commentVideoId)}
          onNotify={onNotify}
          onClose={() => setCommentVideoId(null)}
        />
      )}

      {/* TikTok-Style Share & Repost Bottom Sheet */}
      {shareSheetPost && (() => {
        const shareUrl = `${window.location.origin}/?reel=${encodeURIComponent(shareSheetPost.id)}`;
        const shareReposted = repostedIds.has(shareSheetPost.id);
        return (
          <div
            onClick={(e) => {
              if (e.target === e.currentTarget) setShareSheetPost(null);
            }}
            className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end justify-center"
          >
            <div className="w-full max-w-md bg-[#18181D] border-t border-white/15 rounded-t-3xl p-5 space-y-4 animate-sheet-up shadow-2xl max-h-[82vh] overflow-y-auto">
              <div className="w-12 h-1.5 bg-white/20 rounded-full mx-auto" />
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-bold text-white">Share to</h3>
                <button
                  type="button"
                  onClick={() => setShareSheetPost(null)}
                  aria-label="Close share menu"
                  className="w-8 h-8 rounded-full hover:bg-white/10 flex items-center justify-center text-[#A1A1AA] hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Primary Repost to Feed Action */}
              <button
                type="button"
                onClick={() => {
                  handleRepost(shareSheetPost);
                  setShareSheetPost(null);
                }}
                className="w-full bg-[#24242B] hover:bg-[#2E2E37] border border-white/10 rounded-2xl p-3.5 flex items-center justify-between cursor-pointer transition-colors"
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-[#FACE15] text-black flex items-center justify-center shrink-0">
                    <Repeat className="w-5 h-5" />
                  </div>
                  <div className="text-left">
                    <p className={`text-sm font-bold ${shareReposted ? 'text-[#FACE15]' : 'text-white'}`}>
                      {shareReposted ? 'Reposted to your feed' : 'Repost'}
                    </p>
                    <p className="text-[11px] text-[#A1A1AA]">
                      {shareReposted ? 'Tap to remove repost' : 'Share this video with your followers'}
                    </p>
                  </div>
                </div>
                <ChevronDown className="w-4 h-4 text-[#A1A1AA] -rotate-90" />
              </button>

              {shareSheetPost.videoUrl && !shareSheetPost.videoUrl.startsWith('reel://') && (
                <a
                  href={
                    shareSheetPost.videoUrl.startsWith('https://')
                      ? `/api/tiktok/stream?url=${encodeURIComponent(shareSheetPost.videoUrl)}&download=1&filename=${encodeURIComponent(`sltiktok_${shareSheetPost.creatorUsername}_${shareSheetPost.id}.mp4`)}`
                      : shareSheetPost.videoUrl.startsWith('/api/tiktok/stream')
                      ? `${shareSheetPost.videoUrl}${shareSheetPost.videoUrl.includes('?') ? '&' : '?'}download=1&filename=${encodeURIComponent(`sltiktok_${shareSheetPost.creatorUsername}_${shareSheetPost.id}.mp4`)}`
                      : shareSheetPost.videoUrl
                  }
                  download={`sltiktok_${shareSheetPost.creatorUsername}_${shareSheetPost.id}.mp4`}
                  onClick={() => {
                    onNotify('Downloading video...');
                    setShareSheetPost(null);
                  }}
                  className="w-full bg-[#24242B] hover:bg-[#2E2E37] border border-white/10 rounded-2xl p-3.5 flex items-center justify-between transition-colors"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-[#20D5EC] text-black flex items-center justify-center shrink-0">
                      <Download className="w-5 h-5" />
                    </div>
                    <div className="text-left">
                      <p className="text-sm font-bold text-white">Download Video (MP4)</p>
                      <p className="text-[11px] text-[#A1A1AA]">Save directly to your device</p>
                    </div>
                  </div>
                  <ChevronDown className="w-4 h-4 text-[#A1A1AA] -rotate-90" />
                </a>
              )}

              {/* Share Options Row: Copy Link + External Apps */}
              <div className="grid grid-cols-5 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(shareUrl).catch(() => {});
                    onNotify(t.linkCopied);
                    setShareSheetPost(null);
                  }}
                  className="flex flex-col items-center gap-1.5 cursor-pointer group"
                >
                  <span className="w-12 h-12 rounded-full bg-blue-600 group-hover:opacity-90 flex items-center justify-center text-white">
                    <Link className="w-5 h-5" />
                  </span>
                  <span className="text-[11px] text-white/90 font-medium text-center">Copy link</span>
                </button>

                <button
                  type="button"
                  onClick={async () => {
                    if (navigator.share) {
                      try {
                        await navigator.share({
                          title: `SL TIKTOK · @${shareSheetPost.creatorUsername}`,
                          text: shareSheetPost.caption || 'Check out this clip on SL TIKTOK',
                          url: shareUrl,
                        });
                        setShareSheetPost(null);
                        return;
                      } catch {
                        // Ignore cancel/fallback
                      }
                    }
                    navigator.clipboard?.writeText(shareUrl).catch(() => {});
                    onNotify(t.linkCopied);
                    setShareSheetPost(null);
                  }}
                  className="flex flex-col items-center gap-1.5 cursor-pointer group"
                >
                  <span className="w-12 h-12 rounded-full bg-[#FE2C55] group-hover:opacity-90 flex items-center justify-center text-white">
                    <Share2 className="w-5 h-5" />
                  </span>
                  <span className="text-[11px] text-white/90 font-medium text-center">Share app</span>
                </button>

                <a
                  href={`https://wa.me/?text=${encodeURIComponent(`${shareSheetPost.caption || 'Check this video on SL TIKTOK'} ${shareUrl}`)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => onNotify('Opening WhatsApp share...')}
                  className="flex flex-col items-center gap-1.5 group"
                >
                  <span className="w-12 h-12 rounded-full bg-[#25D366] group-hover:opacity-90 flex items-center justify-center text-white font-bold text-sm">
                    WA
                  </span>
                  <span className="text-[11px] text-white/90 font-medium text-center">WhatsApp</span>
                </a>

                <a
                  href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => onNotify('Opening Facebook share...')}
                  className="flex flex-col items-center gap-1.5 group"
                >
                  <span className="w-12 h-12 rounded-full bg-[#1877F2] group-hover:opacity-90 flex items-center justify-center text-white font-bold text-lg">
                    f
                  </span>
                  <span className="text-[11px] text-white/90 font-medium text-center">Facebook</span>
                </a>

                <a
                  href={`https://www.facebook.com/dialog/send?link=${encodeURIComponent(shareUrl)}&app_id=291494419107518&redirect_uri=${encodeURIComponent(shareUrl)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => onNotify('Opening Messenger share...')}
                  className="flex flex-col items-center gap-1.5 group"
                >
                  <span className="w-12 h-12 rounded-full bg-gradient-to-tr from-[#00C6FF] to-[#0072FF] group-hover:opacity-90 flex items-center justify-center text-white">
                    <MessageCircle className="w-5 h-5" />
                  </span>
                  <span className="text-[11px] text-white/90 font-medium text-center">Messenger</span>
                </a>
              </div>

              {/* Send to Friends List */}
              {suggestedFriends.length > 0 && (
                <div className="space-y-2.5 pt-2 border-t border-white/10">
                  <p className="text-xs font-semibold text-[#A1A1AA]">Send to friends</p>
                  <div className="max-h-40 overflow-y-auto space-y-2 no-scrollbar">
                    {suggestedFriends.map((fr) => {
                      const sent = shareSentFriendIds.has(fr.uid);
                      return (
                        <div key={fr.uid} className="flex items-center justify-between gap-3 py-1">
                          <div className="flex items-center gap-2.5 min-w-0 flex-1">
                            <img
                              src={fr.avatarUrl || STARTER_VISUALS.avatar}
                              alt={fr.username}
                              referrerPolicy="no-referrer"
                              className="w-9 h-9 rounded-full object-cover bg-zinc-800 shrink-0"
                            />
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-white truncate">{fr.displayName}</p>
                              <p className="text-[11px] text-[#A1A1AA] truncate">@{fr.username}</p>
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={sent}
                            onClick={() => handleSendShareFriend(shareSheetPost, fr)}
                            className={`min-h-[32px] px-3.5 py-1 text-xs font-bold rounded-full transition-colors cursor-pointer ${
                              sent ? 'bg-zinc-800 text-[#A1A1AA]' : 'bg-[#FE2C55] hover:bg-[#E51937] text-white'
                            }`}
                          >
                            {sent ? 'Sent' : 'Send'}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={() => setShareSheetPost(null)}
                className="w-full min-h-[42px] bg-[#24242B] hover:bg-[#2E2E37] text-white text-xs font-semibold rounded-xl cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        );
      })()}

      {/* Creator Profile Modal */}
      {profileModalPost && (
        <CreatorProfileModal
          creatorPost={profileModalPost}
          currentUser={currentUser}
          allFeedVideos={videos}
          isFollowing={followingIds.has(profileModalPost.creatorId)}
          followerDelta={followerDeltas[profileModalPost.creatorId] || 0}
          onToggleFollow={() =>
            handleFollow(profileModalPost.creatorId, profileModalPost.creatorUsername)
          }
          onSelectVideo={handleJumpToVideo}
          onRequireAuth={onRequireAuth}
          onOpenRecharge={() => {
            setProfileModalPost(null);
            setRechargeOpen(true);
          }}
          onNotify={onNotify}
          onClose={() => setProfileModalPost(null)}
        />
      )}

      {/* Sound Details Modal */}
      {soundModalPost && (
        <SoundDetailsModal
          sourcePost={soundModalPost}
          allVideos={videos}
          onUseSound={onUseSound}
          onSelectVideo={handleJumpToVideo}
          onNotify={onNotify}
          onClose={() => setSoundModalPost(null)}
        />
      )}

      {/* Report Modal */}
      {reportVideoId && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-[#121212] border border-white/10 rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-white">{t.report}</h3>
              <button
                type="button"
                onClick={() => setReportVideoId(null)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center text-[#A1A1AA] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2">
              {['Spam or misleading', 'Harassment or hate speech', 'Inappropriate content', 'Copyright violation'].map(
                (reason) => (
                  <button
                    key={reason}
                    type="button"
                    onClick={() => handleReportSubmit(reason)}
                    className="w-full min-h-[44px] text-left px-4 py-2.5 text-sm text-white bg-[#1C1C21] hover:bg-[#FE2C55] rounded-xl transition-colors cursor-pointer"
                  >
                    {reason}
                  </button>
                )
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

interface ReelCardProps {
  post: VideoPost;
  currentUser: UserProfile | null;
  suggestedFriends: UserProfile[];
  isActive: boolean;
  muted: boolean;
  paused: boolean;
  onToggleMute: () => void;
  onTogglePause: () => void;
  userReaction: 'LIKE' | 'DISLIKE' | null;
  isSaved: boolean;
  isReposted: boolean;
  isFollowing: boolean;
  isSelf: boolean;
  onLike: () => void;
  onDoubleTapLike: () => void;
  onDislike: () => void;
  onComment: () => void;
  onSave: () => void;
  onRepost: () => void;
  onNotInterested: () => void;
  onFollow: () => void;
  onOpenProfile: () => void;
  onOpenSoundDetails: () => void;
  onShare: () => void;
  onReport: () => void;
  onGift: () => void;
  onSearchTag: (tag: string) => void;
  onTryTemplate: () => void;
  onRequireAuth: (reason?: string) => void;
  onNotify: (msg: string) => void;
  onSkipNext: () => void;
  t: Record<string, string>;
}

function ReelCard({
  post,
  currentUser,
  suggestedFriends,
  isActive,
  muted,
  paused,
  onToggleMute,
  onTogglePause,
  userReaction,
  isSaved,
  isReposted,
  isFollowing,
  isSelf,
  onLike,
  onDoubleTapLike,
  onDislike,
  onComment,
  onSave,
  onRepost,
  onNotInterested,
  onFollow,
  onOpenProfile,
  onOpenSoundDetails,
  onShare,
  onReport,
  onGift,
  onSearchTag,
  onTryTemplate,
  onRequireAuth,
  onNotify,
  onSkipNext,
  t,
}: ReelCardProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const hasSlides = Boolean(post.slideUrls && post.slideUrls.length > 0);
  const isKineticReel = !hasSlides && (post.videoUrl.startsWith('reel://') || !post.videoUrl);
  const resolvedVideoUrl = useResolvedMediaUrl(isKineticReel ? '' : post.videoUrl);
  const resolvedThumbUrl = useResolvedMediaUrl(post.thumbnailUrl || STARTER_VISUALS.colombo);
  const resolvedSoundUrl = useResolvedMediaUrl(post.soundUrl);
  const resolvedCreatorAvatarUrl = useResolvedMediaUrl(post.creatorAvatarUrl || STARTER_VISUALS.avatar);
  const [imgFailed, setImgFailed] = useState(false);

  const [longPressMenuOpen, setLongPressMenuOpen] = useState(false);
  const [speedPickerOpen, setSpeedPickerOpen] = useState(false);
  const [clearDisplay, setClearDisplay] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1);
  const [bgAudioOn, setBgAudioOn] = useState(false);
  const [autoScrollOn, setAutoScrollOn] = useState(false);
  const [captionsOn, setCaptionsOn] = useState(() => localStorage.getItem('sl_pref_autocaptions') !== '0');
  const [sentFriendIds, setSentFriendIds] = useState<Set<string>>(new Set());
  const [heartPopKey, setHeartPopKey] = useState(0);
  const [floatingHearts, setFloatingHearts] = useState<{ id: number; x: number; y: number }[]>([]);

  const longPressTimerRef = useRef<number | null>(null);
  const longPressTriggeredRef = useRef(false);
  const lastTapRef = useRef<{ time: number; timeoutId: number | null }>({ time: 0, timeoutId: null });

  useBackHandler(speedPickerOpen, () => setSpeedPickerOpen(false), 60);
  useBackHandler(longPressMenuOpen, () => setLongPressMenuOpen(false), 55);
  useBackHandler(clearDisplay, () => setClearDisplay(false), 40);

  const cancelLongPress = () => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const handleTouchStart = () => {
    cancelLongPress();
    longPressTriggeredRef.current = false;
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTriggeredRef.current = true;
      setLongPressMenuOpen(true);
    }, 2000);
  };

  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    setLongPressMenuOpen(true);
  };

  const handleMediaTap = (e: React.MouseEvent<HTMLDivElement>) => {
    if (longPressTriggeredRef.current) {
      longPressTriggeredRef.current = false;
      return;
    }
    const now = Date.now();
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    if (now - lastTapRef.current.time < 270) {
      if (lastTapRef.current.timeoutId) {
        window.clearTimeout(lastTapRef.current.timeoutId);
        lastTapRef.current.timeoutId = null;
      }
      lastTapRef.current.time = 0;

      const burstId = now + Math.random();
      setFloatingHearts((prev) => [...prev.slice(-4), { id: burstId, x, y }]);
      window.setTimeout(() => {
        setFloatingHearts((prev) => prev.filter((h) => h.id !== burstId));
      }, 900);

      setHeartPopKey((k) => k + 1);
      onDoubleTapLike();
    } else {
      lastTapRef.current.time = now;
      if (lastTapRef.current.timeoutId) {
        window.clearTimeout(lastTapRef.current.timeoutId);
      }
      lastTapRef.current.timeoutId = window.setTimeout(() => {
        lastTapRef.current.timeoutId = null;
        onTogglePause();
      }, 230);
    }
  };

  const templateObj = post.templateId
    ? APP_TEMPLATES.find((tpl) => tpl.id === post.templateId)
    : undefined;

  const filterCss = getFilterClass(post.filterName);

  useEffect(() => {
    const el = videoRef.current;
    if (!el || isKineticReel || hasSlides) return;
    el.playbackRate = playbackSpeed;
    if (isActive && !paused) {
      el.play().catch(() => {});
    } else if (!bgAudioOn) {
      el.pause();
    }
  }, [isActive, paused, isKineticReel, hasSlides, playbackSpeed, bgAudioOn]);

  const mixedVols = computeMixedVolumes(
    post.originalAudioVolume ?? 100,
    post.soundVolume ?? 100,
    Boolean(post.muteOriginalAudio)
  );

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.muted = muted || Boolean(post.muteOriginalAudio) || mixedVols.videoVolume === 0;
    el.volume = mixedVols.videoVolume;
  }, [muted, post.muteOriginalAudio, mixedVols.videoVolume]);

  useEffect(() => {
    const audioEl = audioRef.current;
    if (!audioEl || !post.soundUrl) return;
    audioEl.playbackRate = playbackSpeed;
    audioEl.muted = muted || mixedVols.musicVolume === 0;
    audioEl.volume = mixedVols.musicVolume;
    if ((isActive || bgAudioOn) && !paused && !muted) {
      audioEl.play().catch(() => {});
    } else {
      audioEl.pause();
    }
  }, [isActive, paused, muted, post.soundUrl, playbackSpeed, bgAudioOn, mixedVols.musicVolume]);

  useEffect(() => {
    if (!autoScrollOn || !isActive || paused || (!isKineticReel && !hasSlides)) return;
    const ms = Math.max(4000, (post.durationMs || 15000) / playbackSpeed);
    const timer = window.setTimeout(() => {
      onSkipNext();
    }, ms);
    return () => window.clearTimeout(timer);
  }, [autoScrollOn, isActive, paused, isKineticReel, hasSlides, post.durationMs, playbackSpeed]);

  const showAudioToggle = !isKineticReel || Boolean(post.soundUrl);
  const shareUrl = `${window.location.origin}/?reel=${encodeURIComponent(post.id)}`;

  const handleRealDownload = async () => {
    setLongPressMenuOpen(false);
    const rawUrl =
      !isKineticReel && !hasSlides && post.videoUrl
        ? post.videoUrl
        : post.slideUrls?.[0] || post.thumbnailUrl;
    const targetUrl = await resolveIdbUrl(rawUrl);
    if (!targetUrl) {
      onNotify('No downloadable media available for this post.');
      return;
    }

    const isVideoFile = !isKineticReel && !hasSlides;
    const ext = isVideoFile ? 'mp4' : 'jpg';
    const filename = `sltiktok_${post.creatorUsername}_${post.id}.${ext}`;

    const fetchableUrl = targetUrl.startsWith('/api/tiktok/stream')
      ? `${targetUrl}${targetUrl.includes('?') ? '&' : '?'}download=1&filename=${encodeURIComponent(filename)}`
      : targetUrl.startsWith('https://')
      ? `/api/tiktok/stream?url=${encodeURIComponent(targetUrl)}&download=1&filename=${encodeURIComponent(filename)}`
      : targetUrl;

    onNotify('Starting download...');
    try {
      const response = await fetch(fetchableUrl);
      if (!response.ok) throw new Error('Fetch failed');
      const blob = await response.blob();
      const sizeMb = blob.size / (1024 * 1024);
      const prevMb = Number(localStorage.getItem('sl_downloads_mb') || '0');
      localStorage.setItem('sl_downloads_mb', (prevMb + sizeMb).toFixed(1));

      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(blobUrl);
      onNotify('Video saved to your device!');
    } catch {
      const a = document.createElement('a');
      a.href = fetchableUrl;
      a.download = filename;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      onNotify('Download triggered!');
    }
  };

  const handleSendToFriend = async (friend: UserProfile) => {
    if (!currentUser) {
      onRequireAuth('Sign in to send videos to friends');
      return;
    }
    setSentFriendIds((prev) => new Set(prev).add(friend.uid));
    const messageText = `Shared a video by @${post.creatorUsername}: ${
      post.caption ? post.caption.slice(0, 80) : 'Check out this clip'
    } (${shareUrl})`;

    appendInboxShareLog(currentUser.uid, {
      peerUid: friend.uid,
      peerUsername: friend.username,
      peerAvatarUrl: friend.avatarUrl || STARTER_VISUALS.avatar,
      videoId: post.id,
      message: messageText,
    });

    try {
      await sendDirectMessage(currentUser.uid, friend.uid, messageText, {
        messageType: 'VIDEO',
        sharedVideoId: post.id,
        sharedVideoTitle: post.caption || `Clip by @${post.creatorUsername}`,
        sharedVideoThumb: post.thumbnailUrl || STARTER_VISUALS.colombo,
        sharedVideoCreator: post.creatorUsername,
      });
    } catch {
      // Share log is already recorded locally in Inbox
    }
    onNotify(`Sent video to @${friend.username}!`);
  };

  return (
    <div
      onTouchStart={handleTouchStart}
      onTouchMove={cancelLongPress}
      onTouchEnd={cancelLongPress}
      onTouchCancel={cancelLongPress}
      onMouseDown={handleTouchStart}
      onMouseUp={cancelLongPress}
      onMouseLeave={cancelLongPress}
      onContextMenu={handleContextMenu}
      className="relative h-screen min-h-screen w-full shrink-0 snap-start snap-always bg-black overflow-hidden select-none"
    >
      {resolvedSoundUrl && <audio ref={audioRef} src={resolvedSoundUrl} loop />}

      {/* Media Layer (Single-tap Play/Pause + Double-tap Floating Heart Like) */}
      <div
        onClick={handleMediaTap}
        className={`absolute inset-0 cursor-pointer flex items-center justify-center ${filterCss}`}
      >
        {hasSlides ? (
          <TemplatePlayer
            slideUrls={post.slideUrls || [resolvedThumbUrl || post.thumbnailUrl]}
            effect={templateObj?.effect || 'beat-sync'}
            isActive={isActive}
            paused={paused}
            overlayQuote={templateObj?.effect === 'quote-reel' ? post.caption : undefined}
          />
        ) : isKineticReel ? (
          !imgFailed ? (
            <img
              src={resolvedThumbUrl || STARTER_VISUALS.colombo}
              alt={post.caption || post.creatorUsername}
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className={`w-full h-full object-cover transition-transform duration-[12000ms] ease-out ${
                isActive && !paused ? 'scale-110' : 'scale-100'
              }`}
            />
          ) : (
            <div className="w-full h-full bg-gradient-to-br from-[#1C1C21] via-[#121212] to-black flex items-center justify-center p-8 text-center">
              <span className="font-display text-2xl font-bold text-white/80">@{post.creatorUsername}</span>
            </div>
          )
        ) : resolvedVideoUrl ? (
          <video
            ref={videoRef}
            src={resolvedVideoUrl}
            poster={resolvedThumbUrl || undefined}
            autoPlay={isActive && !paused}
            loop={!autoScrollOn}
            onCanPlay={() => {
              if (isActive && !paused) {
                videoRef.current?.play().catch(() => {});
              }
            }}
            onEnded={() => {
              if (autoScrollOn) onSkipNext();
            }}
            onTimeUpdate={() => {
              const el = videoRef.current;
              if (!el) return;
              const startSec = post.trimStartSec ?? 0;
              const endSec = post.trimEndSec;
              if (el.currentTime < startSec) {
                el.currentTime = startSec;
              } else if (endSec !== undefined && endSec > startSec && el.currentTime >= endSec) {
                if (autoScrollOn) {
                  onSkipNext();
                } else {
                  el.currentTime = startSec;
                }
              }
            }}
            playsInline
            muted={muted || Boolean(post.muteOriginalAudio)}
            className="w-full h-full object-cover"
          />
        ) : (
          <img
            src={resolvedThumbUrl || STARTER_VISUALS.colombo}
            alt={post.caption || post.creatorUsername}
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
        )}
      </div>

      {/* Placed Stickers Overlay */}
      {!clearDisplay &&
        parseStickers(post.stickers).map((stk) => (
          <div
            key={stk.id}
            style={{ left: `${stk.xPct}%`, top: `${stk.yPct}%` }}
            className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 text-4xl drop-shadow-[0_3px_10px_rgba(0,0,0,0.7)] z-10"
          >
            {stk.emoji}
          </div>
        ))}

      {/* Custom Text Overlay */}
      {post.textOverlay && !clearDisplay && (
        <div
          className={`pointer-events-none absolute inset-x-8 flex justify-center z-10 ${
            post.textOverlayPos === 'top'
              ? 'top-20'
              : post.textOverlayPos === 'bottom'
              ? 'bottom-[17rem] md:bottom-52'
              : 'top-1/2 -translate-y-1/2'
          }`}
        >
          <span className="px-4 py-2 rounded-xl bg-black/70 text-white font-display text-lg font-bold text-center break-words">
            {post.textOverlay}
          </span>
        </div>
      )}

      {/* Measured Contrast Scrim */}
      {!clearDisplay && <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/85 via-black/20 to-black/35" />}

      {/* Center Pause Indicator */}
      {paused && !clearDisplay && (
        <button
          type="button"
          onClick={onTogglePause}
          aria-label="Play"
          className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-16 h-16 rounded-full bg-black/60 backdrop-blur-md flex items-center justify-center text-white cursor-pointer z-20"
        >
          {paused ? <Play className="w-7 h-7 ml-1" /> : <Pause className="w-7 h-7" />}
        </button>
      )}

      {/* Audio Mute Toggle */}
      {showAudioToggle && !clearDisplay && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleMute();
          }}
          aria-label={muted ? 'Unmute' : 'Mute'}
          className="absolute top-16 right-4 z-20 min-h-[40px] min-w-[40px] rounded-full bg-black/45 backdrop-blur-md border border-white/10 flex items-center justify-center text-white hover:bg-black/75 cursor-pointer"
        >
          {muted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
        </button>
      )}

      {/* Double-Tap Floating Hearts Overlay */}
      {floatingHearts.map((fh) => (
        <div
          key={fh.id}
          style={{ left: fh.x, top: fh.y }}
          className="pointer-events-none absolute z-30 animate-float-heart"
        >
          <Heart className="w-20 h-20 fill-[#FE2C55] text-[#FE2C55] drop-shadow-[0_4px_16px_rgba(254,44,85,0.6)]" />
        </div>
      ))}

      {/* Right Action Rail + Rotating Sound Disc */}
      {!clearDisplay && (
        <div className="absolute right-3 bottom-20 md:bottom-6 z-20 flex flex-col items-center gap-3">
          <div className="relative mb-1">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpenProfile();
              }}
              aria-label={`Open @${post.creatorUsername} profile`}
              className="block rounded-full cursor-pointer hover:scale-105 transition-transform"
            >
              <img
                src={resolvedCreatorAvatarUrl || STARTER_VISUALS.avatar}
                alt={post.creatorUsername}
                referrerPolicy="no-referrer"
                className="w-11 h-11 rounded-full object-cover border-2 border-white bg-[#1C1C21]"
              />
            </button>
            {!isSelf && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onFollow();
                }}
                aria-label={isFollowing ? t.following : t.follow}
                className={`absolute -bottom-2 left-1/2 -translate-x-1/2 w-5 h-5 rounded-full flex items-center justify-center text-white cursor-pointer transition-all shadow-md ${
                  isFollowing ? 'bg-[#1C1C21] border border-white/40 text-[#20D5EC]' : 'bg-[#FE2C55] hover:bg-[#E51937]'
                }`}
              >
                {isFollowing ? (
                  <Check className="w-3 h-3 stroke-[3] text-[#20D5EC]" />
                ) : (
                  <Plus className="w-3 h-3 stroke-[3]" />
                )}
              </button>
            )}
          </div>

          <ActionRailButton
            icon={
              <span key={heartPopKey} className={heartPopKey > 0 ? 'animate-heart-pop inline-flex' : 'inline-flex'}>
                <Heart
                  className={`w-6 h-6 transition-colors ${
                    userReaction === 'LIKE' ? 'fill-[#FE2C55] text-[#FE2C55]' : 'text-white'
                  }`}
                />
              </span>
            }
            label={String(post.likesCount)}
            onClick={() => {
              setHeartPopKey((k) => k + 1);
              onLike();
            }}
            ariaLabel={t.like}
          />
          <ActionRailButton
            icon={<ThumbsDown className={`w-6 h-6 ${userReaction === 'DISLIKE' ? 'fill-[#FE2C55] text-[#FE2C55]' : 'text-white'}`} />}
            label={String(post.dislikesCount)}
            onClick={onDislike}
            ariaLabel={t.dislike}
          />
          <ActionRailButton
            icon={<MessageCircle className="w-6 h-6 text-white" />}
            label={String(post.commentsCount)}
            onClick={onComment}
            ariaLabel={t.comment}
          />
          <ActionRailButton
            icon={
              <Bookmark
                className={`w-6 h-6 transition-transform ${
                  isSaved ? 'fill-[#FACE15] text-[#FACE15] scale-110' : 'text-white'
                }`}
              />
            }
            label={String(post.savesCount)}
            onClick={onSave}
            ariaLabel={t.save}
          />
          <ActionRailButton
            icon={<Share2 className="w-6 h-6 text-white" />}
            label={t.share}
            onClick={onShare}
            ariaLabel={t.share}
          />
          <ActionRailButton
            icon={<span className="text-xl">🎁</span>}
            label="Gift"
            onClick={onGift}
            ariaLabel="Send Gift"
          />
          <ActionRailButton
            icon={<Flag className="w-5 h-5 text-white/80" />}
            label={t.report}
            onClick={onReport}
            ariaLabel={t.report}
          />

          {/* Rotating Vinyl Disc (opens Sound Details page) */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpenSoundDetails();
            }}
            aria-label={`Open sound details for ${post.soundTitle}`}
            title={post.soundTitle}
            className={`mt-1 w-10 h-10 rounded-full bg-gradient-to-tr from-zinc-900 via-zinc-700 to-zinc-900 border-2 border-white/25 p-1 flex items-center justify-center cursor-pointer hover:border-[#FE2C55] transition-colors ${
              isActive && !paused ? 'animate-spin-disc' : ''
            }`}
          >
            {post.soundCoverUrl ? (
              <img
                src={post.soundCoverUrl}
                alt={post.soundTitle}
                referrerPolicy="no-referrer"
                className="w-full h-full rounded-full object-cover"
              />
            ) : (
              <Disc3 className="w-5 h-5 text-[#FE2C55]" />
            )}
          </button>
        </div>
      )}

      {/* Bottom Left Metadata, Try Template Badge, Caption & Scrolling Song Name */}
      {!clearDisplay && (
        <div className="absolute left-4 right-20 bottom-20 md:bottom-6 z-20 space-y-2">
          {(post.templateName || post.templateId) && (
            <button
              type="button"
              onClick={onTryTemplate}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-black/75 hover:bg-[#FE2C55] border border-white/20 rounded-lg text-xs font-semibold text-white transition-colors cursor-pointer"
            >
              <Layers className="w-3.5 h-3.5 text-[#FE2C55]" />
              <span>
                {t.tryThisTemplate} · {post.templateName || 'Template'}
              </span>
            </button>
          )}

          {/* TikTok-style Repost to followers pill right above username */}
          <div>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onRepost();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/55 hover:bg-black/75 backdrop-blur-md border border-white/15 text-xs font-semibold transition-colors cursor-pointer"
            >
              <Repeat className={`w-3.5 h-3.5 ${isReposted ? 'text-[#FACE15]' : 'text-white'}`} />
              <span className={isReposted ? 'text-[#FACE15]' : 'text-white'}>
                {isReposted ? 'Reposted' : 'Repost to followers'}
              </span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenProfile}
              className="font-display text-sm font-bold text-white hover:underline cursor-pointer"
            >
              @{post.creatorUsername}
            </button>
            <span aria-hidden="true" className="text-white/50">·</span>
            <span className="text-xs text-white/75 tabular-nums">
              {post.viewsCount} {t.viewsLabel.toLowerCase()}
            </span>
          </div>

          {post.caption && (
            <p className="text-sm text-white/95 leading-snug line-clamp-3">{post.caption}</p>
          )}

          {post.hashtags.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {post.hashtags.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => onSearchTag(`#${tag}`)}
                  className="text-xs font-semibold text-[#FE2C55] hover:underline cursor-pointer"
                >
                  #{tag}
                </button>
              ))}
            </div>
          )}

          {/* Scrolling Song Name (opens Sound Details page) */}
          <button
            type="button"
            onClick={onOpenSoundDetails}
            className="flex items-center gap-2 text-xs text-white/90 hover:text-white pt-0.5 overflow-hidden max-w-[240px] text-left cursor-pointer"
          >
            <Music className="w-3.5 h-3.5 shrink-0 text-[#FE2C55]" />
            <div className="overflow-hidden flex-1">
              <div className={isActive && !paused ? 'animate-marquee' : 'truncate'}>
                <span className="pr-8">{post.soundTitle}</span>
                {isActive && !paused && <span className="pr-8">{post.soundTitle}</span>}
              </div>
            </div>
          </button>
        </div>
      )}

      {/* Exit Clear Display Floating Button */}
      {clearDisplay && (
        <button
          type="button"
          onClick={() => setClearDisplay(false)}
          className="absolute top-20 left-1/2 -translate-x-1/2 z-40 px-4 py-2 bg-black/70 backdrop-blur-md border border-white/20 text-white text-xs font-bold rounded-full shadow-lg cursor-pointer"
        >
          Exit Clear Display
        </button>
      )}

      {/* TikTok-Style 2s Long-Press Bottom Sheet Menu Drawer */}
      {longPressMenuOpen && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setLongPressMenuOpen(false);
          }}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end justify-center animate-fade-in"
        >
          <div className="w-full max-w-md bg-[#1e1e1e] border-t border-white/15 rounded-t-3xl max-h-[85vh] overflow-y-auto p-5 space-y-5 shadow-2xl">
            <div className="w-12 h-1.5 bg-white/20 rounded-full mx-auto mb-1" />

            {/* 1. Top Horizontal Scrollable Action Icons Row */}
            <div className="space-y-3">
              <div className="flex gap-4 overflow-x-auto no-scrollbar pb-1">
                {[
                  {
                    id: 'report',
                    label: 'Report',
                    icon: <AlertTriangle className="w-5 h-5 text-white" />,
                    onClick: () => {
                      setLongPressMenuOpen(false);
                      onReport();
                    },
                  },
                  {
                    id: 'not_interested',
                    label: 'Not interested',
                    icon: <HeartCrack className="w-5 h-5 text-white" />,
                    onClick: () => {
                      setLongPressMenuOpen(false);
                      onNotInterested();
                    },
                  },
                  {
                    id: 'download',
                    label: 'Download',
                    icon: <Download className="w-5 h-5 text-white" />,
                    onClick: handleRealDownload,
                  },
                  {
                    id: 'story',
                    label: 'Add to Story',
                    icon: <PlusCircle className="w-5 h-5 text-white" />,
                    onClick: () => {
                      if (!currentUser) {
                        setLongPressMenuOpen(false);
                        onRequireAuth('Sign in to add videos to your Story');
                        return;
                      }
                      addVideoToStory(currentUser.uid, post);
                      setLongPressMenuOpen(false);
                      onNotify('Added to your active Story!');
                    },
                  },
                  {
                    id: 'speed',
                    label: `Speed ${playbackSpeed}x`,
                    icon: <Gauge className={`w-5 h-5 ${speedPickerOpen ? 'text-[#FE2C55]' : 'text-white'}`} />,
                    onClick: () => {
                      setSpeedPickerOpen((s) => !s);
                    },
                  },
                  {
                    id: 'clear',
                    label: 'Clear display',
                    icon: <Maximize2 className="w-5 h-5 text-white" />,
                    onClick: () => {
                      setClearDisplay(true);
                      setLongPressMenuOpen(false);
                      onNotify('Clear display enabled');
                    },
                  },
                  {
                    id: 'bg_audio',
                    label: 'Background audio',
                    icon: <Headphones className={`w-5 h-5 ${bgAudioOn ? 'text-[#20D5EC]' : 'text-white'}`} />,
                    onClick: () => {
                      setBgAudioOn((b) => {
                        onNotify(b ? 'Background audio off' : 'Background audio on');
                        return !b;
                      });
                    },
                  },
                  {
                    id: 'auto_scroll',
                    label: 'Auto scroll',
                    icon: <ArrowUpCircle className={`w-5 h-5 ${autoScrollOn ? 'text-[#20D5EC]' : 'text-white'}`} />,
                    onClick: () => {
                      setAutoScrollOn((a) => {
                        onNotify(a ? 'Auto scroll off' : 'Auto scroll on');
                        return !a;
                      });
                    },
                  },
                  {
                    id: 'captions',
                    label: 'Captions',
                    icon: <Type className={`w-5 h-5 ${captionsOn ? 'text-[#20D5EC]' : 'text-white'}`} />,
                    onClick: () => {
                      setCaptionsOn((c) => {
                        const next = !c;
                        localStorage.setItem('sl_pref_autocaptions', next ? '1' : '0');
                        onNotify(next ? 'Captions shown' : 'Captions hidden');
                        return next;
                      });
                    },
                  },
                  {
                    id: 'cast',
                    label: 'Cast',
                    icon: <Tv className="w-5 h-5 text-white" />,
                    onClick: () => {
                      setLongPressMenuOpen(false);
                      onNotify('Searching for cast devices...');
                    },
                  },
                  {
                    id: 'pip',
                    label: 'PiP',
                    icon: <PictureInPicture2 className="w-5 h-5 text-white" />,
                    onClick: () => {
                      setLongPressMenuOpen(false);
                      videoRef.current?.requestPictureInPicture?.().catch(() => {
                        onNotify('Picture-in-Picture not supported on this video.');
                      });
                    },
                  },
                ].map((act) => (
                  <button
                    key={act.id}
                    type="button"
                    onClick={act.onClick}
                    className="flex flex-col items-center gap-1.5 shrink-0 cursor-pointer group"
                  >
                    <div className="w-14 h-14 rounded-full bg-[#2c2c2c] group-hover:bg-[#3c3c3c] flex items-center justify-center transition-colors shadow-md">
                      {act.icon}
                    </div>
                    <span className="text-[11px] font-medium text-white/95 max-w-[68px] truncate text-center">
                      {act.label}
                    </span>
                  </button>
                ))}
              </div>

              {/* Real Working Speed Selector Bar (0.5x, 1x, 1.5x, 2x) */}
              {speedPickerOpen && (
                <div className="bg-[#2c2c2c] border border-white/10 rounded-2xl p-2 grid grid-cols-4 gap-2">
                  {[0.5, 1, 1.5, 2].map((spd) => (
                    <button
                      key={spd}
                      type="button"
                      onClick={() => {
                        setPlaybackSpeed(spd);
                        onNotify(`Playback speed set to ${spd}x`);
                      }}
                      className={`min-h-[36px] rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                        playbackSpeed === spd
                          ? 'bg-[#FE2C55] text-white'
                          : 'bg-[#1e1e1e] text-white/80 hover:text-white'
                      }`}
                    >
                      {spd}x
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* 2. 'Share with' Row */}
            <div className="bg-[#2c2c2c]/60 border border-white/10 rounded-2xl p-3.5 flex items-center justify-between gap-3">
              <span className="text-xs font-bold text-white">Share with</span>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(shareUrl).catch(() => {});
                    onNotify('Link copied to clipboard');
                  }}
                  className="w-10 h-10 rounded-full bg-blue-600 flex items-center justify-center text-white cursor-pointer hover:opacity-90"
                  title="Copy Link"
                  aria-label="Copy Link"
                >
                  <Link className="w-4 h-4" />
                </button>
                <a
                  href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => onNotify('Opening Facebook share...')}
                  className="w-10 h-10 rounded-full bg-[#1877F2] flex items-center justify-center text-white font-bold text-base hover:opacity-90"
                  title="Facebook"
                  aria-label="Share to Facebook"
                >
                  f
                </a>
                <a
                  href={`https://wa.me/?text=${encodeURIComponent(`${post.caption || 'Check this video on SL TIKTOK'} ${shareUrl}`)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => onNotify('Opening WhatsApp share...')}
                  className="w-10 h-10 rounded-full bg-[#25D366] flex items-center justify-center text-white font-bold text-xs hover:opacity-90"
                  title="WhatsApp"
                  aria-label="Share to WhatsApp"
                >
                  WA
                </a>
                <a
                  href={`https://www.facebook.com/dialog/send?link=${encodeURIComponent(shareUrl)}&app_id=291494419107518&redirect_uri=${encodeURIComponent(shareUrl)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => onNotify('Opening Messenger share...')}
                  className="w-10 h-10 rounded-full bg-gradient-to-tr from-[#00C6FF] to-[#0072FF] flex items-center justify-center text-white hover:opacity-90"
                  title="Messenger"
                  aria-label="Share to Messenger"
                >
                  <MessageCircle className="w-4 h-4" />
                </a>
              </div>
            </div>

            {/* 3. 'Repost' Row */}
            <button
              type="button"
              onClick={() => {
                setLongPressMenuOpen(false);
                onRepost();
              }}
              className="w-full bg-[#2c2c2c]/60 border border-white/10 hover:border-white/20 rounded-2xl p-3.5 flex items-center justify-between cursor-pointer transition-colors"
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-[#FACE15] text-black flex items-center justify-center">
                  <Repeat className="w-5 h-5 font-bold" />
                </div>
                <span className={`text-sm font-bold ${isReposted ? 'text-[#FACE15]' : 'text-white'}`}>
                  {isReposted ? 'Reposted' : 'Repost'}
                </span>
              </div>
              <ChevronDown className="w-4 h-4 text-[#A1A1AA] -rotate-90" />
            </button>

            {/* 4. Friends Direct Send List (Real Users from Firestore) */}
            <div className="space-y-3 pt-1">
              <p className="text-xs font-semibold text-[#A1A1AA]">Send to friends</p>
              <div className="max-h-48 overflow-y-auto space-y-2 no-scrollbar">
                {suggestedFriends.length === 0 ? (
                  <p className="text-xs text-[#A1A1AA] py-3 text-center">
                    No other registered creators yet. Use Share above to send via link, WhatsApp, or Messenger.
                  </p>
                ) : (
                  suggestedFriends.map((fr) => {
                    const sent = sentFriendIds.has(fr.uid);
                    return (
                      <div key={fr.uid} className="flex items-center justify-between gap-3 p-2 rounded-xl hover:bg-white/5">
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <img
                            src={fr.avatarUrl || STARTER_VISUALS.avatar}
                            alt={fr.username}
                            referrerPolicy="no-referrer"
                            className="w-10 h-10 rounded-full object-cover bg-zinc-800 shrink-0"
                          />
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-white truncate">{fr.displayName}</p>
                            <p className="text-[11px] text-[#A1A1AA] truncate">@{fr.username}</p>
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={sent}
                          onClick={() => handleSendToFriend(fr)}
                          className={`min-h-[32px] px-3.5 py-1 text-xs font-bold rounded-full transition-colors cursor-pointer ${
                            sent ? 'bg-zinc-800 text-[#A1A1AA]' : 'bg-[#FE2C55] hover:bg-[#E51937] text-white'
                          }`}
                        >
                          {sent ? 'Sent' : 'Send'}
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={() => setLongPressMenuOpen(false)}
              className="w-full min-h-[44px] bg-[#2c2c2c] hover:bg-[#3c3c3c] text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function ActionRailButton({
  icon,
  label,
  onClick,
  ariaLabel,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  ariaLabel: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={ariaLabel}
      className="min-h-[44px] min-w-[44px] flex flex-col items-center justify-center gap-0.5 cursor-pointer active:scale-95 transition-transform"
    >
      {icon}
      <span className="text-[11px] font-semibold text-white tabular-nums">{label}</span>
    </button>
  );
}
