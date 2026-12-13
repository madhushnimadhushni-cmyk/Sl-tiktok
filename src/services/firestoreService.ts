import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  startAt,
  endAt,
  Timestamp,
  Unsubscribe,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { User } from 'firebase/auth';
import {
  auth,
  db,
  DEFAULT_PAYHERE_MERCHANT_ID,
  handleFirestoreError,
  MASTER_OWNER_EMAIL,
  OperationType,
} from '../lib/firebase';
import {
  adjustLocalUserWallet,
  getLocalUserProfileByUid,
  isLocalPreviewUid,
} from './localAuthService';
import {
  appendLocalTransaction,
  getLocalPayoutRequests,
  incrementLocalOwnerTotals,
  LOCAL_MONETIZATION_EVENT,
  saveLocalPayoutRequest,
} from './localMonetizationService';
import { computeCommissionBreakdown } from '../utils/monetizationHelpers';
import { isIdbUrl, saveBlobToIdb } from './indexedDbService';
import {
  addLocalComment,
  deleteLocalPublishedVideo,
  getLocalComments,
  getLocalFollowingIds,
  getLocalLikedCommentIds,
  getLocalLikedVideos,
  getLocalPublishedVideos,
  getLocalReactionsMap,
  getLocalSavedVideoIds,
  getLocalSavedVideos,
  LOCAL_COMMENTS_UPDATED_EVENT,
  LOCAL_VIDEOS_UPDATED_EVENT,
  mergeVideoLists,
  saveLocalPublishedVideo,
  setLocalCommentLiked,
  setLocalFollowingId,
  setLocalReaction,
  setLocalSavedVideo,
  toggleLocalSavedVideo,
} from './localVideoService';
import {
  getLocalChatThreads,
  getLocalDirectMessages,
  getSeededNotifications,
  LOCAL_DM_UPDATED_EVENT,
  LOCAL_NOTIFS_UPDATED_EVENT,
  LOCAL_THREADS_UPDATED_EVENT,
  saveLocalDirectMessage,
  SendMessageExtras,
  STARTER_INBOX_PEERS,
} from './inboxService';
import {
  AppNotification,
  ChatMessage,
  ChatThread,
  CommentItem,
  CommentType,
  LanguageCode,
  LiveComment,
  LiveRoom,
  OwnerBankVault,
  OwnerSettingsMain,
  PayoutRequest,
  PlatformConfig,
  UserProfile,
  VideoPost,
  WalletTransaction,
} from '../types';

export const STARTER_VISUALS = {
  colombo: '/src/assets/images/sl_colombo_night_1796749677863.jpg',
  galle: '/src/assets/images/sl_galle_sunset_1796749676480.jpg',
  kandy: '/src/assets/images/sl_kandy_dance_1796749678216.jpg',
  cricket: '/src/assets/images/sl_cricket_street_1796749678331.jpg',
  kottu: '/src/assets/images/sl_kottu_chef_1796749679131.jpg',
  avatar: '/src/assets/images/sl_creator_avatar_1796749679195.jpg',
};

function sanitizeUsername(raw: string, uid: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9_.]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 24);
  if (cleaned.length >= 2) return cleaned;
  return `sl_${uid.slice(0, 8).toLowerCase()}`;
}

function makeId(prefix = 'id'): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: number | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = window.setTimeout(() => reject(new Error(`${label} timed out`)), ms);
      }),
    ]);
  } finally {
    if (timer !== undefined) window.clearTimeout(timer);
  }
}

export function getChatThreadId(uidA: string, uidB: string): string {
  return [uidA, uidB].sort().join('_');
}

