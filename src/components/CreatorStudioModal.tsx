import { useEffect, useState } from 'react';
import {
  Award,
  BadgeCheck,
  BarChart3,
  Building2,
  CheckCircle2,
  Clock,
  Coins,
  Crown,
  DollarSign,
  Eye,
  Gem,
  Layers,
  Rocket,
  Send,
  ShieldCheck,
  Wallet,
  X,
} from 'lucide-react';
import { auth } from '../lib/firebase';
import {
  activateVerifiedBadgeWithPayHereInFirestore,
  boostVideoWithPayHereInFirestore,
  DEFAULT_OWNER_SETTINGS_MAIN,
  observeMyVideos,
  observeOwnerSettingsMain,
} from '../services/firestoreService';
import {
  DEFAULT_RATES,
  getAdsEnabled,
  getCreatorRewardsEnrolled,
  getPayoutSettings,
  getUserCoins,
  getUserDiamonds,
  MonetizationRates,
  PayoutAccountSettings,
  PayoutHistoryItem,
  PayoutMethodType,
  savePayoutSettings,
  setAdsEnabled,
  setCreatorRewardsEnrolled,
  submitCreatorWithdrawal,
  subscribeLiveMonetizationRates,
  subscribeMyPayoutHistory,
} from '../services/monetizationService';
import {
  DEFAULT_SUBSCRIPTION_TIER,
  getCreatorActiveSubscribers,
  SUBSCRIPTIONS_UPDATED_EVENT,
} from '../services/subscriptionService';
import { validatePayoutDetails } from '../utils/monetizationHelpers';
import { startPayHereCheckout } from '../services/payhereService';
import { CreatorSubscription, OwnerSettingsMain, UserProfile, VideoPost } from '../types';

interface CreatorStudioModalProps {
  currentUser: UserProfile;
  onClose: () => void;
  onNotify: (msg: string) => void;
}

const BOOST_TIERS = [
  { id: 'boost_24h', label: '24h Local Boost', priceLkr: 500, reach: 'Sri Lanka For You Priority' },
  { id: 'boost_3d', label: '3-Day Trending', priceLkr: 1500, reach: 'Featured Discovery Placement' },
  { id: 'boost_7d', label: '7-Day Mega Boost', priceLkr: 3500, reach: 'Top Islandwide Featured Feed' },
];

const VERIFIED_BADGE_PRICE_LKR = 1200;

