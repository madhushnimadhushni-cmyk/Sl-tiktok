import { Timestamp } from 'firebase/firestore';
import { AppNotification, ChatMessage, ChatMessageType, ChatThread, UserProfile } from '../types';

export const LOCAL_DM_UPDATED_EVENT = 'sltiktok_local_dm_updated';
export const LOCAL_THREADS_UPDATED_EVENT = 'sltiktok_local_threads_updated';
export const LOCAL_NOTIFS_UPDATED_EVENT = 'sltiktok_local_notifs_updated';

export interface StarterInboxPeer extends UserProfile {
  isActiveNow: boolean;
  storyThumbUrl: string;
  storyCaption: string;
  noteText?: string;
}

export const STARTER_INBOX_PEERS: StarterInboxPeer[] = [
  {
    uid: 'starter_colombo_nights',
    username: 'colombo_nights',
    displayName: 'Colombo Nights',
    bio: 'Galle Face & Lotus Tower reels',
    avatarUrl: '/src/assets/images/sl_colombo_night_1796749677863.jpg',
    coverUrl: '/src/assets/images/sl_colombo_night_1796749677863.jpg',
    role: 'user',
    isPrivate: false,
    isSuspended: false,
    isVerified: true,
    followersCount: 18400,
    followingCount: 210,
    totalLikesCount: 142000,
    createdAt: null,
    isActiveNow: true,
    storyThumbUrl: '/src/assets/images/sl_colombo_night_1796749677863.jpg',
    storyCaption: 'Lotus Tower rooftop lights tonight ✨',
    noteText: 'Colombo tonight 🌃',
  },
  {
    uid: 'starter_galle_horizon',
    username: 'galle_horizon',
    displayName: 'Galle Horizon',
    bio: 'Southern coast sunsets & Fort walks',
    avatarUrl: '/src/assets/images/sl_galle_sunset_1796749676480.jpg',
    coverUrl: '/src/assets/images/sl_galle_sunset_1796749676480.jpg',
    role: 'user',
    isPrivate: false,
    isSuspended: false,
    isVerified: false,
    followersCount: 9250,
    followingCount: 145,
    totalLikesCount: 64300,
    createdAt: null,
    isActiveNow: true,
    storyThumbUrl: '/src/assets/images/sl_galle_sunset_1796749676480.jpg',
    storyCaption: 'Golden hour at Galle Fort 🌊',
    noteText: 'Beach walk 🌅',
  },
  {
    uid: 'starter_kandy_heritage',
    username: 'kandy_heritage',
    displayName: 'Kandy Heritage',
    bio: 'Traditional Ves & drum fusion',
    avatarUrl: '/src/assets/images/sl_kandy_dance_1796749678216.jpg',
    coverUrl: '/src/assets/images/sl_kandy_dance_1796749678216.jpg',
    role: 'user',
    isPrivate: false,
    isSuspended: false,
    isVerified: true,
    followersCount: 24100,
    followingCount: 98,
    totalLikesCount: 215000,
    createdAt: null,
    isActiveNow: true,
    storyThumbUrl: '/src/assets/images/sl_kandy_dance_1796749678216.jpg',
    storyCaption: 'Rehearsal backstage in Kandy 🥁',
  },
  {
    uid: 'starter_lanka_street_xi',
    username: 'lanka_street_xi',
    displayName: 'Lanka Street XI',
    bio: 'Tape ball cricket & street highlights',
    avatarUrl: '/src/assets/images/sl_cricket_street_1796749678331.jpg',
    coverUrl: '/src/assets/images/sl_cricket_street_1796749678331.jpg',
    role: 'user',
    isPrivate: false,
    isSuspended: false,
    isVerified: false,
    followersCount: 7300,
    followingCount: 310,
    totalLikesCount: 41200,
    createdAt: null,
    isActiveNow: true,
    storyThumbUrl: '/src/assets/images/sl_cricket_street_1796749678331.jpg',
    storyCaption: 'Match starts at 5 PM! 🏏',
    noteText: 'Who is playing? 🏏',
  },
  {
    uid: 'starter_kottu_master',
    username: 'kottu_master_lk',
    displayName: 'Kottu Master LK',
    bio: 'Midnight cheese kottu & street eats',
    avatarUrl: '/src/assets/images/sl_kottu_chef_1796749679131.jpg',
    coverUrl: '/src/assets/images/sl_kottu_chef_1796749679131.jpg',
    role: 'user',
    isPrivate: false,
    isSuspended: false,
    isVerified: false,
    followersCount: 15800,
    followingCount: 180,
    totalLikesCount: 98700,
    createdAt: null,
    isActiveNow: false,
    storyThumbUrl: '/src/assets/images/sl_kottu_chef_1796749679131.jpg',
    storyCaption: 'Hot griddle special tonight 🔥',
  },
];

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
}

