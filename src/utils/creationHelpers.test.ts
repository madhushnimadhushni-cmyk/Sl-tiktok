import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampTrimRange,
  computeMixedVolumes,
  extractHashtags,
  formatTimerClock,
  getMaxDurationSec,
  insertCaptionToken,
  parseStickers,
  serializeSticker,
} from './creationHelpers';

test('getMaxDurationSec returns TikTok durations', () => {
  assert.equal(getMaxDurationSec('15s'), 15);
  assert.equal(getMaxDurationSec('60s'), 60);
  assert.equal(getMaxDurationSec('3m'), 180);
  assert.equal(getMaxDurationSec('PHOTO'), 0);
});

test('formatTimerClock formats mm:ss cleanly', () => {
  assert.equal(formatTimerClock(0), '00:00');
  assert.equal(formatTimerClock(15), '00:15');
  assert.equal(formatTimerClock(125), '02:05');
});

test('clampTrimRange enforces minimum 1s window and total bounds', () => {
  assert.deepEqual(clampTrimRange(2, 10, 20), {
    startSec: 2,
    endSec: 10,
    clippedDurationSec: 8,
  });
  assert.deepEqual(clampTrimRange(14.5, 14.6, 15, 1), {
    startSec: 14,
    endSec: 15,
    clippedDurationSec: 1,
  });
});

test('computeMixedVolumes converts 0-100 sliders and respects mute', () => {
  assert.deepEqual(computeMixedVolumes(80, 50, false), {
    videoVolume: 0.8,
    musicVolume: 0.5,
  });
  assert.deepEqual(computeMixedVolumes(80, 65, true), {
    videoVolume: 0,
    musicVolume: 0.65,
  });
});

test('insertCaptionToken inserts hashtags and mentions with spacing', () => {
  assert.equal(insertCaptionToken('', '#srilanka'), '#srilanka ');
  assert.equal(insertCaptionToken('Colombo vibes', '@kandy_heritage'), 'Colombo vibes @kandy_heritage ');
  assert.deepEqual(extractHashtags('Sunset #Colombo #SriLanka #colombo'), ['colombo', 'srilanka']);
});

test('sticker serialization round-trips coordinates', () => {
  const token = serializeSticker({ id: '1', emoji: '🔥', xPct: 35, yPct: 62 });
  assert.equal(token, '🔥::35::62');
  const parsed = parseStickers([token]);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].emoji, '🔥');
  assert.equal(parsed[0].xPct, 35);
  assert.equal(parsed[0].yPct, 62);
});
