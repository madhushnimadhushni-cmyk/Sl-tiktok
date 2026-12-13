import { useEffect, useState } from 'react';
import { Coins, CreditCard, ExternalLink, ShieldCheck, Wallet, X } from 'lucide-react';
import { auth } from '../lib/firebase';
import { OwnerSettingsMain, PlatformConfig, UserProfile } from '../types';
import {
  DEFAULT_OWNER_SETTINGS_MAIN,
  DEFAULT_PLATFORM_CONFIG,
  observeOwnerSettingsMain,
  observePlatformConfig,
  purchaseCoinsInFirestore,
} from '../services/firestoreService';
import { startPayHereCheckout } from '../services/payhereService';
import { WALLET_UPDATED_EVENT } from '../services/monetizationService';

export interface CoinPackage {
  id: string;
  coins: number;
  priceLkr: number;
  priceUsdNum: number;
  priceUsd: string;
}

export const COIN_PACKAGES: CoinPackage[] = [
  { id: 'p1', coins: 100, priceLkr: 300, priceUsdNum: 1, priceUsd: '$1.00' },
  { id: 'p2', coins: 500, priceLkr: 1500, priceUsdNum: 5, priceUsd: '$5.00' },
  { id: 'p3', coins: 1200, priceLkr: 3000, priceUsdNum: 10, priceUsd: '$10.00' },
  { id: 'p4', coins: 5000, priceLkr: 12000, priceUsdNum: 40, priceUsd: '$40.00' },
];

interface RechargeModalProps {
  currentUser: UserProfile;
  onClose: () => void;
  onNotify: (msg: string) => void;
}

