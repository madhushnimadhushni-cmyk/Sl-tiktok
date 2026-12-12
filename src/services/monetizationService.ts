import { PayoutRequest, PlatformConfig, UserProfile } from '../types';
import {
  fetchPlatformConfig,
  observeMyPayoutRequests,
  observePlatformConfig,
  submitPayoutRequestInFirestore,
} from './firestoreService';
import { WALLET_UPDATED_EVENT } from './localMonetizationService';

export {
  appendLocalTransaction,
  getLocalOwnerTotals,
  getLocalPayoutRequests,
  getLocalTransactions,
  incrementLocalOwnerTotals,
  LOCAL_MONETIZATION_EVENT,
  mergeOwnerSettingsWithLocal,
  saveLocalPayoutRequest,
  updateLocalPayoutStatus,
  WALLET_UPDATED_EVENT,
  type LocalOwnerTotals,
  type LocalTransactionRecord,
} from './localMonetizationService';

export type PayoutMethodType =
  | 'sri_lanka_bank'
  | 'paypal'
  | 'payoneer'
  | 'international_bank';

export interface PayoutAccountSettings {
  method: PayoutMethodType;
  accountHolderName: string;
  bankName: string;
  branchOrSwift: string;
  accountNumber: string;
  paypalEmail: string;
  payoneerEmail: string;
}

export type PayoutHistoryItem = PayoutRequest;
export type MonetizationRates = PlatformConfig;

export const DEFAULT_RATES: PlatformConfig = {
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

export function getUserCoins(user: UserProfile | null | undefined): number {
  return Math.max(0, Math.floor(Number(user?.coinsBalance ?? 0)));
}

export function getUserDiamonds(user: UserProfile | null | undefined): number {
  return Math.max(0, Math.floor(Number(user?.diamondsBalance ?? 0)));
}

export function getAdsEnabled(uid: string): boolean {
  return localStorage.getItem(`sltiktok_ads_enabled_${uid}`) === '1';
}

export function setAdsEnabled(uid: string, enabled: boolean): void {
  localStorage.setItem(`sltiktok_ads_enabled_${uid}`, enabled ? '1' : '0');
}

export function getCreatorRewardsEnrolled(uid: string): boolean {
  return localStorage.getItem(`sltiktok_rewards_enrolled_${uid}`) === '1';
}

export function setCreatorRewardsEnrolled(uid: string, enrolled: boolean): void {
  localStorage.setItem(`sltiktok_rewards_enrolled_${uid}`, enrolled ? '1' : '0');
}

export function getPayoutSettings(uid: string, defaultHolder = ''): PayoutAccountSettings {
  try {
    const raw = localStorage.getItem(`sltiktok_payout_settings_${uid}`);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PayoutAccountSettings>;
      return {
        method: parsed.method || 'sri_lanka_bank',
        accountHolderName: parsed.accountHolderName || defaultHolder,
        bankName: parsed.bankName || 'Commercial Bank of Ceylon',
        branchOrSwift: parsed.branchOrSwift || '',
        accountNumber: parsed.accountNumber || '',
        paypalEmail: parsed.paypalEmail || '',
        payoneerEmail: parsed.payoneerEmail || '',
      };
    }
  } catch {
    // Fallback below
  }
  return {
    method: 'sri_lanka_bank',
    accountHolderName: defaultHolder,
    bankName: 'Commercial Bank of Ceylon',
    branchOrSwift: '',
    accountNumber: '',
    paypalEmail: '',
    payoneerEmail: '',
  };
}

export function savePayoutSettings(uid: string, settings: PayoutAccountSettings): void {
  localStorage.setItem(`sltiktok_payout_settings_${uid}`, JSON.stringify(settings));
}

export async function fetchLiveMonetizationRates(): Promise<PlatformConfig> {
  return fetchPlatformConfig();
}

export function subscribeLiveMonetizationRates(onData: (cfg: PlatformConfig) => void): () => void {
  return observePlatformConfig(onData);
}

export function subscribeMyPayoutHistory(
  uid: string,
  onData: (items: PayoutRequest[]) => void
): () => void {
  return observeMyPayoutRequests(uid, onData);
}

export async function submitCreatorWithdrawal(params: {
  user: UserProfile;
  amountDiamonds: number;
  method: string;
  destinationLabel: string;
  accountHolderName: string;
  rates: PlatformConfig;
}): Promise<{ ok: boolean; error?: string; record?: PayoutRequest; remainingDiamonds?: number }> {
  const available = getUserDiamonds(params.user);
  const requested = Math.floor(params.amountDiamonds);

  if (!Number.isFinite(requested) || requested <= 0) {
    return { ok: false, error: 'Enter a valid diamond amount.' };
  }
  if (requested < params.rates.minWithdrawDiamonds) {
    return {
      ok: false,
      error: `Minimum withdrawal threshold is ${params.rates.minWithdrawDiamonds} Diamonds.`,
    };
  }
  if (requested > available) {
    return { ok: false, error: 'Insufficient Diamonds balance.' };
  }

  try {
    const { request, remainingDiamonds } = await submitPayoutRequestInFirestore({
      uid: params.user.uid,
      username: params.user.username,
      amountDiamonds: requested,
      method: params.method,
      destinationLabel: params.destinationLabel,
      accountHolderName: params.accountHolderName,
      config: params.rates,
    });
    window.dispatchEvent(new CustomEvent(WALLET_UPDATED_EVENT));
    return { ok: true, record: request, remainingDiamonds };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to submit payout request.',
    };
  }
}
