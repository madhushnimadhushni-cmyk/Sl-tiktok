import { OwnerSettingsMain, PayoutRequest, WalletTransaction } from '../types';

export const WALLET_UPDATED_EVENT = 'sltiktok_wallet_updated';
export const LOCAL_MONETIZATION_EVENT = 'sltiktok_local_monetization_updated';

const LOCAL_TX_KEY = 'sltiktok_local_transactions_v1';
const LOCAL_OWNER_TOTALS_KEY = 'sltiktok_local_owner_totals_v1';
const LOCAL_PAYOUTS_KEY = 'sltiktok_local_payouts_v1';

export interface LocalOwnerTotals {
  totalCoinSalesLkr: number;
  totalGiftCommissionLkr: number;
  totalBoostRevenueLkr: number;
  totalVerifiedBadgeLkr: number;
  totalPayoutFeesLkr: number;
  totalSubscriptionRevenueLkr: number;
  totalRevenueLkr: number;
}

const DEFAULT_LOCAL_OWNER_TOTALS: LocalOwnerTotals = {
  totalCoinSalesLkr: 0,
  totalGiftCommissionLkr: 0,
  totalBoostRevenueLkr: 0,
  totalVerifiedBadgeLkr: 0,
  totalPayoutFeesLkr: 0,
  totalSubscriptionRevenueLkr: 0,
  totalRevenueLkr: 0,
};

export interface LocalTransactionRecord {
  id: string;
  userId: string;
  targetUserId: string;
  type: WalletTransaction['type'];
  amountCoins: number;
  amountDiamonds: number;
  amountUsd: number;
  platformFeeUsd: number;
  amountLkr?: number;
  platformFeeLkr?: number;
  gateway?: string;
  payhereOrderId?: string;
  description: string;
  createdAtMs: number;
}

export function getLocalTransactions(): WalletTransaction[] {
  try {
    const raw = localStorage.getItem(LOCAL_TX_KEY);
    if (!raw) return [];
    const list = JSON.parse(raw) as LocalTransactionRecord[];
    if (!Array.isArray(list)) return [];
    return list.map((item) => ({
      id: item.id,
      userId: item.userId,
      targetUserId: item.targetUserId,
      type: item.type,
      amountCoins: item.amountCoins,
      amountDiamonds: item.amountDiamonds,
      amountUsd: item.amountUsd,
      platformFeeUsd: item.platformFeeUsd,
      amountLkr: item.amountLkr,
      platformFeeLkr: item.platformFeeLkr,
      gateway: item.gateway,
      payhereOrderId: item.payhereOrderId,
      description: item.description,
      createdAt: null,
    }));
  } catch {
    return [];
  }
}

export function appendLocalTransaction(tx: Omit<LocalTransactionRecord, 'createdAtMs'>): void {
  try {
    const raw = localStorage.getItem(LOCAL_TX_KEY);
    const list = raw ? (JSON.parse(raw) as LocalTransactionRecord[]) : [];
    const next: LocalTransactionRecord[] = [
      { ...tx, createdAtMs: Date.now() },
      ...list.filter((item) => item.id !== tx.id),
    ].slice(0, 200);
    localStorage.setItem(LOCAL_TX_KEY, JSON.stringify(next));
    window.dispatchEvent(new CustomEvent(LOCAL_MONETIZATION_EVENT));
  } catch {
    // Ignore storage quota errors
  }
}

export function getLocalOwnerTotals(): LocalOwnerTotals {
  try {
    const raw = localStorage.getItem(LOCAL_OWNER_TOTALS_KEY);
    if (!raw) return DEFAULT_LOCAL_OWNER_TOTALS;
    return { ...DEFAULT_LOCAL_OWNER_TOTALS, ...(JSON.parse(raw) as Partial<LocalOwnerTotals>) };
  } catch {
    return DEFAULT_LOCAL_OWNER_TOTALS;
  }
}

