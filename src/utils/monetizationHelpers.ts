import { VideoPost } from '../types';

export type FeedStreamItem =
  | { kind: 'video'; post: VideoPost }
  | { kind: 'ad'; adId: string };

export function buildFeedStreamWithAds(
  videos: VideoPost[],
  adsEnabled: boolean,
  interval = 3
): FeedStreamItem[] {
  const safeInterval = Math.max(2, Math.floor(interval));
  const items: FeedStreamItem[] = [];
  videos.forEach((post, index) => {
    items.push({ kind: 'video', post });
    if (adsEnabled && videos.length >= 2 && (index + 1) % safeInterval === 0) {
      items.push({ kind: 'ad', adId: `sponsored_ad_${Math.floor((index + 1) / safeInterval)}` });
    }
  });
  return items;
}

export function computeCommissionBreakdown(params: {
  coinsCost: number;
  platformFeePct: number;
  diamondUsdValue: number;
  usdToLkrRate: number;
}): {
  creatorDiamondsEarned: number;
  grossUsd: number;
  platformFeeUsd: number;
  grossLkr: number;
  platformFeeLkr: number;
} {
  const safeCoins = Math.max(1, Math.min(50000, Math.floor(params.coinsCost)));
  const feeRatio = Math.max(0, Math.min(80, params.platformFeePct)) / 100;
  const creatorDiamondsEarned = Math.max(1, Math.round(safeCoins * (1 - feeRatio)));
  const grossUsd = Number((safeCoins * params.diamondUsdValue).toFixed(4));
  const platformFeeUsd = Number((grossUsd * feeRatio).toFixed(4));
  const lkrRate = Math.max(1, params.usdToLkrRate || 300);
  const grossLkr = Number((grossUsd * lkrRate).toFixed(2));
  const platformFeeLkr = Number((platformFeeUsd * lkrRate).toFixed(2));

  return {
    creatorDiamondsEarned,
    grossUsd,
    platformFeeUsd,
    grossLkr,
    platformFeeLkr,
  };
}

export function validatePayoutDetails(params: {
  method: 'sri_lanka_bank' | 'paypal' | 'payoneer' | 'international_bank';
  accountHolderName: string;
  bankName: string;
  accountNumber: string;
  paypalEmail: string;
  payoneerEmail: string;
}): { ok: boolean; error?: string; methodLabel: string; destinationLabel: string } {
  const holder = params.accountHolderName.trim();
  if (!holder) {
    return {
      ok: false,
      error: 'Please enter the account holder name.',
      methodLabel: '',
      destinationLabel: '',
    };
  }

  if (params.method === 'paypal') {
    const email = params.paypalEmail.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return {
        ok: false,
        error: 'Please enter a valid PayPal account email.',
        methodLabel: 'PayPal',
        destinationLabel: '',
      };
    }
    return {
      ok: true,
      methodLabel: 'PayPal',
      destinationLabel: `PayPal · ${email}`,
    };
  }

  if (params.method === 'payoneer') {
    const email = params.payoneerEmail.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return {
        ok: false,
        error: 'Please enter a valid Payoneer account email.',
        methodLabel: 'Payoneer',
        destinationLabel: '',
      };
    }
    return {
      ok: true,
      methodLabel: 'Payoneer',
      destinationLabel: `Payoneer · ${email}`,
    };
  }

  const acc = params.accountNumber.trim();
  if (acc.length < 4) {
    return {
      ok: false,
      error: 'Please enter your bank account number.',
      methodLabel: params.method === 'sri_lanka_bank' ? 'Sri Lankan Bank Transfer' : 'Bank Account',
      destinationLabel: '',
    };
  }

  const methodLabel =
    params.method === 'sri_lanka_bank' ? 'Sri Lankan Bank Transfer' : 'Bank Account';
  const bank = params.bankName.trim() || 'Commercial Bank of Ceylon';
  return {
    ok: true,
    methodLabel,
    destinationLabel: `${bank} · ${acc}`,
  };
}
