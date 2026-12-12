import { CreatorSubscription, PlatformConfig, UserProfile } from '../types';
import { subscribeToCreatorInFirestore } from './firestoreService';
import { WALLET_UPDATED_EVENT } from './monetizationService';

const SUBSCRIPTIONS_KEY = 'sltiktok_creator_subscriptions_v1';
export const SUBSCRIPTIONS_UPDATED_EVENT = 'sltiktok_subscriptions_updated';

export const DEFAULT_SUBSCRIPTION_TIER = {
  tierName: 'Fan Club VIP',
  coinsPerMonth: 300,
  perks: [
    'Exclusive VIP Fan supporter badge',
    'Priority replies in LIVE rooms & comments',
    'Direct creator support (auto-credits creator Diamonds)',
  ],
};

function readAllSubscriptions(): CreatorSubscription[] {
  try {
    const raw = localStorage.getItem(SUBSCRIPTIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as CreatorSubscription[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeAllSubscriptions(items: CreatorSubscription[]): void {
  localStorage.setItem(SUBSCRIPTIONS_KEY, JSON.stringify(items.slice(0, 300)));
  window.dispatchEvent(new CustomEvent(SUBSCRIPTIONS_UPDATED_EVENT));
}

export function getMySubscriptions(subscriberUid: string): CreatorSubscription[] {
  return readAllSubscriptions().filter(
    (s) => s.subscriberUid === subscriberUid && s.status === 'ACTIVE'
  );
}

export function getCreatorActiveSubscribers(creatorUid: string): CreatorSubscription[] {
  return readAllSubscriptions().filter(
    (s) => s.creatorUid === creatorUid && s.status === 'ACTIVE'
  );
}

export function isSubscribedToCreator(subscriberUid: string, creatorUid: string): boolean {
  return getMySubscriptions(subscriberUid).some((s) => s.creatorUid === creatorUid);
}

export async function subscribeToCreator(params: {
  subscriber: UserProfile;
  creatorUid: string;
  creatorUsername: string;
  config: PlatformConfig;
}): Promise<{
  ok: boolean;
  error?: string;
  remainingCoins?: number;
  subscription?: CreatorSubscription;
}> {
  if (params.subscriber.uid === params.creatorUid) {
    return { ok: false, error: 'You cannot subscribe to your own channel.' };
  }

  const coinsCost = DEFAULT_SUBSCRIPTION_TIER.coinsPerMonth;
  const currentCoins = Math.floor(Number(params.subscriber.coinsBalance ?? 0));
  if (currentCoins < coinsCost) {
    return { ok: false, error: 'INSUFFICIENT_COINS' };
  }

  try {
    const res = await subscribeToCreatorInFirestore({
      subscriberUid: params.subscriber.uid,
      creatorUid: params.creatorUid,
      creatorUsername: params.creatorUsername,
      tierName: DEFAULT_SUBSCRIPTION_TIER.tierName,
      coinsPerMonth: coinsCost,
      diamondUsdValue: params.config.diamondUsdValue,
      usdToLkrRate: params.config.usdToLkrRate,
      platformFeePct: params.config.platformFeePct,
    });

    const nowMs = Date.now();
    const record: CreatorSubscription = {
      id: `sub_${params.subscriber.uid.slice(0, 8)}_${params.creatorUid.slice(0, 8)}`,
      subscriberUid: params.subscriber.uid,
      creatorUid: params.creatorUid,
      creatorUsername: params.creatorUsername,
      tierName: DEFAULT_SUBSCRIPTION_TIER.tierName,
      coinsPerMonth: coinsCost,
      priceLkr: res.grossLkr,
      status: 'ACTIVE',
      startedAtMs: nowMs,
      renewsAtMs: nowMs + 30 * 24 * 60 * 60 * 1000,
    };

    const existing = readAllSubscriptions().filter(
      (s) => !(s.subscriberUid === params.subscriber.uid && s.creatorUid === params.creatorUid)
    );
    writeAllSubscriptions([record, ...existing]);
    window.dispatchEvent(new CustomEvent(WALLET_UPDATED_EVENT));

    return { ok: true, remainingCoins: res.remainingCoins, subscription: record };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to complete subscription.';
    return { ok: false, error: msg };
  }
}

export function cancelCreatorSubscription(subscriberUid: string, creatorUid: string): void {
  const all = readAllSubscriptions();
  const next = all.map((s) =>
    s.subscriberUid === subscriberUid && s.creatorUid === creatorUid
      ? { ...s, status: 'CANCELLED' as const }
      : s
  );
  writeAllSubscriptions(next);
}
