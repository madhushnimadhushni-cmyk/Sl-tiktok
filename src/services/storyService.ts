import { VideoPost } from '../types';

export interface UserStoryItem {
  id: string;
  videoId: string;
  creatorUsername: string;
  videoUrl: string;
  thumbnailUrl: string;
  caption: string;
  addedAt: number;
}

export interface InboxShareLogItem {
  id: string;
  peerUid: string;
  peerUsername: string;
  peerAvatarUrl: string;
  videoId: string;
  message: string;
  createdAt: number;
}

export const STORIES_UPDATED_EVENT = 'sltiktok_stories_updated';
export const INBOX_LOGS_UPDATED_EVENT = 'sltiktok_inbox_logs_updated';

const STORY_TTL_MS = 24 * 60 * 60 * 1000;

export function getActiveStories(uid: string): UserStoryItem[] {
  try {
    const raw = localStorage.getItem(`sltiktok_stories_${uid}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as UserStoryItem[];
    if (!Array.isArray(parsed)) return [];
    const now = Date.now();
    return parsed.filter((s) => now - s.addedAt < STORY_TTL_MS);
  } catch {
    return [];
  }
}

export function addVideoToStory(uid: string, post: VideoPost): UserStoryItem[] {
  const existing = getActiveStories(uid).filter((s) => s.videoId !== post.id);
  const next: UserStoryItem[] = [
    {
      id: `story_${post.id}_${Date.now()}`,
      videoId: post.id,
      creatorUsername: post.creatorUsername,
      videoUrl: post.videoUrl,
      thumbnailUrl: post.thumbnailUrl,
      caption: post.caption,
      addedAt: Date.now(),
    },
    ...existing,
  ].slice(0, 20);
  localStorage.setItem(`sltiktok_stories_${uid}`, JSON.stringify(next));
  window.dispatchEvent(new CustomEvent(STORIES_UPDATED_EVENT));
  return next;
}

export function getNotInterestedIds(uid: string): Set<string> {
  try {
    const raw = localStorage.getItem(`sltiktok_not_interested_${uid}`);
    if (!raw) return new Set();
    const arr = JSON.parse(raw) as string[];
    return new Set(Array.isArray(arr) ? arr : []);
  } catch {
    return new Set();
  }
}

export function markVideoNotInterested(uid: string, videoId: string): Set<string> {
  const set = getNotInterestedIds(uid);
  set.add(videoId);
  localStorage.setItem(`sltiktok_not_interested_${uid}`, JSON.stringify(Array.from(set)));
  return set;
}

export function getInboxShareLogs(uid: string): InboxShareLogItem[] {
  try {
    const raw = localStorage.getItem(`sltiktok_inbox_share_logs_${uid}`);
    if (!raw) return [];
    const arr = JSON.parse(raw) as InboxShareLogItem[];
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

export function appendInboxShareLog(
  uid: string,
  entry: Omit<InboxShareLogItem, 'id' | 'createdAt'>
): InboxShareLogItem[] {
  const existing = getInboxShareLogs(uid);
  const next: InboxShareLogItem[] = [
    {
      ...entry,
      id: `sharelog_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      createdAt: Date.now(),
    },
    ...existing,
  ].slice(0, 50);
  localStorage.setItem(`sltiktok_inbox_share_logs_${uid}`, JSON.stringify(next));
  window.dispatchEvent(new CustomEvent(INBOX_LOGS_UPDATED_EVENT));
  return next;
}