export function getSeededNotifications(myUid: string): AppNotification[] {
  const key = `sltiktok_local_notifs_v1_${myUid}`;
  const existing = readJson<AppNotification[]>(key, []);
  if (existing.length > 0) return existing;

  const now = Date.now();
  const seeded: AppNotification[] = [
    {
      id: 'notif_follow_1',
      recipientUid: myUid,
      actorUid: 'starter_colombo_nights',
      actorUsername: 'colombo_nights',
      actorAvatarUrl: '/src/assets/images/sl_colombo_night_1796749677863.jpg',
      category: 'FOLLOWERS',
      title: 'New follower',
      body: 'started following you',
      isRead: false,
      createdAtMs: now - 1000 * 60 * 12,
      createdAt: Timestamp.fromMillis(now - 1000 * 60 * 12),
    },
    {
      id: 'notif_follow_2',
      recipientUid: myUid,
      actorUid: 'starter_galle_horizon',
      actorUsername: 'galle_horizon',
      actorAvatarUrl: '/src/assets/images/sl_galle_sunset_1796749676480.jpg',
      category: 'FOLLOWERS',
      title: 'New follower',
      body: 'started following you',
      isRead: false,
      createdAtMs: now - 1000 * 60 * 55,
      createdAt: Timestamp.fromMillis(now - 1000 * 60 * 55),
    },
    {
      id: 'notif_act_1',
      recipientUid: myUid,
      actorUid: 'starter_kandy_heritage',
      actorUsername: 'kandy_heritage',
      actorAvatarUrl: '/src/assets/images/sl_kandy_dance_1796749678216.jpg',
      category: 'ACTIVITY',
      title: 'Liked your video',
      body: 'liked your Colombo reel ❤️',
      targetVideoThumb: '/src/assets/images/sl_colombo_night_1796749677863.jpg',
      isRead: false,
      createdAtMs: now - 1000 * 60 * 18,
      createdAt: Timestamp.fromMillis(now - 1000 * 60 * 18),
    },
    {
      id: 'notif_act_2',
      recipientUid: myUid,
      actorUid: 'starter_lanka_street_xi',
      actorUsername: 'lanka_street_xi',
      actorAvatarUrl: '/src/assets/images/sl_cricket_street_1796749678331.jpg',
      category: 'ACTIVITY',
      title: 'Commented on your video',
      body: 'commented: "Bro that transition is clean 🔥🔥"',
      targetVideoThumb: '/src/assets/images/sl_cricket_street_1796749678331.jpg',
      isRead: false,
      createdAtMs: now - 1000 * 60 * 42,
      createdAt: Timestamp.fromMillis(now - 1000 * 60 * 42),
    },
    {
      id: 'notif_act_3',
      recipientUid: myUid,
      actorUid: 'starter_kottu_master',
      actorUsername: 'kottu_master_lk',
      actorAvatarUrl: '/src/assets/images/sl_kottu_chef_1796749679131.jpg',
      category: 'ACTIVITY',
      title: 'Mentioned you',
      body: 'mentioned you in a comment: "@creator check this sound!"',
      targetVideoThumb: '/src/assets/images/sl_kottu_chef_1796749679131.jpg',
      isRead: false,
      createdAtMs: now - 1000 * 60 * 120,
      createdAt: Timestamp.fromMillis(now - 1000 * 60 * 120),
    },
    {
      id: 'notif_sys_1',
      recipientUid: myUid,
      actorUid: 'system_sltiktok',
      actorUsername: 'SL TIKTOK',
      actorAvatarUrl: '/pwa-192x192.png',
      category: 'SYSTEM',
      title: 'SL TIKTOK Creator Studio',
      body: 'Your account is eligible for Creator Rewards, LIVE Gifts, and PayHere LKR payouts.',
      isRead: false,
      createdAtMs: now - 1000 * 60 * 180,
      createdAt: Timestamp.fromMillis(now - 1000 * 60 * 180),
    },
    {
      id: 'notif_sys_2',
      recipientUid: myUid,
      actorUid: 'system_sltiktok',
      actorUsername: 'SL TIKTOK',
      actorAvatarUrl: '/pwa-192x192.png',
      category: 'SYSTEM',
      title: 'Account & Security Update',
      body: 'Direct messages, voice notes, and 3-minute HD video uploads are now enabled.',
      isRead: true,
      createdAtMs: now - 1000 * 60 * 60 * 24,
      createdAt: Timestamp.fromMillis(now - 1000 * 60 * 60 * 24),
    },
  ];
  writeJson(key, seeded);
  return seeded;
}