export function RechargeModal({ currentUser, onClose, onNotify }: RechargeModalProps) {
  const [selectedPkg, setSelectedPkg] = useState<CoinPackage>(COIN_PACKAGES[1]);
  const [config, setConfig] = useState<PlatformConfig>(DEFAULT_PLATFORM_CONFIG);
  const [ownerSettings, setOwnerSettings] = useState<OwnerSettingsMain>(
    DEFAULT_OWNER_SETTINGS_MAIN
  );
  const [gatewaysStatus, setGatewaysStatus] = useState<{
    stripeLiveConfigured: boolean;
    stripeWebhookConfigured: boolean;
    paypalLiveConfigured: boolean;
    paypalWebhookConfigured: boolean;
    payhereConfigured: boolean;
    sandboxAllowed: boolean;
  }>({
    stripeLiveConfigured: false,
    stripeWebhookConfigured: false,
    paypalLiveConfigured: false,
    paypalWebhookConfigured: false,
    payhereConfigured: false,
    sandboxAllowed: true,
  });
  const [liveCheckoutUrl, setLiveCheckoutUrl] = useState<{ gateway: string; url: string } | null>(
    null
  );
  const [processing, setProcessing] = useState(false);

  useEffect(() => {
    const unsubCfg = observePlatformConfig(setConfig);
    const unsubOwner = observeOwnerSettingsMain(setOwnerSettings);
    fetch('/api/payments/gateways')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data) {
          setGatewaysStatus({
            stripeLiveConfigured: Boolean(data.stripeLiveConfigured),
            stripeWebhookConfigured: Boolean(data.stripeWebhookConfigured),
            paypalLiveConfigured: Boolean(data.paypalLiveConfigured),
            paypalWebhookConfigured: Boolean(data.paypalWebhookConfigured),
            payhereConfigured: Boolean(data.payhereConfigured),
            sandboxAllowed: data.sandboxAllowed !== false,
          });
        }
      })
      .catch(() => {});
    return () => {
      unsubCfg();
      unsubOwner();
    };
  }, []);

  const handlePayHereCheckout = async () => {
    setProcessing(true);
    setLiveCheckoutUrl(null);
    const orderId = `COIN_${Date.now()}_${currentUser.uid.slice(0, 6)}`;
    try {
      await startPayHereCheckout({
        uid: currentUser.uid,
        packageId: selectedPkg.id,
        purpose: 'COIN_PURCHASE',
        merchantId: ownerSettings.payhereMerchantId,
        sandbox: ownerSettings.payhereSandbox,
        orderId,
        items: `SL TIKTOK ${selectedPkg.coins} Coins`,
        amountLkr: selectedPkg.priceLkr,
        customerName: currentUser.displayName || currentUser.username,
        customerEmail: auth.currentUser?.email || 'creator@sltiktok.lk',
        onCompleted: async (completedOrderId, receipt) => {
          await purchaseCoinsInFirestore({
            uid: currentUser.uid,
            coins: selectedPkg.coins,
            priceLkr: selectedPkg.priceLkr,
            priceUsd: selectedPkg.priceUsdNum,
            gateway: 'PayHere',
            platformFeePct: config.platformFeePct,
            payhereOrderId: receipt?.orderId || completedOrderId,
            verifiedByGateway: Boolean(receipt?.verifiedByGateway),
            fulfillmentSignature: receipt?.fulfillmentSignature,
          });
          window.dispatchEvent(new CustomEvent(WALLET_UPDATED_EVENT));
          setProcessing(false);
          onNotify(
            `Payment verified! Credited ${selectedPkg.coins} Coins (LKR ${selectedPkg.priceLkr.toLocaleString()}).`
          );
          onClose();
        },
        onDismissed: () => {
          setProcessing(false);
          onNotify('PayHere checkout cancelled.');
        },
        onError: (errMsg) => {
          setProcessing(false);
          onNotify(errMsg || 'PayHere payment failed.');
        },
      });
    } catch (err) {
      setProcessing(false);
      onNotify(err instanceof Error ? err.message : 'Unable to start PayHere checkout.');
    }
  };

  const handleOtherCheckout = async (gateway: 'Stripe' | 'PayPal' | 'GooglePlay') => {
    setProcessing(true);
    setLiveCheckoutUrl(null);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      const idToken = auth.currentUser ? await auth.currentUser.getIdToken().catch(() => '') : '';
      if (idToken) {
        headers.Authorization = `Bearer ${idToken}`;
      }

      const hookRes = await fetch('/api/payments/checkout-hook', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          uid: currentUser.uid,
          packageId: selectedPkg.id,
          gateway,
        }),
      });
      const hookData = (await hookRes.json().catch(() => ({}))) as {
        ok?: boolean;
        mode?: 'live' | 'sandbox';
        orderId?: string;
        paypalOrderId?: string;
        checkoutUrl?: string;
        coins?: number;
        amountUsd?: number;
        amountLkr?: number;
        verifiedByGateway?: boolean;
        fulfillmentSignature?: string;
        error?: string;
      };

      if (!hookRes.ok || !hookData.ok) {
        onNotify(hookData.error || `${gateway} checkout initialization failed.`);
        return;
      }

      if (hookData.mode === 'live' && hookData.checkoutUrl) {
        try {
          sessionStorage.setItem(
            'sl_pending_checkout',
            JSON.stringify({
              orderId: hookData.orderId || '',
              paypalOrderId: hookData.paypalOrderId || '',
              gateway,
              uid: currentUser.uid,
              coins: hookData.coins || selectedPkg.coins,
              priceLkr: hookData.amountLkr || selectedPkg.priceLkr,
              priceUsd: hookData.amountUsd || selectedPkg.priceUsdNum,
            })
          );
        } catch {
          // Ignore sessionStorage availability issues
        }
        setLiveCheckoutUrl({ gateway, url: hookData.checkoutUrl });
        onNotify(`${gateway} session created! Click below to complete secure payment.`);
        return;
      }

      await purchaseCoinsInFirestore({
        uid: currentUser.uid,
        coins: hookData.coins || selectedPkg.coins,
        priceLkr: hookData.amountLkr || selectedPkg.priceLkr,
        priceUsd: hookData.amountUsd || selectedPkg.priceUsdNum,
        gateway,
        platformFeePct: config.platformFeePct,
        payhereOrderId: hookData.orderId,
        verifiedByGateway: Boolean(hookData.verifiedByGateway),
        fulfillmentSignature: hookData.fulfillmentSignature,
      });
      window.dispatchEvent(new CustomEvent(WALLET_UPDATED_EVENT));
      onNotify(
        `Credited ${hookData.coins || selectedPkg.coins} Coins via ${gateway} (${hookData.orderId || 'verified'})!`
      );
      onClose();
    } catch {
      onNotify('Unable to complete coin purchase.');
    } finally {
      setProcessing(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-[#141418] border border-white/10 rounded-2xl p-6 space-y-5 shadow-2xl max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-white/10 pb-3">
          <div className="flex items-center gap-2">
            <Coins className="w-5 h-5 text-amber-400" />
            <h3 className="font-display text-base font-bold text-white">Recharge Creator Coins</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-8 h-8 rounded-full flex items-center justify-center text-[#A1A1AA] hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3">
          {COIN_PACKAGES.map((pkg) => {
            const active = selectedPkg.id === pkg.id;
            return (
              <button
                key={pkg.id}
                type="button"
                onClick={() => setSelectedPkg(pkg)}
                className={`p-4 rounded-xl border flex flex-col items-center gap-1.5 transition-all cursor-pointer ${
                  active
                    ? 'bg-[#FE2C55]/15 border-[#FE2C55] ring-1 ring-[#FE2C55]'
                    : 'bg-black border-white/10 hover:border-white/25'
                }`}
              >
                <div className="flex items-center gap-1.5 text-amber-400 font-bold text-base tabular-nums">
                  <Coins className="w-4 h-4" />
                  <span>{pkg.coins} Coins</span>
                </div>
                <span className="text-xs text-white/95 font-semibold">
                  LKR {pkg.priceLkr.toLocaleString()}
                </span>
                <span className="text-[10px] text-[#A1A1AA]">{pkg.priceUsd}</span>
              </button>
            );
          })}
        </div>

        <div className="space-y-2.5 pt-1">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-[#A1A1AA]">Select Secure Checkout</p>
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/5 border border-white/10 text-[#A1A1AA]">
              PayHere{' '}
              {!gatewaysStatus.payhereConfigured
                ? 'Needs Secret'
                : ownerSettings.payhereSandbox
                ? 'Sandbox'
                : 'Live'}
            </span>
          </div>
          <div className="grid grid-cols-1 gap-2">
            <button
              type="button"
              disabled={processing}
              onClick={handlePayHereCheckout}
              className="w-full min-h-[44px] bg-black hover:bg-[#1C1C21] border border-[#FE2C55]/50 rounded-xl px-4 text-xs font-semibold text-white flex items-center justify-between cursor-pointer disabled:opacity-50"
            >
              <span className="flex items-center gap-2">
                <CreditCard className="w-4 h-4 text-[#FE2C55]" />
                <span>PayHere Sri Lanka (Cards / LankaQR / eZ Cash)</span>
              </span>
              <span className="text-[#FE2C55] font-bold">
                LKR {selectedPkg.priceLkr.toLocaleString()}
              </span>
            </button>

            <button
              type="button"
              disabled={processing}
              onClick={() => handleOtherCheckout('Stripe')}
              className="w-full min-h-[44px] bg-black hover:bg-[#1C1C21] border border-white/15 rounded-xl px-4 text-xs font-semibold text-white flex items-center justify-between cursor-pointer disabled:opacity-50"
            >
              <span className="flex items-center gap-2">
                <CreditCard className="w-4 h-4 text-[#20D5EC]" />
                <span>
                  Stripe (Visa / Mastercard){' '}
                  {gatewaysStatus.stripeLiveConfigured
                    ? gatewaysStatus.stripeWebhookConfigured
                      ? '· Live Verified'
                      : '· Live Checkout'
                    : gatewaysStatus.sandboxAllowed
                    ? '· Sandbox Test'
                    : '· Setup Needed'}
                </span>
              </span>
              <span className="text-[#20D5EC]">{selectedPkg.priceUsd}</span>
            </button>

            <button
              type="button"
              disabled={processing}
              onClick={() => handleOtherCheckout('PayPal')}
              className="w-full min-h-[44px] bg-black hover:bg-[#1C1C21] border border-[#0070BA]/50 rounded-xl px-4 text-xs font-semibold text-white flex items-center justify-between cursor-pointer disabled:opacity-50"
            >
              <span className="flex items-center gap-2">
                <Wallet className="w-4 h-4 text-[#38BDF8]" />
                <span>
                  PayPal (Express Checkout){' '}
                  {gatewaysStatus.paypalLiveConfigured
                    ? gatewaysStatus.paypalWebhookConfigured
                      ? '· Live Verified'
                      : '· Live Checkout'
                    : gatewaysStatus.sandboxAllowed
                    ? '· Sandbox Test'
                    : '· Setup Needed'}
                </span>
              </span>
              <span className="text-[#38BDF8] font-bold">{selectedPkg.priceUsd}</span>
            </button>

            <button
              type="button"
              disabled={processing}
              onClick={() => handleOtherCheckout('GooglePlay')}
              className="w-full min-h-[44px] bg-black hover:bg-[#1C1C21] border border-white/15 rounded-xl px-4 text-xs font-semibold text-white flex items-center justify-between cursor-pointer disabled:opacity-50"
            >
              <span className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
                <span>
                  Google Play / Apple In-App{' '}
                  {gatewaysStatus.sandboxAllowed ? '· Sandbox Test' : '· Store Billing'}
                </span>
              </span>
              <span className="text-emerald-400">{selectedPkg.priceUsd}</span>
            </button>
          </div>
        </div>

        {liveCheckoutUrl && (
          <a
            href={liveCheckoutUrl.url}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full min-h-[44px] bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold rounded-xl px-4 flex items-center justify-center gap-2"
          >
            <span>Continue to {liveCheckoutUrl.gateway} Checkout</span>
            <ExternalLink className="w-4 h-4" />
          </a>
        )}

        {processing && (
          <p className="text-xs text-center text-[#FE2C55] font-semibold animate-pulse">
            Processing checkout &amp; syncing wallet ledger...
          </p>
        )}
      </div>
    </div>
  );
}
