import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  ChevronRight,
  Heart,
  ImagePlus,
  Inbox as InboxIcon,
  MessageSquare,
  Plus,
  RotateCcw,
  Search,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  blockUser,
  fetchSuggestedUsers,
  fetchUserProfile,
  getBlockedUserIds,
  getUserFollowingIds,
  observeChatThreads,
  observeNotifications,
  sendDirectMessage,
  STARTER_VISUALS,
  toggleFollowCreator,
} from '../services/firestoreService';
import {
  getReadNotificationIds,
  LOCAL_NOTIFS_UPDATED_EVENT,
  markNotificationsRead,
  STARTER_INBOX_PEERS,
  StarterInboxPeer,
} from '../services/inboxService';
import {
  getActiveStories,
  getInboxShareLogs,
  INBOX_LOGS_UPDATED_EVENT,
  InboxShareLogItem,
  STORIES_UPDATED_EVENT,
  UserStoryItem,
} from '../services/storyService';
import {
  AppNotification,
  ChatMessage,
  ChatThread,
  LanguageCode,
  NotificationCategory,
  UserProfile,
} from '../types';
import { TRANSLATIONS } from '../i18n/translations';
import { countUnreadByCategory, filterInboxItems } from '../utils/inboxHelpers';
import {
  clearInboxWallpaper,
  getInboxWallpaperUrl,
  INBOX_WALLPAPER_UPDATED_EVENT,
  saveInboxWallpaper,
} from '../services/indexedDbService';
import { InboxChatView } from './InboxChatView';
import { InboxNotifListModal } from './InboxNotifListModal';
import { useBackHandler } from '../utils/backNavigation';

interface InboxScreenProps {
  currentUser: UserProfile;
  language: LanguageCode;
  initialChatUser?: UserProfile | null;
  onOpenReel?: (videoId: string) => void;
  onNotify: (msg: string) => void;
}