export function getReadNotificationIds(myUid: string): Set<string> {
  return new Set(readJson<string[]>(`sltiktok_read_notifs_v1_${myUid}`, []));
}

export function markNotificationsRead(myUid: string, ids: string[]): Set<string> {
  const current = getReadNotificationIds(myUid);
  ids.forEach((id) => current.add(id));
  writeJson(`sltiktok_read_notifs_v1_${myUid}`, Array.from(current));
  window.dispatchEvent(new CustomEvent(LOCAL_NOTIFS_UPDATED_EVENT));
  return current;
}

export function getSeededLocalThreads(myUid: string): ChatThread[] {
  const key = `sltiktok_local_threads_v1_${myUid}`;
  const existing = readJson<ChatThread[]>(key, []);
  if (existing.length > 0) return existing;

  const now = Date.now();
  const initialThreads: ChatThread[] = [
    {
      id: [myUid, 'starter_colombo_nights'].sort().join('_'),
      participantIds: [myUid, 'starter_colombo_nights'].sort(),
      lastMessage: 'Loved your latest Colombo edit! Let’s collab soon 🔥',
      updatedAt: Timestamp.fromMillis(now - 1000 * 60 * 8),
    },
    {
      id: [myUid, 'starter_galle_horizon'].sort().join('_'),
      participantIds: [myUid, 'starter_galle_horizon'].sort(),
      lastMessage: 'Check out this Galle Fort sunset clip 🌅',
      updatedAt: Timestamp.fromMillis(now - 1000 * 60 * 48),
    },
  ];
  writeJson(key, initialThreads);

  // Also seed initial messages for those two starter conversations
  const t1 = initialThreads[0].id;
  writeJson(`sltiktok_local_dm_v1_${t1}`, [
    {
      id: 'seed_msg_1',
      senderId: 'starter_colombo_nights',
      text: 'Ayubowan! Welcome to SL TIKTOK 👋',
      messageType: 'TEXT',
      createdAtMs: now - 1000 * 60 * 14,
      createdAt: Timestamp.fromMillis(now - 1000 * 60 * 14),
    },
    {
      id: 'seed_msg_2',
      senderId: 'starter_colombo_nights',
      text: 'Loved your latest Colombo edit! Let’s collab soon 🔥',
      messageType: 'TEXT',
      createdAtMs: now - 1000 * 60 * 8,
      createdAt: Timestamp.fromMillis(now - 1000 * 60 * 8),
    },
  ]);

  const t2 = initialThreads[1].id;
  writeJson(`sltiktok_local_dm_v1_${t2}`, [
    {
      id: 'seed_msg_3',
      senderId: 'starter_galle_horizon',
      text: 'Check out this Galle Fort sunset clip 🌅',
      messageType: 'VIDEO',
      sharedVideoId: 'starter_galle',
      sharedVideoTitle: 'Golden hour waves rolling past Galle Fort Lighthouse #srilanka',
      sharedVideoThumb: '/src/assets/images/sl_galle_sunset_1796749676480.jpg',
      sharedVideoCreator: 'galle_horizon',
      createdAtMs: now - 1000 * 60 * 48,
      createdAt: Timestamp.fromMillis(now - 1000 * 60 * 48),
    },
  ]);

  return initialThreads;
}