export async function ensureUserProfile(user: User, language: LanguageCode = 'en'): Promise<UserProfile> {
  const userRef = doc(db, 'users', user.uid);
  const isVerifiedMasterOwner =
    Boolean(user.emailVerified) && (user.email || '').trim().toLowerCase() === MASTER_OWNER_EMAIL;
  const assignedRole = isVerifiedMasterOwner ? 'owner' : 'user';

  try {
    const snap = await getDoc(userRef);
    if (snap.exists()) {
      const existing = snap.data() as UserProfile;
      if (existing.role === undefined) {
        try {
          await updateDoc(userRef, {
            role: assignedRole,
            coinsBalance: existing.coinsBalance ?? 0,
            diamondsBalance: existing.diamondsBalance ?? 0,
            adEarningsUsd: existing.adEarningsUsd ?? 0,
          });
          return {
            ...existing,
            role: assignedRole,
            coinsBalance: existing.coinsBalance ?? 0,
            diamondsBalance: existing.diamondsBalance ?? 0,
            adEarningsUsd: existing.adEarningsUsd ?? 0,
          };
        } catch {
          return { ...existing, role: assignedRole };
        }
      }
      if (isVerifiedMasterOwner && existing.role !== 'owner') {
        try {
          await updateDoc(userRef, { role: 'owner' });
          return { ...existing, role: 'owner' };
        } catch {
          return existing;
        }
      }
      return existing;
    }

    const fallbackHandle = user.email ? user.email.split('@')[0] : user.displayName || 'creator';
    const username = sanitizeUsername(fallbackHandle, user.uid);
    const displayName = (user.displayName || username).slice(0, 64);
    const avatarUrl = (user.photoURL || STARTER_VISUALS.avatar).slice(0, 512);

    const profilePayload = {
      uid: user.uid,
      username,
      displayName,
      bio: '❤️❤️සාර්ථකත්වය කියන්නේ එක දවසකින් ලැබෙන දෙයක් නෙවෙයි.❤️',
      avatarUrl,
      coverUrl: STARTER_VISUALS.colombo,
      role: assignedRole,
      isPrivate: false,
      isSuspended: false,
      isVerified: false,
      followersCount: 0,
      followingCount: 0,
      totalLikesCount: 0,
      coinsBalance: 0,
      diamondsBalance: 0,
      adEarningsUsd: 0,
      createdAt: serverTimestamp(),
    };

    const privateRef = doc(db, 'users', user.uid, 'private', 'info');
    const batch = writeBatch(db);
    batch.set(userRef, profilePayload);
    batch.set(privateRef, {
      uid: user.uid,
      email: (user.email || '').slice(0, 254),
      language,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();

    const createdSnap = await getDoc(userRef);
    return (createdSnap.data() as UserProfile) || ({ ...profilePayload, createdAt: null } as UserProfile);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${user.uid}`);
  }
}

export async function fetchUserProfile(uid: string): Promise<UserProfile | null> {
  const starter = STARTER_INBOX_PEERS.find((p) => p.uid === uid);
  if (starter) return starter;
  if (!uid || isLocalPreviewUid(uid) || !auth.currentUser) {
    return null;
  }
  try {
    const snap = await withTimeout(getDoc(doc(db, 'users', uid)), 5000, 'Fetch user profile');
    return snap.exists() ? (snap.data() as UserProfile) : null;
  } catch {
    return null;
  }
}

export async function updateUserProfile(
  uid: string,
  updates: Partial<Pick<UserProfile, 'bio' | 'isPrivate' | 'avatarUrl' | 'coverUrl' | 'displayName' | 'username'>>
): Promise<void> {
  const sanitized: Record<string, unknown> = {};
  if (updates.bio !== undefined) sanitized.bio = updates.bio.trim().slice(0, 240);
  if (updates.isPrivate !== undefined) sanitized.isPrivate = Boolean(updates.isPrivate);
  if (updates.avatarUrl !== undefined) sanitized.avatarUrl = updates.avatarUrl.slice(0, 512);
  if (updates.coverUrl !== undefined) sanitized.coverUrl = updates.coverUrl.slice(0, 512);
  if (updates.displayName !== undefined) sanitized.displayName = updates.displayName.trim().slice(0, 64) || 'Creator';
  if (updates.username !== undefined) {
    const cleanHandle = updates.username.trim().toLowerCase().replace(/[^a-z0-9_.]/g, '_').slice(0, 32);
    if (cleanHandle.length >= 2) sanitized.username = cleanHandle;
  }

  try {
    await updateDoc(doc(db, 'users', uid), sanitized);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function updateUserLanguage(uid: string, email: string, language: LanguageCode): Promise<void> {
  const ref = doc(db, 'users', uid, 'private', 'info');
  try {
    await setDoc(
      ref,
      {
        uid,
        email: email.slice(0, 254),
        language,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${uid}/private/info`);
  }
}

export function getStarterFeedReels(): VideoPost[] {
  const starterReels: Array<{
    id: string;
    creatorId: string;
    creatorUsername: string;
    creatorAvatarUrl: string;
    thumbnailUrl: string;
    videoUrl: string;
    caption: string;
    hashtags: string[];
    soundTitle: string;
    durationMs: number;
    viewsCount: number;
    likesCount: number;
    commentsCount: number;
    savesCount: number;
  }> = [
    {
      id: 'starter_colombo',
      creatorId: 'starter_colombo_nights',
      creatorUsername: 'colombo_nights',
      creatorAvatarUrl: STARTER_VISUALS.colombo,
      thumbnailUrl: STARTER_VISUALS.colombo,
      videoUrl: 'reel://colombo_night',
      caption: 'Evening lights along Galle Face Green and Lotus Tower skyline #srilanka #colombo #nightlife',
      hashtags: ['srilanka', 'colombo', 'nightlife'],
      soundTitle: 'Colombo Midnight Beat - Original Audio',
      durationMs: 18000,
      viewsCount: 12400,
      likesCount: 980,
      commentsCount: 42,
      savesCount: 88,
    },
    {
      id: 'starter_galle',
      creatorId: 'starter_galle_horizon',
      creatorUsername: 'galle_horizon',
      creatorAvatarUrl: STARTER_VISUALS.galle,
      thumbnailUrl: STARTER_VISUALS.galle,
      videoUrl: 'reel://galle_sunset',
      caption: 'Golden hour waves rolling past Galle Fort Lighthouse #srilanka #galle #travel',
      hashtags: ['srilanka', 'galle', 'travel'],
      soundTitle: 'Southern Coast Breeze - Original Audio',
      durationMs: 22000,
      viewsCount: 9300,
      likesCount: 740,
      commentsCount: 31,
      savesCount: 65,
    },
    {
      id: 'starter_kandy',
      creatorId: 'starter_kandy_heritage',
      creatorUsername: 'kandy_heritage',
      creatorAvatarUrl: STARTER_VISUALS.kandy,
      thumbnailUrl: STARTER_VISUALS.kandy,
      videoUrl: 'reel://kandy_dance',
      caption: 'Traditional Kandyan Ves rhythm live on stage #srilanka #dance #kandy #music',
      hashtags: ['srilanka', 'dance', 'kandy', 'music'],
      soundTitle: 'Geta Bera Drum Rhythm - Traditional',
      durationMs: 24000,
      viewsCount: 18200,
      likesCount: 1520,
      commentsCount: 64,
      savesCount: 140,
    },
    {
      id: 'starter_cricket',
      creatorId: 'starter_lanka_street_xi',
      creatorUsername: 'lanka_street_xi',
      creatorAvatarUrl: STARTER_VISUALS.cricket,
      thumbnailUrl: STARTER_VISUALS.cricket,
      videoUrl: 'reel://cricket_street',
      caption: 'Last-ball yorker in our neighborhood lane match #cricket #srilanka #colombo',
      hashtags: ['cricket', 'srilanka', 'colombo'],
      soundTitle: 'Match Day Roar - Original Audio',
      durationMs: 15000,
      viewsCount: 8100,
      likesCount: 610,
      commentsCount: 29,
      savesCount: 47,
    },
    {
      id: 'starter_kottu',
      creatorId: 'starter_kottu_master_lk',
      creatorUsername: 'kottu_master_lk',
      creatorAvatarUrl: STARTER_VISUALS.kottu,
      thumbnailUrl: STARTER_VISUALS.kottu,
      videoUrl: 'reel://kottu_chef',
      caption: 'Midnight cheese kottu symphony on the hot iron griddle #srilanka #colombo #comedy',
      hashtags: ['srilanka', 'colombo', 'comedy'],
      soundTitle: 'Twin Blade Kottu Rhythm - Street Sound',
      durationMs: 19000,
      viewsCount: 15600,
      likesCount: 1290,
      commentsCount: 55,
      savesCount: 112,
    },
  ];

  return starterReels.map((r) => ({
    ...r,
    dislikesCount: 0,
    visibility: 'PUBLIC' as const,
    status: 'ACTIVE' as const,
    createdAt: null,
  }));
}

function extractCreatedAtMs(post: VideoPost): number {
  const rec = post as unknown as { createdAtMs?: number; createdAt?: { seconds?: number; toMillis?: () => number } };
  if (typeof rec.createdAtMs === 'number') return rec.createdAtMs;
  if (rec.createdAt && typeof rec.createdAt.toMillis === 'function') return rec.createdAt.toMillis();
  if (rec.createdAt && typeof rec.createdAt.seconds === 'number') return rec.createdAt.seconds * 1000;
  return 0;
}

async function fetchServerSharedVideos(maxItems = 60, creatorId = ''): Promise<VideoPost[]> {
  try {
    const url = creatorId
      ? `/api/videos?limit=${encodeURIComponent(String(maxItems))}&creatorId=${encodeURIComponent(creatorId)}`
      : `/api/videos?limit=${encodeURIComponent(String(maxItems))}`;
    const res = await withTimeout(fetch(url), 5000, 'Fetch shared videos');
    if (!res.ok) return [];
    const data = (await res.json()) as { videos?: Array<VideoPost & { createdAtMs?: number }> };
    if (!Array.isArray(data.videos)) return [];
    return data.videos.map((v) => ({
      ...v,
      createdAt:
        v.createdAt ||
        (v.createdAtMs ? Timestamp.fromMillis(v.createdAtMs) : null),
    }));
  } catch {
    return [];
  }
}

export async function fetchForYouFeed(maxItems = 20): Promise<VideoPost[]> {
  const localPublic = getLocalPublishedVideos().filter((v) => v.visibility === 'PUBLIC');
  const starter = getStarterFeedReels();

  const fetchFirestoreVideos = async (): Promise<VideoPost[]> => {
    try {
      const q = query(
        collection(db, 'videos'),
        where('status', '==', 'ACTIVE'),
        where('visibility', '==', 'PUBLIC'),
        orderBy('createdAt', 'desc'),
        limit(maxItems)
      );
      const snap = await withTimeout(getDocs(q), 6500, 'Fetch feed');
      return snap.docs.map((d) => d.data() as VideoPost);
    } catch {
      try {
        const fallbackQ = query(
          collection(db, 'videos'),
          where('status', '==', 'ACTIVE'),
          where('visibility', '==', 'PUBLIC'),
          limit(Math.max(maxItems, 40))
        );
        const snap = await withTimeout(getDocs(fallbackQ), 6500, 'Fetch feed fallback');
        return snap.docs
          .map((d) => d.data() as VideoPost)
          .sort((a, b) => extractCreatedAtMs(b) - extractCreatedAtMs(a))
          .slice(0, maxItems);
      } catch {
        return [];
      }
    }
  };

  const [serverShared, remote] = await Promise.all([
    fetchServerSharedVideos(Math.max(maxItems, 50)),
    fetchFirestoreVideos(),
  ]);

  const combinedUserPosts = mergeVideoLists(
    localPublic,
    mergeVideoLists(serverShared, remote)
  );
  return mergeVideoLists(combinedUserPosts, starter).slice(
    0,
    maxItems + combinedUserPosts.length + starter.length
  );
}

export async function fetchFollowingFeed(uid: string, maxItems = 20): Promise<VideoPost[]> {
  const localFollowing = Array.from(getLocalFollowingIds(uid));
  const localPublic = getLocalPublishedVideos().filter(
    (v) => v.visibility === 'PUBLIC' && localFollowing.includes(v.creatorId)
  );
  if (!uid || isLocalPreviewUid(uid) || !auth.currentUser) {
    return localPublic.slice(0, maxItems);
  }
  try {
    const followingSnap = await withTimeout(
      getDocs(query(collection(db, 'users', uid, 'following'), limit(10))),
      5500,
      'Fetch following ids'
    );
    const creatorIds = Array.from(
      new Set([...followingSnap.docs.map((d) => d.id), ...localFollowing])
    ).slice(0, 10);
    if (creatorIds.length === 0) return localPublic;

    const q = query(
      collection(db, 'videos'),
      where('status', '==', 'ACTIVE'),
      where('visibility', '==', 'PUBLIC'),
      where('creatorId', 'in', creatorIds),
      orderBy('createdAt', 'desc'),
      limit(maxItems)
    );
    const snap = await withTimeout(getDocs(q), 6500, 'Fetch following feed');
    const remote = snap.docs.map((d) => d.data() as VideoPost);
    return mergeVideoLists(localPublic, remote).slice(0, maxItems);
  } catch {
    return localPublic;
  }
}

export async function seedStarterSriLankanReels(profile: UserProfile): Promise<void> {
  const starterItems = [
    {
      creatorUsername: 'colombo_nights',
      thumbnailUrl: STARTER_VISUALS.colombo,
      videoUrl: 'reel://colombo_night',
      caption: 'Evening lights along Galle Face Green and Lotus Tower skyline #srilanka #colombo #nightlife',
      hashtags: ['srilanka', 'colombo', 'nightlife'],
      soundTitle: 'Colombo Midnight Beat - Original Audio',
      durationMs: 18000,
    },
    {
      creatorUsername: 'galle_horizon',
      thumbnailUrl: STARTER_VISUALS.galle,
      videoUrl: 'reel://galle_sunset',
      caption: 'Golden hour waves rolling past Galle Fort Lighthouse #srilanka #galle #travel',
      hashtags: ['srilanka', 'galle', 'travel'],
      soundTitle: 'Southern Coast Breeze - Original Audio',
      durationMs: 22000,
    },
    {
      creatorUsername: 'kandy_heritage',
      thumbnailUrl: STARTER_VISUALS.kandy,
      videoUrl: 'reel://kandy_dance',
      caption: 'Traditional Kandyan Ves rhythm live on stage #srilanka #dance #kandy #music',
      hashtags: ['srilanka', 'dance', 'kandy', 'music'],
      soundTitle: 'Geta Bera Drum Rhythm - Traditional',
      durationMs: 24000,
    },
    {
      creatorUsername: 'lanka_street_xi',
      thumbnailUrl: STARTER_VISUALS.cricket,
      videoUrl: 'reel://cricket_street',
      caption: 'Last-ball yorker in our neighborhood lane match #cricket #srilanka #colombo',
      hashtags: ['cricket', 'srilanka', 'colombo'],
      soundTitle: 'Match Day Roar - Original Audio',
      durationMs: 15000,
    },
    {
      creatorUsername: 'kottu_master_lk',
      thumbnailUrl: STARTER_VISUALS.kottu,
      videoUrl: 'reel://kottu_chef',
      caption: 'Midnight cheese kottu symphony on the hot iron griddle #srilanka #colombo #comedy',
      hashtags: ['srilanka', 'colombo', 'comedy'],
      soundTitle: 'Twin Blade Kottu Rhythm - Street Sound',
      durationMs: 19000,
    },
  ];

  try {
    const batch = writeBatch(db);
    for (const item of starterItems) {
      const id = makeId('reel');
      const ref = doc(db, 'videos', id);
      batch.set(ref, {
        id,
        creatorId: profile.uid,
        creatorUsername: item.creatorUsername.slice(0, 32),
        creatorAvatarUrl: profile.avatarUrl || STARTER_VISUALS.avatar,
        videoUrl: item.videoUrl,
        thumbnailUrl: item.thumbnailUrl,
        caption: item.caption.slice(0, 500),
        hashtags: item.hashtags.slice(0, 10),
        soundTitle: item.soundTitle.slice(0, 120),
        durationMs: item.durationMs,
        viewsCount: 0,
        likesCount: 0,
        dislikesCount: 0,
        commentsCount: 0,
        savesCount: 0,
        visibility: 'PUBLIC',
        status: 'ACTIVE',
        createdAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'videos');
  }
}

export async function publishVideoPost(
  profile: UserProfile,
  payload: {
    videoUrl: string;
    thumbnailUrl: string;
    caption: string;
    visibility: 'PUBLIC' | 'FRIENDS' | 'PRIVATE';
    soundTitle?: string;
    soundUrl?: string;
    soundCoverUrl?: string;
    templateId?: string;
    templateName?: string;
    templateType?: 'NONE' | 'APP' | 'CAPCUT';
    slideUrls?: string[];
    capcutTemplateUrl?: string;
    textOverlay?: string;
    textOverlayPos?: 'top' | 'center' | 'bottom';
    stickers?: string[];
    filterName?: string;
    allowComments?: boolean;
    allowDuetStitch?: boolean;
    muteOriginalAudio?: boolean;
    originalAudioVolume?: number;
    soundVolume?: number;
    trimStartSec?: number;
    trimEndSec?: number;
    durationMs?: number;
  }
): Promise<VideoPost> {
  const id = makeId('vid');
  const trimmedCaption = payload.caption.trim().slice(0, 500);
  const safeUsername =
    profile.username.trim().slice(0, 32).length >= 2
      ? profile.username.trim().slice(0, 32)
      : `${profile.username.trim()}_creator`.slice(0, 32);
  const hashtags = Array.from(
    new Set(
      (trimmedCaption.match(/#([^\s#]+)/g) || [])
        .map((tag) => tag.slice(1).toLowerCase().slice(0, 40))
        .filter(Boolean)
    )
  ).slice(0, 10);

  const safeThumbnail = (payload.thumbnailUrl || STARTER_VISUALS.colombo).slice(0, 512);
  const safeSoundTitle = (payload.soundTitle || `Original Sound - @${safeUsername}`).slice(0, 120);
  const safeDurationMs = Math.min(600000, Math.max(0, Math.round(payload.durationMs || 15000)));
  const safeSlideUrls =
    payload.slideUrls && payload.slideUrls.length > 0
      ? payload.slideUrls
          .filter((u) => !u.startsWith('blob:'))
          .slice(0, 10)
          .map((u) => u.slice(0, 512))
      : undefined;
  const safeStickers =
    payload.stickers && payload.stickers.length > 0
      ? payload.stickers.slice(0, 10).map((s) => s.slice(0, 64))
      : undefined;

  const createdPost: VideoPost = {
    id,
    creatorId: profile.uid,
    creatorUsername: safeUsername,
    creatorAvatarUrl: (profile.avatarUrl || STARTER_VISUALS.avatar).slice(0, 512),
    videoUrl: payload.videoUrl.slice(0, 1024),
    thumbnailUrl: safeThumbnail,
    caption: trimmedCaption,
    hashtags,
    soundTitle: safeSoundTitle,
    soundUrl: payload.soundUrl ? payload.soundUrl.slice(0, 1024) : undefined,
    soundCoverUrl: payload.soundCoverUrl ? payload.soundCoverUrl.slice(0, 512) : undefined,
    templateId: payload.templateId ? payload.templateId.slice(0, 128) : undefined,
    templateName: payload.templateName ? payload.templateName.slice(0, 80) : undefined,
    templateType: payload.templateType,
    slideUrls: payload.slideUrls?.slice(0, 10),
    capcutTemplateUrl: payload.capcutTemplateUrl ? payload.capcutTemplateUrl.slice(0, 512) : undefined,
    textOverlay: payload.textOverlay?.trim() ? payload.textOverlay.trim().slice(0, 140) : undefined,
    textOverlayPos: payload.textOverlayPos,
    stickers: safeStickers,
    filterName: payload.filterName && payload.filterName !== 'Original' ? payload.filterName.slice(0, 32) : undefined,
    allowComments: payload.allowComments,
    allowDuetStitch: payload.allowDuetStitch,
    muteOriginalAudio: payload.muteOriginalAudio,
    originalAudioVolume: payload.originalAudioVolume,
    soundVolume: payload.soundVolume,
    trimStartSec: payload.trimStartSec,
    trimEndSec: payload.trimEndSec,
    durationMs: safeDurationMs,
    viewsCount: 0,
    likesCount: 0,
    dislikesCount: 0,
    commentsCount: 0,
    savesCount: 0,
    visibility: payload.visibility,
    status: 'ACTIVE',
    createdAt: Timestamp.now(),
  };

  // Always save to local feed persistence immediately so feed & profile show the post right away
  saveLocalPublishedVideo(createdPost);

  // Sync to shared server feed whenever media is publicly addressable (works for all users & guests!)
  const hasShareableMedia =
    !payload.videoUrl.startsWith('blob:') &&
    !isIdbUrl(payload.videoUrl) &&
    !safeThumbnail.startsWith('blob:') &&
    !isIdbUrl(safeThumbnail);

  if (hasShareableMedia) {
    try {
      await withTimeout(
        fetch('/api/videos', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...createdPost,
            slideUrls: safeSlideUrls,
          }),
        }),
        7000,
        'Shared video publish'
      );
    } catch (err) {
      console.warn('Shared server video sync failed; kept locally:', err);
    }
  }

  const canWriteFirestore =
    Boolean(auth.currentUser?.emailVerified) &&
    !isLocalPreviewUid(profile.uid) &&
    auth.currentUser?.uid === profile.uid &&
    hasShareableMedia;

  if (!canWriteFirestore) {
    return createdPost;
  }

  const docData: Record<string, unknown> = {
    id,
    creatorId: profile.uid,
    creatorUsername: safeUsername,
    creatorAvatarUrl: createdPost.creatorAvatarUrl,
    videoUrl: createdPost.videoUrl,
    thumbnailUrl: safeThumbnail,
    caption: trimmedCaption,
    hashtags,
    soundTitle: safeSoundTitle,
    durationMs: safeDurationMs,
    viewsCount: 0,
    likesCount: 0,
    dislikesCount: 0,
    commentsCount: 0,
    savesCount: 0,
    visibility: payload.visibility,
    status: 'ACTIVE',
    createdAt: serverTimestamp(),
  };

  if (createdPost.soundUrl) docData.soundUrl = createdPost.soundUrl;
  if (createdPost.soundCoverUrl) docData.soundCoverUrl = createdPost.soundCoverUrl;
  if (createdPost.templateId) docData.templateId = createdPost.templateId;
  if (createdPost.templateName) docData.templateName = createdPost.templateName;
  if (createdPost.templateType) docData.templateType = createdPost.templateType;
  if (safeSlideUrls && safeSlideUrls.length > 0) docData.slideUrls = safeSlideUrls;
  if (createdPost.capcutTemplateUrl) docData.capcutTemplateUrl = createdPost.capcutTemplateUrl;
  if (createdPost.textOverlay) docData.textOverlay = createdPost.textOverlay;
  if (createdPost.textOverlayPos) docData.textOverlayPos = createdPost.textOverlayPos;
  if (safeStickers && safeStickers.length > 0) docData.stickers = safeStickers;
  if (createdPost.filterName) docData.filterName = createdPost.filterName;
  if (payload.allowComments !== undefined) docData.allowComments = Boolean(payload.allowComments);
  if (payload.allowDuetStitch !== undefined) docData.allowDuetStitch = Boolean(payload.allowDuetStitch);
  if (payload.muteOriginalAudio !== undefined) docData.muteOriginalAudio = Boolean(payload.muteOriginalAudio);
  if (payload.originalAudioVolume !== undefined) {
    docData.originalAudioVolume = Math.max(0, Math.min(100, Math.round(payload.originalAudioVolume)));
  }
  if (payload.soundVolume !== undefined) {
    docData.soundVolume = Math.max(0, Math.min(100, Math.round(payload.soundVolume)));
  }
  if (payload.trimStartSec !== undefined) {
    docData.trimStartSec = Math.max(0, Math.min(600, Number(payload.trimStartSec)));
  }
  if (payload.trimEndSec !== undefined) {
    docData.trimEndSec = Math.max(0, Math.min(600, Number(payload.trimEndSec)));
  }

  try {
    await withTimeout(setDoc(doc(db, 'videos', id), docData), 8000, 'Firestore publish');
  } catch (err) {
    console.warn('Firestore video sync skipped or timed out; kept in shared & local feed:', err);
  }

  return createdPost;
}

export async function deleteVideoPost(videoId: string, creatorId?: string): Promise<void> {
  const localMatch = getLocalPublishedVideos().find((v) => v.id === videoId);
  const resolvedCreatorId = creatorId || localMatch?.creatorId || auth.currentUser?.uid || '';
  deleteLocalPublishedVideo(videoId);

  fetch(`/api/videos/${encodeURIComponent(videoId)}`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ creatorId: resolvedCreatorId }),
  }).catch(() => {});

  if (!auth.currentUser?.emailVerified) return;
  try {
    await withTimeout(deleteDoc(doc(db, 'videos', videoId)), 6000, 'Delete video');
  } catch (error) {
    console.warn('Firestore video delete skipped:', error);
  }
}

function isLocalOnlyVideo(videoId: string): boolean {
  if (videoId.startsWith('starter_')) return true;
  return getLocalPublishedVideos().some(
    (v) =>
      v.id === videoId &&
      (isLocalPreviewUid(v.creatorId) ||
        v.videoUrl.startsWith('blob:') ||
        isIdbUrl(v.videoUrl) ||
        v.thumbnailUrl.startsWith('blob:') ||
        isIdbUrl(v.thumbnailUrl))
  );
}

export async function incrementViewCount(videoId: string): Promise<void> {
  if (!videoId.startsWith('starter_') && !videoId.startsWith('tt_')) {
    fetch(`/api/videos/${encodeURIComponent(videoId)}/view`, { method: 'POST' }).catch(() => {});
  }
  if (!auth.currentUser?.emailVerified || isLocalOnlyVideo(videoId)) {
    return;
  }
  const videoRef = doc(db, 'videos', videoId);
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(videoRef);
      if (!snap.exists()) return;
      const curr = snap.data().viewsCount || 0;
      tx.update(videoRef, { viewsCount: curr + 1 });
    });
  } catch {
    // Non-blocking view telemetry failure should not crash playback
  }
}

export async function getUserReaction(videoId: string, uid: string): Promise<'LIKE' | 'DISLIKE' | null> {
  if (!uid) return null;
  const localMap = getLocalReactionsMap(uid);
  if (localMap[videoId] !== undefined) {
    return localMap[videoId];
  }
  if (isLocalPreviewUid(uid) || !auth.currentUser || isLocalOnlyVideo(videoId)) {
    return null;
  }
  try {
    const snap = await getDoc(doc(db, 'videos', videoId, 'reactions', uid));
    if (!snap.exists()) return null;
    return snap.data().type as 'LIKE' | 'DISLIKE';
  } catch {
    return null;
  }
}

