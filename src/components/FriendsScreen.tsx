import { useEffect, useState } from 'react';
import { Search, Phone, Plus } from 'lucide-react';
import {
  fetchSuggestedUsers,
  getUserFollowingIds,
  STARTER_VISUALS,
  toggleFollowCreator,
} from '../services/firestoreService';
import { LanguageCode, UserProfile } from '../types';

interface FriendsScreenProps {
  currentUser: UserProfile | null;
  language: LanguageCode;
  onNotify: (msg: string) => void;
  onOpenSearch: () => void;
  onStartChat?: (user: UserProfile) => void;
  onRequireAuth?: (reason?: string) => void;
}

export function FriendsScreen({
  currentUser,
  onNotify,
  onOpenSearch,
  onStartChat,
  onRequireAuth,
}: FriendsScreenProps) {
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [followingIds, setFollowingIds] = useState<Set<string>>(new Set());
  const [removedIds, setRemovedIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [syncingContacts, setSyncingContacts] = useState(false);

  const loadPeople = async () => {
    setLoading(true);
    try {
      const [suggested, followingSet] = await Promise.all([
        fetchSuggestedUsers(currentUser?.uid || 'guest', 30),
        currentUser ? getUserFollowingIds(currentUser.uid) : Promise.resolve(new Set<string>()),
      ]);
      setUsers(suggested);
      setFollowingIds(followingSet);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPeople();
  }, [currentUser?.uid]);

  const handleFindContacts = async () => {
    setSyncingContacts(true);
    onNotify('Syncing creators from Firestore...');
    try {
      setRemovedIds(new Set());
      await loadPeople();
    } finally {
      setSyncingContacts(false);
    }
  };

  const handleRemove = (uid: string) => {
    setRemovedIds((prev) => new Set(prev).add(uid));
    onNotify('Removed from suggestions');
  };

  const handleToggleFollow = async (targetUser: UserProfile) => {
    if (!currentUser) {
      onRequireAuth?.('Sign in to follow creators');
      return;
    }
    try {
      const nowFollowing = await toggleFollowCreator(currentUser, targetUser.uid);
      setFollowingIds((prev) => {
        const next = new Set(prev);
        if (nowFollowing) next.add(targetUser.uid);
        else next.delete(targetUser.uid);
        return next;
      });
      onNotify(
        nowFollowing
          ? `Following @${targetUser.username}`
          : `Unfollowed @${targetUser.username}`
      );
    } catch {
      onNotify('Unable to update follow status.');
    }
  };

  const visibleUsers = users.filter((u) => !removedIds.has(u.uid));

  return (
    <div className="relative h-full w-full bg-black text-white flex flex-col overflow-hidden pb-20 md:pb-0">
      {/* 1. Top Header */}
      <header className="px-4 py-3 border-b border-white/10 flex items-center justify-between bg-black">
        {/* Left: Small circular user avatar with a cyan '+' badge at the bottom right */}
        <div className="relative w-9 h-9">
          <img
            src={currentUser?.avatarUrl || STARTER_VISUALS.avatar}
            alt={currentUser?.username || 'guest'}
            referrerPolicy="no-referrer"
            className="w-9 h-9 rounded-full object-cover border border-white/20 bg-[#1C1C21]"
          />
          <div className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-[#20D5EC] text-black flex items-center justify-center border border-black shadow">
            <Plus className="w-2.5 h-2.5 stroke-[3]" />
          </div>
        </div>

        {/* Center: Bold white title 'Friends' */}
        <h1 className="font-display text-base font-extrabold tracking-wide text-white">Friends</h1>

        {/* Right: Search magnifying glass icon */}
        <button
          type="button"
          onClick={onOpenSearch}
          aria-label="Search friends"
          className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white cursor-pointer transition-colors"
        >
          <Search className="w-4 h-4" />
        </button>
      </header>

      {/* Main Content scrollable */}
      <div className="flex-1 overflow-y-auto p-4 space-y-6">
        {/* 2. Main Heading */}
        <h2 className="font-display text-xl font-extrabold text-white tracking-tight leading-snug">
          Follow people you know to view their posts
        </h2>

        {/* 3. Contacts Sync Row */}
        <div className="bg-[#141418] border border-white/10 rounded-2xl p-4 flex flex-col gap-3">
          <div className="flex items-center gap-3.5">
            {/* Left: Large circular bright green icon (#00e676) with a white phone handset symbol */}
            <div className="w-12 h-12 rounded-full bg-[#00e676] flex items-center justify-center text-black shadow-lg shrink-0">
              <Phone className="w-6 h-6 fill-black text-black" />
            </div>

            {/* Right side content: Title 'Contacts', subtitle 'Find your contacts' */}
            <div className="flex-1 min-w-0">
              <p className="font-display text-base font-bold text-white">Contacts</p>
              <p className="text-xs text-[#A1A1AA]">Find your contacts</p>
            </div>
          </div>

          {/* Below it a full-width vibrant pink/red rounded button (#fe2c55) saying 'Find' */}
          <button
            type="button"
            onClick={handleFindContacts}
            disabled={syncingContacts}
            className="w-full py-2.5 bg-[#FE2C55] hover:bg-[#E51937] disabled:opacity-60 text-white font-bold text-sm rounded-xl transition-colors cursor-pointer shadow-md text-center"
          >
            {syncingContacts ? 'Finding...' : 'Find'}
          </button>
        </div>

        {/* Suggested Users Section Title */}
        <div className="pt-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-[#A1A1AA] px-1">
            People you may know
          </p>
        </div>

        {/* 4. Suggested Users List ('People you may know') */}
        {loading ? (
          <div className="flex justify-center py-12">
            <div className="w-7 h-7 rounded-full border-2 border-[#FE2C55] border-t-transparent animate-spin" />
          </div>
        ) : visibleUsers.length === 0 ? (
          <div className="text-center py-12 text-[#A1A1AA] text-sm">
            No suggested people found yet. Invite creators to join!
          </div>
        ) : (
          <div className="space-y-4">
            {visibleUsers.map((user) => {
              const isFollowing = followingIds.has(user.uid);
              return (
                <div key={user.uid} className="flex items-center justify-between gap-3">
                  {/* Left profile info */}
                  <button
                    type="button"
                    onClick={() => {
                      if (!currentUser) {
                        onRequireAuth?.('Sign in to message creators');
                        return;
                      }
                      onStartChat?.(user);
                    }}
                    className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer"
                  >
                    <img
                      src={user.avatarUrl || STARTER_VISUALS.avatar}
                      alt={user.displayName}
                      referrerPolicy="no-referrer"
                      className="w-14 h-14 rounded-full object-cover border border-white/15 bg-[#1C1C21] shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="font-display text-sm font-bold text-white truncate">
                        {user.displayName || `@${user.username}`}
                      </p>
                      <p className="text-xs text-[#A1A1AA] truncate mt-0.5">
                        @{user.username} · People you may know
                      </p>
                    </div>
                  </button>

                  {/* Right side-by-side buttons */}
                  <div className="flex items-center gap-2 shrink-0">
                    {/* Left button: Dark gray button (#262626) saying 'Remove' */}
                    <button
                      type="button"
                      onClick={() => handleRemove(user.uid)}
                      className="px-4 py-2 bg-[#262626] hover:bg-[#363636] text-white font-bold text-xs rounded-xl transition-colors cursor-pointer"
                    >
                      Remove
                    </button>

                    {/* Right button: Vibrant pink/red button (#fe2c55) saying 'Follow' or dark gray 'Following' */}
                    <button
                      type="button"
                      onClick={() => handleToggleFollow(user)}
                      className={`px-4 py-2 font-bold text-xs rounded-xl transition-colors cursor-pointer ${
                        isFollowing
                          ? 'bg-[#262626] text-white hover:bg-[#363636]'
                          : 'bg-[#FE2C55] text-white hover:bg-[#E51937]'
                      }`}
                    >
                      {isFollowing ? 'Following' : 'Follow'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
