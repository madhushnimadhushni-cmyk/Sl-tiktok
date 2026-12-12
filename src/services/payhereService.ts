import { DEFAULT_PAYHERE_MERCHANT_ID } from '../lib/firebase';

export interface PayHerePaymentObject {
  sandbox: boolean;
  merchant_id: string;
  return_url: string;
  cancel_url: string;
  notify_url: string;
  order_id: string;
  items: string;
  amount: string;
  currency: 'LKR';
  hash: string;
  first_name: string;
  last_name: string;
  email: string;
  phone: string;
  address: string;
  city: string;
  country: string;
}

declare global {
  interface Window {
    payhere?: {
      startPayment: (payment: PayHerePaymentObject) => void;
      onCompleted?: (orderId: string) => void;
      onDismissed?: () => void;
      onError?: (error: string) => void;
    };
  }
}

export async function loadPayHereSdk(): Promise<NonNullable<Window['payhere']>> {
  if (window.payhere && typeof window.payhere.startPayment === 'function') {
    return window.payhere;
  }

  await new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://www.payhere.lk/lib/payhere.js"]'
    );
    if (existing) {
      if (window.payhere) {
        resolve();
        return;
      }
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('Failed to load PayHere SDK.')), {
        once: true,
      });
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://www.payhere.lk/lib/payhere.js';
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Failed to load PayHere SDK.'));
    document.head.appendChild(script);
  });

  if (!window.payhere || typeof window.payhere.startPayment !== 'function') {
    throw new Error('PayHere SDK is unavailable in this browser.');
  }
  return window.payhere;
}

export async function startPayHereCheckout(params: {
  merchantId: string;
  sandbox: boolean;
  orderId: string;
  items: string;
  amountLkr: number;
  customerName: string;
  customerEmail: string;
  onCompleted: (orderId: string) => Promise<void> | void;
  onDismissed?: () => void;
  onError?: (error: string) => void;
}): Promise<void> {
  const effectiveMerchantId = (params.merchantId || DEFAULT_PAYHERE_MERCHANT_ID).trim();
  if (!effectiveMerchantId) {
    throw new Error(
      'PayHere Merchant ID is not configured yet. Set it in Owner Bank & Revenue Vault.'
    );
  }

  const prepareRes = await fetch('/api/payhere/prepare', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      merchantId: effectiveMerchantId,
      orderId: params.orderId,
      amountLkr: params.amountLkr,
    }),
  });

  const prepareData = (await prepareRes.json()) as {
    hash?: string;
    amountFormatted?: string;
    error?: string;
  };
  if (!prepareRes.ok || !prepareData.hash || !prepareData.amountFormatted) {
    throw new Error(
      prepareData.error ||
        'PayHere server hash preparation failed. Ensure PAYHERE_MERCHANT_SECRET is configured.'
    );
  }

  const payhere = await loadPayHereSdk();
  const nameParts = params.customerName.trim().split(/\s+/);
  const firstName = nameParts[0] || 'Creator';
  const lastName = nameParts.slice(1).join(' ') || 'SriLanka';
  const origin = window.location.origin;

  payhere.onCompleted = (completedOrderId: string) => {
    Promise.resolve(params.onCompleted(completedOrderId || params.orderId)).catch((err) => {
      params.onError?.(err instanceof Error ? err.message : 'Payment finalization failed.');
    });
  };

  payhere.onDismissed = () => {
    params.onDismissed?.();
  };

  payhere.onError = (error: string) => {
    params.onError?.(error || 'PayHere checkout failed.');
  };

  payhere.startPayment({
    sandbox: params.sandbox,
    merchant_id: effectiveMerchantId,
    return_url: origin,
    cancel_url: origin,
    notify_url: `${origin}/api/payhere/notify`,
    order_id: params.orderId,
    items: params.items.slice(0, 120),
    amount: prepareData.amountFormatted,
    currency: 'LKR',
    hash: prepareData.hash,
    first_name: firstName.slice(0, 40),
    last_name: lastName.slice(0, 40),
    email: params.customerEmail || 'creator@sltiktok.lk',
    phone: '0770000000',
    address: 'Colombo',
    city: 'Colombo',
    country: 'Sri Lanka',
  });
}
