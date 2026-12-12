import test from 'node:test';
import assert from 'node:assert/strict';
import {
  categorizeNotification,
  countUnreadByCategory,
  filterInboxItems,
  formatAudioDuration,
  isEmojiOnlyMessage,
} from './inboxHelpers';
import { AppNotification } from '../types';

test('categorizeNotification routes followers, activity, and system items', () => {
  assert.equal(
    categorizeNotification({ title: 'New Follower', body: '@nimal started following you' }),
    'FOLLOWERS'
  );
  assert.equal(
    categorizeNotification({ title: 'Liked your video', body: '@kasun liked your clip' }),
    'ACTIVITY'
  );
  assert.equal(
    categorizeNotification({ title: 'System update', body: 'Creator Rewards rate updated' }),
    'SYSTEM'
  );
});

test('countUnreadByCategory excludes read IDs', () => {
  const items: AppNotification[] = [
    { id: '1', recipientUid: 'u', actorUid: 'a', title: 'New Follower', body: 'hi', category: 'FOLLOWERS', createdAt: null },
    { id: '2', recipientUid: 'u', actorUid: 'b', title: 'New Like', body: 'liked', category: 'ACTIVITY', createdAt: null },
    { id: '3', recipientUid: 'u', actorUid: 'sys', title: 'System', body: 'update', category: 'SYSTEM', createdAt: null },
  ];
  const counts = countUnreadByCategory(items, new Set(['1']));
  assert.deepEqual(counts, { FOLLOWERS: 0, ACTIVITY: 1, SYSTEM: 1 });
});

test('formatAudioDuration formats seconds cleanly', () => {
  assert.equal(formatAudioDuration(4200), '0:04');
  assert.equal(formatAudioDuration(65000), '1:05');
});

test('isEmojiOnlyMessage detects short emoji reactions', () => {
  assert.equal(isEmojiOnlyMessage('❤️🔥'), true);
  assert.equal(isEmojiOnlyMessage('Hello ❤️'), false);
  assert.equal(isEmojiOnlyMessage('   '), false);
});

test('filterInboxItems filters by username, displayName, or subtitle', () => {
  const items = [
    { username: 'colombo_nights', displayName: 'Colombo Nights', subtitle: 'Hey!' },
    { username: 'kandy_dance', displayName: 'Kandy Heritage', subtitle: 'Cool reel' },
  ];
  assert.equal(filterInboxItems(items, 'kandy').length, 1);
  assert.equal(filterInboxItems(items, 'Hey').length, 1);
  assert.equal(filterInboxItems(items, '').length, 2);
});
