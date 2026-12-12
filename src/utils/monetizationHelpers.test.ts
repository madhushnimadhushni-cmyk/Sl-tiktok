import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFeedStreamWithAds,
  computeCommissionBreakdown,
  validatePayoutDetails,
} from './monetizationHelpers';
import { VideoPost } from '../types';

function makeVideo(id: string): VideoPost {
  return {
    id,
    creatorId: 'creator_1',
    creatorUsername: 'creator_1',
    creatorAvatarUrl: '',
    videoUrl: '',
    thumbnailUrl: '',
    caption: '',
    hashtags: [],
    soundTitle: 'Sound',
    durationMs: 15000,
    viewsCount: 0,
    likesCount: 0,
    dislikesCount: 0,
    commentsCount: 0,
    savesCount: 0,
    visibility: 'PUBLIC',
    status: 'ACTIVE',
    createdAt: null,
  };
}

test('buildFeedStreamWithAds interleaves SponsoredAdCard after every 3rd video when enabled', () => {
  const videos = [makeVideo('v1'), makeVideo('v2'), makeVideo('v3'), makeVideo('v4')];
  const withAds = buildFeedStreamWithAds(videos, true, 3);
  assert.equal(withAds.length, 5);
  assert.equal(withAds[2].kind, 'video');
  assert.equal(withAds[3].kind, 'ad');
  assert.equal(withAds[4].kind, 'video');

  const withoutAds = buildFeedStreamWithAds(videos, false, 3);
  assert.equal(withoutAds.length, 4);
  assert.ok(withoutAds.every((item) => item.kind === 'video'));
});

test('computeCommissionBreakdown splits diamonds and owner platform fee accurately', () => {
  const res = computeCommissionBreakdown({
    coinsCost: 500,
    platformFeePct: 20,
    diamondUsdValue: 0.005,
    usdToLkrRate: 300,
  });
  assert.equal(res.creatorDiamondsEarned, 400);
  assert.equal(res.grossUsd, 2.5);
  assert.equal(res.platformFeeUsd, 0.5);
  assert.equal(res.grossLkr, 750);
  assert.equal(res.platformFeeLkr, 150);
});

test('validatePayoutDetails validates PayPal, Payoneer, and Bank accounts', () => {
  const paypalOk = validatePayoutDetails({
    method: 'paypal',
    accountHolderName: 'Hirusha',
    bankName: '',
    accountNumber: '',
    paypalEmail: 'creator@paypal.com',
    payoneerEmail: '',
  });
  assert.equal(paypalOk.ok, true);
  assert.equal(paypalOk.methodLabel, 'PayPal');
  assert.equal(paypalOk.destinationLabel, 'PayPal · creator@paypal.com');

  const paypalBad = validatePayoutDetails({
    method: 'paypal',
    accountHolderName: 'Hirusha',
    bankName: '',
    accountNumber: '',
    paypalEmail: 'invalid-email',
    payoneerEmail: '',
  });
  assert.equal(paypalBad.ok, false);

  const bankOk = validatePayoutDetails({
    method: 'sri_lanka_bank',
    accountHolderName: 'Hirusha',
    bankName: 'Commercial Bank of Ceylon',
    accountNumber: '8001234567',
    paypalEmail: '',
    payoneerEmail: '',
  });
  assert.equal(bankOk.ok, true);
  assert.equal(bankOk.methodLabel, 'Sri Lankan Bank Transfer');
});