export async function toggleReaction(
  videoId: string,
  uid: string,
  type: 'LIKE' | 'DISLIKE',
  post?: VideoPost
): Promise<{ reaction: 'LIKE' | 'DISLIKE' | null; likesDelta: number; dislikesDelta: number }> {
  const localMap = getLocalReactionsMap(uid);
  const localPrev = localMap[videoId] ?? null;
  const computeLocalResult = (): {
    reaction: 'LIKE' | 'DISLIKE' | null;
    likesDelta: number;
    dislikesDelta: number;
  } => {
    let next: 'LIKE' | 'DISLIKE' | null = type;
    let likesDelta = 0;
    let dislikesDelta = 0;
    if (localPrev === type) {
      next = null;
      if (type === 'LIKE') likesDelta = -1;
      else dislikesDelta = -1;
    } else if (localPrev === null) {
      if (type === 'LIKE') likesDelta = 1;
      else dislikesDelta = 1;
    } else if (type === 'LIKE') {
      likesDelta = 1;
      dislikesDelta = -1;
    } else {
      likesDelta = -1;
      dislikesDelta = 1;
    }
    if (post) {
      setLocalReaction(uid, post, next);
    }
    return { reaction: next, likesDelta, dislikesDelta };
  };

  if (!uid || isLocalPreviewUid(uid) || !auth.currentUser?.emailVerified) {
    return computeLocalResult();
  }

  const videoRef = doc(db, 'videos', videoId);
  const reactionRef = doc(db, 'videos', videoId, 'reactions', uid);
  const likedRef = doc(db, 'users', uid, 'likedVideos', videoId);

  try {
    const res = await withTimeout(
      runTransaction(db, async (tx) => {
        const [videoSnap, reactionSnap, likedSnap] = await Promise.all([
          tx.get(videoRef),
          tx.get(reactionRef),
          tx.get(likedRef),
        ]);
        if (!videoSnap.exists()) {
          return null;
        }

        const vData = videoSnap.data();
        const currentLikes = Number(vData.likesCount || 0);
        const currentDislikes = Number(vData.dislikesCount || 0);
        const prevType = reactionSnap.exists() ? (reactionSnap.data().type as 'LIKE' | 'DISLIKE') : null;

        if (prevType === type) {
          tx.delete(reactionRef);
          if (type === 'LIKE') {
            if (likedSnap.exists()) tx.delete(likedRef);
            tx.update(videoRef, { likesCount: Math.max(0, currentLikes - 1) });
            return { reaction: null as null, likesDelta: -1, dislikesDelta: 0 };
          } else {
            tx.update(videoRef, { dislikesCount: Math.max(0, currentDislikes - 1) });
            return { reaction: null as null, likesDelta: 0, dislikesDelta: -1 };
          }
        }

        tx.set(reactionRef, {
          userId: uid,
          type,
          createdAt: serverTimestamp(),
        });

        if (prevType === null) {
          if (type === 'LIKE') {
            tx.set(likedRef, { videoId, savedAt: serverTimestamp() });
            tx.update(videoRef, { likesCount: currentLikes + 1 });
            return { reaction: 'LIKE' as const, likesDelta: 1, dislikesDelta: 0 };
          } else {
            tx.update(videoRef, { dislikesCount: currentDislikes + 1 });
            return { reaction: 'DISLIKE' as const, likesDelta: 0, dislikesDelta: 1 };
          }
        }

        if (type === 'LIKE') {
          tx.set(likedRef, { videoId, savedAt: serverTimestamp() });
          tx.update(videoRef, {
            likesCount: currentLikes + 1,
            dislikesCount: Math.max(0, currentDislikes - 1),
          });
          return { reaction: 'LIKE' as const, likesDelta: 1, dislikesDelta: -1 };
        } else {
          if (likedSnap.exists()) tx.delete(likedRef);
          tx.update(videoRef, {
            likesCount: Math.max(0, currentLikes - 1),
            dislikesCount: currentDislikes + 1,
          });
          return { reaction: 'DISLIKE' as const, likesDelta: -1, dislikesDelta: 1 };
        }
      }),
      6000,
      'Toggle reaction'
    );
    if (!res) {
      return computeLocalResult();
    }
    if (post) setLocalReaction(uid, post, res.reaction);
    return res;
  } catch {
    return computeLocalResult();
  }
}

export async function getUserSavedVideoIds(uid: string): Promise<Set<string>> {
  if (!uid) return new Set();
  const localIds = getLocalSavedVideoIds(uid);
  if (isLocalPreviewUid(uid) || !auth.currentUser) {
    return localIds;
  }
  try {
    const snap = await withTimeout(
      getDocs(query(collection(db, 'users', uid, 'savedVideos'), limit(50))),
      6000,
      'Fetch saved ids'
    );
    snap.docs.forEach((d) => localIds.add(d.id));
    return localIds;
  } catch {
    return localIds;
  }
}

export async function toggleSaveVideo(
  videoId: string,
  uid: string,
  post?: VideoPost
): Promise<boolean> {
  const localSaved = post ? toggleLocalSavedVideo(uid, post) : false;

  if (!uid || isLocalPreviewUid(uid) || !auth.currentUser?.emailVerified) {
    return localSaved;
  }

  const videoRef = doc(db, 'videos', videoId);
  const saveRef = doc(db, 'users', uid, 'savedVideos', videoId);

  try {
    const remoteSaved = await withTimeout(
      runTransaction(db, async (tx) => {
        const [videoSnap, saveSnap] = await Promise.all([tx.get(videoRef), tx.get(saveRef)]);
        if (!videoSnap.exists()) return null;
        const savesCount = Number(videoSnap.data().savesCount || 0);

        if (saveSnap.exists()) {
          tx.delete(saveRef);
          tx.update(videoRef, { savesCount: Math.max(0, savesCount - 1) });
          return false;
        } else {
          tx.set(saveRef, {
            videoId,
            savedAt: serverTimestamp(),
          });
          tx.update(videoRef, { savesCount: savesCount + 1 });
          return true;
        }
      }),
      6000,
      'Toggle save'
    );
    if (remoteSaved === null) {
      return localSaved;
    }
    if (post) {
      setLocalSavedVideo(uid, post, remoteSaved);
    }
    return remoteSaved;
  } catch {
    return localSaved;
  }
}

export async function getUserFollowingIds(uid: string): Promise<Set<string>> {
  if (!uid) return new Set();
  const localFollowing = getLocalFollowingIds(uid);
  if (isLocalPreviewUid(uid) || !auth.currentUser) {
    return localFollowing;
  }
  try {
    const snap = await withTimeout(
      getDocs(query(collection(db, 'users', uid, 'following'), limit(100))),
      6000,
      'Fetch following'
    );
    snap.docs.forEach((d) => localFollowing.add(d.id));
    return localFollowing;
  } catch {
    return localFollowing;
  }
}

export async function toggleFollowCreator(
  currentUser: UserProfile,
  targetUid: string
): Promise<boolean> {
  if (currentUser.uid === targetUid) return false;

  const localSet = getLocalFollowingIds(currentUser.uid);
  const optimisticNext = !localSet.has(targetUid);
  setLocalFollowingId(currentUser.uid, targetUid, optimisticNext);

  if (!auth.currentUser?.emailVerified || isLocalPreviewUid(currentUser.uid) || isLocalPreviewUid(targetUid)) {
    return optimisticNext;
  }

  const followRef = doc(db, 'users', currentUser.uid, 'following', targetUid);
  const meRef = doc(db, 'users', currentUser.uid);
  const targetRef = doc(db, 'users', targetUid);

  try {
    const nowFollowing = await withTimeout(
      runTransaction(db, async (tx) => {
        const [followSnap, meSnap, targetSnap] = await Promise.all([
          tx.get(followRef),
          tx.get(meRef),
          tx.get(targetRef),
        ]);
        if (!meSnap.exists() || !targetSnap.exists()) return null;

        const myFollowing = Number(meSnap.data().followingCount || 0);
        const targetFollowers = Number(targetSnap.data().followersCount || 0);

        if (followSnap.exists()) {
          tx.delete(followRef);
          tx.update(meRef, { followingCount: Math.max(0, myFollowing - 1) });
          tx.update(targetRef, { followersCount: Math.max(0, targetFollowers - 1) });
          return false;
        } else {
          tx.set(followRef, {
            targetUid,
            createdAt: serverTimestamp(),
          });
          tx.update(meRef, { followingCount: myFollowing + 1 });
          tx.update(targetRef, { followersCount: targetFollowers + 1 });
          return true;
        }
      }),
      6000,
      'Toggle follow'
    );

    if (nowFollowing === null) {
      return optimisticNext;
    }

    setLocalFollowingId(currentUser.uid, targetUid, nowFollowing);

    if (nowFollowing) {
      const notifId = makeId('notif');
      await setDoc(doc(db, 'users', targetUid, 'notifications', notifId), {
        id: notifId,
        recipientUid: targetUid,
        actorUid: currentUser.uid,
        title: 'New Follower',
        body: `@${currentUser.username} started following you.`,
        createdAt: serverTimestamp(),
      }).catch(() => {});
    }
    return nowFollowing;
  } catch {
    return optimisticNext;
  }
}

export function observeVideoComments(
  videoId: string,
  onData: (comments: CommentItem[]) => void
): Unsubscribe {
  let latestRemote: CommentItem[] = [];
  const emitMerged = () => {
    const local = getLocalComments(videoId);
    const seen = new Set<string>();
    const merged: CommentItem[] = [];
    for (const c of [...local, ...latestRemote]) {
      if (!c || !c.id || seen.has(c.id)) continue;
      seen.add(c.id);
      merged.push(c);
    }
    onData(merged);
  };

  emitMerged();

  const onLocalComment = (ev: Event) => {
    const detail = (ev as CustomEvent<{ videoId?: string }>).detail;
    if (!detail?.videoId || detail.videoId === videoId) {
      emitMerged();
    }
  };
  window.addEventListener(LOCAL_COMMENTS_UPDATED_EVENT, onLocalComment);

  if (isLocalOnlyVideo(videoId)) {
    return () => {
      window.removeEventListener(LOCAL_COMMENTS_UPDATED_EVENT, onLocalComment);
    };
  }

  const q = query(collection(db, 'videos', videoId, 'comments'), orderBy('createdAt', 'desc'), limit(50));
  const unsub = onSnapshot(
    q,
    (snap) => {
      latestRemote = snap.docs.map((d) => d.data() as CommentItem);
      emitMerged();
    },
    () => {
      emitMerged();
    }
  );

  return () => {
    window.removeEventListener(LOCAL_COMMENTS_UPDATED_EVENT, onLocalComment);
    unsub();
  };
}

export interface RichCommentPayload {
  commentType?: CommentType;
  audioUrl?: string;
  audioDurationMs?: number;
  videoUrl?: string;
  videoThumbnailUrl?: string;
  replyToId?: string;
  replyToUsername?: string;
}

export async function uploadCommentMediaBlob(
  blob: Blob,
  fallbackContentType: string
): Promise<string> {
  const mime = (blob.type || fallbackContentType).split(';')[0].trim() || fallbackContentType;
  try {
    const resp = await fetch('/api/media/upload', {
      method: 'POST',
      headers: { 'Content-Type': mime },
      body: blob,
    });
    if (resp.ok) {
      const data = (await resp.json()) as { url?: string };
      if (data.url) return data.url;
    }
  } catch {
    // Fall through to IndexedDB persistent client fallback below
  }

  return await saveBlobToIdb('cmt', blob);
}

export async function postVideoComment(
  videoId: string,
  profile: UserProfile,
  text: string,
  extras: RichCommentPayload = {}
): Promise<CommentItem | null> {
  const commentType: CommentType = extras.commentType || 'TEXT';
  const defaultLabel =
    commentType === 'VOICE'
      ? 'Voice comment'
      : commentType === 'VIDEO'
      ? 'Video reply'
      : '';
  const clean = (text.trim() || defaultLabel).slice(0, 400);
  if (!clean) return null;

  const commentId = makeId('cmt');
  const nowMs = Date.now();
  const safeUsername =
    profile.username.trim().slice(0, 32).length >= 2
      ? profile.username.trim().slice(0, 32)
      : `${profile.username.trim()}_user`.slice(0, 32);

  const localItem: CommentItem = {
    id: commentId,
    videoId,
    userId: profile.uid,
    username: safeUsername,
    avatarUrl: (profile.avatarUrl || STARTER_VISUALS.avatar).slice(0, 512),
    text: clean,
    likesCount: 0,
    commentType,
    audioUrl: extras.audioUrl,
    audioDurationMs: extras.audioDurationMs !== undefined ? Math.max(0, Math.round(extras.audioDurationMs)) : undefined,
    videoUrl: extras.videoUrl,
    videoThumbnailUrl: extras.videoThumbnailUrl,
    replyToId: extras.replyToId,
    replyToUsername: extras.replyToUsername?.slice(0, 32),
    createdAtMs: nowMs,
    createdAt: Timestamp.now(),
  };

  addLocalComment(videoId, localItem);

  const isAudioFirestoreSafe =
    !extras.audioUrl ||
    (!extras.audioUrl.startsWith('blob:') && !isIdbUrl(extras.audioUrl) && extras.audioUrl.length <= 1024);
  const isVideoFirestoreSafe =
    !extras.videoUrl ||
    (!extras.videoUrl.startsWith('blob:') && !isIdbUrl(extras.videoUrl) && extras.videoUrl.length <= 1024);
  const isThumbFirestoreSafe =
    !extras.videoThumbnailUrl ||
    (!extras.videoThumbnailUrl.startsWith('blob:') &&
      !isIdbUrl(extras.videoThumbnailUrl) &&
      extras.videoThumbnailUrl.length <= 1024);

  if (
    !auth.currentUser?.emailVerified ||
    isLocalPreviewUid(profile.uid) ||
    isLocalOnlyVideo(videoId) ||
    !isAudioFirestoreSafe ||
    !isVideoFirestoreSafe
  ) {
    return localItem;
  }

  const videoRef = doc(db, 'videos', videoId);
  const commentRef = doc(db, 'videos', videoId, 'comments', commentId);

  const commentDoc: Record<string, unknown> = {
    id: commentId,
    videoId,
    userId: profile.uid,
    username: safeUsername,
    avatarUrl: localItem.avatarUrl,
    text: clean,
    likesCount: 0,
    commentType,
    createdAtMs: nowMs,
    createdAt: serverTimestamp(),
  };
  if (extras.audioUrl) commentDoc.audioUrl = extras.audioUrl.slice(0, 1024);
  if (extras.audioDurationMs !== undefined) {
    commentDoc.audioDurationMs = Math.min(300000, Math.max(0, Math.round(extras.audioDurationMs)));
  }
  if (extras.videoUrl) commentDoc.videoUrl = extras.videoUrl.slice(0, 1024);
  if (extras.videoThumbnailUrl && isThumbFirestoreSafe) {
    commentDoc.videoThumbnailUrl = extras.videoThumbnailUrl.slice(0, 1024);
  }
  if (extras.replyToId) commentDoc.replyToId = extras.replyToId.slice(0, 128);
  if (extras.replyToUsername) commentDoc.replyToUsername = extras.replyToUsername.slice(0, 32);

  try {
    await withTimeout(
      runTransaction(db, async (tx) => {
        const videoSnap = await tx.get(videoRef);
        if (!videoSnap.exists()) return;
        const count = Number(videoSnap.data().commentsCount || 0);
        tx.set(commentRef, commentDoc);
        tx.update(videoRef, { commentsCount: count + 1 });
      }),
      6000,
      'Post comment'
    );
  } catch {
    // Local comment already displayed immediately
  }
  return localItem;
}

