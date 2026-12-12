import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  getNextPasswordInputType,
  mergeFeedVideosPreservingExisting,
  prependUniqueVideo,
  requiresAuthenticatedUser,
} from './feedHelpers';
import { VideoPost } from '../types';

function makePost(id: string, overrides: Partial<VideoPost> = {}): VideoPost {
  return {
    id,
    creatorId: 'creator_1',
    creatorUsername: 'creator_one',
    creatorAvatarUrl: '',
    videoUrl: `https://example.com/${id}.mp4`,
    thumbnailUrl: `https://example.com/${id}.jpg`,
    caption: `Post ${id}`,
    hashtags: ['srilanka'],
    soundTitle: 'Original Sound',
    durationMs: 15000,
    viewsCount: 0,
    likesCount: 0,
    dislikesCount: 0,
    commentsCount: 0,
    savesCount: 0,
    visibility: 'PUBLIC',
    status: 'ACTIVE',
    createdAt: null,
    ...overrides,
  };
}

describe('feedHelpers', () => {
  it('prepends new video to top without overwriting existing videos or duplicating ids', () => {
    const existing = [makePost('v1'), makePost('v2'), makePost('v3')];
    const uploaded = makePost('v_new');
    const updated = prependUniqueVideo(existing, uploaded);

    assert.deepEqual(
      updated.map((v) => v.id),
      ['v_new', 'v1', 'v2', 'v3']
    );

    const rePrepended = prependUniqueVideo(updated, makePost('v2', { caption: 'Updated v2' }));
    assert.deepEqual(
      rePrepended.map((v) => v.id),
      ['v2', 'v_new', 'v1', 'v3']
    );
    assert.equal(rePrepended[0].caption, 'Updated v2');
  });

  it('merges injected, fetched, and previous session posts without wiping existing feed items', () => {
    const existing = [makePost('session_1'), makePost('starter_1')];
    const fetched = [makePost('starter_1'), makePost('starter_2')];
    const injected = [makePost('uploaded_1')];

    const merged = mergeFeedVideosPreservingExisting({
      injectedPosts: injected,
      fetchedPosts: fetched,
      existingPosts: existing,
    });

    assert.deepEqual(
      merged.map((v) => v.id),
      ['uploaded_1', 'starter_1', 'starter_2', 'session_1']
    );
  });

  it('enforces guest login gate for interactive actions and tabs when unauthenticated', () => {
    const gated = [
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
    ] as const;

    for (const action of gated) {
      assert.equal(requiresAuthenticatedUser(false, action), true);
      assert.equal(requiresAuthenticatedUser(true, action), false);
    }
  });

  it('toggles password input type cleanly', () => {
    assert.equal(getNextPasswordInputType(false), 'password');
    assert.equal(getNextPasswordInputType(true), 'text');
  });
});
