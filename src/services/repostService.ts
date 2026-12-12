import { VideoPost } from '../types';
import { auth } from '../lib/firebase';
import { isLocalPreviewUid } from './localAuthService';
import {
  fetchUserRepostedVideos,
  observeUserRepostVideoIds,
  toggleRepostInFirestore,
} from './firestoreService';

const STORAGE_PREFIX = 'sltiktok_reposts_';
export const REPOSTS_UPDATED_EVENT = 'sltiktok_reposts_updated';

function readStorage(uid: string): VideoPost[] {
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${uid}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeStorage(uid: string, items: VideoPost[]): void {
  try {
    const serializable = items.map((item) => ({
      ...item,
      createdAt: null,
    }));
    localStorage.setItem(`${STORAGE_PREFIX}${uid}`, JSON.stringify(serializable));
    window.dispatchEvent(new CustomEvent(REPOSTS_UPDATED_EVENT, { detail: { uid } }));
  } catch {
    // Ignore storage quota errors
  }
}

export function getRepostedVideos(uid: string): VideoPost[] {
  return readStorage(uid);
}

export function getRepostedVideoIds(uid: string): Set<string> {
  return new Set(readStorage(uid).map((v) => v.id));
}

export async function syncRepostsFromFirestore(uid: string): Promise<VideoPost[]> {
  if (!uid || isLocalPreviewUid(uid) || !auth.currentUser) {
    return readStorage(uid);
  }
  const remoteVideos = await fetchUserRepostedVideos(uid);
  if (remoteVideos.length > 0) {
    writeStorage(uid, remoteVideos);
    return remoteVideos;
  }
  return readStorage(uid);
}

export function subscribeUserReposts(
  uid: string,
  onIds: (ids: Set<string>) => void
): () => void {
  if (!uid || isLocalPreviewUid(uid) || !auth.currentUser) {
    return () => {};
  }
  return observeUserRepostVideoIds(uid, (ids) => {
    onIds(ids);
  });
}

export async function toggleRepostVideo(uid: string, post: VideoPost): Promise<boolean> {
  const existing = readStorage(uid);
  const existsLocally = existing.some((v) => v.id === post.id);
  const optimisticNext = !existsLocally;

  if (existsLocally) {
    writeStorage(
      uid,
      existing.filter((v) => v.id !== post.id)
    );
  } else {
    writeStorage(uid, [post, ...existing]);
  }

  try {
    const nowReposted = await toggleRepostInFirestore(uid, post.id);
    return nowReposted;
  } catch {
    return optimisticNext;
  }
}