export function incrementLocalOwnerTotals(deltas: {
  coinSalesLkr?: number;
  giftCommissionLkr?: number;
  boostRevenueLkr?: number;
  verifiedBadgeLkr?: number;
  payoutFeesLkr?: number;
  subscriptionRevenueLkr?: number;
}): LocalOwnerTotals {
  const curr = getLocalOwnerTotals();
  const addCoin = Number((deltas.coinSalesLkr || 0).toFixed(2));
  const addGift = Number((deltas.giftCommissionLkr || 0).toFixed(2));
  const addBoost = Number((deltas.boostRevenueLkr || 0).toFixed(2));
  const addVerified = Number((deltas.verifiedBadgeLkr || 0).toFixed(2));
  const addFee = Number((deltas.payoutFeesLkr || 0).toFixed(2));
  const addSub = Number((deltas.subscriptionRevenueLkr || 0).toFixed(2));

  const next: LocalOwnerTotals = {
    totalCoinSalesLkr: Number((curr.totalCoinSalesLkr + addCoin).toFixed(2)),
    totalGiftCommissionLkr: Number((curr.totalGiftCommissionLkr + addGift).toFixed(2)),
    totalBoostRevenueLkr: Number((curr.totalBoostRevenueLkr + addBoost).toFixed(2)),
    totalVerifiedBadgeLkr: Number((curr.totalVerifiedBadgeLkr + addVerified).toFixed(2)),
    totalPayoutFeesLkr: Number((curr.totalPayoutFeesLkr + addFee).toFixed(2)),
    totalSubscriptionRevenueLkr: Number((curr.totalSubscriptionRevenueLkr + addSub).toFixed(2)),
    totalRevenueLkr: Number(
      (curr.totalRevenueLkr + addCoin + addGift + addBoost + addVerified + addFee + addSub).toFixed(2)
    ),
  };
  localStorage.setItem(LOCAL_OWNER_TOTALS_KEY, JSON.stringify(next));
  window.dispatchEvent(new CustomEvent(LOCAL_MONETIZATION_EVENT));
  return next;
}

export function mergeOwnerSettingsWithLocal(remote: OwnerSettingsMain): OwnerSettingsMain {
  const local = getLocalOwnerTotals();
  return {
    ...remote,
    totalCoinSalesLkr: Number((Number(remote.totalCoinSalesLkr || 0) + local.totalCoinSalesLkr).toFixed(2)),
    totalGiftCommissionLkr: Number(
      (Number(remote.totalGiftCommissionLkr || 0) + local.totalGiftCommissionLkr).toFixed(2)
    ),
    totalBoostRevenueLkr: Number(
      (Number(remote.totalBoostRevenueLkr || 0) + local.totalBoostRevenueLkr).toFixed(2)
    ),
    totalVerifiedBadgeLkr: Number(
      (Number(remote.totalVerifiedBadgeLkr || 0) + local.totalVerifiedBadgeLkr).toFixed(2)
    ),
    totalPayoutFeesLkr: Number((Number(remote.totalPayoutFeesLkr || 0) + local.totalPayoutFeesLkr).toFixed(2)),
    totalSubscriptionRevenueLkr: Number(
      (Number(remote.totalSubscriptionRevenueLkr || 0) + local.totalSubscriptionRevenueLkr).toFixed(2)
    ),
    totalRevenueLkr: Number((Number(remote.totalRevenueLkr || 0) + local.totalRevenueLkr).toFixed(2)),
  };
}

export function getLocalPayoutRequests(uid?: string): PayoutRequest[] {
  try {
    const raw = localStorage.getItem(LOCAL_PAYOUTS_KEY);
    if (!raw) return [];
    const list = JSON.parse(raw) as PayoutRequest[];
    if (!Array.isArray(list)) return [];
    return uid ? list.filter((p) => p.userId === uid) : list;
  } catch {
    return [];
  }
}

export function saveLocalPayoutRequest(req: PayoutRequest): void {
  const all = getLocalPayoutRequests();
  const next = [req, ...all.filter((p) => p.id !== req.id)].slice(0, 200);
  localStorage.setItem(LOCAL_PAYOUTS_KEY, JSON.stringify(next));
  window.dispatchEvent(new CustomEvent(LOCAL_MONETIZATION_EVENT));
}

export function updateLocalPayoutStatus(requestId: string, status: 'PAID' | 'REJECTED', feeLkr = 0): void {
  const all = getLocalPayoutRequests();
  const idx = all.findIndex((p) => p.id === requestId);
  if (idx >= 0) {
    all[idx] = { ...all[idx], status };
    localStorage.setItem(LOCAL_PAYOUTS_KEY, JSON.stringify(all));
    if (status === 'PAID' && feeLkr > 0) {
      incrementLocalOwnerTotals({ payoutFeesLkr: feeLkr });
    }
    window.dispatchEvent(new CustomEvent(LOCAL_MONETIZATION_EVENT));
  }
}