export function getLocalChatThreads(myUid: string): ChatThread[] {
  return getSeededLocalThreads(myUid);
}

export function getLocalDirectMessages(threadId: string): ChatMessage[] {
  return readJson<ChatMessage[]>(`sltiktok_local_dm_v1_${threadId}`, []);
}

export interface SendMessageExtras {
  messageType?: ChatMessageType;
  audioUrl?: string;
  audioDurationMs?: number;
  sharedVideoId?: string;
  sharedVideoTitle?: string;
  sharedVideoThumb?: string;
  sharedVideoCreator?: string;
}

export function saveLocalDirectMessage(
  myUid: string,
  otherUid: string,
  text: string,
  extras: SendMessageExtras = {},
  msgId?: string
): ChatMessage {
  const threadId = [myUid, otherUid].sort().join('_');
  const now = Date.now();
  const message: ChatMessage = {
    id: msgId || `msg_${now}_${Math.random().toString(36).slice(2, 7)}`,
    senderId: myUid,
    text,
    messageType: extras.messageType || 'TEXT',
    audioUrl: extras.audioUrl,
    audioDurationMs: extras.audioDurationMs,
    sharedVideoId: extras.sharedVideoId,
    sharedVideoTitle: extras.sharedVideoTitle,
    sharedVideoThumb: extras.sharedVideoThumb,
    sharedVideoCreator: extras.sharedVideoCreator,
    createdAtMs: now,
    createdAt: Timestamp.fromMillis(now),
  };

  const dmKey = `sltiktok_local_dm_v1_${threadId}`;
  const currentMsgs = readJson<ChatMessage[]>(dmKey, []).filter((m) => m.id !== message.id);
  currentMsgs.push(message);
  writeJson(dmKey, currentMsgs.slice(-120));

  const threadsKey = `sltiktok_local_threads_v1_${myUid}`;
  const currentThreads = getSeededLocalThreads(myUid);
  const previewText =
    extras.messageType === 'VOICE'
      ? '🎤 Voice message'
      : extras.messageType === 'VIDEO'
      ? `🎬 Shared a video: ${extras.sharedVideoTitle?.slice(0, 40) || 'Reel'}`
      : text;

  const updatedThread: ChatThread = {
    id: threadId,
    participantIds: [myUid, otherUid].sort(),
    lastMessage: previewText.slice(0, 500),
    updatedAt: Timestamp.fromMillis(now),
  };
  const nextThreads = [updatedThread, ...currentThreads.filter((t) => t.id !== threadId)].slice(0, 50);
  writeJson(threadsKey, nextThreads);

  window.dispatchEvent(new CustomEvent(LOCAL_DM_UPDATED_EVENT, { detail: { threadId } }));
  window.dispatchEvent(new CustomEvent(LOCAL_THREADS_UPDATED_EVENT));
  return message;
}