export async function getUserLikedCommentIds(
  videoId: string,
  uid: string,
  commentIds: string[]
): Promise<Set<string>> {
  const likedSet = getLocalLikedCommentIds(uid);
  if (!uid || isLocalPreviewUid(uid) || !auth.currentUser || commentIds.length === 0) {
    return likedSet;
  }
  try {
    const checks = await Promise.all(
      commentIds.slice(0, 25).map(async (cid) => {
        if (likedSet.has(cid)) return cid;
        const snap = await getDoc(doc(db, 'videos', videoId, 'comments', cid, 'likes', uid));
        return snap.exists() ? cid : null;
      })
    );
    checks.forEach((cid) => {
      if (cid) likedSet.add(cid);
    });
  } catch {
    // Return local set
  }
  return likedSet;
}

export async function toggleCommentLike(
  videoId: string,
  commentId: string,
  uid: string
): Promise<{ liked: boolean; likesDelta: number }> {
  const localSet = getLocalLikedCommentIds(uid);
  const nextLiked = !localSet.has(commentId);
  setLocalCommentLiked(uid, videoId, commentId, nextLiked);
  const localDelta = nextLiked ? 1 : -1;

  if (!uid || isLocalPreviewUid(uid) || !auth.currentUser?.emailVerified) {
    return { liked: nextLiked, likesDelta: localDelta };
  }

  const commentRef = doc(db, 'videos', videoId, 'comments', commentId);
  const likeRef = doc(db, 'videos', videoId, 'comments', commentId, 'likes', uid);

  try {
    const remoteRes = await withTimeout(
      runTransaction(db, async (tx) => {
        const [commentSnap, likeSnap] = await Promise.all([tx.get(commentRef), tx.get(likeRef)]);
        if (!commentSnap.exists()) return null;
        const currLikes = Number(commentSnap.data().likesCount || 0);
        if (likeSnap.exists()) {
          tx.delete(likeRef);
          tx.update(commentRef, { likesCount: Math.max(0, currLikes - 1) });
          return { liked: false, likesDelta: -1 };
        } else {
          tx.set(likeRef, { userId: uid, createdAt: serverTimestamp() });
          tx.update(commentRef, { likesCount: currLikes + 1 });
          return { liked: true, likesDelta: 1 };
        }
      }),
      5500,
      'Toggle comment like'
    );
    if (!remoteRes) return { liked: nextLiked, likesDelta: localDelta };
    setLocalCommentLiked(uid, videoId, commentId, remoteRes.liked);
    return remoteRes;
  } catch {
    return { liked: nextLiked, likesDelta: localDelta };
  }
}

export async function submitContentReport(
  reporterId: string,
  targetType: 'VIDEO' | 'USER' | 'COMMENT',
  targetId: string,
  reason: string
): Promise<void> {
  const reportId = makeId('rep');
  try {
    await setDoc(doc(db, 'reports', reportId), {
      id: reportId,
      reporterId,
      targetType,
      targetId,
      reason: reason.trim().slice(0, 300),
      status: 'PENDING',
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `reports/${reportId}`);
  }
}

export async function fetchTrendingVideos(maxItems = 24): Promise<VideoPost[]> {
  const localPublic = getLocalPublishedVideos().filter((v) => v.visibility === 'PUBLIC');
  const fetchRemote = async (): Promise<VideoPost[]> => {
    try {
      const q = query(
        collection(db, 'videos'),
        where('status', '==', 'ACTIVE'),
        where('visibility', '==', 'PUBLIC'),
        orderBy('viewsCount', 'desc'),
        limit(maxItems)
      );
      const snap = await withTimeout(getDocs(q), 6000, 'Fetch trending');
      return snap.docs.map((d) => d.data() as VideoPost);
    } catch {
      try {
        const fallbackQ = query(
          collection(db, 'videos'),
          where('status', '==', 'ACTIVE'),
          where('visibility', '==', 'PUBLIC'),
          limit(maxItems)
        );
        const snap = await withTimeout(getDocs(fallbackQ), 6000, 'Fetch trending fallback');
        return snap.docs
          .map((d) => d.data() as VideoPost)
          .sort((a, b) => (b.viewsCount || 0) - (a.viewsCount || 0));
      } catch {
        return [];
      }
    }
  };
  const [serverShared, remote] = await Promise.all([
    fetchServerSharedVideos(maxItems),
    fetchRemote(),
  ]);
  return mergeVideoLists(localPublic, mergeVideoLists(serverShared, remote)).slice(0, maxItems);
}

export async function searchCreatorsAndTags(rawQuery: string): Promise<{
  users: UserProfile[];
  videos: VideoPost[];
}> {
  const q = rawQuery.trim().toLowerCase();
  if (!q) {
    const [usersSnap, videos] = await Promise.all([
      getDocs(query(collection(db, 'users'), where('isSuspended', '==', false), limit(12))),
      fetchTrendingVideos(20),
    ]);
    return {
      users: usersSnap.docs.map((d) => d.data() as UserProfile),
      videos,
    };
  }

  const cleanTag = q.replace(/^#/, '');
  const cleanUser = q.replace(/^@/, '');
  try {
    const [usersSnap, videosSnap] = await Promise.all([
      getDocs(
        query(
          collection(db, 'users'),
          where('isSuspended', '==', false),
          orderBy('username'),
          startAt(cleanUser),
          endAt(`${cleanUser}\uf8ff`),
          limit(15)
        )
      ),
      getDocs(
        query(
          collection(db, 'videos'),
          where('status', '==', 'ACTIVE'),
          where('visibility', '==', 'PUBLIC'),
          where('hashtags', 'array-contains', cleanTag),
          limit(20)
        )
      ),
    ]);
    return {
      users: usersSnap.docs.map((d) => d.data() as UserProfile),
      videos: videosSnap.docs.map((d) => d.data() as VideoPost),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'discover_search');
  }
}

const LOCAL_LIVE_ROOMS_KEY = 'sltiktok_local_live_rooms_v1';
const LOCAL_LIVE_COMMENTS_KEY = 'sltiktok_local_live_comments_v1';
const LOCAL_LIVE_UPDATED_EVENT = 'sltiktok_local_live_updated';

function readLocalLiveRooms(): Record<string, LiveRoom> {
  try {
    const raw = localStorage.getItem(LOCAL_LIVE_ROOMS_KEY);
    return raw ? (JSON.parse(raw) as Record<string, LiveRoom>) : {};
  } catch {
    return {};
  }
}

function writeLocalLiveRooms(rooms: Record<string, LiveRoom>): void {
  localStorage.setItem(LOCAL_LIVE_ROOMS_KEY, JSON.stringify(rooms));
  window.dispatchEvent(new CustomEvent(LOCAL_LIVE_UPDATED_EVENT));
}

function readLocalLiveComments(roomId: string): LiveComment[] {
  try {
    const raw = localStorage.getItem(LOCAL_LIVE_COMMENTS_KEY);
    const all = raw ? (JSON.parse(raw) as Record<string, LiveComment[]>) : {};
    return Array.isArray(all[roomId]) ? all[roomId] : [];
  } catch {
    return [];
  }
}

function appendLocalLiveComment(roomId: string, item: LiveComment): void {
  try {
    const raw = localStorage.getItem(LOCAL_LIVE_COMMENTS_KEY);
    const all = raw ? (JSON.parse(raw) as Record<string, LiveComment[]>) : {};
    const existing = Array.isArray(all[roomId]) ? all[roomId] : [];
    all[roomId] = [item, ...existing].slice(0, 60);
    localStorage.setItem(LOCAL_LIVE_COMMENTS_KEY, JSON.stringify(all));
    window.dispatchEvent(new CustomEvent(LOCAL_LIVE_UPDATED_EVENT, { detail: { roomId } }));
  } catch {
    // Ignore storage limits
  }
}

export async function fetchActiveLiveRooms(): Promise<LiveRoom[]> {
  const localRooms = Object.values(readLocalLiveRooms()).filter((r) => r.isActive);
  try {
    const q = query(collection(db, 'liveRooms'), where('isActive', '==', true), limit(12));
    const snap = await withTimeout(getDocs(q), 5000, 'Fetch live rooms');
    const remote = snap.docs.map((d) => d.data() as LiveRoom);
    const seen = new Set(remote.map((r) => r.id));
    return [...remote, ...localRooms.filter((r) => !seen.has(r.id))];
  } catch {
    return localRooms;
  }
}

export async function joinOrCreateLiveRoom(
  roomId: string,
  profile: UserProfile,
  isHost: boolean,
  title = 'SL TIKTOK LIVE'
): Promise<void> {
  const rooms = readLocalLiveRooms();
  if (isHost) {
    rooms[roomId] = {
      id: roomId,
      hostId: profile.uid,
      hostUsername: profile.username.slice(0, 32),
      title: title.trim().slice(0, 120) || 'SL TIKTOK LIVE',
      isActive: true,
      viewerCount: 1,
      createdAt: null,
    };
    writeLocalLiveRooms(rooms);
  } else if (rooms[roomId]) {
    rooms[roomId] = {
      ...rooms[roomId],
      viewerCount: (rooms[roomId].viewerCount || 1) + 1,
    };
    writeLocalLiveRooms(rooms);
  }

  if (!auth.currentUser?.emailVerified || isLocalPreviewUid(profile.uid) || roomId.startsWith('local_')) {
    return;
  }

  const roomRef = doc(db, 'liveRooms', roomId);
  try {
    if (isHost) {
      await setDoc(roomRef, {
        id: roomId,
        hostId: profile.uid,
        hostUsername: profile.username.slice(0, 32),
        title: title.trim().slice(0, 120) || 'SL TIKTOK LIVE',
        isActive: true,
        viewerCount: 1,
        createdAt: serverTimestamp(),
      });
    } else {
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(roomRef);
        if (!snap.exists() || snap.data().isActive !== true) return;
        tx.update(roomRef, { viewerCount: Number(snap.data().viewerCount || 0) + 1 });
      });
    }
  } catch {
    // Local room state already active
  }
}

export async function endLiveRoom(roomId: string): Promise<void> {
  const rooms = readLocalLiveRooms();
  if (rooms[roomId]) {
    rooms[roomId] = { ...rooms[roomId], isActive: false };
    writeLocalLiveRooms(rooms);
  }
  if (!auth.currentUser?.emailVerified) return;
  try {
    await updateDoc(doc(db, 'liveRooms', roomId), { isActive: false });
  } catch {
    // Local live room ended
  }
}

export function observeLiveRoom(roomId: string, onData: (room: LiveRoom | null) => void): Unsubscribe {
  const emitLocal = () => {
    const rooms = readLocalLiveRooms();
    onData(rooms[roomId] || null);
  };
  emitLocal();
  const handleLocal = () => emitLocal();
  window.addEventListener(LOCAL_LIVE_UPDATED_EVENT, handleLocal);

  if (!auth.currentUser) {
    return () => window.removeEventListener(LOCAL_LIVE_UPDATED_EVENT, handleLocal);
  }

  const unsub = onSnapshot(
    doc(db, 'liveRooms', roomId),
    (snap) => {
      if (snap.exists()) {
        onData(snap.data() as LiveRoom);
      } else {
        emitLocal();
      }
    },
    () => emitLocal()
  );

  return () => {
    window.removeEventListener(LOCAL_LIVE_UPDATED_EVENT, handleLocal);
    unsub();
  };
}

export function observeLiveComments(
  roomId: string,
  onData: (comments: LiveComment[]) => void
): Unsubscribe {
  let latestRemote: LiveComment[] = [];
  const emitMerged = () => {
    const local = readLocalLiveComments(roomId);
    const seen = new Set<string>();
    const merged: LiveComment[] = [];
    for (const c of [...local, ...latestRemote]) {
      if (!c?.id || seen.has(c.id)) continue;
      seen.add(c.id);
      merged.push(c);
    }
    onData(merged);
  };
  emitMerged();
  const handleLocal = () => emitMerged();
  window.addEventListener(LOCAL_LIVE_UPDATED_EVENT, handleLocal);

  if (!auth.currentUser) {
    return () => window.removeEventListener(LOCAL_LIVE_UPDATED_EVENT, handleLocal);
  }

  const q = query(
    collection(db, 'liveRooms', roomId, 'comments'),
    orderBy('createdAt', 'desc'),
    limit(40)
  );
  const unsub = onSnapshot(
    q,
    (snap) => {
      latestRemote = snap.docs.map((d) => d.data() as LiveComment);
      emitMerged();
    },
    () => emitMerged()
  );

  return () => {
    window.removeEventListener(LOCAL_LIVE_UPDATED_EVENT, handleLocal);
    unsub();
  };
}

export async function sendLiveComment(
  roomId: string,
  profile: UserProfile,
  text: string
): Promise<void> {
  const clean = text.trim().slice(0, 300);
  if (!clean) return;
  const commentId = makeId('lcmt');
  appendLocalLiveComment(roomId, {
    id: commentId,
    userId: profile.uid,
    username: profile.username.slice(0, 32),
    text: clean,
    createdAt: null,
  });

  if (!auth.currentUser?.emailVerified || isLocalPreviewUid(profile.uid)) {
    return;
  }

  try {
    await setDoc(doc(db, 'liveRooms', roomId, 'comments', commentId), {
      id: commentId,
      userId: profile.uid,
      username: profile.username.slice(0, 32),
      text: clean,
      createdAt: serverTimestamp(),
    });
  } catch {
    // Local live comment already displayed
  }
}

export function observeChatThreads(
  myUid: string,
  onData: (threads: ChatThread[]) => void
): Unsubscribe {
  let latestRemote: ChatThread[] = [];
  const emitMerged = () => {
    const local = getLocalChatThreads(myUid);
    const seen = new Set<string>();
    const merged: ChatThread[] = [];
    for (const t of [...latestRemote, ...local]) {
      if (!t?.id || seen.has(t.id)) continue;
      seen.add(t.id);
      merged.push(t);
    }
    merged.sort((a, b) => {
      const aMs = (a.updatedAt as unknown as { seconds?: number })?.seconds || 0;
      const bMs = (b.updatedAt as unknown as { seconds?: number })?.seconds || 0;
      return bMs - aMs;
    });
    onData(merged);
  };

  emitMerged();
  const handleLocal = () => emitMerged();
  window.addEventListener(LOCAL_THREADS_UPDATED_EVENT, handleLocal);

  if (!myUid || isLocalPreviewUid(myUid) || !auth.currentUser) {
    return () => {
      window.removeEventListener(LOCAL_THREADS_UPDATED_EVENT, handleLocal);
    };
  }

  const q = query(
    collection(db, 'chats'),
    where('participantIds', 'array-contains', myUid),
    orderBy('updatedAt', 'desc'),
    limit(30)
  );
  const unsub = onSnapshot(
    q,
    (snap) => {
      latestRemote = snap.docs.map((d) => d.data() as ChatThread);
      emitMerged();
    },
    () => {
      emitMerged();
    }
  );
  return () => {
    window.removeEventListener(LOCAL_THREADS_UPDATED_EVENT, handleLocal);
    unsub();
  };
}