export function CreatorStudioModal({ currentUser, onClose, onNotify }: CreatorStudioModalProps) {
  const [activeTab, setActiveTab] = useState<'rewards' | 'ads' | 'promote' | 'payouts'>('rewards');
  const [rates, setRates] = useState<MonetizationRates>(DEFAULT_RATES);
  const [ownerSettings, setOwnerSettings] = useState<OwnerSettingsMain>(
    DEFAULT_OWNER_SETTINGS_MAIN
  );
  const [myVideos, setMyVideos] = useState<VideoPost[]>([]);
  const [loadingStats, setLoadingStats] = useState(true);

  const diamonds = getUserDiamonds(currentUser);
  const coins = getUserCoins(currentUser);
  const [adsOn, setAdsOn] = useState(() => getAdsEnabled(currentUser.uid));
  const [rewardsEnrolled, setRewardsEnrolled] = useState(() =>
    getCreatorRewardsEnrolled(currentUser.uid)
  );

  const [selectedBoostVideoId, setSelectedBoostVideoId] = useState('');
  const [selectedBoostTierId, setSelectedBoostTierId] = useState(BOOST_TIERS[0].id);
  const [payhereBusy, setPayhereBusy] = useState(false);

  const [payoutSettings, setPayoutSettings] = useState<PayoutAccountSettings>(() =>
    getPayoutSettings(currentUser.uid, currentUser.displayName)
  );
  const [payoutHistory, setPayoutHistory] = useState<PayoutHistoryItem[]>([]);
  const [subscribers, setSubscribers] = useState<CreatorSubscription[]>(() =>
    getCreatorActiveSubscribers(currentUser.uid)
  );
  const [withdrawAmount, setWithdrawAmount] = useState('');
  const [submittingWithdraw, setSubmittingWithdraw] = useState(false);

  useEffect(() => {
    setLoadingStats(true);
    const syncSubs = () => setSubscribers(getCreatorActiveSubscribers(currentUser.uid));
    syncSubs();
    window.addEventListener(SUBSCRIPTIONS_UPDATED_EVENT, syncSubs);
    const unsubVideos = observeMyVideos(currentUser.uid, (items) => {
      setMyVideos(items);
      setLoadingStats(false);
      setSelectedBoostVideoId((curr) =>
        curr && items.some((v) => v.id === curr) ? curr : items[0]?.id || ''
      );
    });
    const unsubRates = subscribeLiveMonetizationRates(setRates);
    const unsubOwner = observeOwnerSettingsMain(setOwnerSettings);
    const unsubPayouts = subscribeMyPayoutHistory(currentUser.uid, setPayoutHistory);
    return () => {
      window.removeEventListener(SUBSCRIPTIONS_UPDATED_EVENT, syncSubs);
      unsubVideos();
      unsubRates();
      unsubOwner();
      unsubPayouts();
    };
  }, [currentUser.uid]);

  const totalViews = myVideos.reduce((acc, v) => acc + (v.viewsCount || 0), 0);
  const totalLikes = myVideos.reduce((acc, v) => acc + (v.likesCount || 0), 0);

  const meetsEligibility =
    currentUser.followersCount >= rates.minFollowersToEarn &&
    totalViews >= rates.minViewsToEarn;

  // Real dynamic Creator Rewards based on actual video views (starts at $0.00 / LKR 0.00)
  const creatorRewardsUsd =
    rewardsEnrolled && meetsEligibility
      ? Number(((totalViews / 1000) * rates.creatorRewardsUsdPer1kViews).toFixed(2))
      : 0;
  const creatorRewardsLkr = Number((creatorRewardsUsd * rates.usdToLkrRate).toFixed(2));

  // Real Diamonds Wallet value (starts at $0.00 / LKR 0.00)
  const diamondsUsd = Number((diamonds * rates.diamondUsdValue).toFixed(2));
  const diamondsLkr = Number((diamondsUsd * rates.usdToLkrRate).toFixed(2));

  // Combined real estimated earnings
  const totalBalanceUsd = Number((creatorRewardsUsd + diamondsUsd).toFixed(2));
  const totalBalanceLkr = Number((creatorRewardsLkr + diamondsLkr).toFixed(2));

  const realAdImpressions = adsOn && rates.adsGlobalEnabled && meetsEligibility ? totalViews : 0;
  const estimatedAdRevenueUsd = Number(
    ((realAdImpressions / 1000) * 0.6 * (rates.adsRevenueSharePct / 100)).toFixed(2)
  );
  const estimatedAdRevenueLkr = Number((estimatedAdRevenueUsd * rates.usdToLkrRate).toFixed(2));

  const handleToggleAds = (nextVal: boolean) => {
    setAdsOn(nextVal);
    setAdsEnabled(currentUser.uid, nextVal);
    onNotify(
      nextVal
        ? 'Monetization ads enabled on your videos.'
        : 'Monetization ads paused for your videos.'
    );
  };

  const handleToggleRewardsEnrollment = () => {
    if (!rewardsEnrolled && !meetsEligibility) {
      onNotify(
        `Requires ${rates.minFollowersToEarn} followers & ${rates.minViewsToEarn} views to enroll.`
      );
      return;
    }
    const next = !rewardsEnrolled;
    setRewardsEnrolled(next);
    setCreatorRewardsEnrolled(currentUser.uid, next);
    onNotify(
      next
        ? 'Joined Creator Rewards Program! Qualified views now accrue earnings.'
        : 'Paused Creator Rewards Program.'
    );
  };

  const handlePayHereBoostVideo = async () => {
    const targetVideo = myVideos.find((v) => v.id === selectedBoostVideoId);
    const tier = BOOST_TIERS.find((t) => t.id === selectedBoostTierId) || BOOST_TIERS[0];
    if (!targetVideo) {
      onNotify('Upload at least one video before boosting.');
      return;
    }
    setPayhereBusy(true);
    const orderId = `BST_${Date.now()}_${currentUser.uid.slice(0, 6)}`;
    try {
      await startPayHereCheckout({
        uid: currentUser.uid,
        purpose: 'VIDEO_BOOST',
        merchantId: ownerSettings.payhereMerchantId,
        sandbox: ownerSettings.payhereSandbox,
        orderId,
        items: `Video Boost · ${tier.label}`,
        amountLkr: tier.priceLkr,
        customerName: currentUser.displayName || currentUser.username,
        customerEmail: auth.currentUser?.email || 'creator@sltiktok.lk',
        onCompleted: async (completedOrderId, receipt) => {
          await boostVideoWithPayHereInFirestore({
            uid: currentUser.uid,
            videoId: targetVideo.id,
            tierLabel: tier.label,
            priceLkr: tier.priceLkr,
            usdToLkrRate: rates.usdToLkrRate,
            payhereOrderId: receipt?.orderId || completedOrderId,
            verifiedByGateway: Boolean(receipt?.verifiedByGateway),
            fulfillmentSignature: receipt?.fulfillmentSignature,
          });
          setPayhereBusy(false);
          onNotify(`Video boosted to Featured Feed (${tier.label})!`);
        },
        onDismissed: () => {
          setPayhereBusy(false);
          onNotify('PayHere boost checkout cancelled.');
        },
        onError: (errMsg) => {
          setPayhereBusy(false);
          onNotify(errMsg || 'PayHere boost payment failed.');
        },
      });
    } catch (err) {
      setPayhereBusy(false);
      onNotify(err instanceof Error ? err.message : 'Unable to start PayHere boost checkout.');
    }
  };

  const handlePayHereVerifiedBadge = async () => {
    if (currentUser.isVerified) {
      onNotify('Your creator account already has a Verified Blue Badge!');
      return;
    }
    setPayhereBusy(true);
    const orderId = `VRF_${Date.now()}_${currentUser.uid.slice(0, 6)}`;
    try {
      await startPayHereCheckout({
        uid: currentUser.uid,
        purpose: 'VERIFIED_BADGE',
        merchantId: ownerSettings.payhereMerchantId,
        sandbox: ownerSettings.payhereSandbox,
        orderId,
        items: 'SL TIKTOK Verified Creator Badge (Monthly)',
        amountLkr: VERIFIED_BADGE_PRICE_LKR,
        customerName: currentUser.displayName || currentUser.username,
        customerEmail: auth.currentUser?.email || 'creator@sltiktok.lk',
        onCompleted: async (completedOrderId, receipt) => {
          await activateVerifiedBadgeWithPayHereInFirestore({
            uid: currentUser.uid,
            planLabel: 'Monthly Verified Badge',
            priceLkr: VERIFIED_BADGE_PRICE_LKR,
            usdToLkrRate: rates.usdToLkrRate,
            payhereOrderId: receipt?.orderId || completedOrderId,
            verifiedByGateway: Boolean(receipt?.verifiedByGateway),
            fulfillmentSignature: receipt?.fulfillmentSignature,
          });
          setPayhereBusy(false);
          onNotify('Congratulations! Your Verified Blue Badge is now active.');
        },
        onDismissed: () => {
          setPayhereBusy(false);
          onNotify('Verified Badge checkout cancelled.');
        },
        onError: (errMsg) => {
          setPayhereBusy(false);
          onNotify(errMsg || 'PayHere verification payment failed.');
        },
      });
    } catch (err) {
      setPayhereBusy(false);
      onNotify(err instanceof Error ? err.message : 'Unable to start Verified Badge checkout.');
    }
  };

  const handleSavePayoutSettings = (e: React.FormEvent) => {
    e.preventDefault();
    const validation = validatePayoutDetails({
      method: payoutSettings.method,
      accountHolderName: payoutSettings.accountHolderName,
      bankName: payoutSettings.bankName,
      accountNumber: payoutSettings.accountNumber,
      paypalEmail: payoutSettings.paypalEmail,
      payoneerEmail: payoutSettings.payoneerEmail,
    });
    if (!validation.ok) {
      onNotify(validation.error || 'Please check your payout details.');
      return;
    }
    savePayoutSettings(currentUser.uid, payoutSettings);
    onNotify('Payout settings saved securely!');
  };

  const handleRequestWithdrawal = async (e: React.FormEvent) => {
    e.preventDefault();
    const amountNum = Number(withdrawAmount || diamonds);
    const holder = payoutSettings.accountHolderName.trim() || currentUser.displayName;
    const validation = validatePayoutDetails({
      method: payoutSettings.method,
      accountHolderName: holder,
      bankName: payoutSettings.bankName,
      accountNumber: payoutSettings.accountNumber,
      paypalEmail: payoutSettings.paypalEmail,
      payoneerEmail: payoutSettings.payoneerEmail,
    });
    if (!validation.ok) {
      onNotify(validation.error || 'Save your Bank, PayPal, or Payoneer details before withdrawing.');
      return;
    }

    setSubmittingWithdraw(true);
    try {
      const result = await submitCreatorWithdrawal({
        user: currentUser,
        amountDiamonds: amountNum,
        method: validation.methodLabel,
        destinationLabel: validation.destinationLabel,
        accountHolderName: holder,
        rates,
      });

      if (!result.ok || !result.record) {
        onNotify(result.error || 'Unable to submit withdrawal.');
        return;
      }

      setWithdrawAmount('');
      onNotify(
        `Withdrawal of ${result.record.amountDiamonds} Diamonds (LKR ${result.record.amountLkr.toLocaleString()}) submitted!`
      );
    } finally {
      setSubmittingWithdraw(false);
    }
  };

  const selectedTier = BOOST_TIERS.find((t) => t.id === selectedBoostTierId) || BOOST_TIERS[0];

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-xl bg-[#141418] border border-white/10 rounded-2xl p-5 sm:p-6 space-y-5 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="flex items-center justify-between border-b border-white/10 pb-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <Layers className="w-5 h-5 text-[#FE2C55]" />
            <h2 className="font-display text-lg font-bold text-white">
              Creator Studio &amp; Monetization
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-8 h-8 rounded-full flex items-center justify-center text-[#A1A1AA] hover:text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="grid grid-cols-4 gap-1 p-1 bg-black rounded-xl border border-white/10 shrink-0">
          {[
            { id: 'rewards', label: 'Rewards' },
            { id: 'ads', label: 'Ads' },
            { id: 'promote', label: 'Boost & Verify' },
            { id: 'payouts', label: 'Payouts' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id as typeof activeTab)}
              className={`min-h-[38px] px-2 text-[11px] sm:text-xs font-semibold rounded-lg transition-colors cursor-pointer truncate ${
                activeTab === tab.id ? 'bg-[#FE2C55] text-white' : 'text-[#A1A1AA] hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto space-y-5 pr-0.5">
          {activeTab === 'rewards' && (
            <div className="space-y-4">
              <div className="bg-black border border-white/10 rounded-2xl p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#A1A1AA]">
                    Total Qualified Earnings
                  </span>
                  <span className="text-[11px] font-semibold text-emerald-400">
                    ${totalBalanceUsd.toFixed(2)} USD
                  </span>
                </div>
                <p className="text-2xl font-extrabold text-white tabular-nums">
                  LKR{' '}
                  {totalBalanceLkr.toLocaleString(undefined, {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                </p>
                <p className="text-[11px] text-[#A1A1AA]">
                  Calculated live from Firestore video views and LIVE/Video gift Diamonds.
                </p>
              </div>

              <div className="bg-black border border-white/10 rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <Award className="w-5 h-5 text-[#FE2C55]" />
                    <div>
                      <p className="text-sm font-bold text-white">Creator Rewards Program</p>
                      <p className="text-[11px] text-[#A1A1AA]">
                        ${rates.creatorRewardsUsdPer1kViews.toFixed(2)} USD per 1,000 views · Min{' '}
                        {rates.minFollowersToEarn} followers / {rates.minViewsToEarn} views
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleToggleRewardsEnrollment}
                    className={`px-3.5 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
                      rewardsEnrolled && meetsEligibility
                        ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40'
                        : 'bg-[#FE2C55] hover:bg-[#E51937] text-white'
                    }`}
                  >
                    {rewardsEnrolled && meetsEligibility ? 'Active' : 'Activate'}
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-2 pt-1">
                  <div className="bg-[#141418] border border-white/10 rounded-xl p-3">
                    <div className="flex items-center gap-1 text-[11px] text-[#A1A1AA]">
                      <Eye className="w-3.5 h-3.5 text-[#20D5EC]" />
                      <span>Real Views</span>
                    </div>
                    <p className="text-base font-bold text-white tabular-nums mt-0.5">
                      {loadingStats ? '...' : totalViews.toLocaleString()}
                    </p>
                  </div>
                  <div className="bg-[#141418] border border-white/10 rounded-xl p-3">
                    <div className="flex items-center gap-1 text-[11px] text-[#A1A1AA]">
                      <BarChart3 className="w-3.5 h-3.5 text-[#FE2C55]" />
                      <span>Posts / Likes</span>
                    </div>
                    <p className="text-base font-bold text-white tabular-nums mt-0.5">
                      {myVideos.length} / {totalLikes}
                    </p>
                  </div>
                  <div className="bg-[#141418] border border-white/10 rounded-xl p-3">
                    <div className="flex items-center gap-1 text-[11px] text-[#A1A1AA]">
                      <DollarSign className="w-3.5 h-3.5 text-emerald-400" />
                      <span>Rewards</span>
                    </div>
                    <p className="text-base font-bold text-emerald-400 tabular-nums mt-0.5">
                      ${creatorRewardsUsd.toFixed(2)}
                    </p>
                  </div>
                </div>
              </div>

              <div className="bg-black border border-white/10 rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Gem className="w-5 h-5 text-[#20D5EC]" />
                    <p className="text-sm font-bold text-white">LIVE Gifts &amp; Diamonds Wallet</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('payouts')}
                    className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold rounded-xl cursor-pointer"
                  >
                    Withdraw
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="bg-[#141418] border border-white/10 rounded-xl p-3 space-y-1">
                    <span className="text-[11px] text-[#A1A1AA]">Diamonds Earned</span>
                    <p className="text-lg font-bold text-[#20D5EC] tabular-nums">
                      {diamonds.toLocaleString()}
                    </p>
                    <p className="text-[11px] text-white/80 tabular-nums">
                      ${diamondsUsd.toFixed(2)} · LKR {diamondsLkr.toLocaleString()}
                    </p>
                  </div>
                  <div className="bg-[#141418] border border-white/10 rounded-xl p-3 space-y-1">
                    <span className="text-[11px] text-[#A1A1AA] flex items-center gap-1">
                      <Coins className="w-3.5 h-3.5 text-amber-400" />
                      <span>Coin Balance</span>
                    </span>
                    <p className="text-lg font-bold text-amber-400 tabular-nums">
                      {coins.toLocaleString()}
                    </p>
                    <p className="text-[11px] text-[#A1A1AA]">Used to send gifts</p>
                  </div>
                </div>
              </div>

              <div className="bg-black border border-amber-400/25 rounded-2xl p-4 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <Crown className="w-5 h-5 text-amber-400 shrink-0" />
                  <div>
                    <p className="text-sm font-bold text-white">Fan Club VIP Subscriptions</p>
                    <p className="text-[11px] text-[#A1A1AA]">
                      {DEFAULT_SUBSCRIPTION_TIER.tierName} · {DEFAULT_SUBSCRIPTION_TIER.coinsPerMonth}{' '}
                      Coins/mo per VIP subscriber
                    </p>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-base font-extrabold text-amber-300 tabular-nums">
                    {subscribers.length} VIPs
                  </p>
                  <p className="text-[10px] text-emerald-400 font-semibold">Active</p>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'ads' && (
            <div className="space-y-4">
              <div className="bg-black border border-white/10 rounded-xl p-4 flex items-center justify-between gap-4">
                <div className="space-y-1">
                  <p className="text-sm font-bold text-white">Enable Ads on My Videos</p>
                  <p className="text-xs text-[#A1A1AA]">
                    Earn {rates.adsRevenueSharePct}% creator share on verified feed &amp; banner impressions.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={adsOn}
                  onClick={() => handleToggleAds(!adsOn)}
                  className={`w-11 h-6 rounded-full transition-colors p-0.5 cursor-pointer shrink-0 ${
                    adsOn ? 'bg-[#20D5EC]' : 'bg-white/20'
                  }`}
                >
                  <span
                    className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                      adsOn ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="bg-black border border-white/10 rounded-xl p-4 space-y-1">
                  <p className="text-xs text-[#A1A1AA]">Verified Ad Impressions</p>
                  <p className="text-lg font-bold text-white tabular-nums">
                    {realAdImpressions.toLocaleString()}
                  </p>
                </div>
                <div className="bg-black border border-white/10 rounded-xl p-4 space-y-1">
                  <p className="text-xs text-[#A1A1AA]">Estimated Ad Share</p>
                  <p className="text-lg font-bold text-emerald-400 tabular-nums">
                    ${estimatedAdRevenueUsd.toFixed(2)} (LKR {estimatedAdRevenueLkr.toLocaleString()})
                  </p>
                </div>
              </div>

              <div className="bg-black border border-white/10 rounded-xl p-4 space-y-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-white">
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                  <span>Live Platform Ad Policy</span>
                </div>
                <p className="text-xs text-[#A1A1AA] leading-relaxed">
                  {rates.adsGlobalEnabled
                    ? `Global monetization is active. Platform fee: ${rates.platformFeePct}%. Minimum withdrawal: ${rates.minWithdrawDiamonds} Diamonds.`
                    : 'Platform-wide ads are currently paused by the Platform Owner.'}
                </p>
              </div>
            </div>
          )}

          {activeTab === 'promote' && (
            <div className="space-y-4">
              {/* Verified Blue Badge Card */}
              <div className="bg-black border border-[#20D5EC]/30 rounded-2xl p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <BadgeCheck className="w-6 h-6 text-[#20D5EC] shrink-0" />
                    <div>
                      <p className="text-sm font-bold text-white">Verified Blue Badge</p>
                      <p className="text-[11px] text-[#A1A1AA]">
                        Stand out across comments, search, and your Creator Profile
                      </p>
                    </div>
                  </div>
                  <span className="text-xs font-extrabold text-[#20D5EC] shrink-0">
                    LKR {VERIFIED_BADGE_PRICE_LKR.toLocaleString()}
                  </span>
                </div>

                {currentUser.isVerified ? (
                  <div className="px-3 py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-xs font-bold text-emerald-400 flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Your Verified Creator Badge is Active</span>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={payhereBusy}
                    onClick={handlePayHereVerifiedBadge}
                    className="w-full min-h-[42px] bg-[#20D5EC] hover:opacity-90 disabled:opacity-50 text-black text-xs font-extrabold rounded-xl cursor-pointer transition-opacity"
                  >
                    {payhereBusy
                      ? 'Opening PayHere...'
                      : `Get Verified via PayHere · LKR ${VERIFIED_BADGE_PRICE_LKR.toLocaleString()}`}
                  </button>
                )}
              </div>

              {/* Video Boost Card */}
              <div className="bg-black border border-white/10 rounded-2xl p-4 space-y-3.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Rocket className="w-5 h-5 text-[#FE2C55]" />
                    <div>
                      <p className="text-sm font-bold text-white">Boost a Video (PayHere LKR)</p>
                      <p className="text-[11px] text-[#A1A1AA]">
                        Pin your post to Featured placement at the top of the For You feed
                      </p>
                    </div>
                  </div>
                </div>

                {myVideos.length === 0 ? (
                  <div className="bg-[#141418] border border-white/10 rounded-xl p-4 text-center text-xs text-[#A1A1AA]">
                    Upload a video first to boost it on the For You feed.
                  </div>
                ) : (
                  <>
                    <div className="space-y-1.5">
                      <label className="text-[11px] font-semibold text-[#A1A1AA]">
                        Select Your Video
                      </label>
                      <select
                        value={selectedBoostVideoId}
                        onChange={(e) => setSelectedBoostVideoId(e.target.value)}
                        className="w-full min-h-[42px] bg-[#141418] border border-white/10 rounded-xl px-3 text-xs text-white focus:outline-none focus:border-[#FE2C55]"
                      >
                        {myVideos.map((v) => (
                          <option key={v.id} value={v.id}>
                            {(v.caption || v.soundTitle || 'Untitled Video').slice(0, 48)} ·{' '}
                            {v.viewsCount} views {v.isFeatured ? '★ Featured' : ''}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      {BOOST_TIERS.map((tier) => {
                        const active = selectedBoostTierId === tier.id;
                        return (
                          <button
                            key={tier.id}
                            type="button"
                            onClick={() => setSelectedBoostTierId(tier.id)}
                            className={`p-3 rounded-xl border text-left space-y-1 cursor-pointer transition-colors ${
                              active
                                ? 'bg-[#FE2C55]/15 border-[#FE2C55]'
                                : 'bg-[#141418] border-white/10 hover:border-white/25'
                            }`}
                          >
                            <p className="text-xs font-bold text-white">{tier.label}</p>
                            <p className="text-xs font-extrabold text-[#FE2C55]">
                              LKR {tier.priceLkr.toLocaleString()}
                            </p>
                            <p className="text-[10px] text-[#A1A1AA] line-clamp-2">{tier.reach}</p>
                          </button>
                        );
                      })}
                    </div>

                    <button
                      type="button"
                      disabled={payhereBusy}
                      onClick={handlePayHereBoostVideo}
                      className="w-full min-h-[44px] bg-[#FE2C55] hover:bg-[#E51937] disabled:opacity-50 text-white text-xs font-bold rounded-xl cursor-pointer transition-colors"
                    >
                      {payhereBusy
                        ? 'Opening PayHere...'
                        : `Boost Video via PayHere · LKR ${selectedTier.priceLkr.toLocaleString()}`}
                    </button>
                  </>
                )}
              </div>
            </div>
          )}

          {activeTab === 'payouts' && (
            <div className="space-y-5">
              <form
                onSubmit={handleSavePayoutSettings}
                className="bg-black border border-white/10 rounded-2xl p-4 space-y-3"
              >
                <div className="flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-[#20D5EC]" />
                  <h3 className="text-xs font-bold uppercase tracking-wider text-white">
                    Payout &amp; Withdrawal Settings
                  </h3>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {(
                    [
                      { id: 'sri_lanka_bank', label: 'SL Bank' },
                      { id: 'paypal', label: 'PayPal' },
                      { id: 'payoneer', label: 'Payoneer' },
                      { id: 'international_bank', label: 'Bank' },
                    ] as { id: PayoutMethodType; label: string }[]
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setPayoutSettings((prev) => ({ ...prev, method: m.id }))}
                      className={`min-h-[36px] px-2 rounded-xl text-xs font-semibold border cursor-pointer ${
                        payoutSettings.method === m.id
                          ? 'bg-[#FE2C55] border-[#FE2C55] text-white'
                          : 'bg-[#141418] border-white/10 text-[#A1A1AA]'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>

                <input
                  type="text"
                  value={payoutSettings.accountHolderName}
                  onChange={(e) =>
                    setPayoutSettings((prev) => ({ ...prev, accountHolderName: e.target.value }))
                  }
                  placeholder="Account Holder Full Name"
                  className="w-full min-h-[40px] bg-[#141418] border border-white/10 rounded-xl px-3 text-xs text-white focus:outline-none focus:border-[#FE2C55]"
                />

                {payoutSettings.method === 'paypal' ? (
                  <input
                    type="email"
                    value={payoutSettings.paypalEmail}
                    onChange={(e) =>
                      setPayoutSettings((prev) => ({ ...prev, paypalEmail: e.target.value }))
                    }
                    placeholder="PayPal Account Email"
                    className="w-full min-h-[40px] bg-[#141418] border border-white/10 rounded-xl px-3 text-xs text-white focus:outline-none focus:border-[#FE2C55]"
                  />
                ) : payoutSettings.method === 'payoneer' ? (
                  <input
                    type="email"
                    value={payoutSettings.payoneerEmail}
                    onChange={(e) =>
                      setPayoutSettings((prev) => ({ ...prev, payoneerEmail: e.target.value }))
                    }
                    placeholder="Payoneer Account Email"
                    className="w-full min-h-[40px] bg-[#141418] border border-white/10 rounded-xl px-3 text-xs text-white focus:outline-none focus:border-[#FE2C55]"
                  />
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={payoutSettings.bankName}
                      onChange={(e) =>
                        setPayoutSettings((prev) => ({ ...prev, bankName: e.target.value }))
                      }
                      placeholder="Bank Name (e.g. Commercial Bank)"
                      className="w-full min-h-[40px] bg-[#141418] border border-white/10 rounded-xl px-3 text-xs text-white focus:outline-none focus:border-[#FE2C55]"
                    />
                    <input
                      type="text"
                      value={payoutSettings.branchOrSwift}
                      onChange={(e) =>
                        setPayoutSettings((prev) => ({ ...prev, branchOrSwift: e.target.value }))
                      }
                      placeholder="Branch / SWIFT Code"
                      className="w-full min-h-[40px] bg-[#141418] border border-white/10 rounded-xl px-3 text-xs text-white focus:outline-none focus:border-[#FE2C55]"
                    />
                    <input
                      type="text"
                      value={payoutSettings.accountNumber}
                      onChange={(e) =>
                        setPayoutSettings((prev) => ({ ...prev, accountNumber: e.target.value }))
                      }
                      placeholder="Bank Account Number"
                      className="sm:col-span-2 w-full min-h-[40px] bg-[#141418] border border-white/10 rounded-xl px-3 text-xs text-white focus:outline-none focus:border-[#FE2C55]"
                    />
                  </div>
                )}

                <button
                  type="submit"
                  className="w-full min-h-[40px] bg-[#1C1C21] hover:bg-white/15 border border-white/15 text-white text-xs font-bold rounded-xl cursor-pointer"
                >
                  Save Payout Details
                </button>
              </form>

              <form
                onSubmit={handleRequestWithdrawal}
                className="bg-black border border-white/10 rounded-2xl p-4 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-white flex items-center gap-1.5">
                    <Wallet className="w-4 h-4 text-emerald-400" />
                    <span>Withdraw Diamonds</span>
                  </span>
                  <span className="text-[11px] text-[#A1A1AA] tabular-nums">
                    Min: {rates.minWithdrawDiamonds} Diamonds · Available: {diamonds}
                  </span>
                </div>

                <div className="flex gap-2">
                  <input
                    type="number"
                    min={rates.minWithdrawDiamonds}
                    max={Math.max(diamonds, rates.minWithdrawDiamonds)}
                    value={withdrawAmount}
                    onChange={(e) => setWithdrawAmount(e.target.value)}
                    placeholder={`Amount in Diamonds (min ${rates.minWithdrawDiamonds})`}
                    className="flex-1 min-h-[42px] bg-[#141418] border border-white/10 rounded-xl px-3 text-xs text-white focus:outline-none focus:border-emerald-500"
                  />
                  <button
                    type="submit"
                    disabled={submittingWithdraw || diamonds < rates.minWithdrawDiamonds}
                    className="px-4 min-h-[42px] bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-bold rounded-xl cursor-pointer flex items-center gap-1.5 shrink-0"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{submittingWithdraw ? 'Sending...' : 'Withdraw'}</span>
                  </button>
                </div>
              </form>

              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#A1A1AA] px-1">
                  Payout History
                </h3>
                {payoutHistory.length === 0 ? (
                  <div className="bg-black border border-white/10 rounded-xl p-5 text-center text-xs text-[#A1A1AA]">
                    No payout requests submitted yet.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {payoutHistory.map((item) => (
                      <div
                        key={item.id}
                        className="bg-black border border-white/10 rounded-xl p-3 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-white truncate">
                            {item.amountDiamonds} Diamonds · LKR {item.amountLkr.toLocaleString()} ($
                            {item.amountUsd.toFixed(2)})
                          </p>
                          <p className="text-[11px] text-[#A1A1AA] truncate">
                            {item.method} · {item.destinationLabel}
                          </p>
                          <p className="text-[10px] text-[#A1A1AA]">
                            {item.createdAt?.toDate
                              ? item.createdAt.toDate().toLocaleString()
                              : 'Just now'}
                          </p>
                        </div>
                        <span
                          className={`px-2.5 py-1 rounded-full text-[10px] font-bold shrink-0 flex items-center gap-1 ${
                            item.status === 'PAID'
                              ? 'bg-emerald-500/20 text-emerald-400'
                              : item.status === 'REJECTED'
                              ? 'bg-rose-500/20 text-rose-400'
                              : 'bg-amber-500/20 text-amber-400'
                          }`}
                        >
                          {item.status === 'PAID' ? (
                            <CheckCircle2 className="w-3 h-3" />
                          ) : (
                            <Clock className="w-3 h-3" />
                          )}
                          <span>{item.status}</span>
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
