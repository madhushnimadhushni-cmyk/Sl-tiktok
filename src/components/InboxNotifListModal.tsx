import { ArrowLeft, Bell, Check, CheckCheck, Heart, MessageCircle, ShieldCheck, UserPlus, Users } from 'lucide-react';
import { AppNotification, NotificationCategory, UserProfile } from '../types';
import { categorizeNotification } from '../utils/inboxHelpers';
import { STARTER_VISUALS } from '../services/firestoreService';

interface InboxNotifListModalProps {
  category: NotificationCategory;
  notifications: AppNotification[];
  readIds: Set<string>;
  followingIds: Set<string>;
  peerProfiles: Record<string, UserProfile>;
  onMarkAllRead: (ids: string[]) => void;
  onToggleFollow: (targetUid: string, username?: string) => void;
  onOpenChat: (uid: string) => void;
  onOpenReel?: (videoId: string) => void;
  onClose: () => void;
}

function formatRelativeTime(ms?: number): string {
  if (!ms) return 'Now';
  const diffMin = Math.max(1, Math.round((Date.now() - ms) / 60000));
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  return `${Math.round(diffHr / 24)}d`;
}

export function InboxNotifListModal({
  category,
  notifications,
  readIds,
  followingIds,
  peerProfiles,
  onMarkAllRead,
  onToggleFollow,
  onOpenChat,
  onOpenReel,
  onClose,
}: InboxNotifListModalProps) {
  const filtered = notifications.filter((item) => categorizeNotification(item) === category);
  const unreadIds = filtered.filter((n) => !n.isRead && !readIds.has(n.id)).map((n) => n.id);

  const meta =
    category === 'FOLLOWERS'
      ? {
          title: 'New followers',
          subtitle: 'People who started following your profile',
          badgeBg: 'bg-[#20D5EC]/20 text-[#20D5EC] border-[#20D5EC]/40',
          icon: <Users className="w-5 h-5 text-[#20D5EC]" />,
          emptyText: 'No new followers yet. Keep posting Sri Lankan reels!',
        }
      : category === 'ACTIVITY'
      ? {
          title: 'Activity',
          subtitle: 'Likes, comments, and @mentions on your videos',
          badgeBg: 'bg-[#FE2C55]/20 text-[#FE2C55] border-[#FE2C55]/40',
          icon: <Heart className="w-5 h-5 text-[#FE2C55] fill-[#FE2C55]" />,
          emptyText: 'No recent likes or comments yet.',
        }
      : {
          title: 'System notifications',
          subtitle: 'Official SL TIKTOK updates & account alerts',
          badgeBg: 'bg-[#1C1C21] text-white border-white/20',
          icon: <Bell className="w-5 h-5 text-white" />,
          emptyText: 'You are up to date with all official updates.',
        };

  return (
    <div className="fixed inset-0 z-50 bg-black flex flex-col text-white">
      <header className="px-4 py-3 border-b border-white/10 flex items-center justify-between bg-[#09090B]">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onClose}
            aria-label="Back to Inbox"
            className="min-h-[44px] min-w-[44px] rounded-full hover:bg-white/10 flex items-center justify-center text-white cursor-pointer"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="flex items-center gap-2.5 min-w-0">
            <div className={`w-9 h-9 rounded-full border flex items-center justify-center shrink-0 ${meta.badgeBg}`}>
              {meta.icon}
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-base font-bold text-white truncate">{meta.title}</h2>
              <p className="text-[11px] text-[#A1A1AA] truncate">{meta.subtitle}</p>
            </div>
          </div>
        </div>

        {unreadIds.length > 0 && (
          <button
            type="button"
            onClick={() => onMarkAllRead(unreadIds)}
            className="min-h-[38px] px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white flex items-center gap-1.5 shrink-0 whitespace-nowrap cursor-pointer"
          >
            <CheckCheck className="w-3.5 h-3.5 text-[#20D5EC]" />
            <span>Mark read</span>
          </button>
        )}
      </header>

      <div className="flex-1 overflow-y-auto p-4 space-y-2 max-w-2xl w-full mx-auto">
        {filtered.length === 0 ? (
          <div className="py-16 text-center space-y-3">
            <div className={`w-14 h-14 mx-auto rounded-2xl border flex items-center justify-center ${meta.badgeBg}`}>
              {meta.icon}
            </div>
            <p className="text-sm text-[#A1A1AA]">{meta.emptyText}</p>
          </div>
        ) : (
          filtered.map((item) => {
            const isRead = Boolean(item.isRead || readIds.has(item.id));
            const peer = peerProfiles[item.actorUid];
            const actorName = item.actorUsername || peer?.username || (category === 'SYSTEM' ? 'SL TIKTOK' : 'creator');
            const avatarUrl =
              item.actorAvatarUrl || peer?.avatarUrl || (category === 'SYSTEM' ? '/pwa-192x192.png' : STARTER_VISUALS.avatar);
            const isFollowing = followingIds.has(item.actorUid);
            const timeMs =
              item.createdAtMs ||
              (((item.createdAt as unknown as { seconds?: number })?.seconds || 0) * 1000) ||
              undefined;

            return (
              <div
                key={item.id}
                onClick={() => {
                  if (!isRead) onMarkAllRead([item.id]);
                  if (category === 'ACTIVITY' && item.targetVideoId && onOpenReel) {
                    onClose();
                    onOpenReel(item.targetVideoId);
                  } else if (category !== 'SYSTEM' && item.actorUid) {
                    onClose();
                    onOpenChat(item.actorUid);
                  }
                }}
                className={`p-3.5 rounded-2xl border transition-colors flex items-center justify-between gap-3 cursor-pointer ${
                  isRead
                    ? 'bg-[#121216]/70 border-white/5 hover:bg-[#18181F]'
                    : 'bg-[#18181F] border-white/15 hover:bg-[#202028]'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <div className="relative shrink-0">
                    <img
                      src={avatarUrl}
                      alt={actorName}
                      referrerPolicy="no-referrer"
                      className="w-11 h-11 rounded-full object-cover border border-white/15 bg-zinc-900"
                    />
                    {!isRead && (
                      <span className="absolute -top-0.5 -right-0.5 w-3 h-3 rounded-full bg-[#FE2C55] border-2 border-[#18181F]" />
                    )}
                  </div>

                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center gap-1.5">
                      <p className="text-sm font-bold text-white truncate">
                        {category === 'SYSTEM' ? item.title : `@${actorName}`}
                      </p>
                      {category === 'SYSTEM' && <ShieldCheck className="w-3.5 h-3.5 text-[#20D5EC] shrink-0" />}
                      <span className="text-[11px] text-[#71717A] shrink-0">· {formatRelativeTime(timeMs)}</span>
                    </div>
                    <p className="text-xs text-[#D4D4D8] line-clamp-2">{item.body}</p>
                  </div>
                </div>

                {category === 'FOLLOWERS' && item.actorUid && item.actorUid !== 'system_sltiktok' && (
                  <div className="flex items-center gap-2 shrink-0" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      onClick={() => onToggleFollow(item.actorUid, actorName)}
                      className={`min-h-[36px] px-3.5 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                        isFollowing
                          ? 'bg-white/10 text-white hover:bg-white/20 border border-white/15'
                          : 'bg-[#FE2C55] text-white hover:bg-[#E51937]'
                      }`}
                    >
                      {isFollowing ? <Check className="w-3.5 h-3.5 text-[#20D5EC]" /> : <UserPlus className="w-3.5 h-3.5" />}
                      <span>{isFollowing ? 'Friends' : 'Follow back'}</span>
                    </button>
                  </div>
                )}

                {category === 'ACTIVITY' && (
                  <div className="flex items-center gap-2 shrink-0">
                    {item.targetVideoThumb ? (
                      <img
                        src={item.targetVideoThumb}
                        alt="Video thumbnail"
                        referrerPolicy="no-referrer"
                        className="w-11 h-14 rounded-lg object-cover border border-white/15 bg-zinc-900"
                      />
                    ) : (
                      <div className="w-9 h-9 rounded-full bg-white/5 flex items-center justify-center text-[#A1A1AA]">
                        <MessageCircle className="w-4 h-4" />
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