export function InboxScreen({
  currentUser,
  language,
  initialChatUser,
  onOpenReel,
  onNotify,
}: InboxScreenProps) {
  const t = TRANSLATIONS[language];
  const noteKey = `sltiktok_note_${currentUser.uid}`;

  const [userNote, setUserNote] = useState(() => localStorage.getItem(noteKey) || 'Drop a note');
  const [editingNote, setEditingNote] = useState(false);
  const [noteInput, setNoteInput] = useState(userNote);

  const [threads, setThreads] = useState<ChatThread[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [readNotifIds, setReadNotifIds] = useState<Set<string>>(() =>
    getReadNotificationIds(currentUser.uid)
  );
  const [followingIds, setFollowingIds] = useState<Set<string>>(new Set());
  const [blockedIds, setBlockedIds] = useState<Set<string>>(new Set());
  const [peerProfiles, setPeerProfiles] = useState<Record<string, UserProfile>>(() => {
    const map: Record<string, UserProfile> = {};
    STARTER_INBOX_PEERS.forEach((p) => {
      map[p.uid] = p;
    });
    return map;
  });

  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [composeOpen, setComposeOpen] = useState(false);
  const [composeQuery, setComposeQuery] = useState('');
  const [suggestedContacts, setSuggestedContacts] = useState<UserProfile[]>(STARTER_INBOX_PEERS);

  const [activeNotifCategory, setActiveNotifCategory] = useState<NotificationCategory | null>(null);
  const [activePeerUid, setActivePeerUid] = useState<string | null>(initialChatUser?.uid || null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [myStories, setMyStories] = useState<UserStoryItem[]>(() => getActiveStories(currentUser.uid));
  const [activeStoryPreview, setActiveStoryPreview] = useState<{
    title: string;
    username: string;
    imageUrl: string;
    videoUrl?: string;
    caption?: string;
    peerUid?: string;
  } | null>(null);
  const [shareLogs, setShareLogs] = useState<InboxShareLogItem[]>(() => getInboxShareLogs(currentUser.uid));
  const [wallpaperUrl, setWallpaperUrl] = useState<string | null>(null);
  const [wallpaperMenuOpen, setWallpaperMenuOpen] = useState(false);
  const wallpaperInputRef = useRef<HTMLInputElement | null>(null);

  useBackHandler(Boolean(activeStoryPreview), () => setActiveStoryPreview(null), 55);
  useBackHandler(wallpaperMenuOpen, () => setWallpaperMenuOpen(false), 50);
  useBackHandler(composeOpen, () => setComposeOpen(false), 50);
  useBackHandler(Boolean(activeNotifCategory), () => setActiveNotifCategory(null), 45);
  useBackHandler(Boolean(activePeerUid), () => setActivePeerUid(null), 35);
  useBackHandler(
    searchOpen,
    () => {
      setSearchOpen(false);
      setSearchQuery('');
    },
    30
  );

  useEffect(() => {
    let active = true;
    const syncWallpaper = () => {
      getInboxWallpaperUrl(currentUser.uid).then((url) => {
        if (active) setWallpaperUrl(url);
      });
    };
    syncWallpaper();
    window.addEventListener(INBOX_WALLPAPER_UPDATED_EVENT, syncWallpaper);
    return () => {
      active = false;
      window.removeEventListener(INBOX_WALLPAPER_UPDATED_EVENT, syncWallpaper);
    };
  }, [currentUser.uid]);

  useEffect(() => {
    if (initialChatUser) {
      setPeerProfiles((prev) => ({ ...prev, [initialChatUser.uid]: initialChatUser }));
      setActivePeerUid(initialChatUser.uid);
    }
  }, [initialChatUser?.uid]);

  useEffect(() => {
    getBlockedUserIds(currentUser.uid).then(setBlockedIds);
    getUserFollowingIds(currentUser.uid).then(setFollowingIds);
    fetchSuggestedUsers(currentUser.uid, 15).then((users) => {
      const mergedMap = new Map<string, UserProfile>();
      STARTER_INBOX_PEERS.forEach((p) => mergedMap.set(p.uid, p));
      users.forEach((u) => mergedMap.set(u.uid, u));
      const all = Array.from(mergedMap.values()).filter((u) => u.uid !== currentUser.uid);
      setSuggestedContacts(all);
      setPeerProfiles((prev) => {
        const next = { ...prev };
        all.forEach((u) => {
          next[u.uid] = u;
        });
        return next;
      });
    });

    const unsubThreads = observeChatThreads(currentUser.uid, setThreads);
    const unsubNotifs = observeNotifications(currentUser.uid, setNotifications);
    const syncStories = () => setMyStories(getActiveStories(currentUser.uid));
    const syncLogs = () => setShareLogs(getInboxShareLogs(currentUser.uid));
    const syncRead = () => setReadNotifIds(getReadNotificationIds(currentUser.uid));

    window.addEventListener(STORIES_UPDATED_EVENT, syncStories);
    window.addEventListener(INBOX_LOGS_UPDATED_EVENT, syncLogs);
    window.addEventListener(LOCAL_NOTIFS_UPDATED_EVENT, syncRead);

    return () => {
      unsubThreads();
      unsubNotifs();
      window.removeEventListener(STORIES_UPDATED_EVENT, syncStories);
      window.removeEventListener(INBOX_LOGS_UPDATED_EVENT, syncLogs);
      window.removeEventListener(LOCAL_NOTIFS_UPDATED_EVENT, syncRead);
    };
  }, [currentUser.uid]);

  useEffect(() => {
    const missingUids = threads
      .map((th) => th.participantIds.find((id) => id !== currentUser.uid))
      .filter((id): id is string => Boolean(id && !peerProfiles[id]));
    if (missingUids.length === 0) return;

    Promise.all(missingUids.map((uid) => fetchUserProfile(uid))).then((results) => {
      setPeerProfiles((prev) => {
        const next = { ...prev };
        results.forEach((prof) => {
          if (prof) next[prof.uid] = prof;
        });
        return next;
      });
    });
  }, [threads, currentUser.uid]);

  useEffect(() => {
    if (!activePeerUid) {
      setMessages([]);
      return;
    }
    let active = true;
    let unsub = () => {};
    import('../services/firestoreService').then(({ observeDirectMessages }) => {
      if (!active) return;
      unsub = observeDirectMessages(currentUser.uid, activePeerUid, setMessages);
    });
    return () => {
      active = false;
      unsub();
    };
  }, [currentUser.uid, activePeerUid]);

  const handleSaveNote = () => {
    const clean = noteInput.trim().slice(0, 40);
    if (!clean) return;
    setUserNote(clean);
    localStorage.setItem(noteKey, clean);
    setEditingNote(false);
    onNotify('Note updated!');
  };

  const handleBlock = async (targetUid: string) => {
    await blockUser(currentUser.uid, targetUid);
    setBlockedIds((prev) => new Set(prev).add(targetUid));
    setActivePeerUid(null);
    onNotify(t.blockUser);
  };

  const handleToggleFollow = async (targetUid: string, username?: string) => {
    const next = await toggleFollowCreator(currentUser, targetUid);
    setFollowingIds((prev) => {
      const s = new Set(prev);
      if (next) s.add(targetUid);
      else s.delete(targetUid);
      return s;
    });
    if (username) {
      onNotify(next ? `Following @${username}` : `Unfollowed @${username}`);
    }
  };

  const handleMarkAllRead = (ids: string[]) => {
    const updated = markNotificationsRead(currentUser.uid, ids);
    setReadNotifIds(new Set(updated));
  };

  const handleWallpaperUpload = async (file: File) => {
    setWallpaperMenuOpen(false);
    if (!file.type.startsWith('image/')) {
      onNotify('Please select an image file for your Inbox background.');
      return;
    }
    const url = await saveInboxWallpaper(currentUser.uid, file);
    if (url) {
      setWallpaperUrl(url);
      onNotify('Inbox background updated!');
    }
  };

  const handleResetWallpaper = async () => {
    setWallpaperMenuOpen(false);
    await clearInboxWallpaper(currentUser.uid);
    setWallpaperUrl(null);
    onNotify('Inbox background reset to default.');
  };

  const unreadCounts = useMemo(
    () => countUnreadByCategory(notifications, readNotifIds),
    [notifications, readNotifIds]
  );

  const visibleThreads = useMemo(() => {
    return threads.filter((th) => {
      const other = th.participantIds.find((id) => id !== currentUser.uid);
      if (!other || blockedIds.has(other)) return false;
      if (!searchQuery.trim()) return true;
      const peer = peerProfiles[other];
      const hay = `${peer?.username || ''} ${peer?.displayName || ''} ${other} ${th.lastMessage}`.toLowerCase();
      return hay.includes(searchQuery.trim().toLowerCase());
    });
  }, [threads, currentUser.uid, blockedIds, searchQuery, peerProfiles]);

  const activeContactsForCompose = useMemo(() => {
    const nonBlocked = suggestedContacts.filter((u) => !blockedIds.has(u.uid));
    return filterInboxItems(
      nonBlocked.map((u) => ({ ...u, subtitle: u.bio || '' })),
      composeQuery
    );
  }, [suggestedContacts, blockedIds, composeQuery]);

  const activeNowPeers = useMemo(() => {
    const map = new Map<string, StarterInboxPeer>();
    STARTER_INBOX_PEERS.forEach((p) => {
      if (!blockedIds.has(p.uid)) map.set(p.uid, p);
    });
    Object.values(peerProfiles).forEach((p) => {
      if (p.uid !== currentUser.uid && !blockedIds.has(p.uid) && !map.has(p.uid)) {
        map.set(p.uid, {
          ...p,
          isActiveNow: true,
          storyThumbUrl: p.coverUrl || p.avatarUrl || STARTER_VISUALS.colombo,
          storyCaption: `Active now · Tap to chat with @${p.username}`,
        });
      }
    });
    return Array.from(map.values());
  }, [peerProfiles, blockedIds, currentUser.uid]);

  if (activePeerUid) {
    return (
      <div className="relative h-full w-full bg-black text-white flex flex-col overflow-hidden pb-16 md:pb-0">
        {wallpaperUrl && (
          <>
            <img
              src={wallpaperUrl}
              alt=""
              aria-hidden="true"
              className="absolute inset-0 w-full h-full object-cover pointer-events-none select-none z-0"
            />
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-gradient-to-b from-black/20 via-transparent to-black/25 pointer-events-none z-0"
            />
          </>
        )}
        <div className="relative z-10 flex-1 flex flex-col h-full overflow-hidden">
          <InboxChatView
            currentUser={currentUser}
            peerUid={activePeerUid}
            peerProfile={peerProfiles[activePeerUid] || null}
            messages={messages}
            messagePlaceholder={t.messagePlaceholder}
            sendLabel={t.send}
            blockLabel={t.blockUser}
            hasWallpaper={Boolean(wallpaperUrl)}
            onBack={() => setActivePeerUid(null)}
            onBlock={handleBlock}
            onSendMessage={async (text, extras) => {
              await sendDirectMessage(currentUser.uid, activePeerUid, text, extras);
            }}
            onOpenReel={onOpenReel}
            onNotify={onNotify}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="relative h-full w-full bg-black text-white flex flex-col overflow-hidden pb-16 md:pb-0">
      {/* Full-Screen Custom Inbox Background Wallpaper Layer */}
      {wallpaperUrl && (
        <>
          <img
            src={wallpaperUrl}
            alt="Inbox background wallpaper"
            data-testid="inbox-custom-wallpaper"
            className="absolute inset-0 w-full h-full object-cover pointer-events-none select-none z-0"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-b from-black/20 via-transparent to-black/25 pointer-events-none z-0"
          />
        </>
      )}

      <input
        ref={wallpaperInputRef}
        type="file"
        accept="image/*"
        aria-label="Upload Inbox wallpaper"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) handleWallpaperUpload(file);
          e.target.value = '';
        }}
      />

      {/* Top TikTok Inbox Header */}
      <header
        className={`relative z-20 px-4 py-3 border-b flex items-center justify-between shrink-0 ${
          wallpaperUrl ? 'bg-transparent border-white/15' : 'bg-black border-white/10'
        }`}
      >
        <button
          type="button"
          onClick={() => {
            setComposeQuery('');
            setComposeOpen(true);
          }}
          aria-label="New message"
          title="Add friends & new message"
          className="min-h-[44px] min-w-[44px] rounded-full hover:bg-white/15 flex items-center justify-center text-white cursor-pointer transition-colors drop-shadow-[0_1px_3px_rgba(0,0,0,0.95)]"
        >
          <UserPlus className="w-5 h-5" />
        </button>

        <h1 className="font-display text-base font-extrabold tracking-tight text-white [text-shadow:0_1px_4px_rgba(0,0,0,0.95)]">
          {t.navInbox}
        </h1>

        <div className="relative flex items-center gap-1">
          <button
            type="button"
            onClick={() => setWallpaperMenuOpen((v) => !v)}
            aria-label="Inbox wallpaper"
            title="Customize Inbox background"
            className={`min-h-[44px] min-w-[44px] rounded-full flex items-center justify-center transition-colors cursor-pointer drop-shadow-[0_1px_3px_rgba(0,0,0,0.95)] ${
              wallpaperUrl ? 'text-[#20D5EC] hover:bg-white/15' : 'text-white hover:bg-white/10'
            }`}
          >
            <ImagePlus className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={() => {
              setWallpaperMenuOpen(false);
              setSearchOpen((s) => !s);
            }}
            aria-label="Search inbox"
            className="min-h-[44px] min-w-[44px] rounded-full hover:bg-white/15 flex items-center justify-center text-white cursor-pointer transition-colors drop-shadow-[0_1px_3px_rgba(0,0,0,0.95)]"
          >
            <Search className="w-5 h-5" />
          </button>

          {wallpaperMenuOpen && (
            <div className="absolute right-0 top-12 w-56 bg-[#141418]/95 backdrop-blur-lg border border-white/15 rounded-2xl p-2 shadow-2xl space-y-1 z-40">
              <button
                type="button"
                onClick={() => wallpaperInputRef.current?.click()}
                className="w-full px-3 py-2.5 rounded-xl hover:bg-white/10 text-xs font-semibold text-white flex items-center gap-2.5 text-left cursor-pointer"
              >
                <ImagePlus className="w-4 h-4 text-[#20D5EC] shrink-0" />
                <span>Choose wallpaper photo</span>
              </button>
              {wallpaperUrl && (
                <button
                  type="button"
                  onClick={handleResetWallpaper}
                  className="w-full px-3 py-2.5 rounded-xl hover:bg-white/10 text-xs font-semibold text-rose-300 flex items-center gap-2.5 text-left cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4 shrink-0" />
                  <span>Reset to default</span>
                </button>
              )}
            </div>
          )}
        </div>
      </header>

      {/* Expandable Search Input */}
      {searchOpen && (
        <div
          className={`relative z-10 px-4 py-2.5 border-b border-white/15 flex items-center gap-2.5 shrink-0 ${
            wallpaperUrl ? 'bg-black/25 backdrop-blur-sm' : 'bg-[#0D0D10]'
          }`}
        >
          <Search className="w-4 h-4 text-white/80 shrink-0" />
          <input
            type="text"
            autoFocus
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search messages, creators, or activities..."
            className="flex-1 bg-transparent text-sm text-white placeholder:text-white/70 focus:outline-none [text-shadow:0_1px_3px_rgba(0,0,0,0.9)]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="text-white/80 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      )}

      {/* Main Inbox Feed */}
      <div className="relative z-10 flex-1 overflow-y-auto px-4 pt-6 pb-4 space-y-5 max-w-2xl w-full mx-auto">
        {/* Horizontal Stories & Active Now Avatar Bar */}
        <section aria-label="Stories and Active Now" className="bg-transparent">
          <div className="flex gap-3 overflow-x-auto no-scrollbar pt-7 pb-1">
            {/* User Note / Story */}
            <div className="flex flex-col items-center gap-1.5 shrink-0 w-[96px]">
              <div className="relative flex items-center justify-center">
                <button
                  type="button"
                  onClick={() => setEditingNote(true)}
                  className={`absolute -top-7 left-1/2 -translate-x-1/2 z-20 px-2 py-0.5 rounded-full border text-white font-medium text-[10px] shadow-md whitespace-nowrap max-w-[78px] truncate cursor-pointer ${
                    wallpaperUrl
                      ? 'bg-black/45 backdrop-blur-xs border-white/25 hover:bg-black/60'
                      : 'bg-[#1C1C22] border-white/15 hover:bg-[#25252D]'
                  }`}
                >
                  {userNote}
                </button>
                <img
                  src={currentUser.avatarUrl || STARTER_VISUALS.avatar}
                  alt={currentUser.username}
                  referrerPolicy="no-referrer"
                  onClick={() => {
                    if (myStories.length > 0) {
                      setActiveStoryPreview({
                        title: 'Your Active Story',
                        username: currentUser.username,
                        imageUrl: myStories[0].thumbnailUrl || STARTER_VISUALS.colombo,
                        videoUrl: myStories[0].videoUrl,
                        caption: myStories[0].caption,
                      });
                    } else {
                      setEditingNote(true);
                    }
                  }}
                  className={`w-16 h-16 rounded-full object-cover border-2 bg-zinc-900 cursor-pointer shadow-md ${
                    myStories.length > 0 ? 'border-[#20D5EC] ring-2 ring-[#FE2C55]' : 'border-white/35'
                  }`}
                />
                <button
                  type="button"
                  onClick={() => setEditingNote(true)}
                  aria-label="Edit note"
                  className="absolute bottom-0 right-0 w-6 h-6 rounded-full bg-[#20D5EC] text-black flex items-center justify-center border-2 border-black cursor-pointer shadow"
                >
                  <Plus className="w-3.5 h-3.5 stroke-[3]" />
                </button>
              </div>
              <span
                className={`text-xs font-medium whitespace-nowrap ${
                  wallpaperUrl ? 'text-white/95 [text-shadow:0_1px_4px_rgba(0,0,0,0.95)]' : 'text-[#A1A1AA]'
                }`}
              >
                {myStories.length > 0 ? `Story (${myStories.length})` : 'Create'}
              </span>
            </div>

            {/* Active Now / Stories Friends */}
            {activeNowPeers.map((peer) => (
              <div key={peer.uid} className="flex flex-col items-center gap-1.5 shrink-0 w-[96px]">
                <div className="relative flex items-center justify-center">
                  {peer.noteText && (
                    <span
                      className={`absolute -top-7 left-1/2 -translate-x-1/2 z-20 px-2 py-0.5 rounded-full border text-white/95 font-medium text-[10px] whitespace-nowrap max-w-[78px] truncate shadow-md ${
                        wallpaperUrl ? 'bg-black/45 backdrop-blur-xs border-white/25' : 'bg-[#1C1C22] border-white/15'
                      }`}
                    >
                      {peer.noteText}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      setActiveStoryPreview({
                        title: peer.displayName,
                        username: peer.username,
                        imageUrl: peer.storyThumbUrl || peer.avatarUrl,
                        caption: peer.storyCaption,
                        peerUid: peer.uid,
                      })
                    }
                    className="p-[2.5px] rounded-full bg-gradient-to-tr from-[#FE2C55] via-purple-500 to-[#20D5EC] cursor-pointer block hover:scale-105 transition-transform shadow-md"
                  >
                    <img
                      src={peer.avatarUrl || STARTER_VISUALS.avatar}
                      alt={peer.username}
                      referrerPolicy="no-referrer"
                      className="w-[60px] h-[60px] rounded-full object-cover border-2 border-black bg-zinc-900"
                    />
                  </button>
                  {peer.isActiveNow && (
                    <span className="absolute bottom-0.5 right-0.5 w-3.5 h-3.5 rounded-full bg-emerald-500 border-2 border-black" />
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setActivePeerUid(peer.uid)}
                  className="text-xs text-white font-medium max-w-[74px] truncate hover:text-[#20D5EC] cursor-pointer [text-shadow:0_1px_4px_rgba(0,0,0,0.95)]"
                >
                  {peer.displayName.split(' ')[0]}
                </button>
              </div>
            ))}
          </div>
        </section>

        {/* Note Editor Card */}
        {editingNote && (
          <div className="bg-[#141418] border border-white/15 rounded-2xl p-4 space-y-3">
            <p className="text-xs font-bold text-white">Share a quick note with followers</p>
            <input
              type="text"
              value={noteInput}
              onChange={(e) => setNoteInput(e.target.value)}
              maxLength={40}
              placeholder="What's on your mind?"
              className="w-full min-h-[42px] bg-black border border-white/20 rounded-xl px-3 text-sm text-white focus:outline-none focus:border-[#20D5EC]"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingNote(false)}
                className="min-h-[38px] px-3 text-xs text-[#A1A1AA] hover:text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveNote}
                className="min-h-[38px] px-4 bg-[#FE2C55] hover:bg-[#E51937] text-white text-xs font-bold rounded-xl cursor-pointer"
              >
                Post note
              </button>
            </div>
          </div>
        )}

        {/* TikTok Notification Categories (New Followers, Activity, System Notifications) */}
        <section
          className="space-y-1 bg-transparent"
          aria-label="Notification categories"
        >
          {/* 1. New followers (Blue icon) */}
          <button
            type="button"
            onClick={() => setActiveNotifCategory('FOLLOWERS')}
            className="w-full hover:bg-white/10 rounded-2xl px-2 py-2.5 flex items-center justify-between gap-3 cursor-pointer transition-colors text-left"
          >
            <div className="flex items-center gap-3.5 flex-1 min-w-0">
              <div className="w-12 h-12 rounded-full bg-[#20D5EC] flex items-center justify-center text-white shrink-0 shadow-md">
                <Users className="w-6 h-6" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-bold text-white truncate [text-shadow:0_1px_4px_rgba(0,0,0,0.95)]">
                  New followers
                </p>
                <p className="text-xs text-white/90 truncate [text-shadow:0_1px_4px_rgba(0,0,0,0.95)]">
                  {unreadCounts.FOLLOWERS > 0
                    ? `${unreadCounts.FOLLOWERS} new follower${unreadCounts.FOLLOWERS > 1 ? 's' : ''}`
                    : 'View everyone following you'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0 drop-shadow-[0_1px_3px_rgba(0,0,0,0.95)]">
              {unreadCounts.FOLLOWERS > 0 && (
                <span className="min-w-[22px] h-[22px] px-1.5 rounded-full bg-[#FE2C55] text-white text-[11px] font-bold flex items-center justify-center tabular-nums">
                  {unreadCounts.FOLLOWERS}
                </span>
              )}
              <ChevronRight className="w-4 h-4 text-white/80" />
            </div>
          </button>

          {/* 2. Activity / Likes & Comments (Pink icon) */}
          <button
            type="button"
            onClick={() => setActiveNotifCategory('ACTIVITY')}
            className="w-full hover:bg-white/10 rounded-2xl px-2 py-2.5 flex items-center justify-between gap-3 cursor-pointer transition-colors text-left"
          >
            <div className="flex items-center gap-3.5 flex-1 min-w-0">
              <div className="w-12 h-12 rounded-full bg-[#FE2C55] flex items-center justify-center text-white shrink-0 shadow-md">
                <Heart className="w-6 h-6 fill-white" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-bold text-white truncate [text-shadow:0_1px_4px_rgba(0,0,0,0.95)]">
                  Activity
                </p>
                <p className="text-xs text-white/90 truncate [text-shadow:0_1px_4px_rgba(0,0,0,0.95)]">
                  {unreadCounts.ACTIVITY > 0
                    ? `${unreadCounts.ACTIVITY} new likes, comments & mentions`
                    : 'Likes, comments, and @mentions'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0 drop-shadow-[0_1px_3px_rgba(0,0,0,0.95)]">
              {unreadCounts.ACTIVITY > 0 && (
                <span className="min-w-[22px] h-[22px] px-1.5 rounded-full bg-[#FE2C55] text-white text-[11px] font-bold flex items-center justify-center tabular-nums">
                  {unreadCounts.ACTIVITY}
                </span>
              )}
              <ChevronRight className="w-4 h-4 text-white/80" />
            </div>
          </button>

          {/* 3. System notifications (Dark icon) */}
          <button
            type="button"
            onClick={() => setActiveNotifCategory('SYSTEM')}
            className="w-full hover:bg-white/10 rounded-2xl px-2 py-2.5 flex items-center justify-between gap-3 cursor-pointer transition-colors text-left"
          >
            <div className="flex items-center gap-3.5 flex-1 min-w-0">
              <div className="w-12 h-12 rounded-full bg-[#1C1C22]/90 border border-white/25 flex items-center justify-center text-white shrink-0 shadow-md">
                <InboxIcon className="w-5 h-5" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-bold text-white truncate [text-shadow:0_1px_4px_rgba(0,0,0,0.95)]">
                  System notifications
                </p>
                <p className="text-xs text-white/90 truncate [text-shadow:0_1px_4px_rgba(0,0,0,0.95)]">
                  Official SL TIKTOK updates & rewards
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0 drop-shadow-[0_1px_3px_rgba(0,0,0,0.95)]">
              {unreadCounts.SYSTEM > 0 && (
                <span className="min-w-[22px] h-[22px] px-1.5 rounded-full bg-[#FE2C55] text-white text-[11px] font-bold flex items-center justify-center tabular-nums">
                  {unreadCounts.SYSTEM}
                </span>
              )}
              <ChevronRight className="w-4 h-4 text-white/80" />
            </div>
          </button>
        </section>

        {/* Direct Messages Section */}
        <section
          className="space-y-2 pt-3 border-t border-white/15 bg-transparent"
          aria-label="Direct messages"
        >
          <div className="flex items-center justify-between px-1">
            <p className="text-xs font-bold uppercase tracking-wider text-white/90 [text-shadow:0_1px_4px_rgba(0,0,0,0.95)]">
              Messages
            </p>
            <button
              type="button"
              onClick={() => setComposeOpen(true)}
              className="text-xs font-semibold text-[#20D5EC] hover:underline flex items-center gap-1 cursor-pointer [text-shadow:0_1px_4px_rgba(0,0,0,0.95)]"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>New chat</span>
            </button>
          </div>

          {visibleThreads.length === 0 && shareLogs.length === 0 ? (
            <div
              className={`rounded-2xl border p-8 text-center space-y-2.5 ${
                wallpaperUrl ? 'bg-transparent border-white/20' : 'bg-[#121216] border-white/10'
              }`}
            >
              <MessageSquare className="w-9 h-9 mx-auto text-white/75 drop-shadow-[0_1px_3px_rgba(0,0,0,0.95)]" />
              <p className="text-sm text-white font-semibold [text-shadow:0_1px_4px_rgba(0,0,0,0.95)]">
                No messages found
              </p>
              <p className="text-xs text-white/85 [text-shadow:0_1px_4px_rgba(0,0,0,0.95)]">
                Tap the Add Friends icon at the top or pick an active creator to chat.
              </p>
            </div>
          ) : (
            <div className="space-y-1">
              {visibleThreads.map((th) => {
                const otherUid = th.participantIds.find((id) => id !== currentUser.uid) || '';
                const peer = peerProfiles[otherUid];
                return (
                  <div
                    key={th.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => setActivePeerUid(otherUid)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') setActivePeerUid(otherUid);
                    }}
                    className="w-full hover:bg-white/10 rounded-2xl px-2 py-2.5 flex items-center justify-between gap-3 cursor-pointer transition-colors group"
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <div className="relative shrink-0">
                        <img
                          src={peer?.avatarUrl || STARTER_VISUALS.avatar}
                          alt={peer?.username || otherUid}
                          referrerPolicy="no-referrer"
                          className="w-12 h-12 rounded-full object-cover border border-white/25 bg-zinc-900 shadow-md"
                        />
                        <span className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-emerald-500 border-2 border-black" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-bold text-white truncate [text-shadow:0_1px_4px_rgba(0,0,0,0.95)]">
                          {peer?.displayName || `@${peer?.username || otherUid.slice(0, 8)}`}
                        </p>
                        <p className="text-xs text-white/90 truncate mt-0.5 [text-shadow:0_1px_4px_rgba(0,0,0,0.95)]">
                          {th.lastMessage}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5 shrink-0">
                      <span className="text-[11px] text-white/80 [text-shadow:0_1px_4px_rgba(0,0,0,0.95)]">
                        Active
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setActivePeerUid(otherUid);
                        }}
                        aria-label={`Open chat with @${peer?.username || otherUid}`}
                        className={`w-9 h-9 rounded-full flex items-center justify-center text-white transition-colors cursor-pointer ${
                          wallpaperUrl
                            ? 'bg-white/15 backdrop-blur-xs border border-white/25 group-hover:bg-[#FE2C55]'
                            : 'bg-[#18181F] group-hover:bg-[#FE2C55]'
                        }`}
                      >
                        <Camera className="w-4 h-4 drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]" />
                      </button>
                    </div>
                  </div>
                );
              })}

              {visibleThreads.length === 0 &&
                shareLogs.map((log) => (
                  <button
                    key={log.id}
                    type="button"
                    onClick={() => setActivePeerUid(log.peerUid)}
                    className="w-full hover:bg-white/10 rounded-2xl px-2 py-2.5 flex items-center justify-between gap-3 cursor-pointer transition-colors text-left"
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <img
                        src={log.peerAvatarUrl || STARTER_VISUALS.avatar}
                        alt={log.peerUsername}
                        referrerPolicy="no-referrer"
                        className="w-12 h-12 rounded-full object-cover border border-white/25 bg-zinc-900 shrink-0 shadow-md"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-bold text-white truncate [text-shadow:0_1px_4px_rgba(0,0,0,0.95)]">
                          @{log.peerUsername}
                        </p>
                        <p className="text-xs text-white/90 truncate mt-0.5 [text-shadow:0_1px_4px_rgba(0,0,0,0.95)]">
                          Sent: {log.message}
                        </p>
                      </div>
                    </div>
                  </button>
                ))}
            </div>
          )}
        </section>
      </div>

      {/* Detailed Notification Category Modal */}
      {activeNotifCategory && (
        <InboxNotifListModal
          category={activeNotifCategory}
          notifications={notifications}
          readIds={readNotifIds}
          followingIds={followingIds}
          peerProfiles={peerProfiles}
          onMarkAllRead={handleMarkAllRead}
          onToggleFollow={handleToggleFollow}
          onOpenChat={(uid) => {
            setActiveNotifCategory(null);
            setActivePeerUid(uid);
          }}
          onOpenReel={onOpenReel}
          onClose={() => setActiveNotifCategory(null)}
        />
      )}

      {/* New Message Compose Modal */}
      {composeOpen && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setComposeOpen(false);
          }}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="w-full max-w-md bg-[#141418] border border-white/15 rounded-t-3xl sm:rounded-3xl p-5 space-y-4 max-h-[82vh] flex flex-col">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <h3 className="font-display text-base font-bold text-white">New message</h3>
              <button
                type="button"
                onClick={() => setComposeOpen(false)}
                aria-label="Close new message"
                className="w-9 h-9 rounded-full hover:bg-white/10 flex items-center justify-center text-[#A1A1AA] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center gap-2 bg-black border border-white/15 rounded-xl px-3 min-h-[42px]">
              <Search className="w-4 h-4 text-[#A1A1AA] shrink-0" />
              <input
                type="text"
                autoFocus
                value={composeQuery}
                onChange={(e) => setComposeQuery(e.target.value)}
                placeholder="Search creators by @username or name..."
                className="flex-1 bg-transparent text-sm text-white placeholder:text-[#A1A1AA] focus:outline-none"
              />
            </div>

            <div className="flex-1 overflow-y-auto space-y-1.5">
              {activeContactsForCompose.length === 0 ? (
                <p className="py-8 text-center text-xs text-[#A1A1AA]">No creators match your search.</p>
              ) : (
                activeContactsForCompose.map((contact) => (
                  <button
                    key={contact.uid}
                    type="button"
                    onClick={() => {
                      setPeerProfiles((prev) => ({ ...prev, [contact.uid]: contact }));
                      setComposeOpen(false);
                      setActivePeerUid(contact.uid);
                    }}
                    className="w-full p-2.5 rounded-xl hover:bg-white/5 flex items-center justify-between gap-3 cursor-pointer text-left"
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <img
                        src={contact.avatarUrl || STARTER_VISUALS.avatar}
                        alt={contact.username}
                        referrerPolicy="no-referrer"
                        className="w-10 h-10 rounded-full object-cover bg-zinc-900 shrink-0"
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-white truncate">{contact.displayName}</p>
                        <p className="text-xs text-[#A1A1AA] truncate">@{contact.username}</p>
                      </div>
                    </div>
                    <span className="px-3 py-1 rounded-full bg-[#FE2C55] text-white text-xs font-bold shrink-0">
                      Chat
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Active Story Viewer Modal */}
      {activeStoryPreview && (
        <div className="fixed inset-0 z-50 bg-black/95 flex items-center justify-center p-4">
          <div className="relative w-full max-w-sm aspect-[9/16] rounded-3xl overflow-hidden bg-black border border-white/15 shadow-2xl">
            {activeStoryPreview.videoUrl && !activeStoryPreview.videoUrl.startsWith('reel://') ? (
              <video
                src={activeStoryPreview.videoUrl}
                autoPlay
                loop
                playsInline
                controls
                className="w-full h-full object-cover"
              />
            ) : (
              <img
                src={activeStoryPreview.imageUrl || STARTER_VISUALS.colombo}
                alt={activeStoryPreview.caption || activeStoryPreview.title}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            )}
            <div className="absolute top-0 left-0 right-0 p-4 bg-gradient-to-b from-black/80 to-transparent flex items-center justify-between">
              <div>
                <p className="text-xs font-bold text-white">{activeStoryPreview.title}</p>
                <p className="text-[11px] text-white/75">@{activeStoryPreview.username}</p>
              </div>
              <button
                type="button"
                onClick={() => setActiveStoryPreview(null)}
                aria-label="Close story"
                className="w-9 h-9 rounded-full bg-black/60 flex items-center justify-center text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="absolute bottom-4 left-4 right-4 space-y-2.5">
              {activeStoryPreview.caption && (
                <div className="p-3 rounded-xl bg-black/65 backdrop-blur-sm">
                  <p className="text-xs text-white line-clamp-2">{activeStoryPreview.caption}</p>
                </div>
              )}
              {activeStoryPreview.peerUid && (
                <button
                  type="button"
                  onClick={() => {
                    const target = activeStoryPreview.peerUid!;
                    setActiveStoryPreview(null);
                    setActivePeerUid(target);
                  }}
                  className="w-full min-h-[42px] bg-[#FE2C55] hover:bg-[#E51937] text-white text-xs font-bold rounded-xl cursor-pointer"
                >
                  Reply to @{activeStoryPreview.username}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