export function observeDirectMessages(
  myUid: string,
  otherUid: string,
  onData: (messages: ChatMessage[]) => void
): Unsubscribe {
  const threadId = getChatThreadId(myUid, otherUid);
  let latestRemote: ChatMessage[] = [];

  const emitMerged = () => {
    const local = getLocalDirectMessages(threadId);
    const seen = new Set<string>();
    const merged: ChatMessage[] = [];
    for (const m of [...latestRemote, ...local]) {
      if (!m?.id || seen.has(m.id)) continue;
      seen.add(m.id);
      merged.push(m);
    }
    merged.sort((a, b) => {
      const aMs = a.createdAtMs || (((a.createdAt as unknown as { seconds?: number })?.seconds || 0) * 1000);
      const bMs = b.createdAtMs || (((b.createdAt as unknown as { seconds?: number })?.seconds || 0) * 1000);
      return aMs - bMs;
    });
    onData(merged);
  };

  emitMerged();
  const handleLocal = (ev: Event) => {
    const detail = (ev as CustomEvent<{ threadId?: string }>).detail;
    if (!detail?.threadId || detail.threadId === threadId) {
      emitMerged();
    }
  };
  window.addEventListener(LOCAL_DM_UPDATED_EVENT, handleLocal);

  const isStarterPeer = otherUid.startsWith('starter_');
  if (!myUid || isLocalPreviewUid(myUid) || isStarterPeer || !auth.currentUser) {
    return () => {
      window.removeEventListener(LOCAL_DM_UPDATED_EVENT, handleLocal);
    };
  }

  const q = query(
    collection(db, 'chats', threadId, 'messages'),
    orderBy('createdAt', 'asc'),
    limit(80)
  );
  const unsub = onSnapshot(
    q,
    (snap) => {
      latestRemote = snap.docs.map((d) => d.data() as ChatMessage);
      emitMerged();
    },
    () => {
      emitMerged();
    }
  );

  return () => {
    window.removeEventListener(LOCAL_DM_UPDATED_EVENT, handleLocal);
    unsub();
  };
}

export async function sendDirectMessage(
  myUid: string,
  otherUid: string,
  text: string,
  extras: SendMessageExtras = {}
): Promise<ChatMessage | null> {
  const fallbackLabel =
    extras.messageType === 'VOICE'
      ? 'Voice message'
      : extras.messageType === 'VIDEO'
      ? `Shared video: ${extras.sharedVideoTitle || 'Reel'}`
      : '';
  const clean = (text.trim() || fallbackLabel).slice(0, 1000);
  if (!clean || myUid === otherUid) return null;

  const threadId = getChatThreadId(myUid, otherUid);
  const msgId = makeId('msg');
  const localMsg = saveLocalDirectMessage(myUid, otherUid, clean, extras, msgId);

  const isStarterPeer = otherUid.startsWith('starter_');
  const isAudioSafe =
    !extras.audioUrl ||
    (!extras.audioUrl.startsWith('blob:') && !isIdbUrl(extras.audioUrl) && extras.audioUrl.length <= 1024);
  if (
    !auth.currentUser?.emailVerified ||
    isLocalPreviewUid(myUid) ||
    isLocalPreviewUid(otherUid) ||
    isStarterPeer ||
    !isAudioSafe
  ) {
    return localMsg;
  }

  const threadRef = doc(db, 'chats', threadId);
  const msgRef = doc(db, 'chats', threadId, 'messages', msgId);
  const previewText =
    extras.messageType === 'VOICE'
      ? '🎤 Voice message'
      : extras.messageType === 'VIDEO'
      ? `🎬 Shared a video`
      : clean;

  const msgDoc: Record<string, unknown> = {
    id: msgId,
    senderId: myUid,
    text: clean,
    messageType: extras.messageType || 'TEXT',
    createdAtMs: localMsg.createdAtMs || Date.now(),
    createdAt: serverTimestamp(),
  };
  if (extras.audioUrl) msgDoc.audioUrl = extras.audioUrl.slice(0, 1024);
  if (extras.audioDurationMs !== undefined) {
    msgDoc.audioDurationMs = Math.min(300000, Math.max(0, Math.round(extras.audioDurationMs)));
  }
  if (extras.sharedVideoId) msgDoc.sharedVideoId = extras.sharedVideoId.slice(0, 128);
  if (extras.sharedVideoTitle) msgDoc.sharedVideoTitle = extras.sharedVideoTitle.slice(0, 200);
  if (extras.sharedVideoThumb) msgDoc.sharedVideoThumb = extras.sharedVideoThumb.slice(0, 512);
  if (extras.sharedVideoCreator) msgDoc.sharedVideoCreator = extras.sharedVideoCreator.slice(0, 32);

  try {
    const existingThread = await getDoc(threadRef);
    const batch = writeBatch(db);
    if (!existingThread.exists()) {
      batch.set(threadRef, {
        id: threadId,
        participantIds: [myUid, otherUid].sort(),
        lastMessage: previewText.slice(0, 500),
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.update(threadRef, {
        lastMessage: previewText.slice(0, 500),
        updatedAt: serverTimestamp(),
      });
    }
    batch.set(msgRef, msgDoc);
    await batch.commit();
  } catch {
    // Local message is already saved and rendered immediately
  }
  return localMsg;
}

export async function blockUser(myUid: string, targetUid: string): Promise<void> {
  if (myUid === targetUid) return;
  if (!auth.currentUser?.emailVerified || isLocalPreviewUid(myUid) || targetUid.startsWith('starter_')) {
    return;
  }
  try {
    await setDoc(doc(db, 'users', myUid, 'blockedUsers', targetUid), {
      targetUid,
      blockedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `users/${myUid}/blockedUsers/${targetUid}`);
  }
}

export async function getBlockedUserIds(myUid: string): Promise<Set<string>> {
  if (!myUid || myUid.startsWith('local_') || !auth.currentUser) {
    return new Set();
  }
  try {
    const snap = await getDocs(query(collection(db, 'users', myUid, 'blockedUsers'), limit(100)));
    return new Set(snap.docs.map((d) => d.id));
  } catch {
    return new Set();
  }
}

export async function unblockUser(myUid: string, targetUid: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'users', myUid, 'blockedUsers', targetUid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `users/${myUid}/blockedUsers/${targetUid}`);
  }
}

export function observeNotifications(
  myUid: string,
  onData: (items: AppNotification[]) => void
): Unsubscribe {
  let latestRemote: AppNotification[] = [];
  const emitMerged = () => {
    const seeded = getSeededNotifications(myUid);
    const seen = new Set<string>();
    const merged: AppNotification[] = [];
    for (const n of [...latestRemote, ...seeded]) {
      if (!n?.id || seen.has(n.id)) continue;
      seen.add(n.id);
      merged.push(n);
    }
    merged.sort((a, b) => {
      const aMs = a.createdAtMs || (((a.createdAt as unknown as { seconds?: number })?.seconds || 0) * 1000);
      const bMs = b.createdAtMs || (((b.createdAt as unknown as { seconds?: number })?.seconds || 0) * 1000);
      return bMs - aMs;
    });
    onData(merged);
  };

  emitMerged();
  const handleLocal = () => emitMerged();
  window.addEventListener(LOCAL_NOTIFS_UPDATED_EVENT, handleLocal);

  if (!myUid || isLocalPreviewUid(myUid) || !auth.currentUser) {
    return () => {
      window.removeEventListener(LOCAL_NOTIFS_UPDATED_EVENT, handleLocal);
    };
  }
  const q = query(
    collection(db, 'users', myUid, 'notifications'),
    orderBy('createdAt', 'desc'),
    limit(30)
  );
  const unsub = onSnapshot(
    q,
    (snap) => {
      latestRemote = snap.docs.map((d) => d.data() as AppNotification);
      emitMerged();
    },
    () => {
      emitMerged();
    }
  );
  return () => {
    window.removeEventListener(LOCAL_NOTIFS_UPDATED_EVENT, handleLocal);
    unsub();
  };
}

export async function fetchMyVideos(uid: string): Promise<VideoPost[]> {
  const localMine = getLocalPublishedVideos(uid);
  const serverMine = uid ? await fetchServerSharedVideos(40, uid) : [];
  const mergedBase = mergeVideoLists(localMine, serverMine);
  if (!uid || isLocalPreviewUid(uid) || !auth.currentUser) {
    return mergedBase;
  }
  try {
    const q = query(
      collection(db, 'videos'),
      where('creatorId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(40)
    );
    const snap = await withTimeout(getDocs(q), 8000, 'Fetch my videos');
    const remote = snap.docs.map((d) => d.data() as VideoPost);
    return mergeVideoLists(mergedBase, remote);
  } catch {
    return mergedBase;
  }
}

export function observeMyVideos(uid: string, onData: (videos: VideoPost[]) => void): Unsubscribe {
  let latestRemote: VideoPost[] = [];
  let latestServer: VideoPost[] = [];
  const emitMerged = () => {
    onData(mergeVideoLists(getLocalPublishedVideos(uid), mergeVideoLists(latestServer, latestRemote)));
  };

  emitMerged();
  if (uid) {
    fetchServerSharedVideos(40, uid).then((items) => {
      latestServer = items;
      emitMerged();
    });
  }
  const handleLocalChange = () => emitMerged();
  window.addEventListener(LOCAL_VIDEOS_UPDATED_EVENT, handleLocalChange);

  if (!uid || isLocalPreviewUid(uid) || !auth.currentUser) {
    return () => {
      window.removeEventListener(LOCAL_VIDEOS_UPDATED_EVENT, handleLocalChange);
    };
  }

  const q = query(
    collection(db, 'videos'),
    where('creatorId', '==', uid),
    orderBy('createdAt', 'desc'),
    limit(40)
  );
  const unsub = onSnapshot(
    q,
    (snap) => {
      latestRemote = snap.docs.map((d) => d.data() as VideoPost);
      emitMerged();
    },
    () => {
      emitMerged();
    }
  );
  return () => {
    window.removeEventListener(LOCAL_VIDEOS_UPDATED_EVENT, handleLocalChange);
    unsub();
  };
}

export async function fetchSavedVideos(uid: string): Promise<VideoPost[]> {
  const localSaved = getLocalSavedVideos(uid);
  if (!uid || isLocalPreviewUid(uid) || !auth.currentUser) {
    return localSaved;
  }
  try {
    const savedSnap = await withTimeout(
      getDocs(query(collection(db, 'users', uid, 'savedVideos'), limit(30))),
      6000,
      'Fetch saved videos'
    );
    const ids = savedSnap.docs.map((d) => d.id);
    if (ids.length === 0) return localSaved;
    const results = await Promise.all(
      ids.map(async (id) => {
        const snap = await getDoc(doc(db, 'videos', id));
        return snap.exists() ? (snap.data() as VideoPost) : null;
      })
    );
    const remote = results.filter((v): v is VideoPost => v !== null);
    return mergeVideoLists(localSaved, remote);
  } catch {
    return localSaved;
  }
}

export async function fetchLikedVideos(uid: string): Promise<VideoPost[]> {
  const localLiked = getLocalLikedVideos(uid);
  if (!uid || isLocalPreviewUid(uid) || !auth.currentUser) {
    return localLiked;
  }
  try {
    const likedSnap = await withTimeout(
      getDocs(query(collection(db, 'users', uid, 'likedVideos'), limit(30))),
      6000,
      'Fetch liked videos'
    );
    const ids = likedSnap.docs.map((d) => d.id);
    if (ids.length === 0) return localLiked;
    const results = await Promise.all(
      ids.map(async (id) => {
        const snap = await getDoc(doc(db, 'videos', id));
        return snap.exists() ? (snap.data() as VideoPost) : null;
      })
    );
    const remote = results.filter((v): v is VideoPost => v !== null);
    return mergeVideoLists(localLiked, remote);
  } catch {
    return localLiked;
  }
}

export async function uploadMediaFile(blob: Blob): Promise<string> {
  if (!blob || blob.size === 0) {
    throw new Error('Please select a valid video or photo file.');
  }

  const rawType = (blob.type || '').split(';')[0].trim().toLowerCase();
  const contentType = rawType || 'video/mp4';

  // Persist large (>30MB) files directly in IndexedDB so they survive browser refreshes
  if (blob.size > 30 * 1024 * 1024) {
    return await saveBlobToIdb('media', blob);
  }

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 25000);

  try {
    const res = await fetch('/api/media/upload', {
      method: 'POST',
      headers: {
        'Content-Type': contentType,
      },
      body: blob,
      signal: controller.signal,
    });
    if (!res.ok) {
      return await saveBlobToIdb('media', blob);
    }
    const data = (await res.json()) as { url?: string };
    if (data?.url) {
      return data.url;
    }
    return await saveBlobToIdb('media', blob);
  } catch {
    return await saveBlobToIdb('media', blob);
  } finally {
    window.clearTimeout(timeoutId);
  }
}

export async function fetchSuggestedUsers(excludeUid: string, maxItems = 15): Promise<UserProfile[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'users'), where('isSuspended', '==', false), limit(maxItems))
    );
    return snap.docs
      .map((d) => d.data() as UserProfile)
      .filter((u) => u.uid !== excludeUid);
  } catch {
    return [];
  }
}

export function observeUserProfile(
  uid: string,
  onData: (profile: UserProfile | null) => void
): Unsubscribe {
  return onSnapshot(
    doc(db, 'users', uid),
    (snap) => {
      onData(snap.exists() ? (snap.data() as UserProfile) : null);
    },
    () => {
      // Non-blocking snapshot fallback
    }
  );
}

// ============================================================================
// PLATFORM CONFIG (FIRESTORE: platform_config/main)
// ============================================================================
export const DEFAULT_PLATFORM_CONFIG: PlatformConfig = {
  id: 'main',
  maintenanceMode: false,
  platformFeePct: 20,
  creatorRewardsUsdPer1kViews: 0.5,
  diamondUsdValue: 0.005,
  usdToLkrRate: 300,
  minWithdrawDiamonds: 100,
  minFollowersToEarn: 0,
  minViewsToEarn: 0,
  adsGlobalEnabled: true,
  adsRevenueSharePct: 55,
  updatedAt: null,
};

export async function fetchPlatformConfig(): Promise<PlatformConfig> {
  try {
    const snap = await getDoc(doc(db, 'platform_config', 'main'));
    if (!snap.exists()) return DEFAULT_PLATFORM_CONFIG;
    return { ...DEFAULT_PLATFORM_CONFIG, ...(snap.data() as Partial<PlatformConfig>) };
  } catch {
    return DEFAULT_PLATFORM_CONFIG;
  }
}

export function observePlatformConfig(onData: (cfg: PlatformConfig) => void): Unsubscribe {
  return onSnapshot(
    doc(db, 'platform_config', 'main'),
    (snap) => {
      if (!snap.exists()) {
        onData(DEFAULT_PLATFORM_CONFIG);
      } else {
        onData({ ...DEFAULT_PLATFORM_CONFIG, ...(snap.data() as Partial<PlatformConfig>) });
      }
    },
    () => {
      onData(DEFAULT_PLATFORM_CONFIG);
    }
  );
}

