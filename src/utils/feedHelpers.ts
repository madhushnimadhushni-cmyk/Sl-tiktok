import { VideoPost } from '../types';

export type GuestActionType =
  | 'like'
  | 'dislike'
  | 'comment'
  | 'save'
  | 'share'
  | 'repost'
  | 'follow'
  | 'gift'
  | 'upload'
  | 'inbox'
  | 'profile'
  | 'report'
  | 'story'
  | 'message'
  | 'friends';

const GATED_ACTIONS = new Set<GuestActionType>([
  'like',
  'dislike',
  'comment',
  'save',
  'share',
  'repost',
  'follow',
  'gift',
  'upload',
  'inbox',
  'profile',
  'report',
  'story',
  'message',
  'friends',
]);

export function requiresAuthenticatedUser(
  isAuthenticated: boolean,
  action: GuestActionType
): boolean {
  if (isAuthenticated) return false;
  return GATED_ACTIONS.has(action);
}

export function prependUniqueVideo(existing: VideoPost[], newVideo: VideoPost): VideoPost[] {
  if (!newVideo || !newVideo.id) return existing;
  return [newVideo, ...existing.filter((item) => item.id !== newVideo.id)];
}

export function mergeFeedVideosPreservingExisting(params: {
  injectedPosts: VideoPost[];
  fetchedPosts: VideoPost[];
  existingPosts: VideoPost[];
  allowExistingFallback?: boolean;
}): VideoPost[] {
  const { injectedPosts, fetchedPosts, existingPosts, allowExistingFallback = true } = params;
  const seen = new Set<string>();
  const result: VideoPost[] = [];

  const appendUnique = (list: VideoPost[]) => {
    for (const post of list) {
      if (!post || !post.id || seen.has(post.id)) continue;
      seen.add(post.id);
      result.push(post);
    }
  };

  appendUnique(injectedPosts);
  appendUnique(fetchedPosts);
  if (allowExistingFallback) {
    appendUnique(existingPosts);
  }

  return result;
}

export function getNextPasswordInputType(isVisible: boolean): 'text' | 'password' {
  return isVisible ? 'text' : 'password';
}
