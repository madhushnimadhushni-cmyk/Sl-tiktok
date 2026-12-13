import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BadgeCheck,
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
  ExternalLink,
  Flame,
  MessageSquare,
  Music,
  Pause,
  Play,
  Radio,
  RotateCw,
  Search,
  UserPlus,
  X,
} from 'lucide-react';
import {
  fetchActiveLiveRooms,
  fetchForYouFeed,
  getUserFollowingIds,
  searchCreatorsAndTags,
  STARTER_VISUALS,
  toggleFollowCreator,
} from '../services/firestoreService';
import { LiveRoom, MusicTrack, UserProfile, VideoPost } from '../types';
import { useBackHandler } from '../utils/backNavigation';

interface TikTokSearchVideo {
  id: string;
  title: string;
  coverUrl: string;
  playUrl: string;
  hdPlayUrl: string;
  durationSec: number;
  viewsCount: number;
  likesCount: number;
  commentsCount: number;
  sharesCount: number;
  musicTitle: string;
  musicUrl: string;
  authorId: string;
  authorUsername: string;
  authorDisplayName: string;
  authorAvatarUrl: string;
  tiktokWebUrl: string;
}

interface TikTokSearchUser {
  uid: string;
  username: string;
  displayName: string;
  avatarUrl: string;
  bio: string;
  verified: boolean;
  followersCount: number;
  likesCount: number;
  videoCount: number;
  tiktokProfileUrl: string;
}

function formatCompactCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

function toExternalVideoPost(tv: TikTokSearchVideo): VideoPost {
  const bestStream = tv.hdPlayUrl || tv.playUrl;
  return {
    id: `tt_${tv.id}`,
    creatorId: `tt_${tv.authorId}`,
    creatorUsername: tv.authorUsername || 'tiktok_creator',
    creatorAvatarUrl: tv.authorAvatarUrl || STARTER_VISUALS.avatar,
    videoUrl: `/api/tiktok/stream?url=${encodeURIComponent(bestStream)}`,
    thumbnailUrl: tv.coverUrl || STARTER_VISUALS.colombo,
    caption: tv.title || `TikTok clip by @${tv.authorUsername}`,
    hashtags: ['tiktok'],
    soundTitle: tv.musicTitle || `Original Sound - @${tv.authorUsername}`,
    durationMs: Math.max(1000, (tv.durationSec || 15) * 1000),
    viewsCount: tv.viewsCount || 0,
    likesCount: tv.likesCount || 0,
    dislikesCount: 0,
    commentsCount: tv.commentsCount || 0,
    savesCount: 0,
    visibility: 'PUBLIC',
    status: 'ACTIVE',
    createdAt: null,
  };
}

interface SearchScreenProps {
  currentUser: UserProfile | null;
  initialQuery?: string;
  onClose: () => void;
  onOpenReel: (videoId: string) => void;
  onOpenExternalVideo?: (post: VideoPost) => void;
  onJoinLive: (roomId: string, isHost: boolean) => void;
  onStartChat: (user: UserProfile) => void;
  onRequireAuth: (reason?: string) => void;
  onNotify: (msg: string) => void;
}

const DEFAULT_HISTORY = [
  'colombo night life',
  'galle fort sunset',
  'kandy esala perahera',
  'kottu recipe sri lanka',
  'cricket street match',
  'ella nine arch bridge',
];

const TRENDING_POOL = [
  'Sri Lanka viral dance 2026',
  'Colombo Lotus Tower lights',
  'Sinhala trending songs',
  'Galle Face street food',
  'Kandy Ves dance rhythm',
  'Ella train scenic ride',
  'SL Cricket highlights',
  'Sigiriya sunrise drone',
  'Cheese kottu ASMR',
  'Yohani new mashup',
  'Nuwara Eliya tea hills',
  'Mirissa whale watching',
];

const SOUND_SUGGESTIONS = [
  'Sinhala Baila Remix',
  'Colombo Midnight Beat',
  'Geta Bera Drum Rhythm',
  'Lanka Chill Lo-Fi',
];

interface LivePreviewCard {
  id: string;
  hostUsername: string;
  title: string;
  viewerCount: number;
  thumbnail: string;
}