export async function savePlatformConfigInFirestore(
  cfg: Omit<PlatformConfig, 'id' | 'updatedAt'>
): Promise<void> {
  try {
    await setDoc(doc(db, 'platform_config', 'main'), {
      id: 'main',
      maintenanceMode: Boolean(cfg.maintenanceMode),
      platformFeePct: Math.max(0, Math.min(80, Number(cfg.platformFeePct) || 0)),
      creatorRewardsUsdPer1kViews: Math.max(0, Math.min(25, Number(cfg.creatorRewardsUsdPer1kViews) || 0)),
      diamondUsdValue: Math.max(0.001, Math.min(1, Number(cfg.diamondUsdValue) || 0.005)),
      usdToLkrRate: Math.max(50, Math.min(2000, Number(cfg.usdToLkrRate) || 300)),
      minWithdrawDiamonds: Math.max(10, Math.round(Number(cfg.minWithdrawDiamonds) || 100)),
      minFollowersToEarn: Math.max(0, Math.round(Number(cfg.minFollowersToEarn) || 0)),
      minViewsToEarn: Math.max(0, Math.round(Number(cfg.minViewsToEarn) || 0)),
      adsGlobalEnabled: Boolean(cfg.adsGlobalEnabled),
      adsRevenueSharePct: Math.max(10, Math.min(90, Math.round(Number(cfg.adsRevenueSharePct) || 55))),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'platform_config/main');
  }
}

// ============================================================================
// REPOSTS (FIRESTORE: reposts/{uid}_{videoId})
// ============================================================================
export function observeUserRepostVideoIds(
  uid: string,
  onData: (ids: Set<string>) => void
): Unsubscribe {
  if (!uid || isLocalPreviewUid(uid) || !auth.currentUser) {
    return () => {};
  }
  const q = query(collection(db, 'reposts'), where('userId', '==', uid), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      onData(new Set(snap.docs.map((d) => String(d.data().videoId))));
    },
    () => {
      onData(new Set());
    }
  );
}

export async function fetchUserRepostedVideos(uid: string): Promise<VideoPost[]> {
  if (!uid || isLocalPreviewUid(uid) || !auth.currentUser) {
    return [];
  }
  try {
    const snap = await getDocs(
      query(collection(db, 'reposts'), where('userId', '==', uid), limit(50))
    );
    const docs = snap.docs
      .map((d) => d.data() as { videoId: string; createdAt?: { toMillis?: () => number } })
      .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));

    const videos = await Promise.all(
      docs.map(async (item) => {
        try {
          const vSnap = await getDoc(doc(db, 'videos', item.videoId));
          return vSnap.exists() ? (vSnap.data() as VideoPost) : null;
        } catch {
          return null;
        }
      })
    );
    return videos.filter((v): v is VideoPost => v !== null && v.status === 'ACTIVE');
  } catch {
    return [];
  }
}

export async function toggleRepostInFirestore(uid: string, videoId: string): Promise<boolean> {
  if (!uid || isLocalPreviewUid(uid) || !auth.currentUser?.emailVerified || isLocalOnlyVideo(videoId)) {
    throw new Error('Preview mode repost');
  }
  const repostId = `${uid}_${videoId}`;
  const ref = doc(db, 'reposts', repostId);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await deleteDoc(ref);
      return false;
    } else {
      await setDoc(ref, {
        id: repostId,
        userId: uid,
        videoId,
        createdAt: serverTimestamp(),
      });
      return true;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `reposts/${repostId}`);
  }
}

// ============================================================================
// OWNER SETTINGS & BANK VAULT (FIRESTORE: owner_settings/main & bank_vault)
// ============================================================================
export const DEFAULT_OWNER_SETTINGS_MAIN: OwnerSettingsMain = {
  id: 'main',
  payhereMerchantId: DEFAULT_PAYHERE_MERCHANT_ID,
  payhereSandbox: true,
  totalCoinSalesLkr: 0,
  totalGiftCommissionLkr: 0,
  totalBoostRevenueLkr: 0,
  totalVerifiedBadgeLkr: 0,
  totalPayoutFeesLkr: 0,
  totalRevenueLkr: 0,
  updatedAt: null,
};

export const DEFAULT_OWNER_BANK_VAULT: OwnerBankVault = {
  id: 'bank_vault',
  bankName: 'Commercial Bank',
  branchName: '',
  accountNumber: '',
  accountHolderName: '',
  payhereMerchantId: DEFAULT_PAYHERE_MERCHANT_ID,
  payhereSandbox: true,
  isLocked: false,
  updatedAt: null,
};

export function observeOwnerSettingsMain(onData: (settings: OwnerSettingsMain) => void): Unsubscribe {
  return onSnapshot(
    doc(db, 'owner_settings', 'main'),
    (snap) => {
      if (!snap.exists()) {
        onData(DEFAULT_OWNER_SETTINGS_MAIN);
      } else {
        const data = snap.data() as Partial<OwnerSettingsMain>;
        onData({
          ...DEFAULT_OWNER_SETTINGS_MAIN,
          ...data,
          payhereMerchantId: data.payhereMerchantId || DEFAULT_PAYHERE_MERCHANT_ID,
        });
      }
    },
    () => {
      onData(DEFAULT_OWNER_SETTINGS_MAIN);
    }
  );
}

export function observeOwnerBankVault(onData: (vault: OwnerBankVault) => void): Unsubscribe {
  return onSnapshot(
    doc(db, 'owner_settings', 'bank_vault'),
    (snap) => {
      if (!snap.exists()) {
        onData(DEFAULT_OWNER_BANK_VAULT);
      } else {
        onData({ ...DEFAULT_OWNER_BANK_VAULT, ...(snap.data() as Partial<OwnerBankVault>) });
      }
    },
    () => {
      onData(DEFAULT_OWNER_BANK_VAULT);
    }
  );
}

export async function saveOwnerBankVaultInFirestore(
  vault: Omit<OwnerBankVault, 'id' | 'updatedAt'>
): Promise<void> {
  const vaultRef = doc(db, 'owner_settings', 'bank_vault');
  const mainRef = doc(db, 'owner_settings', 'main');
  try {
    await runTransaction(db, async (tx) => {
      const mainSnap = await tx.get(mainRef);
      const currMain = mainSnap.exists()
        ? (mainSnap.data() as Partial<OwnerSettingsMain>)
        : DEFAULT_OWNER_SETTINGS_MAIN;

      tx.set(vaultRef, {
        id: 'bank_vault',
        bankName: vault.bankName.trim().slice(0, 80) || 'Bank of Ceylon (BOC)',
        branchName: vault.branchName.trim().slice(0, 80),
        accountNumber: vault.accountNumber.trim().slice(0, 40),
        accountHolderName: vault.accountHolderName.trim().slice(0, 80),
        payhereMerchantId: vault.payhereMerchantId.trim().slice(0, 64),
        payhereSandbox: Boolean(vault.payhereSandbox),
        isLocked: Boolean(vault.isLocked),
        updatedAt: serverTimestamp(),
      });

      tx.set(mainRef, {
        id: 'main',
        payhereMerchantId: vault.payhereMerchantId.trim().slice(0, 64),
        payhereSandbox: Boolean(vault.payhereSandbox),
        totalCoinSalesLkr: Number(currMain.totalCoinSalesLkr || 0),
        totalGiftCommissionLkr: Number(currMain.totalGiftCommissionLkr || 0),
        totalBoostRevenueLkr: Number(currMain.totalBoostRevenueLkr || 0),
        totalVerifiedBadgeLkr: Number(currMain.totalVerifiedBadgeLkr || 0),
        totalPayoutFeesLkr: Number(currMain.totalPayoutFeesLkr || 0),
        totalRevenueLkr: Number(currMain.totalRevenueLkr || 0),
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'owner_settings/bank_vault');
  }
}

function buildIncrementedOwnerTotals(
  existingData: Partial<OwnerSettingsMain> | null,
  deltas: {
    coinSalesLkr?: number;
    giftCommissionLkr?: number;
    boostRevenueLkr?: number;
    verifiedBadgeLkr?: number;
    payoutFeesLkr?: number;
  }
) {
  const base = existingData || DEFAULT_OWNER_SETTINGS_MAIN;
  const addCoin = Number((deltas.coinSalesLkr || 0).toFixed(2));
  const addGift = Number((deltas.giftCommissionLkr || 0).toFixed(2));
  const addBoost = Number((deltas.boostRevenueLkr || 0).toFixed(2));
  const addVerified = Number((deltas.verifiedBadgeLkr || 0).toFixed(2));
  const addPayoutFee = Number((deltas.payoutFeesLkr || 0).toFixed(2));

  const nextCoin = Number((Number(base.totalCoinSalesLkr || 0) + addCoin).toFixed(2));
  const nextGift = Number((Number(base.totalGiftCommissionLkr || 0) + addGift).toFixed(2));
  const nextBoost = Number((Number(base.totalBoostRevenueLkr || 0) + addBoost).toFixed(2));
  const nextVerified = Number((Number(base.totalVerifiedBadgeLkr || 0) + addVerified).toFixed(2));
  const nextPayoutFee = Number((Number(base.totalPayoutFeesLkr || 0) + addPayoutFee).toFixed(2));
  const nextTotal = Number(
    (
      Number(base.totalRevenueLkr || 0) +
      addCoin +
      addGift +
      addBoost +
      addVerified +
      addPayoutFee
    ).toFixed(2)
  );

  return {
    coinSalesLkr: nextCoin,
    giftCommissionLkr: nextGift,
    boostRevenueLkr: nextBoost,
    verifiedBadgeLkr: nextVerified,
    payoutFeesLkr: nextPayoutFee,
    totalRevenueLkr: nextTotal,
  };
}

// ============================================================================
// COINS, GIFTS, BOOSTS, VERIFIED BADGES & TRANSACTIONS
// ============================================================================
export async function purchaseCoinsInFirestore(params: {
  uid: string;
  coins: number;
  priceLkr: number;
  priceUsd: number;
  gateway: string;
  platformFeePct: number;
  payhereOrderId?: string;
  verifiedByGateway?: boolean;
  fulfillmentSignature?: string;
}): Promise<number> {
  const txId = params.payhereOrderId?.replace(/[^a-zA-Z0-9_\-]/g, '_') || makeId('tx');
  const safeCoins = Math.max(1, Math.min(50000, Math.floor(params.coins)));
  const safeLkr = Number(Math.max(0, params.priceLkr).toFixed(2));
  const feeUsd = Number(((params.priceUsd * params.platformFeePct) / 100).toFixed(2));
  const feeLkr = Number(((safeLkr * params.platformFeePct) / 100).toFixed(2));
  const safeSig = (params.fulfillmentSignature || `local_${txId}`).slice(0, 128);
  const isVerifiedGateway = Boolean(params.verifiedByGateway);

  const runLocalFallback = () => {
    const updated = adjustLocalUserWallet(params.uid, { coinsDelta: safeCoins });
    appendLocalTransaction({
      id: txId,
      userId: params.uid,
      targetUserId: params.uid,
      type: 'COIN_PURCHASE',
      amountCoins: safeCoins,
      amountDiamonds: 0,
      amountUsd: Number(params.priceUsd.toFixed(2)),
      platformFeeUsd: feeUsd,
      amountLkr: safeLkr,
      platformFeeLkr: feeLkr,
      gateway: params.gateway.slice(0, 40),
      payhereOrderId: txId,
      description: `Purchased ${safeCoins} Coins via ${params.gateway} (LKR ${safeLkr.toLocaleString()})`.slice(0, 200),
    });
    incrementLocalOwnerTotals({ coinSalesLkr: safeLkr });
    return Number(updated?.coinsBalance ?? safeCoins);
  };

  if (!auth.currentUser?.emailVerified || isLocalPreviewUid(params.uid)) {
    return runLocalFallback();
  }

  const userRef = doc(db, 'users', params.uid);
  const ownerMainRef = doc(db, 'owner_settings', 'main');
  const txRef = doc(db, 'transactions', txId);

  try {
    return await runTransaction(db, async (tx) => {
      const [userSnap, ownerMainSnap] = await Promise.all([
        tx.get(userRef),
        tx.get(ownerMainRef),
      ]);
      const currCoins = userSnap.exists() ? Number(userSnap.data().coinsBalance || 0) : 0;
      const nextCoins = currCoins + safeCoins;
      const nextTotals = buildIncrementedOwnerTotals(
        ownerMainSnap.exists() ? (ownerMainSnap.data() as Partial<OwnerSettingsMain>) : null,
        { coinSalesLkr: safeLkr }
      );

      tx.update(userRef, {
        coinsBalance: nextCoins,
        lastCoinOrderId: txId,
      });
      tx.set(txRef, {
        id: txId,
        userId: params.uid,
        targetUserId: params.uid,
        type: 'COIN_PURCHASE',
        amountCoins: safeCoins,
        amountDiamonds: 0,
        amountUsd: Number(params.priceUsd.toFixed(2)),
        platformFeeUsd: feeUsd,
        amountLkr: safeLkr,
        platformFeeLkr: feeLkr,
        gateway: params.gateway.slice(0, 40),
        payhereOrderId: txId,
        verifiedByGateway: isVerifiedGateway,
        fulfillmentSignature: safeSig,
        description: `Purchased ${safeCoins} Coins via ${params.gateway} (LKR ${safeLkr.toLocaleString()})`.slice(0, 200),
        createdAt: serverTimestamp(),
      });

      if (ownerMainSnap.exists()) {
        tx.update(ownerMainRef, {
          totalCoinSalesLkr: nextTotals.coinSalesLkr,
          totalGiftCommissionLkr: nextTotals.giftCommissionLkr,
          totalBoostRevenueLkr: nextTotals.boostRevenueLkr,
          totalVerifiedBadgeLkr: nextTotals.verifiedBadgeLkr,
          totalPayoutFeesLkr: nextTotals.payoutFeesLkr,
          totalRevenueLkr: nextTotals.totalRevenueLkr,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.set(ownerMainRef, {
          id: 'main',
          payhereMerchantId: '',
          payhereSandbox: true,
          totalCoinSalesLkr: nextTotals.coinSalesLkr,
          totalGiftCommissionLkr: nextTotals.giftCommissionLkr,
          totalBoostRevenueLkr: nextTotals.boostRevenueLkr,
          totalVerifiedBadgeLkr: nextTotals.verifiedBadgeLkr,
          totalPayoutFeesLkr: nextTotals.payoutFeesLkr,
          totalRevenueLkr: nextTotals.totalRevenueLkr,
          updatedAt: serverTimestamp(),
        });
      }
      return nextCoins;
    });
  } catch {
    return runLocalFallback();
  }
}

export async function sendGiftInFirestore(params: {
  senderUid: string;
  creatorUid: string;
  creatorUsername: string;
  giftName: string;
  coinsCost: number;
  diamondUsdValue: number;
  usdToLkrRate?: number;
  platformFeePct: number;
}): Promise<{ remainingCoins: number; creatorDiamondsEarned: number }> {
  const txId = makeId('tx');
  const safeCoins = Math.max(1, Math.min(10000, Math.floor(params.coinsCost)));
  const breakdown = computeCommissionBreakdown({
    coinsCost: safeCoins,
    platformFeePct: params.platformFeePct,
    diamondUsdValue: params.diamondUsdValue,
    usdToLkrRate: params.usdToLkrRate || 300,
  });

  const runLocalGift = () => {
    const senderLocal = getLocalUserProfileByUid(params.senderUid);
    if (senderLocal && Math.floor(Number(senderLocal.coinsBalance ?? 0)) < safeCoins) {
      throw new Error('INSUFFICIENT_COINS');
    }
    const updatedSender = adjustLocalUserWallet(params.senderUid, { coinsDelta: -safeCoins });
    if (params.senderUid !== params.creatorUid) {
      adjustLocalUserWallet(params.creatorUid, {
        diamondsDelta: breakdown.creatorDiamondsEarned,
      });
    }
    appendLocalTransaction({
      id: txId,
      userId: params.senderUid,
      targetUserId: params.creatorUid,
      type: 'GIFT_SENT',
      amountCoins: safeCoins,
      amountDiamonds: breakdown.creatorDiamondsEarned,
      amountUsd: Number(breakdown.grossUsd.toFixed(2)),
      platformFeeUsd: Number(breakdown.platformFeeUsd.toFixed(2)),
      amountLkr: breakdown.grossLkr,
      platformFeeLkr: breakdown.platformFeeLkr,
      gateway: 'CoinsWallet',
      description: `Sent ${params.giftName} to @${params.creatorUsername}`.slice(0, 200),
    });
    incrementLocalOwnerTotals({ giftCommissionLkr: breakdown.platformFeeLkr });
    return {
      remainingCoins: Number(updatedSender?.coinsBalance ?? 0),
      creatorDiamondsEarned: breakdown.creatorDiamondsEarned,
    };
  };

  const isLocalTarget =
    !auth.currentUser?.emailVerified ||
    isLocalPreviewUid(params.senderUid) ||
    isLocalPreviewUid(params.creatorUid) ||
    params.creatorUid.startsWith('starter_');

  if (isLocalTarget) {
    return runLocalGift();
  }

  const senderRef = doc(db, 'users', params.senderUid);
  const creatorRef = doc(db, 'users', params.creatorUid);
  const ownerMainRef = doc(db, 'owner_settings', 'main');
  const txRef = doc(db, 'transactions', txId);

  try {
    return await runTransaction(db, async (tx) => {
      const [senderSnap, creatorSnap, ownerMainSnap] = await Promise.all([
        tx.get(senderRef),
        params.senderUid === params.creatorUid ? Promise.resolve(null) : tx.get(creatorRef),
        tx.get(ownerMainRef),
      ]);
      const currCoins = senderSnap.exists() ? Number(senderSnap.data().coinsBalance || 0) : 0;
      if (currCoins < safeCoins) {
        throw new Error('INSUFFICIENT_COINS');
      }

      const nextCoins = currCoins - safeCoins;
      if (params.senderUid === params.creatorUid) {
        tx.update(senderRef, { coinsBalance: nextCoins });
      } else {
        const currDiamonds =
          creatorSnap && creatorSnap.exists() ? Number(creatorSnap.data().diamondsBalance || 0) : 0;
        tx.update(senderRef, { coinsBalance: nextCoins });
        if (creatorSnap && creatorSnap.exists()) {
          tx.update(creatorRef, {
            diamondsBalance: currDiamonds + breakdown.creatorDiamondsEarned,
          });
        }
      }

      const nextTotals = buildIncrementedOwnerTotals(
        ownerMainSnap.exists() ? (ownerMainSnap.data() as Partial<OwnerSettingsMain>) : null,
        { giftCommissionLkr: breakdown.platformFeeLkr }
      );

      tx.set(txRef, {
        id: txId,
        userId: params.senderUid,
        targetUserId: params.creatorUid,
        type: 'GIFT_SENT',
        amountCoins: safeCoins,
        amountDiamonds: breakdown.creatorDiamondsEarned,
        amountUsd: Number(breakdown.grossUsd.toFixed(2)),
        platformFeeUsd: Number(breakdown.platformFeeUsd.toFixed(2)),
        amountLkr: breakdown.grossLkr,
        platformFeeLkr: breakdown.platformFeeLkr,
        gateway: 'CoinsWallet',
        description: `Sent ${params.giftName} to @${params.creatorUsername}`.slice(0, 200),
        createdAt: serverTimestamp(),
      });

      if (ownerMainSnap.exists()) {
        tx.update(ownerMainRef, {
          totalCoinSalesLkr: nextTotals.coinSalesLkr,
          totalGiftCommissionLkr: nextTotals.giftCommissionLkr,
          totalBoostRevenueLkr: nextTotals.boostRevenueLkr,
          totalVerifiedBadgeLkr: nextTotals.verifiedBadgeLkr,
          totalPayoutFeesLkr: nextTotals.payoutFeesLkr,
          totalRevenueLkr: nextTotals.totalRevenueLkr,
          updatedAt: serverTimestamp(),
        });
      }

      return {
        remainingCoins: nextCoins,
        creatorDiamondsEarned: breakdown.creatorDiamondsEarned,
      };
    });
  } catch (error) {
    if (error instanceof Error && error.message === 'INSUFFICIENT_COINS') {
      throw error;
    }
    return runLocalGift();
  }
}

export async function subscribeToCreatorInFirestore(params: {
  subscriberUid: string;
  creatorUid: string;
  creatorUsername: string;
  tierName: string;
  coinsPerMonth: number;
  diamondUsdValue: number;
  usdToLkrRate?: number;
  platformFeePct: number;
}): Promise<{ remainingCoins: number; creatorDiamondsEarned: number; grossLkr: number }> {
  const txId = makeId('sub');
  const safeCoins = Math.max(10, Math.min(20000, Math.floor(params.coinsPerMonth)));
  const breakdown = computeCommissionBreakdown({
    coinsCost: safeCoins,
    platformFeePct: params.platformFeePct,
    diamondUsdValue: params.diamondUsdValue,
    usdToLkrRate: params.usdToLkrRate || 300,
  });

  const runLocalSub = () => {
    const subProfile = getLocalUserProfileByUid(params.subscriberUid);
    if (subProfile && Math.floor(Number(subProfile.coinsBalance ?? 0)) < safeCoins) {
      throw new Error('INSUFFICIENT_COINS');
    }
    const updated = adjustLocalUserWallet(params.subscriberUid, { coinsDelta: -safeCoins });
    if (params.subscriberUid !== params.creatorUid) {
      adjustLocalUserWallet(params.creatorUid, {
        diamondsDelta: breakdown.creatorDiamondsEarned,
      });
    }
    appendLocalTransaction({
      id: txId,
      userId: params.subscriberUid,
      targetUserId: params.creatorUid,
      type: 'CREATOR_SUBSCRIPTION',
      amountCoins: safeCoins,
      amountDiamonds: breakdown.creatorDiamondsEarned,
      amountUsd: Number(breakdown.grossUsd.toFixed(2)),
      platformFeeUsd: Number(breakdown.platformFeeUsd.toFixed(2)),
      amountLkr: breakdown.grossLkr,
      platformFeeLkr: breakdown.platformFeeLkr,
      gateway: 'Subscriptions',
      description: `${params.tierName} subscription to @${params.creatorUsername}`.slice(0, 200),
    });
    incrementLocalOwnerTotals({ subscriptionRevenueLkr: breakdown.platformFeeLkr });
    return {
      remainingCoins: Number(updated?.coinsBalance ?? 0),
      creatorDiamondsEarned: breakdown.creatorDiamondsEarned,
      grossLkr: breakdown.grossLkr,
    };
  };

  if (
    !auth.currentUser?.emailVerified ||
    isLocalPreviewUid(params.subscriberUid) ||
    isLocalPreviewUid(params.creatorUid) ||
    params.creatorUid.startsWith('starter_')
  ) {
    return runLocalSub();
  }

  const subRef = doc(db, 'users', params.subscriberUid);
  const creatorRef = doc(db, 'users', params.creatorUid);
  const ownerMainRef = doc(db, 'owner_settings', 'main');
  const txRef = doc(db, 'transactions', txId);

  try {
    return await runTransaction(db, async (tx) => {
      const [subSnap, creatorSnap, ownerMainSnap] = await Promise.all([
        tx.get(subRef),
        tx.get(creatorRef),
        tx.get(ownerMainRef),
      ]);
      const currCoins = subSnap.exists() ? Number(subSnap.data().coinsBalance || 0) : 0;
      if (currCoins < safeCoins) {
        throw new Error('INSUFFICIENT_COINS');
      }
      const nextCoins = currCoins - safeCoins;
      tx.update(subRef, { coinsBalance: nextCoins });
      if (creatorSnap.exists()) {
        const currDiamonds = Number(creatorSnap.data().diamondsBalance || 0);
        tx.update(creatorRef, {
          diamondsBalance: currDiamonds + breakdown.creatorDiamondsEarned,
        });
      }

      const prevOwnerData = ownerMainSnap.exists()
        ? (ownerMainSnap.data() as Partial<OwnerSettingsMain>)
        : null;
      const prevSubLkr = Number(prevOwnerData?.totalSubscriptionRevenueLkr || 0);
      const nextSubLkr = Number((prevSubLkr + breakdown.platformFeeLkr).toFixed(2));
      const nextTotals = buildIncrementedOwnerTotals(prevOwnerData, {
        payoutFeesLkr: 0,
      });

      tx.set(txRef, {
        id: txId,
        userId: params.subscriberUid,
        targetUserId: params.creatorUid,
        type: 'CREATOR_SUBSCRIPTION',
        amountCoins: safeCoins,
        amountDiamonds: breakdown.creatorDiamondsEarned,
        amountUsd: Number(breakdown.grossUsd.toFixed(2)),
        platformFeeUsd: Number(breakdown.platformFeeUsd.toFixed(2)),
        amountLkr: breakdown.grossLkr,
        platformFeeLkr: breakdown.platformFeeLkr,
        gateway: 'Subscriptions',
        description: `${params.tierName} subscription to @${params.creatorUsername}`.slice(0, 200),
        createdAt: serverTimestamp(),
      });

      if (ownerMainSnap.exists()) {
        tx.update(ownerMainRef, {
          totalCoinSalesLkr: nextTotals.coinSalesLkr,
          totalGiftCommissionLkr: nextTotals.giftCommissionLkr,
          totalBoostRevenueLkr: nextTotals.boostRevenueLkr,
          totalVerifiedBadgeLkr: nextTotals.verifiedBadgeLkr,
          totalPayoutFeesLkr: nextTotals.payoutFeesLkr,
          totalSubscriptionRevenueLkr: nextSubLkr,
          totalRevenueLkr: Number((nextTotals.totalRevenueLkr + breakdown.platformFeeLkr).toFixed(2)),
          updatedAt: serverTimestamp(),
        });
      }

      return {
        remainingCoins: nextCoins,
        creatorDiamondsEarned: breakdown.creatorDiamondsEarned,
        grossLkr: breakdown.grossLkr,
      };
    });
  } catch (error) {
    if (error instanceof Error && error.message === 'INSUFFICIENT_COINS') {
      throw error;
    }
    return runLocalSub();
  }
}

export async function boostVideoWithPayHereInFirestore(params: {
  uid: string;
  videoId: string;
  tierLabel: string;
  priceLkr: number;
  usdToLkrRate: number;
  payhereOrderId: string;
  verifiedByGateway?: boolean;
  fulfillmentSignature?: string;
}): Promise<void> {
  const txId = params.payhereOrderId.replace(/[^a-zA-Z0-9_\-]/g, '_');
  const safeLkr = Number(Math.max(1, params.priceLkr).toFixed(2));
  const priceUsd = Number((safeLkr / Math.max(1, params.usdToLkrRate)).toFixed(2));
  const safeSig = (params.fulfillmentSignature || `local_${txId}`).slice(0, 128);
  const isVerifiedGateway = Boolean(params.verifiedByGateway);

  const recordLocal = () => {
    appendLocalTransaction({
      id: txId,
      userId: params.uid,
      targetUserId: params.uid,
      type: 'VIDEO_BOOST',
      amountCoins: 0,
      amountDiamonds: 0,
      amountUsd: priceUsd,
      platformFeeUsd: priceUsd,
      amountLkr: safeLkr,
      platformFeeLkr: safeLkr,
      gateway: 'PayHere',
      payhereOrderId: txId,
      description: `Video Boost (${params.tierLabel}) via PayHere`.slice(0, 200),
    });
    incrementLocalOwnerTotals({ boostRevenueLkr: safeLkr });
  };

  if (!auth.currentUser?.emailVerified || isLocalPreviewUid(params.uid) || isLocalOnlyVideo(params.videoId)) {
    recordLocal();
    return;
  }

  const videoRef = doc(db, 'videos', params.videoId);
  const txRef = doc(db, 'transactions', txId);
  const ownerMainRef = doc(db, 'owner_settings', 'main');

  try {
    await runTransaction(db, async (tx) => {
      const [videoSnap, ownerMainSnap] = await Promise.all([
        tx.get(videoRef),
        tx.get(ownerMainRef),
      ]);
      if (!videoSnap.exists()) {
        throw new Error('Video not found.');
      }

      const nextTotals = buildIncrementedOwnerTotals(
        ownerMainSnap.exists() ? (ownerMainSnap.data() as Partial<OwnerSettingsMain>) : null,
        { boostRevenueLkr: safeLkr }
      );

      tx.set(txRef, {
        id: txId,
        userId: params.uid,
        targetUserId: params.uid,
        type: 'VIDEO_BOOST',
        amountCoins: 0,
        amountDiamonds: 0,
        amountUsd: priceUsd,
        platformFeeUsd: priceUsd,
        amountLkr: safeLkr,
        platformFeeLkr: safeLkr,
        gateway: 'PayHere',
        payhereOrderId: txId,
        verifiedByGateway: isVerifiedGateway,
        fulfillmentSignature: safeSig,
        description: `Video Boost (${params.tierLabel}) via PayHere`.slice(0, 200),
        createdAt: serverTimestamp(),
      });

      tx.update(videoRef, {
        isFeatured: true,
        lastBoostOrderId: txId,
      });

      if (ownerMainSnap.exists()) {
        tx.update(ownerMainRef, {
          totalCoinSalesLkr: nextTotals.coinSalesLkr,
          totalGiftCommissionLkr: nextTotals.giftCommissionLkr,
          totalBoostRevenueLkr: nextTotals.boostRevenueLkr,
          totalVerifiedBadgeLkr: nextTotals.verifiedBadgeLkr,
          totalPayoutFeesLkr: nextTotals.payoutFeesLkr,
          totalRevenueLkr: nextTotals.totalRevenueLkr,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.set(ownerMainRef, {
          id: 'main',
          payhereMerchantId: '',
          payhereSandbox: true,
          totalCoinSalesLkr: nextTotals.coinSalesLkr,
          totalGiftCommissionLkr: nextTotals.giftCommissionLkr,
          totalBoostRevenueLkr: nextTotals.boostRevenueLkr,
          totalVerifiedBadgeLkr: nextTotals.verifiedBadgeLkr,
          totalPayoutFeesLkr: nextTotals.payoutFeesLkr,
          totalRevenueLkr: nextTotals.totalRevenueLkr,
          updatedAt: serverTimestamp(),
        });
      }
    });
  } catch {
    recordLocal();
  }
}

export async function activateVerifiedBadgeWithPayHereInFirestore(params: {
  uid: string;
  planLabel: string;
  priceLkr: number;
  usdToLkrRate: number;
  payhereOrderId: string;
  verifiedByGateway?: boolean;
  fulfillmentSignature?: string;
}): Promise<void> {
  const txId = params.payhereOrderId.replace(/[^a-zA-Z0-9_\-]/g, '_');
  const safeLkr = Number(Math.max(1, params.priceLkr).toFixed(2));
  const priceUsd = Number((safeLkr / Math.max(1, params.usdToLkrRate)).toFixed(2));
  const safeSig = (params.fulfillmentSignature || `local_${txId}`).slice(0, 128);
  const isVerifiedGateway = Boolean(params.verifiedByGateway);

  const recordLocal = () => {
    adjustLocalUserWallet(params.uid, { isVerified: true });
    appendLocalTransaction({
      id: txId,
      userId: params.uid,
      targetUserId: params.uid,
      type: 'VERIFIED_BADGE',
      amountCoins: 0,
      amountDiamonds: 0,
      amountUsd: priceUsd,
      platformFeeUsd: priceUsd,
      amountLkr: safeLkr,
      platformFeeLkr: safeLkr,
      gateway: 'PayHere',
      payhereOrderId: txId,
      description: `Verified Badge (${params.planLabel}) via PayHere`.slice(0, 200),
    });
    incrementLocalOwnerTotals({ verifiedBadgeLkr: safeLkr });
  };

  if (!auth.currentUser?.emailVerified || isLocalPreviewUid(params.uid)) {
    recordLocal();
    return;
  }

  const userRef = doc(db, 'users', params.uid);
  const txRef = doc(db, 'transactions', txId);
  const ownerMainRef = doc(db, 'owner_settings', 'main');

  try {
    await runTransaction(db, async (tx) => {
      const [userSnap, ownerMainSnap] = await Promise.all([
        tx.get(userRef),
        tx.get(ownerMainRef),
      ]);
      if (!userSnap.exists()) {
        throw new Error('User profile not found.');
      }

      const nextTotals = buildIncrementedOwnerTotals(
        ownerMainSnap.exists() ? (ownerMainSnap.data() as Partial<OwnerSettingsMain>) : null,
        { verifiedBadgeLkr: safeLkr }
      );

      tx.set(txRef, {
        id: txId,
        userId: params.uid,
        targetUserId: params.uid,
        type: 'VERIFIED_BADGE',
        amountCoins: 0,
        amountDiamonds: 0,
        amountUsd: priceUsd,
        platformFeeUsd: priceUsd,
        amountLkr: safeLkr,
        platformFeeLkr: safeLkr,
        gateway: 'PayHere',
        payhereOrderId: txId,
        verifiedByGateway: isVerifiedGateway,
        fulfillmentSignature: safeSig,
        description: `Verified Badge (${params.planLabel}) via PayHere`.slice(0, 200),
        createdAt: serverTimestamp(),
      });

      tx.update(userRef, {
        isVerified: true,
        lastVerifiedOrderId: txId,
      });

      if (ownerMainSnap.exists()) {
        tx.update(ownerMainRef, {
          totalCoinSalesLkr: nextTotals.coinSalesLkr,
          totalGiftCommissionLkr: nextTotals.giftCommissionLkr,
          totalBoostRevenueLkr: nextTotals.boostRevenueLkr,
          totalVerifiedBadgeLkr: nextTotals.verifiedBadgeLkr,
          totalPayoutFeesLkr: nextTotals.payoutFeesLkr,
          totalRevenueLkr: nextTotals.totalRevenueLkr,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.set(ownerMainRef, {
          id: 'main',
          payhereMerchantId: '',
          payhereSandbox: true,
          totalCoinSalesLkr: nextTotals.coinSalesLkr,
          totalGiftCommissionLkr: nextTotals.giftCommissionLkr,
          totalBoostRevenueLkr: nextTotals.boostRevenueLkr,
          totalVerifiedBadgeLkr: nextTotals.verifiedBadgeLkr,
          totalPayoutFeesLkr: nextTotals.payoutFeesLkr,
          totalRevenueLkr: nextTotals.totalRevenueLkr,
          updatedAt: serverTimestamp(),
        });
      }
    });
  } catch {
    recordLocal();
  }
}

// ============================================================================
// PAYOUT REQUESTS (FIRESTORE: payout_requests)
// ============================================================================
export async function submitPayoutRequestInFirestore(params: {
  uid: string;
  username: string;
  amountDiamonds: number;
  method: string;
  destinationLabel: string;
  accountHolderName: string;
  config: PlatformConfig;
}): Promise<{ request: PayoutRequest; remainingDiamonds: number }> {
  const requestId = makeId('pay');
  const requested = Math.floor(params.amountDiamonds);

  if (!Number.isFinite(requested) || requested < params.config.minWithdrawDiamonds) {
    throw new Error(`Minimum withdrawal threshold is ${params.config.minWithdrawDiamonds} Diamonds.`);
  }

  const amountUsd = Number((requested * params.config.diamondUsdValue).toFixed(2));
  const amountLkr = Number((amountUsd * params.config.usdToLkrRate).toFixed(2));

  const runLocalPayout = async () => {
    const localProf = getLocalUserProfileByUid(params.uid);
    const currDiamonds = Number(localProf?.diamondsBalance ?? 0);
    if (localProf && currDiamonds < requested) {
      throw new Error('Insufficient Diamonds balance.');
    }
    const updated = adjustLocalUserWallet(params.uid, { diamondsDelta: -requested });
    const record: PayoutRequest = {
      id: requestId,
      userId: params.uid,
      username: params.username.slice(0, 32),
      amountDiamonds: requested,
      amountUsd,
      amountLkr,
      method: params.method.slice(0, 64),
      destinationLabel: params.destinationLabel.slice(0, 160),
      accountHolderName: params.accountHolderName.slice(0, 80) || params.username,
      status: 'PENDING',
      adminNote: '',
      createdAt: null,
      updatedAt: null,
    };
    saveLocalPayoutRequest(record);
    const payoutHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
    if (auth.currentUser) {
      const token = await auth.currentUser.getIdToken().catch(() => '');
      if (token) payoutHeaders.Authorization = `Bearer ${token}`;
    }
    fetch('/api/payouts', {
      method: 'POST',
      headers: payoutHeaders,
      body: JSON.stringify({
        id: requestId,
        uid: params.uid,
        username: params.username,
        amountDiamonds: requested,
        method: params.method,
        destinationLabel: params.destinationLabel,
      }),
    }).catch(() => {});

    return {
      request: record,
      remainingDiamonds: Number(updated?.diamondsBalance ?? Math.max(0, currDiamonds - requested)),
    };
  };

  if (!auth.currentUser?.emailVerified || isLocalPreviewUid(params.uid)) {
    return await runLocalPayout();
  }

  const userRef = doc(db, 'users', params.uid);
  const reqRef = doc(db, 'payout_requests', requestId);

  try {
    const remainingDiamonds = await runTransaction(db, async (tx) => {
      const userSnap = await tx.get(userRef);
      const currDiamonds = userSnap.exists() ? Number(userSnap.data().diamondsBalance || 0) : 0;
      if (currDiamonds < requested) {
        throw new Error('Insufficient Diamonds balance.');
      }
      const nextDiamonds = currDiamonds - requested;
      tx.update(userRef, { diamondsBalance: nextDiamonds });
      tx.set(reqRef, {
        id: requestId,
        userId: params.uid,
        username: params.username.slice(0, 32),
        amountDiamonds: requested,
        amountUsd,
        amountLkr,
        method: params.method.slice(0, 64),
        destinationLabel: params.destinationLabel.slice(0, 160),
        accountHolderName: params.accountHolderName.slice(0, 80) || params.username,
        status: 'PENDING',
        adminNote: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return nextDiamonds;
    });

    const payoutHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
    const token = await auth.currentUser.getIdToken().catch(() => '');
    if (token) payoutHeaders.Authorization = `Bearer ${token}`;
    fetch('/api/payouts', {
      method: 'POST',
      headers: payoutHeaders,
      body: JSON.stringify({
        id: requestId,
        uid: params.uid,
        username: params.username,
        amountDiamonds: requested,
        method: params.method,
        destinationLabel: params.destinationLabel,
      }),
    }).catch(() => {});

    return {
      request: {
        id: requestId,
        userId: params.uid,
        username: params.username,
        amountDiamonds: requested,
        amountUsd,
        amountLkr,
        method: params.method,
        destinationLabel: params.destinationLabel,
        accountHolderName: params.accountHolderName || params.username,
        status: 'PENDING',
        adminNote: '',
        createdAt: null,
        updatedAt: null,
      },
      remainingDiamonds,
    };
  } catch (error) {
    if (error instanceof Error && (error.message.includes('Insufficient') || error.message.includes('Minimum'))) {
      throw error;
    }
    return await runLocalPayout();
  }
}

export function observeMyPayoutRequests(
  uid: string,
  onData: (items: PayoutRequest[]) => void
): Unsubscribe {
  let latestRemote: PayoutRequest[] = [];
  const emitMerged = () => {
    const local = getLocalPayoutRequests(uid);
    const seen = new Set(latestRemote.map((p) => p.id));
    onData([...latestRemote, ...local.filter((p) => !seen.has(p.id))]);
  };
  emitMerged();
  const onLocal = () => emitMerged();
  window.addEventListener(LOCAL_MONETIZATION_EVENT, onLocal);

  if (!uid || isLocalPreviewUid(uid) || !auth.currentUser) {
    return () => window.removeEventListener(LOCAL_MONETIZATION_EVENT, onLocal);
  }

  const q = query(collection(db, 'payout_requests'), where('userId', '==', uid), limit(50));
  const unsub = onSnapshot(
    q,
    (snap) => {
      latestRemote = snap.docs
        .map((d) => d.data() as PayoutRequest)
        .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
      emitMerged();
    },
    () => emitMerged()
  );

  return () => {
    window.removeEventListener(LOCAL_MONETIZATION_EVENT, onLocal);
    unsub();
  };
}

// ============================================================================
// OWNER ADMIN REAL-TIME CONTROL CENTER QUERIES & MUTATIONS
// ============================================================================
export function observeAllPayoutRequestsForAdmin(
  onData: (items: PayoutRequest[]) => void
): Unsubscribe {
  const q = query(collection(db, 'payout_requests'), orderBy('createdAt', 'desc'), limit(100));
  return onSnapshot(
    q,
    (snap) => onData(snap.docs.map((d) => d.data() as PayoutRequest)),
    (error) => handleFirestoreError(error, OperationType.LIST, 'payout_requests')
  );
}

export function observeAllTransactionsForAdmin(
  onData: (items: WalletTransaction[]) => void
): Unsubscribe {
  const q = query(collection(db, 'transactions'), orderBy('createdAt', 'desc'), limit(150));
  return onSnapshot(
    q,
    (snap) => onData(snap.docs.map((d) => d.data() as WalletTransaction)),
    (error) => handleFirestoreError(error, OperationType.LIST, 'transactions')
  );
}

export function observeAllUsersForAdmin(onData: (users: UserProfile[]) => void): Unsubscribe {
  const q = query(collection(db, 'users'), limit(100));
  return onSnapshot(
    q,
    (snap) => onData(snap.docs.map((d) => d.data() as UserProfile)),
    (error) => handleFirestoreError(error, OperationType.LIST, 'users')
  );
}

export function observeAllVideosForAdmin(onData: (videos: VideoPost[]) => void): Unsubscribe {
  const q = query(collection(db, 'videos'), orderBy('createdAt', 'desc'), limit(100));
  return onSnapshot(
    q,
    (snap) => onData(snap.docs.map((d) => d.data() as VideoPost)),
    (error) => handleFirestoreError(error, OperationType.LIST, 'videos')
  );
}

export async function processPayoutRequestInFirestore(params: {
  requestId: string;
  decision: 'PAID' | 'REJECTED';
  platformFeePct?: number;
  adminNote?: string;
}): Promise<void> {
  const reqRef = doc(db, 'payout_requests', params.requestId);
  const ownerMainRef = doc(db, 'owner_settings', 'main');
  const txId = makeId('tx');
  const txRef = doc(db, 'transactions', txId);

  try {
    await runTransaction(db, async (tx) => {
      const [reqSnap, ownerMainSnap] = await Promise.all([
        tx.get(reqRef),
        tx.get(ownerMainRef),
      ]);
      if (!reqSnap.exists()) throw new Error('Payout request not found.');
      const data = reqSnap.data() as PayoutRequest;
      if (data.status !== 'PENDING') throw new Error('Payout already processed.');

      if (params.decision === 'REJECTED') {
        const userRef = doc(db, 'users', data.userId);
        const userSnap = await tx.get(userRef);
        if (userSnap.exists()) {
          const currDiamonds = Number(userSnap.data().diamondsBalance || 0);
          tx.update(userRef, { diamondsBalance: currDiamonds + data.amountDiamonds });
        }
      } else {
        const feePct = Math.max(0, Math.min(80, Number(params.platformFeePct || 0)));
        const payoutFeeUsd = Number(((data.amountUsd * feePct) / 100).toFixed(2));
        const payoutFeeLkr = Number(((data.amountLkr * feePct) / 100).toFixed(2));
        const nextTotals = buildIncrementedOwnerTotals(
          ownerMainSnap.exists() ? (ownerMainSnap.data() as Partial<OwnerSettingsMain>) : null,
          { payoutFeesLkr: payoutFeeLkr }
        );

        tx.set(txRef, {
          id: txId,
          userId: data.userId,
          targetUserId: data.userId,
          type: 'PAYOUT',
          amountCoins: 0,
          amountDiamonds: data.amountDiamonds,
          amountUsd: data.amountUsd,
          platformFeeUsd: payoutFeeUsd,
          amountLkr: data.amountLkr,
          platformFeeLkr: payoutFeeLkr,
          gateway: data.method.slice(0, 40),
          description: `Paid creator withdrawal (${data.method})`.slice(0, 200),
          createdAt: serverTimestamp(),
        });

        if (ownerMainSnap.exists()) {
          tx.update(ownerMainRef, {
            totalCoinSalesLkr: nextTotals.coinSalesLkr,
            totalGiftCommissionLkr: nextTotals.giftCommissionLkr,
            totalBoostRevenueLkr: nextTotals.boostRevenueLkr,
            totalVerifiedBadgeLkr: nextTotals.verifiedBadgeLkr,
            totalPayoutFeesLkr: nextTotals.payoutFeesLkr,
            totalRevenueLkr: nextTotals.totalRevenueLkr,
            updatedAt: serverTimestamp(),
          });
        }
      }

      tx.update(reqRef, {
        status: params.decision,
        adminNote: (params.adminNote || '').slice(0, 240),
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `payout_requests/${params.requestId}`);
  }
}

export async function adminSetUserSuspended(targetUid: string, isSuspended: boolean): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', targetUid), { isSuspended });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${targetUid}`);
  }
}

export async function adminSetUserVerified(targetUid: string, isVerified: boolean): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', targetUid), { isVerified });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${targetUid}`);
  }
}

export async function adminUpdateVideoModeration(
  videoId: string,
  updates: { status?: 'ACTIVE' | 'REMOVED'; isFeatured?: boolean }
): Promise<void> {
  try {
    await updateDoc(doc(db, 'videos', videoId), updates);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `videos/${videoId}`);
  }
}