const FALLBACK_LIVE_ROOMS: LivePreviewCard[] = [
  {
    id: 'live_colombo_night',
    hostUsername: 'colombo_nights',
    title: 'Colombo City Drive & Music Requests 🎶',
    viewerCount: 1420,
    thumbnail: STARTER_VISUALS.colombo,
  },
  {
    id: 'live_kandy_beats',
    hostUsername: 'kandy_beats',
    title: 'Live Acoustic Sinhala Mashups 🎸',
    viewerCount: 890,
    thumbnail: STARTER_VISUALS.kandy,
  },
  {
    id: 'live_kottu_chef',
    hostUsername: 'kottu_master_lk',
    title: 'Midnight Kottu Kitchen Live 🔥',
    viewerCount: 645,
    thumbnail: STARTER_VISUALS.kottu,
  },
  {
    id: 'live_galle_vibes',
    hostUsername: 'galle_horizon',
    title: 'Sunset Chat from Galle Fort 🌅',
    viewerCount: 512,
    thumbnail: STARTER_VISUALS.galle,
  },
];

export function SearchScreen({
  currentUser,
  initialQuery = '',
  onClose,
  onOpenReel,
  onOpenExternalVideo,
  onJoinLive,
  onStartChat,
  onRequireAuth,
  onNotify,
}: SearchScreenProps) {
  const historyKey = `sltiktok_search_history_${currentUser?.uid || 'guest'}`;

  const [queryText, setQueryText] = useState(initialQuery);
  const [submittedQuery, setSubmittedQuery] = useState(initialQuery.trim());
  const [resultTab, setResultTab] = useState<'top' | 'tiktok' | 'videos' | 'users' | 'sounds'>('top');

  const [history, setHistory] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(historyKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // fallback
    }
    return DEFAULT_HISTORY;
  });

  const [showMoreHistory, setShowMoreHistory] = useState(false);
  const [showMoreSounds, setShowMoreSounds] = useState(false);
  const [trendingOffset, setTrendingOffset] = useState(0);
  const [refreshSpin, setRefreshSpin] = useState(false);

  const [loadingResults, setLoadingResults] = useState(false);
  const [matchedVideos, setMatchedVideos] = useState<VideoPost[]>([]);
  const [matchedUsers, setMatchedUsers] = useState<UserProfile[]>([]);
  const [matchedSounds, setMatchedSounds] = useState<MusicTrack[]>([]);
  const [tiktokVideos, setTiktokVideos] = useState<TikTokSearchVideo[]>([]);
  const [tiktokUsers, setTiktokUsers] = useState<TikTokSearchUser[]>([]);
  const [trendingTikToks, setTrendingTikToks] = useState<TikTokSearchVideo[]>([]);
  const [liveRooms, setLiveRooms] = useState<LivePreviewCard[]>(FALLBACK_LIVE_ROOMS);
  const [followingIds, setFollowingIds] = useState<Set<string>>(new Set());

  const [playingSoundId, setPlayingSoundId] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useBackHandler(
    submittedQuery.length > 0,
    () => {
      setSubmittedQuery('');
      setQueryText('');
    },
    45
  );
  useBackHandler(true, () => {
    audioRef.current?.pause();
    onClose();
  }, 35);

  useEffect(() => {
    localStorage.setItem(historyKey, JSON.stringify(history));
  }, [history, historyKey]);

  useEffect(() => {
    let mounted = true;
    Promise.all([
      fetchActiveLiveRooms(),
      currentUser ? getUserFollowingIds(currentUser.uid) : Promise.resolve(new Set<string>()),
      fetch('/api/tiktok/trending')
        .then((r) => (r.ok ? r.json() : { videos: [] }))
        .catch(() => ({ videos: [] })),
    ])
      .then(([rooms, following, ttTrending]) => {
        if (!mounted) return;
        setFollowingIds(following);
        if (Array.isArray(ttTrending?.videos)) {
          setTrendingTikToks(ttTrending.videos);
        }
        if (rooms.length > 0) {
          const mapped: LivePreviewCard[] = rooms.map((r: LiveRoom, i: number) => ({
            id: r.id,
            hostUsername: r.hostUsername,
            title: r.title,
            viewerCount: r.viewerCount || 120,
            thumbnail:
              [STARTER_VISUALS.colombo, STARTER_VISUALS.kandy, STARTER_VISUALS.galle, STARTER_VISUALS.kottu][
                i % 4
              ],
          }));
          setLiveRooms([...mapped, ...FALLBACK_LIVE_ROOMS.slice(0, Math.max(0, 4 - mapped.length))]);
        }
      })
      .catch(() => {});

    return () => {
      mounted = false;
      audioRef.current?.pause();
    };
  }, [currentUser?.uid]);

  const trendingSuggestions = useMemo(() => {
    const rotated = [...TRENDING_POOL.slice(trendingOffset), ...TRENDING_POOL.slice(0, trendingOffset)];
    return rotated.slice(0, 6);
  }, [trendingOffset]);

  const saveToHistory = (term: string) => {
    const clean = term.trim();
    if (!clean) return;
    setHistory((prev) => [clean, ...prev.filter((item) => item.toLowerCase() !== clean.toLowerCase())].slice(0, 15));
  };

  const removeHistoryItem = (term: string) => {
    setHistory((prev) => prev.filter((item) => item !== term));
  };

  const executeSearch = async (
    rawTerm: string,
    preferredTab?: 'top' | 'tiktok' | 'videos' | 'users' | 'sounds'
  ) => {
    const term = rawTerm.trim();
    if (!term) {
      setSubmittedQuery('');
      return;
    }
    setQueryText(term);
    setSubmittedQuery(term);
    if (preferredTab) setResultTab(preferredTab);
    saveToHistory(term);
    setLoadingResults(true);

    try {
      const clean = term.toLowerCase().replace(/^[#@]/, '');
      const [searchRes, feedVideos, itunesRes, tiktokRes] = await Promise.all([
        searchCreatorsAndTags(term).catch(() => ({ users: [] as UserProfile[], videos: [] as VideoPost[] })),
        fetchForYouFeed(40).catch(() => [] as VideoPost[]),
        fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(term)}&media=music&limit=10`)
          .then((r) => (r.ok ? r.json() : { results: [] }))
          .catch(() => ({ results: [] })),
        fetch(`/api/tiktok/search?q=${encodeURIComponent(term)}`)
          .then((r) => (r.ok ? r.json() : { videos: [], users: [] }))
          .catch(() => ({ videos: [], users: [] })),
      ]);

      const localFeedMatches = feedVideos.filter(
        (v) =>
          v.caption.toLowerCase().includes(clean) ||
          v.creatorUsername.toLowerCase().includes(clean) ||
          v.soundTitle.toLowerCase().includes(clean) ||
          v.hashtags.some((h) => h.toLowerCase().includes(clean))
      );

      const mergedVideosMap = new Map<string, VideoPost>();
      [...searchRes.videos, ...localFeedMatches].forEach((v) => {
        mergedVideosMap.set(v.id, v);
      });
      setMatchedVideos(Array.from(mergedVideosMap.values()));

      const uniqueUsersMap = new Map<string, UserProfile>();
      searchRes.users.forEach((u) => uniqueUsersMap.set(u.uid, u));
      setMatchedUsers(Array.from(uniqueUsersMap.values()));

      setTiktokVideos(Array.isArray(tiktokRes?.videos) ? tiktokRes.videos : []);
      setTiktokUsers(Array.isArray(tiktokRes?.users) ? tiktokRes.users : []);

      const tracks: MusicTrack[] = Array.isArray(itunesRes?.results)
        ? itunesRes.results
            .filter((item: Record<string, unknown>) => Boolean(item.previewUrl))
            .map((item: Record<string, unknown>) => ({
              id: String(item.trackId || Math.random()),
              title: String(item.trackName || 'Unknown Track'),
              artist: String(item.artistName || 'Unknown Artist'),
              coverUrl: String(item.artworkUrl100 || STARTER_VISUALS.avatar),
              previewUrl: String(item.previewUrl || ''),
              durationMs: Number(item.trackTimeMillis || 30000),
            }))
        : [];
      setMatchedSounds(tracks);
    } finally {
      setLoadingResults(false);
    }
  };

  const handleOpenTikTokClip = (tv: TikTokSearchVideo) => {
    audioRef.current?.pause();
    const post = toExternalVideoPost(tv);
    onClose();
    if (onOpenExternalVideo) {
      onOpenExternalVideo(post);
    } else {
      onOpenReel(post.id);
    }
  };

  const handleDownloadTikTokClip = (tv: TikTokSearchVideo, e: React.MouseEvent) => {
    e.stopPropagation();
    const bestUrl = tv.hdPlayUrl || tv.playUrl;
    const filename = `tiktok_${tv.authorUsername}_${tv.id}.mp4`;
    const downloadUrl = `/api/tiktok/stream?url=${encodeURIComponent(bestUrl)}&download=1&filename=${encodeURIComponent(filename)}`;
    const a = document.createElement('a');
    a.href = downloadUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    onNotify(`Downloading @${tv.authorUsername} video...`);
  };

  useEffect(() => {
    if (initialQuery.trim()) {
      executeSearch(initialQuery);
    }
  }, [initialQuery]);

  const handleRefreshTrending = () => {
    setRefreshSpin(true);
    setTrendingOffset((prev) => (prev + 4) % TRENDING_POOL.length);
    window.setTimeout(() => setRefreshSpin(false), 400);
  };

  const handleTogglePlaySound = (track: MusicTrack) => {
    if (!audioRef.current) {
      audioRef.current = new Audio();
      audioRef.current.onended = () => setPlayingSoundId(null);
    }
    if (playingSoundId === track.id) {
      audioRef.current.pause();
      setPlayingSoundId(null);
    } else {
      audioRef.current.src = track.previewUrl;
      audioRef.current.play().catch(() => {});
      setPlayingSoundId(track.id);
    }
  };

  const handleToggleFollow = async (targetUid: string) => {
    if (!currentUser) {
      onRequireAuth('Sign in to follow creators');
      return;
    }
    if (targetUid === currentUser.uid) return;
    const nowFollowing = await toggleFollowCreator(currentUser, targetUid);
    setFollowingIds((prev) => {
      const next = new Set(prev);
      if (nowFollowing) next.add(targetUid);
      else next.delete(targetUid);
      return next;
    });
  };

  const visibleHistory = showMoreHistory ? history : history.slice(0, 3);

  return (
    <div className="fixed inset-0 z-50 bg-[#000000] text-white flex flex-col overflow-hidden">
      {/* 1. Top Search Bar */}
      <header className="px-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 border-b border-white/10 flex items-center gap-2.5 bg-[#000000]">
        {/* Left: Back arrow button (steps back from results to landing, then closes) */}
        <button
          type="button"
          onClick={() => {
            if (submittedQuery) {
              setSubmittedQuery('');
              setQueryText('');
              return;
            }
            audioRef.current?.pause();
            onClose();
          }}
          aria-label="Back"
          className="w-10 h-10 rounded-full hover:bg-white/10 flex items-center justify-center text-white cursor-pointer shrink-0 transition-colors"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>

        {/* Center: Rounded dark gray search input pill (#1e1e1e) */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            executeSearch(queryText);
          }}
          className="flex-1 flex items-center bg-[#1e1e1e] rounded-full px-3.5 py-2 gap-2 border border-white/5 focus-within:border-white/25"
        >
          <Search className="w-4 h-4 text-[#A1A1AA] shrink-0" />
          <input
            type="text"
            autoFocus
            value={queryText}
            onChange={(e) => {
              const val = e.target.value;
              setQueryText(val);
              if (!val.trim()) setSubmittedQuery('');
            }}
            placeholder="Search SL & TikTok videos, people, or paste link..."
            className="flex-1 bg-transparent text-sm text-white placeholder:text-[#A1A1AA] focus:outline-none min-w-0"
          />
          {queryText && (
            <button
              type="button"
              onClick={() => {
                setQueryText('');
                setSubmittedQuery('');
              }}
              aria-label="Clear search"
              className="text-[#A1A1AA] hover:text-white cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </form>

        {/* Right: Vibrant pink/red text button saying 'Search' (#fe2c55) */}
        <button
          type="button"
          onClick={() => executeSearch(queryText)}
          className="px-2 py-2 text-sm font-bold text-[#fe2c55] hover:opacity-80 cursor-pointer shrink-0 transition-opacity"
        >
          Search
        </button>
      </header>

      {/* Main Scrollable Content */}
      <div className="flex-1 overflow-y-auto px-4 py-3 space-y-6">
        {submittedQuery ? (
          /* Filtered Search Results View */
          <div className="space-y-4">
            {/* Result Category Tabs */}
            <div className="flex items-center gap-2 border-b border-white/10 pb-2 overflow-x-auto no-scrollbar">
              {[
                { id: 'top', label: 'Top' },
                { id: 'tiktok', label: `TikTok (${tiktokVideos.length + tiktokUsers.length})` },
                { id: 'videos', label: `Videos (${matchedVideos.length + tiktokVideos.length})` },
                { id: 'users', label: `People (${matchedUsers.length + tiktokUsers.length})` },
                { id: 'sounds', label: `Sounds (${matchedSounds.length})` },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setResultTab(tab.id as typeof resultTab)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                    resultTab === tab.id
                      ? 'bg-[#fe2c55] text-white'
                      : 'bg-[#1e1e1e] text-[#A1A1AA] hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {loadingResults ? (
              <div className="py-16 flex flex-col items-center gap-3">
                <div className="w-7 h-7 rounded-full border-2 border-[#fe2c55] border-t-transparent animate-spin" />
                <p className="text-xs text-[#A1A1AA]">Searching SL TIKTOK &amp; Original TikTok...</p>
              </div>
            ) : (
              <div className="space-y-6 pb-8">
                {/* Original TikTok People / Creators */}
                {(resultTab === 'top' || resultTab === 'tiktok' || resultTab === 'users') &&
                  tiktokUsers.length > 0 && (
                    <section className="space-y-3">
                      <div className="flex items-center justify-between">
                        <h3 className="text-xs font-bold uppercase tracking-wider text-[#20D5EC]">
                          Original TikTok People
                        </h3>
                        <span className="text-[11px] text-[#A1A1AA]">{tiktokUsers.length} creators</span>
                      </div>
                      <div className="space-y-2.5">
                        {tiktokUsers.map((tu) => (
                          <div
                            key={tu.uid}
                            className="bg-[#121216] border border-white/10 rounded-xl p-3 flex items-center justify-between gap-3"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <img
                                src={tu.avatarUrl || STARTER_VISUALS.avatar}
                                alt={tu.username}
                                referrerPolicy="no-referrer"
                                className="w-11 h-11 rounded-full object-cover bg-zinc-800 shrink-0"
                              />
                              <div className="min-w-0">
                                <p className="text-sm font-bold text-white truncate flex items-center gap-1">
                                  <span className="truncate">{tu.displayName}</span>
                                  {tu.verified && (
                                    <BadgeCheck className="w-3.5 h-3.5 text-[#20D5EC] shrink-0" />
                                  )}
                                </p>
                                <p className="text-xs text-[#A1A1AA] truncate">
                                  @{tu.username} · {formatCompactCount(tu.followersCount)} followers ·{' '}
                                  {formatCompactCount(tu.likesCount)} likes
                                </p>
                                {tu.bio && (
                                  <p className="text-[11px] text-white/70 truncate mt-0.5">{tu.bio}</p>
                                )}
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => executeSearch(tu.username, 'videos')}
                                className="px-2.5 py-1.5 rounded-lg bg-[#fe2c55] hover:bg-[#e51937] text-white text-xs font-bold cursor-pointer"
                              >
                                Clips
                              </button>
                              <a
                                href={tu.tiktokProfileUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                aria-label={`Open @${tu.username} on TikTok`}
                                className="w-8 h-8 rounded-lg bg-[#262626] hover:bg-zinc-700 flex items-center justify-center text-white"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                              </a>
                            </div>
                          </div>
                        ))}
                      </div>
                    </section>
                  )}

                {/* Original TikTok Videos (Watch in App + 1-Tap MP4 Download) */}
                {(resultTab === 'top' || resultTab === 'tiktok' || resultTab === 'videos') &&
                  tiktokVideos.length > 0 && (
                    <section className="space-y-3">
                      <div className="flex items-center justify-between">
                        <h3 className="text-xs font-bold uppercase tracking-wider text-[#fe2c55]">
                          Original TikTok Videos
                        </h3>
                        <span className="text-[11px] text-[#A1A1AA]">Tap to watch or download</span>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                        {tiktokVideos.map((tv) => (
                          <div
                            key={tv.id}
                            onClick={() => handleOpenTikTokClip(tv)}
                            role="button"
                            tabIndex={0}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') handleOpenTikTokClip(tv);
                            }}
                            className="relative aspect-[9/16] rounded-xl overflow-hidden bg-[#141418] border border-white/10 text-left cursor-pointer group"
                          >
                            <img
                              src={tv.coverUrl || STARTER_VISUALS.colombo}
                              alt={tv.title || tv.authorUsername}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                            />
                            <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/15 to-black/35" />

                            <div className="absolute top-2 left-2 right-2 flex items-center justify-between gap-1">
                              <span className="px-2 py-0.5 rounded-md bg-black/70 backdrop-blur-sm text-[10px] font-bold text-[#20D5EC]">
                                TikTok · {tv.durationSec}s
                              </span>
                              <button
                                type="button"
                                onClick={(e) => handleDownloadTikTokClip(tv, e)}
                                aria-label={`Download @${tv.authorUsername} video`}
                                title="Download MP4"
                                className="w-8 h-8 rounded-full bg-black/75 hover:bg-[#fe2c55] text-white flex items-center justify-center cursor-pointer transition-colors shadow-lg"
                              >
                                <Download className="w-3.5 h-3.5" />
                              </button>
                            </div>

                            <div className="absolute bottom-2.5 left-2.5 right-2.5 space-y-1">
                              <p className="text-xs text-white font-medium line-clamp-2">
                                {tv.title || `Clip by @${tv.authorUsername}`}
                              </p>
                              <div className="flex items-center justify-between text-[11px] text-white/85">
                                <span className="truncate font-semibold">@{tv.authorUsername}</span>
                                <span className="flex items-center gap-1 shrink-0 tabular-nums">
                                  <Play className="w-3 h-3 fill-current" />
                                  {formatCompactCount(tv.viewsCount)}
                                </span>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </section>
                  )}

                {/* SL TIKTOK Users Matches */}
                {(resultTab === 'top' || resultTab === 'users') && matchedUsers.length > 0 && (
                  <section className="space-y-3">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-[#A1A1AA]">
                      SL TIKTOK Creators
                    </h3>
                    <div className="space-y-2.5">
                      {matchedUsers.map((u) => {
                        const isMe = Boolean(currentUser && u.uid === currentUser.uid);
                        const isFollowing = followingIds.has(u.uid);
                        return (
                          <div
                            key={u.uid}
                            className="bg-[#121216] border border-white/10 rounded-xl p-3 flex items-center justify-between gap-3"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <img
                                src={u.avatarUrl || STARTER_VISUALS.avatar}
                                alt={u.username}
                                referrerPolicy="no-referrer"
                                className="w-11 h-11 rounded-full object-cover bg-zinc-800 shrink-0"
                              />
                              <div className="min-w-0">
                                <p className="text-sm font-bold text-white truncate">{u.displayName}</p>
                                <p className="text-xs text-[#A1A1AA] truncate">
                                  @{u.username} · {u.followersCount} followers
                                </p>
                              </div>
                            </div>
                            {!isMe && (
                              <div className="flex items-center gap-2 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => handleToggleFollow(u.uid)}
                                  className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                                    isFollowing
                                      ? 'bg-[#262626] text-white'
                                      : 'bg-[#fe2c55] text-white'
                                  }`}
                                >
                                  {isFollowing ? 'Following' : (
                                    <span className="flex items-center gap-1">
                                      <UserPlus className="w-3.5 h-3.5" /> Follow
                                    </span>
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (!currentUser) {
                                      onRequireAuth('Sign in to message creators');
                                      return;
                                    }
                                    audioRef.current?.pause();
                                    onClose();
                                    onStartChat(u);
                                  }}
                                  aria-label="Message user"
                                  className="w-8 h-8 rounded-lg bg-[#262626] hover:bg-zinc-700 flex items-center justify-center text-white cursor-pointer"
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

                {/* Sounds Matches */}
                {(resultTab === 'top' || resultTab === 'sounds') && matchedSounds.length > 0 && (
                  <section className="space-y-3">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-[#A1A1AA]">Sounds</h3>
                    <div className="space-y-2">
                      {matchedSounds.slice(0, resultTab === 'sounds' ? 10 : 4).map((track) => {
                        const isPlaying = playingSoundId === track.id;
                        return (
                          <div
                            key={track.id}
                            className="bg-[#121216] border border-white/10 rounded-xl p-3 flex items-center justify-between gap-3"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <img
                                src={track.coverUrl}
                                alt={track.title}
                                referrerPolicy="no-referrer"
                                className="w-11 h-11 rounded-lg object-cover bg-zinc-800 shrink-0"
                              />
                              <div className="min-w-0">
                                <p className="text-sm font-bold text-white truncate">{track.title}</p>
                                <p className="text-xs text-[#A1A1AA] truncate">{track.artist}</p>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleTogglePlaySound(track)}
                              aria-label={isPlaying ? 'Pause' : 'Play'}
                              className="w-9 h-9 rounded-full bg-[#fe2c55] text-white flex items-center justify-center shrink-0 cursor-pointer"
                            >
                              {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                )}

                {/* SL TIKTOK Videos Matches */}
                {(resultTab === 'top' || resultTab === 'videos') && matchedVideos.length > 0 && (
                  <section className="space-y-3">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-[#A1A1AA]">
                      SL TIKTOK Videos
                    </h3>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                      {matchedVideos.map((v) => (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => {
                            audioRef.current?.pause();
                            onClose();
                            onOpenReel(v.id);
                          }}
                          className="relative aspect-[9/16] rounded-xl overflow-hidden bg-[#141418] border border-white/10 text-left cursor-pointer group"
                        >
                          <img
                            src={v.thumbnailUrl || STARTER_VISUALS.colombo}
                            alt={v.caption}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                          />
                          <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-transparent to-transparent" />
                          <div className="absolute bottom-2.5 left-2.5 right-2.5 space-y-1">
                            <p className="text-xs text-white font-medium line-clamp-2">{v.caption}</p>
                            <div className="flex items-center justify-between text-[11px] text-white/80">
                              <span className="truncate font-semibold">@{v.creatorUsername}</span>
                              <span className="flex items-center gap-1 shrink-0">
                                <Play className="w-3 h-3 fill-current" />
                                {v.viewsCount}
                              </span>
                            </div>
                          </div>
                        </button>
                      ))}
                    </div>
                  </section>
                )}

                {matchedVideos.length === 0 &&
                  matchedUsers.length === 0 &&
                  matchedSounds.length === 0 &&
                  tiktokVideos.length === 0 &&
                  tiktokUsers.length === 0 && (
                    <div className="py-16 text-center space-y-2">
                      <Search className="w-10 h-10 mx-auto text-[#A1A1AA]" />
                      <p className="text-sm font-bold text-white">No results for &ldquo;{submittedQuery}&rdquo;</p>
                      <p className="text-xs text-[#A1A1AA]">
                        Try searching another creator name, hashtag, or paste a TikTok video link.
                      </p>
                    </div>
                  )}
              </div>
            )}
          </div>
        ) : (
          /* Default Search Discovery Landing View */
          <div className="space-y-6 pb-8">
            {/* 2. Search History List */}
            <section className="space-y-1">
              {visibleHistory.map((term) => (
                <div
                  key={term}
                  className="flex items-center justify-between gap-3 py-2.5 px-1 rounded-lg hover:bg-white/5 transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => executeSearch(term)}
                    className="flex-1 flex items-center gap-3 text-left min-w-0 cursor-pointer"
                  >
                    <Clock className="w-4 h-4 text-[#A1A1AA] shrink-0" />
                    <span className="text-sm text-white truncate">{term}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => removeHistoryItem(term)}
                    aria-label={`Remove ${term}`}
                    className="p-1 text-[#A1A1AA] hover:text-white cursor-pointer shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ))}

              {/* Music Search Item with music note icon and 'More sounds ⌄' sub-label */}
              <div className="py-2 px-1 rounded-lg hover:bg-white/5 transition-colors">
                <div className="flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => executeSearch('Sinhala trending songs', 'sounds')}
                    className="flex-1 flex items-center gap-3 text-left min-w-0 cursor-pointer"
                  >
                    <div className="w-5 h-5 flex items-center justify-center shrink-0">
                      <Music className="w-4 h-4 text-[#fe2c55]" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm text-white truncate font-medium">Sinhala Hits &amp; Viral Sounds</p>
                      <span
                        onClick={(e) => {
                          e.stopPropagation();
                          setShowMoreSounds((s) => !s);
                        }}
                        className="inline-flex items-center gap-1 text-[11px] text-[#A1A1AA] hover:text-white cursor-pointer mt-0.5"
                      >
                        More sounds {showMoreSounds ? '⌃' : '⌄'}
                      </span>
                    </div>
                  </button>
                </div>

                {showMoreSounds && (
                  <div className="pl-8 pt-2 flex flex-wrap gap-2">
                    {SOUND_SUGGESTIONS.map((soundTerm) => (
                      <button
                        key={soundTerm}
                        type="button"
                        onClick={() => executeSearch(soundTerm, 'sounds')}
                        className="px-3 py-1 rounded-full bg-[#1e1e1e] hover:bg-[#2a2a2a] text-xs text-white/90 cursor-pointer border border-white/10"
                      >
                        🎵 {soundTerm}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Centered gray 'See more ⌄' toggle button */}
              {history.length > 3 && (
                <div className="pt-1 flex justify-center">
                  <button
                    type="button"
                    onClick={() => setShowMoreHistory((s) => !s)}
                    className="px-4 py-1.5 text-xs font-medium text-[#A1A1AA] hover:text-white flex items-center gap-1 cursor-pointer"
                  >
                    <span>{showMoreHistory ? 'See less' : 'See more'}</span>
                    {showMoreHistory ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                  </button>
                </div>
              )}
            </section>

            {/* 3. 'You may like' Trending Suggestions Section */}
            <section className="space-y-3 border-t border-white/10 pt-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-sm font-bold text-white">You may like</h2>
                <button
                  type="button"
                  onClick={handleRefreshTrending}
                  className="flex items-center gap-1.5 text-xs font-medium text-[#A1A1AA] hover:text-white cursor-pointer"
                >
                  <RotateCw className={`w-3.5 h-3.5 transition-transform duration-300 ${refreshSpin ? 'rotate-180' : ''}`} />
                  <span>Refresh</span>
                </button>
              </div>

              <div className="space-y-2.5">
                {trendingSuggestions.map((topic, index) => {
                  const isTopTwo = index < 2;
                  return (
                    <button
                      key={topic}
                      type="button"
                      onClick={() => executeSearch(topic)}
                      className="w-full flex items-center gap-3 py-1 text-left cursor-pointer group"
                    >
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${
                          isTopTwo ? 'bg-[#fe2c55]' : 'bg-zinc-500'
                        }`}
                      />
                      <span
                        className={`text-sm truncate group-hover:underline ${
                          isTopTwo ? 'text-[#fe2c55] font-semibold' : 'text-white'
                        }`}
                      >
                        {topic}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* 3b. Trending on Original TikTok (Watch & Download) */}
            {trendingTikToks.length > 0 && (
              <section className="space-y-3 border-t border-white/10 pt-4">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-sm font-bold text-white flex items-center gap-1.5">
                    <Flame className="w-4 h-4 text-[#fe2c55]" />
                    <span>Trending on Original TikTok</span>
                  </h2>
                  <span className="text-[11px] text-[#20D5EC] font-semibold">Watch &amp; Download</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {trendingTikToks.slice(0, 6).map((tv) => (
                    <div
                      key={tv.id}
                      onClick={() => handleOpenTikTokClip(tv)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') handleOpenTikTokClip(tv);
                      }}
                      className="relative aspect-[9/16] rounded-xl overflow-hidden bg-[#141418] border border-white/10 text-left cursor-pointer group"
                    >
                      <img
                        src={tv.coverUrl || STARTER_VISUALS.colombo}
                        alt={tv.title || tv.authorUsername}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/15 to-black/30" />
                      <div className="absolute top-2 left-2 right-2 flex items-center justify-between gap-1">
                        <span className="px-2 py-0.5 rounded-md bg-black/70 text-[10px] font-bold text-[#20D5EC]">
                          TikTok
                        </span>
                        <button
                          type="button"
                          onClick={(e) => handleDownloadTikTokClip(tv, e)}
                          aria-label={`Download @${tv.authorUsername} video`}
                          className="w-8 h-8 rounded-full bg-black/75 hover:bg-[#fe2c55] text-white flex items-center justify-center cursor-pointer transition-colors"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className="absolute bottom-2.5 left-2.5 right-2.5 space-y-1">
                        <p className="text-xs text-white font-medium line-clamp-2">
                          {tv.title || `Clip by @${tv.authorUsername}`}
                        </p>
                        <div className="flex items-center justify-between text-[11px] text-white/85">
                          <span className="truncate font-semibold">@{tv.authorUsername}</span>
                          <span className="flex items-center gap-1 shrink-0 tabular-nums">
                            <Play className="w-3 h-3 fill-current" />
                            {formatCompactCount(tv.viewsCount)}
                          </span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* 4. 'Popular LIVE' Section at the bottom */}
            <section className="space-y-3 border-t border-white/10 pt-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-sm font-bold text-white">Popular LIVE</h2>
                <span className="text-[11px] font-semibold text-[#fe2c55] flex items-center gap-1">
                  <Radio className="w-3.5 h-3.5 animate-pulse" />
                  Live now
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                {liveRooms.map((room) => (
                  <button
                    key={room.id}
                    type="button"
                    onClick={() => {
                      audioRef.current?.pause();
                      onClose();
                      onJoinLive(room.id, false);
                      onNotify(`Joining @${room.hostUsername}'s LIVE`);
                    }}
                    className="relative aspect-[3/4] rounded-2xl overflow-hidden bg-[#141418] border border-white/10 text-left cursor-pointer group"
                  >
                    <img
                      src={room.thumbnail}
                      alt={room.hostUsername}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/20 to-black/30" />

                    {/* Top LIVE badge & viewers */}
                    <div className="absolute top-2.5 left-2.5 right-2.5 flex items-center justify-between gap-1">
                      <span className="px-2 py-0.5 rounded-md bg-[#fe2c55] text-white text-[10px] font-extrabold tracking-wider">
                        LIVE
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-black/60 backdrop-blur-sm text-white text-[10px] font-semibold tabular-nums">
                        {room.viewerCount.toLocaleString()} watching
                      </span>
                    </div>

                    {/* Bottom Creator Info */}
                    <div className="absolute bottom-2.5 left-2.5 right-2.5 space-y-0.5">
                      <p className="text-xs font-bold text-white truncate">@{room.hostUsername}</p>
                      <p className="text-[11px] text-white/85 line-clamp-2 leading-snug">{room.title}</p>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
