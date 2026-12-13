import { useEffect, useMemo, useState } from 'react';
import { signInWithEmailAndPassword } from 'firebase/auth';
import {
  AlertTriangle,
  BadgeCheck,
  Ban,
  Building2,
  CheckCircle2,
  Coins,
  DollarSign,
  KeyRound,
  Landmark,
  Lock,
  Power,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Sparkles,
  Trash2,
  TrendingUp,
  Unlock,
  Users,
  Video,
  X,
  XCircle,
} from 'lucide-react';
import { auth, MASTER_OWNER_EMAIL } from '../lib/firebase';
import {
  adminSetUserSuspended,
  adminSetUserVerified,
  adminUpdateVideoModeration,
  DEFAULT_OWNER_BANK_VAULT,
  DEFAULT_OWNER_SETTINGS_MAIN,
  DEFAULT_PLATFORM_CONFIG,
  deleteVideoPost,
  observeAllPayoutRequestsForAdmin,
  observeAllTransactionsForAdmin,
  observeAllUsersForAdmin,
  observeAllVideosForAdmin,
  observeOwnerBankVault,
  observeOwnerSettingsMain,
  observePlatformConfig,
  processPayoutRequestInFirestore,
  saveOwnerBankVaultInFirestore,
  savePlatformConfigInFirestore,
} from '../services/firestoreService';
import {
  adjustLocalUserWallet,
  loadLocalBankVault,
  saveLocalBankVault,
} from '../services/localAuthService';
import {
  getLocalPayoutRequests,
  getLocalTransactions,
  LOCAL_MONETIZATION_EVENT,
  mergeOwnerSettingsWithLocal,
  updateLocalPayoutStatus,
} from '../services/monetizationService';
import { PasswordInput } from './PasswordInput';
import {
  OwnerBankVault,
  OwnerSettingsMain,
  PayoutRequest,
  PlatformConfig,
  UserProfile,
  VideoPost,
  WalletTransaction,
} from '../types';

interface OwnerAdminModalProps {
  currentUser: UserProfile | null;
  onClose: () => void;
  onNotify: (msg: string) => void;
}

const SRI_LANKAN_BANKS = [
  'Commercial Bank',
  'Commercial Bank of Ceylon',
  'Bank of Ceylon (BOC)',
  'Sampath Bank',
  'Hatton National Bank (HNB)',
  "People's Bank",
  'Nations Trust Bank (NTB)',
  'Seylan Bank',
  'DFCC Bank',
  'National Savings Bank (NSB)',
  'NDB Bank',
  'Pan Asia Bank',
];

function formatLkr(amount: number): string {
  return `LKR ${Number(amount || 0).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

interface GatewayReadiness {
  payhereReady: boolean;
  payhereSandbox: boolean;
  stripeReady: boolean;
  stripeWebhookReady: boolean;
  paypalReady: boolean;
  paypalWebhookReady: boolean;
  adsenseReady: boolean;
  ownerEnvPinReady: boolean;
  sandboxPaymentsAllowed: boolean;
}

interface OwnerSettlementRecord {
  id: string;
  amountLkr: number;
  bankName: string;
  branchName: string;
  accountNumberMasked: string;
  accountHolderName: string;
  sourceGateway: 'PayHere' | 'Stripe' | 'PayPal' | 'Combined';
  bankReference: string;
  status: 'PROCESSING' | 'SETTLED_TO_BANK';
  createdAt: number;
  settledAt?: number;
}

interface ServerLedgerSummary {
  totalCoinSalesLkr: number;
  totalBoostRevenueLkr: number;
  totalVerifiedBadgeLkr: number;
  totalPayoutFeesLkr: number;
}

export function OwnerAdminModal({ onClose, onNotify }: OwnerAdminModalProps) {
  const [statusLoading, setStatusLoading] = useState(true);
  const [needsClaim, setNeedsClaim] = useState(false);
  const [pinEnvConfigured, setPinEnvConfigured] = useState(false);
  const [passwordEnvConfigured, setPasswordEnvConfigured] = useState(false);

  // Ephemeral in-memory Owner Bearer token (never persisted to storage)
  const [ownerToken, setOwnerToken] = useState<string | null>(null);
  const [verifiedEmail, setVerifiedEmail] = useState<string | null>(null);

  // Lockout tracking (3 attempts max)
  const [lockedUntil, setLockedUntil] = useState<number>(0);
  const [attemptsRemaining, setAttemptsRemaining] = useState<number>(3);

  // Owner Master Login credentials
  const [email, setEmail] = useState(() => {
    const currEmail = auth.currentUser?.email?.trim().toLowerCase() || '';
    return currEmail === MASTER_OWNER_EMAIL ? currEmail : MASTER_OWNER_EMAIL;
  });
  const [password, setPassword] = useState('');
  const [pin, setPin] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [submittingAuth, setSubmittingAuth] = useState(false);

  // Dashboard live state
  const [activeTab, setActiveTab] = useState<'revenue' | 'payouts' | 'moderation' | 'controls'>(
    'revenue'
  );
  const [config, setConfig] = useState<PlatformConfig>(DEFAULT_PLATFORM_CONFIG);
  const [ownerSettings, setOwnerSettings] = useState<OwnerSettingsMain>(() =>
    mergeOwnerSettingsWithLocal(DEFAULT_OWNER_SETTINGS_MAIN)
  );
  const [bankVault, setBankVault] = useState<OwnerBankVault>(() => {
    return loadLocalBankVault() || DEFAULT_OWNER_BANK_VAULT;
  });
  const [savingVault, setSavingVault] = useState(false);
  const [payouts, setPayouts] = useState<PayoutRequest[]>([]);
  const [transactions, setTransactions] = useState<WalletTransaction[]>([]);
  const [serverLedger, setServerLedger] = useState<ServerLedgerSummary | null>(null);
  const [settlements, setSettlements] = useState<OwnerSettlementRecord[]>([]);
  const [readiness, setReadiness] = useState<GatewayReadiness | null>(null);
  const [settlementAmount, setSettlementAmount] = useState('');
  const [settlementSource, setSettlementSource] =
    useState<OwnerSettlementRecord['sourceGateway']>('PayHere');
  const [settlementRef, setSettlementRef] = useState('');
  const [submittingSettlement, setSubmittingSettlement] = useState(false);
  const [localOwnerTotalsTick, setLocalOwnerTotalsTick] = useState(0);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [videos, setVideos] = useState<VideoPost[]>([]);
  const [moderationSubTab, setModerationSubTab] = useState<'videos' | 'users'>('videos');
  const [savingConfig, setSavingConfig] = useState(false);
  const [processingPayoutId, setProcessingPayoutId] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/admin/status')
      .then((res) => res.json())
      .then(
        (data: {
          envConfigured?: boolean;
          pinEnvConfigured?: boolean;
          passwordEnvConfigured?: boolean;
          needsClaim?: boolean;
          defaultOwnerEmail?: string;
          claimed?: boolean;
          locked?: boolean;
          lockedUntil?: number;
          attemptsRemaining?: number;
        }) => {
          setPinEnvConfigured(Boolean(data.pinEnvConfigured));
          setPasswordEnvConfigured(Boolean(data.passwordEnvConfigured));
          setNeedsClaim(
            typeof data.needsClaim === 'boolean'
              ? data.needsClaim
              : !data.pinEnvConfigured && !data.claimed
          );
          if (data.defaultOwnerEmail) {
            setEmail(data.defaultOwnerEmail);
          }
          if (data.locked && data.lockedUntil) {
            setLockedUntil(data.lockedUntil);
            setAttemptsRemaining(0);
          } else if (typeof data.attemptsRemaining === 'number') {
            setAttemptsRemaining(data.attemptsRemaining);
          }
        }
      )
      .catch(() => {})
      .finally(() => setStatusLoading(false));
  }, []);

  const isLockedOut = lockedUntil > Date.now();

  const isOwnerFirebaseSignedIn =
    Boolean(auth.currentUser?.emailVerified) &&
    auth.currentUser?.email?.trim().toLowerCase() === MASTER_OWNER_EMAIL;

  useEffect(() => {
    if (!ownerToken) return;

    const localSaved = loadLocalBankVault();
    if (localSaved) {
      setBankVault((prev) => ({ ...prev, ...localSaved }));
    }

    const headers = { Authorization: `Bearer ${ownerToken}` };

    fetch('/api/admin/bank-vault', { headers })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { bankVault?: Partial<OwnerBankVault> } | null) => {
        if (data?.bankVault && (data.bankVault.accountNumber || data.bankVault.branchName)) {
          setBankVault((prev) => ({
            ...prev,
            ...data.bankVault,
          }));
        }
      })
      .catch(() => {});

    fetch('/api/admin/config', { headers })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { config?: Partial<PlatformConfig> } | null) => {
        if (data?.config) {
          setConfig((prev) => ({ ...prev, ...data.config }));
        }
      })
      .catch(() => {});

    fetch('/api/admin/ledger', { headers })
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            ledger?: ServerLedgerSummary & {
              transactions?: Array<{
                id: string;
                orderId: string;
                uid: string;
                purpose: 'COIN_PURCHASE' | 'VIDEO_BOOST' | 'VERIFIED_BADGE';
                coins: number;
                amountUsd: number;
                amountLkr: number;
                gateway: string;
                verifiedByGateway: boolean;
                createdAt: number;
              }>;
            };
            settlements?: OwnerSettlementRecord[];
            readiness?: GatewayReadiness;
          } | null
        ) => {
          if (data?.ledger) {
            setServerLedger({
              totalCoinSalesLkr: Number(data.ledger.totalCoinSalesLkr || 0),
              totalBoostRevenueLkr: Number(data.ledger.totalBoostRevenueLkr || 0),
              totalVerifiedBadgeLkr: Number(data.ledger.totalVerifiedBadgeLkr || 0),
              totalPayoutFeesLkr: Number(data.ledger.totalPayoutFeesLkr || 0),
            });
            if (Array.isArray(data.ledger.transactions) && data.ledger.transactions.length > 0) {
              const mappedServerTxs: WalletTransaction[] = data.ledger.transactions.map((stx) => ({
                id: stx.orderId || stx.id,
                userId: stx.uid,
                targetUserId: stx.uid,
                type: stx.purpose,
                amountCoins: stx.coins,
                amountDiamonds: 0,
                amountUsd: stx.amountUsd,
                platformFeeUsd: 0,
                amountLkr: stx.amountLkr,
                platformFeeLkr: 0,
                gateway: stx.gateway,
                payhereOrderId: stx.orderId,
                verifiedByGateway: stx.verifiedByGateway,
                description: `${stx.purpose.replace('_', ' ')} via ${stx.gateway} (${stx.verifiedByGateway ? 'Live Verified' : 'Sandbox'})`,
                createdAt: null,
              }));
              setTransactions((prev) => {
                const map = new Map<string, WalletTransaction>();
                for (const tx of [...prev, ...mappedServerTxs]) {
                  if (!map.has(tx.id)) map.set(tx.id, tx);
                }
                return Array.from(map.values());
              });
            }
          }
          if (Array.isArray(data?.settlements)) {
            setSettlements(data.settlements);
          }
          if (data?.readiness) {
            setReadiness(data.readiness);
          }
        }
      )
      .catch(() => {});

    const unsubs: Array<() => void> = [observePlatformConfig(setConfig)];
    const syncLocalLedger = () => {
      setLocalOwnerTotalsTick((n) => n + 1);
      if (!isOwnerFirebaseSignedIn) {
        setOwnerSettings(mergeOwnerSettingsWithLocal(DEFAULT_OWNER_SETTINGS_MAIN));
        setTransactions((prev) => {
          const localTxs = getLocalTransactions();
          const map = new Map<string, WalletTransaction>();
          for (const t of [...localTxs, ...prev]) {
            if (!map.has(t.id)) map.set(t.id, t);
          }
          return Array.from(map.values());
        });
        setPayouts((prev) => {
          const localList = getLocalPayoutRequests();
          const map = new Map<string, PayoutRequest>();
          for (const p of [...localList, ...prev]) {
            if (!map.has(p.id)) map.set(p.id, p);
          }
          return Array.from(map.values());
        });
      }
    };
    window.addEventListener(LOCAL_MONETIZATION_EVENT, syncLocalLedger);

    if (isOwnerFirebaseSignedIn) {
      unsubs.push(
        observeOwnerSettingsMain((remote) =>
          setOwnerSettings(mergeOwnerSettingsWithLocal(remote))
        ),
        observeOwnerBankVault((fbVault) => {
          if (fbVault.accountNumber || fbVault.accountHolderName || fbVault.branchName) {
            setBankVault(fbVault);
            saveLocalBankVault(fbVault);
          }
        }),
        observeAllPayoutRequestsForAdmin((remotePayouts) => {
          const localPayouts = getLocalPayoutRequests();
          const map = new Map<string, PayoutRequest>();
          for (const p of [...remotePayouts, ...localPayouts]) {
            if (!map.has(p.id)) map.set(p.id, p);
          }
          setPayouts(Array.from(map.values()));
        }),
        observeAllTransactionsForAdmin((remoteTxs) => {
          const localTxs = getLocalTransactions();
          const map = new Map<string, WalletTransaction>();
          for (const t of [...remoteTxs, ...localTxs]) {
            if (!map.has(t.id)) map.set(t.id, t);
          }
          setTransactions(Array.from(map.values()));
        }),
        observeAllUsersForAdmin(setUsers),
        observeAllVideosForAdmin(setVideos)
      );
    } else {
      syncLocalLedger();
      fetch('/api/admin/payouts', { headers })
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { payouts?: PayoutRequest[] } | null) => {
          if (Array.isArray(data?.payouts)) {
            const localList = getLocalPayoutRequests();
            const map = new Map<string, PayoutRequest>();
            for (const p of [...localList, ...data.payouts]) {
              if (!map.has(p.id)) map.set(p.id, p);
            }
            setPayouts(Array.from(map.values()));
          }
        })
        .catch(() => {});
    }

    return () => {
      window.removeEventListener(LOCAL_MONETIZATION_EVENT, syncLocalLedger);
      unsubs.forEach((u) => u());
    };
  }, [ownerToken, isOwnerFirebaseSignedIn]);

  const metrics = useMemo(() => {
    let coinSalesLkr = 0;
    let giftCommissionLkr = 0;
    let boostRevenueLkr = 0;
    let verifiedBadgeLkr = 0;
    let subscriptionRevenueLkr = 0;
    let totalPaidOutLkr = 0;
    let totalCoinsSold = 0;

    transactions.forEach((tx) => {
      const txLkr =
        typeof tx.amountLkr === 'number'
          ? tx.amountLkr
          : Number(((tx.amountUsd || 0) * config.usdToLkrRate).toFixed(2));
      const txFeeLkr =
        typeof tx.platformFeeLkr === 'number'
          ? tx.platformFeeLkr
          : Number(((tx.platformFeeUsd || 0) * config.usdToLkrRate).toFixed(2));

      if (tx.type === 'COIN_PURCHASE') {
        coinSalesLkr += txLkr;
        totalCoinsSold += tx.amountCoins || 0;
      } else if (tx.type === 'GIFT_SENT') {
        giftCommissionLkr += txFeeLkr;
      } else if (tx.type === 'VIDEO_BOOST') {
        boostRevenueLkr += txLkr;
      } else if (tx.type === 'VERIFIED_BADGE') {
        verifiedBadgeLkr += txLkr;
      } else if (tx.type === 'CREATOR_SUBSCRIPTION') {
        subscriptionRevenueLkr += txFeeLkr;
      } else if (tx.type === 'PAYOUT') {
        totalPaidOutLkr += txLkr;
      }
    });

    const totalPlatformViews = videos.reduce((acc, v) => acc + (v.viewsCount || 0), 0);
    const platformAdSharePct = Math.max(0, 100 - config.adsRevenueSharePct) / 100;
    const platformAdRevenueUsd = config.adsGlobalEnabled
      ? Number(((totalPlatformViews / 1000) * 0.6 * platformAdSharePct).toFixed(2))
      : 0;
    const platformAdRevenueLkr = Number((platformAdRevenueUsd * config.usdToLkrRate).toFixed(2));

    const pendingPayoutsCount = payouts.filter((p) => p.status === 'PENDING').length;
    const payoutsReservedLkr = payouts
      .filter((p) => p.status === 'PENDING' || p.status === 'PAID')
      .reduce((acc, p) => acc + Number(p.amountLkr || 0), 0);
    const settledToBankLkr = settlements.reduce((acc, s) => acc + Number(s.amountLkr || 0), 0);

    const coinSalesFinal = Number(
      Math.max(
        ownerSettings.totalCoinSalesLkr,
        coinSalesLkr,
        serverLedger?.totalCoinSalesLkr || 0
      ).toFixed(2)
    );
    const giftCommissionFinal = Number(
      Math.max(ownerSettings.totalGiftCommissionLkr, giftCommissionLkr).toFixed(2)
    );
    const boostRevenueFinal = Number(
      Math.max(
        ownerSettings.totalBoostRevenueLkr,
        boostRevenueLkr,
        serverLedger?.totalBoostRevenueLkr || 0
      ).toFixed(2)
    );
    const verifiedBadgeFinal = Number(
      Math.max(
        ownerSettings.totalVerifiedBadgeLkr,
        verifiedBadgeLkr,
        serverLedger?.totalVerifiedBadgeLkr || 0
      ).toFixed(2)
    );
    const subscriptionRevenueFinal = Number(
      Math.max(ownerSettings.totalSubscriptionRevenueLkr || 0, subscriptionRevenueLkr).toFixed(2)
    );
    const payoutFeesFinal = Number(
      Math.max(ownerSettings.totalPayoutFeesLkr || 0, serverLedger?.totalPayoutFeesLkr || 0).toFixed(2)
    );

    const grossGatewayCashLkr = Number(
      (coinSalesFinal + boostRevenueFinal + verifiedBadgeFinal).toFixed(2)
    );
    const availableForBankTransferLkr = Number(
      Math.max(0, grossGatewayCashLkr - payoutsReservedLkr - settledToBankLkr).toFixed(2)
    );

    return {
      coinSalesLkr: coinSalesFinal,
      giftCommissionLkr: giftCommissionFinal,
      boostRevenueLkr: boostRevenueFinal,
      verifiedBadgeLkr: verifiedBadgeFinal,
      subscriptionRevenueLkr: subscriptionRevenueFinal,
      payoutFeesLkr: payoutFeesFinal,
      platformAdRevenueLkr,
      totalPaidOutLkr: Number(totalPaidOutLkr.toFixed(2)),
      payoutsReservedLkr: Number(payoutsReservedLkr.toFixed(2)),
      settledToBankLkr: Number(settledToBankLkr.toFixed(2)),
      grossGatewayCashLkr,
      availableForBankTransferLkr,
      totalCoinsSold,
      pendingPayoutsCount,
    };
  }, [transactions, videos, payouts, settlements, serverLedger, config, ownerSettings, localOwnerTotalsTick]);

  const combinedOwnerRevenueLkr = Number(
    (
      metrics.grossGatewayCashLkr +
      metrics.giftCommissionLkr +
      metrics.subscriptionRevenueLkr +
      metrics.payoutFeesLkr
    ).toFixed(2)
  );

  const registerLocalAttemptFailure = async () => {
    try {
      const res = await fetch('/api/admin/lockout-hit', { method: 'POST' });
      const data = (await res.json()) as {
        locked?: boolean;
        lockedUntil?: number;
        attemptsRemaining?: number;
      };
      if (data.locked && data.lockedUntil) {
        setLockedUntil(data.lockedUntil);
        setAttemptsRemaining(0);
      } else if (typeof data.attemptsRemaining === 'number') {
        setAttemptsRemaining(data.attemptsRemaining);
      }
      return data;
    } catch {
      const nextRem = Math.max(0, attemptsRemaining - 1);
      setAttemptsRemaining(nextRem);
      if (nextRem === 0) setLockedUntil(Date.now() + 15 * 60 * 1000);
      return { locked: nextRem === 0, attemptsRemaining: nextRem };
    }
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLockedOut) return;

    setAuthError(null);
    setSubmittingAuth(true);
    const cleanedEmail = (email.trim() || MASTER_OWNER_EMAIL).toLowerCase();
    const cleanedPin = pin.trim();

    try {
      if (cleanedEmail !== MASTER_OWNER_EMAIL) {
        const fail = await registerLocalAttemptFailure();
        setAuthError(
          fail.locked
            ? 'Vault locked for 15 minutes after 3 failed attempts.'
            : `Unauthorized email. ${fail.attemptsRemaining} attempt(s) remaining.`
        );
        return;
      }

      // Optional background Firebase check when password is provided (never blocks on preview domain error)
      let firebasePasswordConfirmed =
        Boolean(auth.currentUser?.emailVerified) &&
        auth.currentUser?.email?.trim().toLowerCase() === MASTER_OWNER_EMAIL;

      if (!firebasePasswordConfirmed && password.trim()) {
        try {
          const cred = await signInWithEmailAndPassword(auth, cleanedEmail, password);
          if (
            cred.user.email?.trim().toLowerCase() === MASTER_OWNER_EMAIL &&
            cred.user.emailVerified
          ) {
            firebasePasswordConfirmed = true;
          }
        } catch {
          // Ignore Firebase domain/preview restrictions in Owner Vault login
        }
      }

      const endpoint = needsClaim ? '/api/admin/claim' : '/api/admin/verify';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: cleanedEmail,
          password,
          pin: cleanedPin,
          firebaseVerified: firebasePasswordConfirmed,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.token) {
        if (data.lockedUntil) setLockedUntil(data.lockedUntil);
        if (typeof data.attemptsRemaining === 'number') setAttemptsRemaining(data.attemptsRemaining);
        setAuthError(data.error || 'Owner authentication failed.');
        return;
      }

      setOwnerToken(data.token);
      setVerifiedEmail(data.email || cleanedEmail);
      setNeedsClaim(false);
      setActiveTab('revenue');
      setPassword('');
      setPin('');
      setAttemptsRemaining(3);
      setLockedUntil(0);
      onNotify('Owner Revenue & Bank Vault unlocked!');
    } catch {
      setAuthError('Unable to verify Owner credentials.');
    } finally {
      setSubmittingAuth(false);
    }
  };

  const handleSaveControls = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ownerToken) return;
    setSavingConfig(true);
    try {
      await fetch('/api/admin/config', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ownerToken}`,
        },
        body: JSON.stringify(config),
      });
      if (isOwnerFirebaseSignedIn) {
        await savePlatformConfigInFirestore({
          maintenanceMode: config.maintenanceMode,
          platformFeePct: config.platformFeePct,
          creatorRewardsUsdPer1kViews: config.creatorRewardsUsdPer1kViews,
          diamondUsdValue: config.diamondUsdValue,
          usdToLkrRate: config.usdToLkrRate,
          minWithdrawDiamonds: config.minWithdrawDiamonds,
          minFollowersToEarn: config.minFollowersToEarn,
          minViewsToEarn: config.minViewsToEarn,
          adsGlobalEnabled: config.adsGlobalEnabled,
          adsRevenueSharePct: config.adsRevenueSharePct,
        });
      }
      onNotify('Platform controls updated!');
    } catch {
      onNotify('Failed to update platform controls.');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleSaveBankVault = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ownerToken) return;
    if (!bankVault.accountNumber.trim() || !bankVault.accountHolderName.trim()) {
      onNotify('Enter your Sri Lankan Bank Account Number and Account Holder Name.');
      return;
    }
    setSavingVault(true);
    try {
      const nextVault: OwnerBankVault = {
        ...bankVault,
        id: 'bank_vault',
        bankName: bankVault.bankName || 'Commercial Bank',
        branchName: bankVault.branchName.trim(),
        accountNumber: bankVault.accountNumber.trim(),
        accountHolderName: bankVault.accountHolderName.trim(),
        payhereMerchantId: bankVault.payhereMerchantId.trim(),
        payhereSandbox: Boolean(bankVault.payhereSandbox),
        isLocked: true,
        updatedAt: null,
      };

      saveLocalBankVault(nextVault);

      await fetch('/api/admin/bank-vault', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ownerToken}`,
        },
        body: JSON.stringify(nextVault),
      });

      if (isOwnerFirebaseSignedIn) {
        await saveOwnerBankVaultInFirestore({
          bankName: nextVault.bankName,
          branchName: nextVault.branchName,
          accountNumber: nextVault.accountNumber,
          accountHolderName: nextVault.accountHolderName,
          payhereMerchantId: nextVault.payhereMerchantId,
          payhereSandbox: nextVault.payhereSandbox,
          isLocked: true,
        });
      }

      setBankVault(nextVault);
      onNotify('Sri Lankan Bank Account saved & locked in Vault!');
    } catch {
      onNotify('Unable to save Bank Vault details.');
    } finally {
      setSavingVault(false);
    }
  };

  const handleUnlockBankVaultEdit = async () => {
    setSavingVault(true);
    try {
      const nextVault: OwnerBankVault = {
        ...bankVault,
        isLocked: false,
      };
      saveLocalBankVault(nextVault);

      if (ownerToken) {
        await fetch('/api/admin/bank-vault', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${ownerToken}`,
          },
          body: JSON.stringify(nextVault),
        }).catch(() => {});
      }

      if (isOwnerFirebaseSignedIn) {
        await saveOwnerBankVaultInFirestore({
          bankName: bankVault.bankName,
          branchName: bankVault.branchName,
          accountNumber: bankVault.accountNumber,
          accountHolderName: bankVault.accountHolderName,
          payhereMerchantId: bankVault.payhereMerchantId,
          payhereSandbox: bankVault.payhereSandbox,
          isLocked: false,
        });
      }
      setBankVault(nextVault);
      onNotify('Bank Vault unlocked for editing.');
    } catch {
      onNotify('Unable to unlock Bank Vault.');
    } finally {
      setSavingVault(false);
    }
  };

  const handlePayoutDecision = async (requestId: string, decision: 'PAID' | 'REJECTED') => {
    setProcessingPayoutId(requestId);
    try {
      const localMatch = getLocalPayoutRequests().find((p) => p.id === requestId);
      if (localMatch) {
        const feeLkr =
          decision === 'PAID'
            ? Number(((localMatch.amountLkr * Math.min(20, config.platformFeePct)) / 100).toFixed(2))
            : 0;
        updateLocalPayoutStatus(requestId, decision, feeLkr);
        if (decision === 'REJECTED') {
          adjustLocalUserWallet(localMatch.userId, { diamondsDelta: localMatch.amountDiamonds });
        }
        setPayouts((prev) => prev.map((p) => (p.id === requestId ? { ...p, status: decision } : p)));
      } else if (isOwnerFirebaseSignedIn) {
        await processPayoutRequestInFirestore({
          requestId,
          decision,
          platformFeePct: config.platformFeePct,
          adminNote: decision === 'PAID' ? 'Approved and paid by Owner' : 'Rejected by Owner',
        });
      } else if (ownerToken) {
        const res = await fetch(`/api/admin/payouts/${requestId}/status`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${ownerToken}`,
          },
          body: JSON.stringify({ status: decision }),
        });
        if (!res.ok) throw new Error('Unable to update payout status.');
        setPayouts((prev) => prev.map((p) => (p.id === requestId ? { ...p, status: decision } : p)));
      }
      onNotify(
        decision === 'PAID'
          ? 'Payout approved & marked PAID!'
          : 'Payout rejected & Diamonds refunded to creator.'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to process payout.');
    } finally {
      setProcessingPayoutId(null);
    }
  };

  const handleRecordBankSettlement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ownerToken) return;
    if (!bankVault.accountNumber.trim() || !bankVault.accountHolderName.trim()) {
      onNotify('Save and lock your Sri Lankan Bank Account first before recording transfers.');
      return;
    }
    const amt = Number(settlementAmount || metrics.availableForBankTransferLkr);
    if (!Number.isFinite(amt) || amt <= 0) {
      onNotify('Enter a valid LKR amount available for bank transfer.');
      return;
    }
    setSubmittingSettlement(true);
    try {
      const res = await fetch('/api/admin/settlements', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ownerToken}`,
        },
        body: JSON.stringify({
          amountLkr: amt,
          sourceGateway: settlementSource,
          bankReference: settlementRef.trim(),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        settlement?: OwnerSettlementRecord;
        error?: string;
      };
      if (!res.ok || !data.settlement) {
        onNotify(data.error || 'Unable to record bank settlement.');
        return;
      }
      setSettlements((prev) => [data.settlement!, ...prev]);
      setSettlementAmount('');
      setSettlementRef('');
      onNotify(
        `Bank settlement batch ${data.settlement.bankReference} logged for LKR ${data.settlement.amountLkr.toLocaleString()}!`
      );
    } catch {
      onNotify('Unable to reach server settlement ledger.');
    } finally {
      setSubmittingSettlement(false);
    }
  };

  const handleMarkBankSettled = async (settlementId: string) => {
    if (!ownerToken) return;
    try {
      const res = await fetch(`/api/admin/settlements/${settlementId}/settle`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${ownerToken}` },
      });
      const data = (await res.json().catch(() => ({}))) as {
        settlement?: OwnerSettlementRecord;
      };
      if (res.ok && data.settlement) {
        setSettlements((prev) =>
          prev.map((s) => (s.id === settlementId ? data.settlement! : s))
        );
        onNotify('Bank transfer marked SETTLED_TO_BANK.');
      }
    } catch {
      onNotify('Unable to update bank settlement status.');
    }
  };

  const handleLock = () => {
    setOwnerToken(null);
    setVerifiedEmail(null);
    onNotify('Owner Master Control locked.');
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex items-center justify-center p-4">
      <div className="w-full max-w-2xl bg-[#121216] border border-white/10 rounded-2xl p-5 sm:p-6 space-y-5 shadow-2xl max-h-[92vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between border-b border-white/10 pb-3 shrink-0">
          <div className="flex items-center gap-2.5">
            {ownerToken ? (
              <ShieldCheck className="w-5 h-5 text-emerald-400" />
            ) : (
              <Lock className="w-5 h-5 text-[#FE2C55]" />
            )}
            <div>
              <h2 className="font-display text-base font-bold text-white">
                {ownerToken ? 'Owner Master Control Center' : 'Owner Master Login'}
              </h2>
              {verifiedEmail && (
                <p className="text-[11px] text-emerald-400">
                  Verified Owner: {verifiedEmail}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {ownerToken && (
              <button
                type="button"
                onClick={handleLock}
                className="px-3 py-1 bg-[#1C1C21] hover:bg-[#FE2C55] text-white text-xs font-semibold rounded-lg cursor-pointer transition-colors"
              >
                Lock Vault
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="w-8 h-8 rounded-full flex items-center justify-center text-[#A1A1AA] hover:text-white cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* ================= OWNER MASTER LOGIN ================= */}
        {!ownerToken ? (
          statusLoading ? (
            <div className="py-12 flex justify-center">
              <div className="w-7 h-7 rounded-full border-2 border-[#FE2C55] border-t-transparent animate-spin" />
            </div>
          ) : isLockedOut ? (
            <div className="py-10 px-4 text-center space-y-3">
              <div className="w-14 h-14 rounded-full bg-rose-500/15 border border-rose-500/40 flex items-center justify-center mx-auto">
                <ShieldAlert className="w-7 h-7 text-rose-400" />
              </div>
              <h3 className="font-display text-lg font-bold text-white">Security Lockout Active</h3>
              <p className="text-xs text-[#A1A1AA] max-w-sm mx-auto">
                Too many failed Owner verification attempts (3/3). Access is temporarily locked until{' '}
                {new Date(lockedUntil).toLocaleTimeString()}.
              </p>
            </div>
          ) : (
            <form onSubmit={handleAuthSubmit} className="space-y-4 overflow-y-auto">
              <div className="bg-black border border-amber-400/25 rounded-xl p-4 flex items-start gap-3">
                <ShieldCheck className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                <div className="space-y-1 text-xs text-[#A1A1AA]">
                  <p className="font-bold text-white">
                    {needsClaim
                      ? 'First-Run Master Owner Setup'
                      : 'Owner Admin & Bank Vault Unlock'}
                  </p>
                  <p>
                    {needsClaim
                      ? 'Create your private 6-digit Owner Security PIN (and optional password) to lock revenue, payouts, and Sri Lankan Bank Vault settings.'
                      : `Enter your 6-digit Owner Security PIN${passwordEnvConfigured ? ' and password' : ''}. (${attemptsRemaining} attempts remaining)`}
                  </p>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#A1A1AA] flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5">
                    <KeyRound className="w-3.5 h-3.5 text-amber-400" />
                    <span>6-Digit Owner Security PIN</span>
                  </span>
                  {needsClaim && (
                    <span className="text-[11px] font-semibold text-emerald-400">One-Time Setup</span>
                  )}
                </label>
                <PasswordInput
                  inputMode="numeric"
                  pattern="\d{6}"
                  maxLength={6}
                  autoFocus
                  required
                  value={pin}
                  onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder={needsClaim ? 'Choose 6 digits' : '••••••'}
                  toggleAriaLabelShow="Show PIN"
                  toggleAriaLabelHide="Hide PIN"
                  className="w-full min-h-[46px] bg-black border border-amber-400/40 rounded-xl px-4 text-base text-white tracking-[0.45em] focus:outline-none focus:border-amber-400"
                />
              </div>

              {(passwordEnvConfigured || needsClaim) && (
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#A1A1AA]">
                    Master Owner Password {needsClaim ? '(Optional 6+ chars)' : ''}
                  </label>
                  <PasswordInput
                    required={!needsClaim && !pinEnvConfigured}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={needsClaim ? 'Optional vault password' : 'Enter Password'}
                    className="w-full min-h-[42px] bg-black border border-white/10 rounded-xl px-3.5 text-sm text-white focus:outline-none focus:border-[#FE2C55]"
                  />
                </div>
              )}

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#A1A1AA]">Owner Account Email</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Enter Owner email"
                  className="w-full min-h-[42px] bg-black border border-white/10 rounded-xl px-3.5 text-sm text-white focus:outline-none focus:border-[#FE2C55]"
                />
              </div>

              {authError && (
                <p className="text-xs text-[#FE2C55] font-semibold bg-[#FE2C55]/10 border border-[#FE2C55]/30 rounded-xl px-3 py-2">
                  {authError}
                </p>
              )}

              <button
                type="submit"
                disabled={submittingAuth}
                className="w-full min-h-[46px] bg-gradient-to-r from-amber-400 to-yellow-500 hover:from-amber-300 hover:to-yellow-400 disabled:opacity-50 text-black text-sm font-extrabold rounded-xl transition-colors cursor-pointer"
              >
                {submittingAuth
                  ? 'Verifying Credentials...'
                  : needsClaim
                  ? 'Set Owner PIN & Unlock Vault'
                  : 'Unlock Owner Revenue & Bank Vault'}
              </button>
            </form>
          )
        ) : (
          /* ================= MASTER CONTROL DASHBOARD ================= */
          <div className="flex-1 flex flex-col overflow-hidden space-y-4">
            <div className="grid grid-cols-4 gap-1 p-1 bg-black rounded-xl border border-white/10 shrink-0">
              {[
                {
                  id: 'revenue',
                  label: 'Revenue & Vault',
                  icon: <Landmark className="w-3.5 h-3.5" />,
                },
                {
                  id: 'payouts',
                  label: `Payouts (${metrics.pendingPayoutsCount})`,
                  icon: <DollarSign className="w-3.5 h-3.5" />,
                },
                { id: 'moderation', label: 'Moderate', icon: <Users className="w-3.5 h-3.5" /> },
                { id: 'controls', label: 'Controls', icon: <Sliders className="w-3.5 h-3.5" /> },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id as typeof activeTab)}
                  className={`min-h-[38px] px-1.5 rounded-lg text-[10px] sm:text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer transition-colors ${
                    activeTab === t.id ? 'bg-[#FE2C55] text-white' : 'text-[#A1A1AA] hover:text-white'
                  }`}
                >
                  {t.icon}
                  <span className="truncate">{t.label}</span>
                </button>
              ))}
            </div>

            <div className="flex-1 overflow-y-auto space-y-4 pr-0.5">
              {/* TAB 1: OWNER REVENUE STREAMS & SRI LANKAN BANK VAULT */}
              {activeTab === 'revenue' && (
                <div className="space-y-4">
                  <div className="bg-black border border-emerald-500/30 rounded-2xl p-4 space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <p className="text-xs font-semibold text-[#A1A1AA]">
                          Net Withdrawable Owner Bank Balance
                        </p>
                        <p className="text-2xl font-extrabold text-emerald-400 tabular-nums mt-0.5">
                          {formatLkr(metrics.availableForBankTransferLkr)}
                        </p>
                      </div>
                      <span className="px-3 py-1.5 rounded-full bg-amber-400/15 border border-amber-400/35 text-amber-300 text-[11px] font-bold flex items-center gap-1.5 shrink-0">
                        <TrendingUp className="w-3.5 h-3.5" />
                        <span>Total Ledger: {formatLkr(combinedOwnerRevenueLkr)}</span>
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2 pt-2 border-t border-white/10 text-[11px]">
                      <div>
                        <p className="text-[#A1A1AA]">Gateway Cash In</p>
                        <p className="font-bold text-white tabular-nums">
                          {formatLkr(metrics.grossGatewayCashLkr)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[#A1A1AA]">Creator Payouts</p>
                        <p className="font-bold text-amber-300 tabular-nums">
                          -{formatLkr(metrics.payoutsReservedLkr)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[#A1A1AA]">Settled to Bank</p>
                        <p className="font-bold text-[#20D5EC] tabular-nums">
                          -{formatLkr(metrics.settledToBankLkr)}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Gateway, Webhook & Ad Readiness Matrix */}
                  {readiness && (
                    <div className="bg-black border border-white/10 rounded-2xl p-3.5 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <p className="text-xs font-bold text-white">
                          Real-Money Gateway &amp; AdSense Status
                        </p>
                        <span className="text-[10px] text-[#A1A1AA]">
                          {readiness.sandboxPaymentsAllowed ? 'Sandbox Allowed' : 'Strict Live Only'}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[10px]">
                        <div className="bg-[#121216] border border-white/10 rounded-lg p-2">
                          <p className="text-[#A1A1AA]">PayHere LKR</p>
                          <p
                            className={`font-bold mt-0.5 ${
                              readiness.payhereReady ? 'text-emerald-400' : 'text-amber-400'
                            }`}
                          >
                            {readiness.payhereReady
                              ? readiness.payhereSandbox
                                ? 'Sandbox Ready'
                                : 'Live Ready'
                              : 'Secret Missing'}
                          </p>
                        </div>
                        <div className="bg-[#121216] border border-white/10 rounded-lg p-2">
                          <p className="text-[#A1A1AA]">Stripe + Webhook</p>
                          <p
                            className={`font-bold mt-0.5 ${
                              readiness.stripeReady && readiness.stripeWebhookReady
                                ? 'text-emerald-400'
                                : readiness.stripeReady
                                ? 'text-sky-400'
                                : 'text-amber-400'
                            }`}
                          >
                            {readiness.stripeReady
                              ? readiness.stripeWebhookReady
                                ? 'Live Verified'
                                : 'Webhook Missing'
                              : 'Keys Missing'}
                          </p>
                        </div>
                        <div className="bg-[#121216] border border-white/10 rounded-lg p-2">
                          <p className="text-[#A1A1AA]">PayPal + Webhook</p>
                          <p
                            className={`font-bold mt-0.5 ${
                              readiness.paypalReady && readiness.paypalWebhookReady
                                ? 'text-emerald-400'
                                : readiness.paypalReady
                                ? 'text-sky-400'
                                : 'text-amber-400'
                            }`}
                          >
                            {readiness.paypalReady
                              ? readiness.paypalWebhookReady
                                ? 'Live Verified'
                                : 'Webhook Missing'
                              : 'Keys Missing'}
                          </p>
                        </div>
                        <div className="bg-[#121216] border border-white/10 rounded-lg p-2">
                          <p className="text-[#A1A1AA]">Google AdSense</p>
                          <p
                            className={`font-bold mt-0.5 ${
                              readiness.adsenseReady ? 'text-emerald-400' : 'text-amber-400'
                            }`}
                          >
                            {readiness.adsenseReady ? 'Live Publisher' : 'Publisher ID Needed'}
                          </p>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* All Platform Revenue Streams */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    <div className="bg-black border border-white/10 rounded-xl p-3 space-y-1">
                      <p className="text-[11px] text-[#A1A1AA]">Coin Sales</p>
                      <p className="text-sm font-extrabold text-amber-400 tabular-nums">
                        {formatLkr(metrics.coinSalesLkr)}
                      </p>
                      <p className="text-[10px] text-[#A1A1AA]">{metrics.totalCoinsSold} coins</p>
                    </div>
                    <div className="bg-black border border-white/10 rounded-xl p-3 space-y-1">
                      <p className="text-[11px] text-[#A1A1AA]">Gift Commissions</p>
                      <p className="text-sm font-extrabold text-[#20D5EC] tabular-nums">
                        {formatLkr(metrics.giftCommissionLkr)}
                      </p>
                    </div>
                    <div className="bg-black border border-white/10 rounded-xl p-3 space-y-1">
                      <p className="text-[11px] text-[#A1A1AA]">Subscriptions</p>
                      <p className="text-sm font-extrabold text-amber-300 tabular-nums">
                        {formatLkr(metrics.subscriptionRevenueLkr)}
                      </p>
                    </div>
                    <div className="bg-black border border-white/10 rounded-xl p-3 space-y-1">
                      <p className="text-[11px] text-[#A1A1AA]">Video Boosts</p>
                      <p className="text-sm font-extrabold text-[#FE2C55] tabular-nums">
                        {formatLkr(metrics.boostRevenueLkr)}
                      </p>
                    </div>
                    <div className="bg-black border border-white/10 rounded-xl p-3 space-y-1">
                      <p className="text-[11px] text-[#A1A1AA]">Verified Badges</p>
                      <p className="text-sm font-extrabold text-white tabular-nums">
                        {formatLkr(metrics.verifiedBadgeLkr)}
                      </p>
                    </div>
                    <div className="bg-black border border-white/10 rounded-xl p-3 space-y-1">
                      <p className="text-[11px] text-[#A1A1AA]">Payout Fees</p>
                      <p className="text-sm font-extrabold text-emerald-400 tabular-nums">
                        {formatLkr(metrics.payoutFeesLkr)}
                      </p>
                    </div>
                    <div className="bg-black border border-white/10 rounded-xl p-3 space-y-1">
                      <p className="text-[11px] text-[#A1A1AA]">Est. Platform Ads</p>
                      <p className="text-sm font-extrabold text-white/80 tabular-nums">
                        {formatLkr(metrics.platformAdRevenueLkr)}
                      </p>
                    </div>
                  </div>

                  {/* Sri Lankan Bank Account & PayHere Settlement Vault */}
                  <form
                    onSubmit={handleSaveBankVault}
                    className="bg-black border border-amber-400/30 rounded-2xl p-4 space-y-3.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Building2 className="w-4 h-4 text-amber-400" />
                        <h3 className="text-sm font-bold text-white">
                          Sri Lankan Bank Settlement Vault
                        </h3>
                      </div>
                      {bankVault.isLocked ? (
                        <span className="px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 text-[10px] font-bold flex items-center gap-1">
                          <Lock className="w-3 h-3" />
                          <span>Locked &amp; Secured</span>
                        </span>
                      ) : (
                        <span className="px-2.5 py-1 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-400 text-[10px] font-bold flex items-center gap-1">
                          <Unlock className="w-3 h-3" />
                          <span>Unlocked for Edit</span>
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label className="text-[11px] text-[#A1A1AA]">Sri Lankan Bank</label>
                        <select
                          disabled={bankVault.isLocked}
                          value={bankVault.bankName}
                          onChange={(e) =>
                            setBankVault({ ...bankVault, bankName: e.target.value })
                          }
                          className="w-full min-h-[42px] bg-[#121216] border border-white/10 rounded-xl px-3 text-xs text-white disabled:opacity-60"
                        >
                          {!SRI_LANKAN_BANKS.includes(bankVault.bankName) && (
                            <option value={bankVault.bankName}>{bankVault.bankName}</option>
                          )}
                          {SRI_LANKAN_BANKS.map((bank) => (
                            <option key={bank} value={bank}>
                              {bank}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="space-y-1">
                        <label className="text-[11px] text-[#A1A1AA]">Branch Name</label>
                        <input
                          type="text"
                          disabled={bankVault.isLocked}
                          value={bankVault.branchName}
                          onChange={(e) =>
                            setBankVault({ ...bankVault, branchName: e.target.value })
                          }
                          placeholder="e.g. Hambantota Branch"
                          className="w-full min-h-[42px] bg-[#121216] border border-white/10 rounded-xl px-3 text-xs text-white disabled:opacity-60"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="text-[11px] text-[#A1A1AA]">Account Number</label>
                        <input
                          type="text"
                          required
                          disabled={bankVault.isLocked}
                          value={bankVault.accountNumber}
                          onChange={(e) =>
                            setBankVault({ ...bankVault, accountNumber: e.target.value })
                          }
                          placeholder="Enter bank account number"
                          className="w-full min-h-[42px] bg-[#121216] border border-white/10 rounded-xl px-3 text-xs text-white disabled:opacity-60"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="text-[11px] text-[#A1A1AA]">Account Holder Name</label>
                        <input
                          type="text"
                          required
                          disabled={bankVault.isLocked}
                          value={bankVault.accountHolderName}
                          onChange={(e) =>
                            setBankVault({ ...bankVault, accountHolderName: e.target.value })
                          }
                          placeholder="Full name as on bank book"
                          className="w-full min-h-[42px] bg-[#121216] border border-white/10 rounded-xl px-3 text-xs text-white disabled:opacity-60"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="text-[11px] text-[#A1A1AA]">PayHere Merchant ID</label>
                        <input
                          type="text"
                          disabled={bankVault.isLocked}
                          value={bankVault.payhereMerchantId}
                          onChange={(e) =>
                            setBankVault({ ...bankVault, payhereMerchantId: e.target.value })
                          }
                          placeholder="PayHere Merchant ID"
                          className="w-full min-h-[42px] bg-[#121216] border border-white/10 rounded-xl px-3 text-xs text-white disabled:opacity-60"
                        />
                      </div>

                      <div className="flex items-center justify-between bg-[#121216] border border-white/10 rounded-xl px-3 min-h-[42px] mt-auto">
                        <span className="text-xs font-semibold text-white">PayHere Sandbox</span>
                        <button
                          type="button"
                          disabled={bankVault.isLocked}
                          onClick={() =>
                            setBankVault({
                              ...bankVault,
                              payhereSandbox: !bankVault.payhereSandbox,
                            })
                          }
                          className={`w-11 h-6 rounded-full p-0.5 transition-colors cursor-pointer disabled:opacity-50 ${
                            bankVault.payhereSandbox ? 'bg-amber-500' : 'bg-emerald-500'
                          }`}
                        >
                          <span
                            className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                              bankVault.payhereSandbox ? 'translate-x-5' : 'translate-x-0'
                            }`}
                          />
                        </button>
                      </div>
                    </div>

                    {bankVault.isLocked ? (
                      <button
                        type="button"
                        disabled={savingVault}
                        onClick={handleUnlockBankVaultEdit}
                        className="w-full min-h-[42px] bg-[#1C1C21] hover:bg-white/15 border border-white/15 text-white text-xs font-bold rounded-xl cursor-pointer flex items-center justify-center gap-2"
                      >
                        <Unlock className="w-4 h-4 text-amber-400" />
                        <span>Unlock Bank Vault to Edit</span>
                      </button>
                    ) : (
                      <button
                        type="submit"
                        disabled={savingVault}
                        className="w-full min-h-[44px] bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold rounded-xl cursor-pointer flex items-center justify-center gap-2"
                      >
                        <Lock className="w-4 h-4" />
                        <span>
                          {savingVault ? 'Saving & Locking...' : 'Save & Lock Bank Account'}
                        </span>
                      </button>
                    )}

                    <p className="text-[10px] text-[#A1A1AA] leading-relaxed">
                      Live Sri Lankan LKR payments collected via PayHere settle directly into your
                      linked PayHere Merchant bank account. Stripe &amp; PayPal USD proceeds settle
                      to your connected business bank/Payoneer account.
                    </p>
                  </form>

                  {/* Owner Bank Settlement / Transfer Batch Tracker */}
                  <form
                    onSubmit={handleRecordBankSettlement}
                    className="bg-black border border-emerald-500/25 rounded-2xl p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Landmark className="w-4 h-4 text-emerald-400" />
                        <h3 className="text-xs font-bold uppercase tracking-wider text-white">
                          Settle Earnings to Sri Lankan Bank
                        </h3>
                      </div>
                      <span className="text-[11px] font-bold text-emerald-400 tabular-nums">
                        Avail: {formatLkr(metrics.availableForBankTransferLkr)}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <input
                        type="number"
                        min={1}
                        step="0.01"
                        value={settlementAmount}
                        onChange={(e) => setSettlementAmount(e.target.value)}
                        placeholder={`LKR (${metrics.availableForBankTransferLkr})`}
                        className="min-h-[40px] bg-[#121216] border border-white/10 rounded-xl px-3 text-xs text-white"
                      />
                      <select
                        value={settlementSource}
                        onChange={(e) =>
                          setSettlementSource(
                            e.target.value as OwnerSettlementRecord['sourceGateway']
                          )
                        }
                        className="min-h-[40px] bg-[#121216] border border-white/10 rounded-xl px-3 text-xs text-white"
                      >
                        <option value="PayHere">PayHere LKR</option>
                        <option value="Stripe">Stripe USD→LKR</option>
                        <option value="PayPal">PayPal USD→LKR</option>
                        <option value="Combined">Combined Pool</option>
                      </select>
                      <input
                        type="text"
                        value={settlementRef}
                        onChange={(e) => setSettlementRef(e.target.value)}
                        placeholder="Bank Ref (Optional)"
                        className="min-h-[40px] bg-[#121216] border border-white/10 rounded-xl px-3 text-xs text-white"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={
                        submittingSettlement ||
                        !bankVault.accountNumber.trim() ||
                        metrics.availableForBankTransferLkr <= 0
                      }
                      className="w-full min-h-[40px] bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-bold rounded-xl cursor-pointer"
                    >
                      {submittingSettlement
                        ? 'Recording Settlement...'
                        : `Transfer to ${bankVault.bankName || 'Sri Lankan Bank'}`}
                    </button>

                    {settlements.length > 0 && (
                      <div className="space-y-1.5 pt-2 border-t border-white/10">
                        {settlements.slice(0, 6).map((stl) => (
                          <div
                            key={stl.id}
                            className="bg-[#121216] border border-white/10 rounded-lg px-3 py-2 flex items-center justify-between gap-2 text-[11px]"
                          >
                            <div className="min-w-0">
                              <p className="font-bold text-white truncate">
                                {formatLkr(stl.amountLkr)} · {stl.bankName} ({stl.accountNumberMasked})
                              </p>
                              <p className="text-[10px] text-[#A1A1AA]">
                                {stl.sourceGateway} · Ref: {stl.bankReference}
                              </p>
                            </div>
                            {stl.status === 'SETTLED_TO_BANK' ? (
                              <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 text-[10px] font-bold shrink-0">
                                SETTLED
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleMarkBankSettled(stl.id)}
                                className="px-2 py-1 rounded-lg bg-amber-500/20 hover:bg-emerald-600 text-amber-300 hover:text-white text-[10px] font-bold shrink-0 cursor-pointer"
                              >
                                Mark Settled
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </form>

                  {/* Quick Commission Fee Editor */}
                  <div className="bg-black border border-white/10 rounded-xl p-3.5 flex items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-bold text-white">Platform Commission Fee (%)</p>
                      <p className="text-[11px] text-[#A1A1AA]">
                        Deducted automatically on virtual gifts and creator payouts
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min={0}
                        max={80}
                        value={config.platformFeePct}
                        onChange={(e) =>
                          setConfig({ ...config, platformFeePct: Number(e.target.value) })
                        }
                        className="w-20 min-h-[36px] bg-[#121216] border border-white/15 rounded-lg px-2.5 text-sm text-white text-center tabular-nums"
                      />
                      <button
                        type="button"
                        disabled={savingConfig}
                        onClick={handleSaveControls}
                        className="px-3 min-h-[36px] bg-[#FE2C55] hover:bg-[#E51937] text-white text-xs font-bold rounded-lg cursor-pointer"
                      >
                        Apply
                      </button>
                    </div>
                  </div>

                  {/* Live Transactions Ledger */}
                  <div className="space-y-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-[#A1A1AA] px-1">
                      Live Transactions ({transactions.length})
                    </h3>
                    {transactions.length === 0 ? (
                      <div className="bg-black border border-white/10 rounded-xl p-6 text-center text-xs text-[#A1A1AA]">
                        No transactions recorded yet. All counters start at LKR 0.00.
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {transactions.slice(0, 25).map((tx) => {
                          const lkrVal =
                            typeof tx.amountLkr === 'number'
                              ? tx.amountLkr
                              : Number(((tx.amountUsd || 0) * config.usdToLkrRate).toFixed(2));
                          const feeLkrVal =
                            typeof tx.platformFeeLkr === 'number'
                              ? tx.platformFeeLkr
                              : Number(((tx.platformFeeUsd || 0) * config.usdToLkrRate).toFixed(2));
                          return (
                            <div
                              key={tx.id}
                              className="bg-black border border-white/10 rounded-xl p-3 flex items-center justify-between gap-3"
                            >
                              <div className="min-w-0">
                                <p className="text-xs font-bold text-white truncate">
                                  {tx.description}
                                </p>
                                <p className="text-[10px] text-[#A1A1AA]">
                                  {tx.type} {tx.gateway ? `· ${tx.gateway}` : ''} ·{' '}
                                  {tx.createdAt?.toDate
                                    ? tx.createdAt.toDate().toLocaleString()
                                    : 'Live'}
                                </p>
                              </div>
                              <div className="text-right shrink-0 tabular-nums">
                                <p className="text-xs font-bold text-emerald-400">
                                  {formatLkr(lkrVal)}
                                </p>
                                {feeLkrVal > 0 && (
                                  <p className="text-[10px] text-[#20D5EC]">
                                    Fee: {formatLkr(feeLkrVal)}
                                  </p>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* TAB 3: PAYOUT APPROVAL QUEUE */}
              {activeTab === 'payouts' && (
                <div className="space-y-2.5">
                  {payouts.length === 0 ? (
                    <div className="bg-black border border-white/10 rounded-xl p-8 text-center text-xs text-[#A1A1AA]">
                      No creator withdrawal requests in Firestore yet.
                    </div>
                  ) : (
                    payouts.map((p) => (
                      <div
                        key={p.id}
                        className="bg-black border border-white/10 rounded-xl p-3.5 space-y-2.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-white">
                              @{p.username} · {p.amountDiamonds} Diamonds (LKR{' '}
                              {p.amountLkr.toLocaleString()} / ${p.amountUsd.toFixed(2)})
                            </p>
                            <p className="text-[11px] text-[#A1A1AA] truncate">
                              {p.method} · {p.destinationLabel} · {p.accountHolderName}
                            </p>
                          </div>
                          <span
                            className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full shrink-0 ${
                              p.status === 'PAID'
                                ? 'bg-emerald-500/20 text-emerald-400'
                                : p.status === 'REJECTED'
                                ? 'bg-rose-500/20 text-rose-400'
                                : 'bg-amber-500/20 text-amber-400'
                            }`}
                          >
                            {p.status}
                          </span>
                        </div>

                        {p.status === 'PENDING' && (
                          <div className="flex gap-2">
                            <button
                              type="button"
                              disabled={processingPayoutId === p.id}
                              onClick={() => handlePayoutDecision(p.id, 'PAID')}
                              className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold rounded-lg cursor-pointer flex items-center gap-1 disabled:opacity-50"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Approve &amp; Mark Paid</span>
                            </button>
                            <button
                              type="button"
                              disabled={processingPayoutId === p.id}
                              onClick={() => handlePayoutDecision(p.id, 'REJECTED')}
                              className="px-3 py-1.5 bg-rose-500/20 hover:bg-rose-500 text-rose-300 hover:text-white text-[11px] font-bold rounded-lg cursor-pointer flex items-center gap-1 disabled:opacity-50"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              <span>Reject</span>
                            </button>
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              )}

              {/* TAB 4: CONTENT & USER MODERATION */}
              {activeTab === 'moderation' && (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-1.5 p-1 bg-black rounded-xl border border-white/10">
                    <button
                      type="button"
                      onClick={() => setModerationSubTab('videos')}
                      className={`py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                        moderationSubTab === 'videos'
                          ? 'bg-[#1C1C21] text-white'
                          : 'text-[#A1A1AA]'
                      }`}
                    >
                      <Video className="w-3.5 h-3.5" />
                      <span>Videos ({videos.length})</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setModerationSubTab('users')}
                      className={`py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                        moderationSubTab === 'users'
                          ? 'bg-[#1C1C21] text-white'
                          : 'text-[#A1A1AA]'
                      }`}
                    >
                      <Users className="w-3.5 h-3.5" />
                      <span>Users ({users.length})</span>
                    </button>
                  </div>

                  {moderationSubTab === 'videos' ? (
                    <div className="space-y-2">
                      {videos.map((v) => (
                        <div
                          key={v.id}
                          className="bg-black border border-white/10 rounded-xl p-3 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <p className="text-xs font-bold text-white truncate">
                                @{v.creatorUsername} · {v.viewsCount} views
                              </p>
                              {v.isFeatured && (
                                <span className="px-1.5 py-0.5 bg-amber-500/20 text-amber-300 text-[9px] font-bold rounded">
                                  FEATURED
                                </span>
                              )}
                              {v.status === 'REMOVED' && (
                                <span className="px-1.5 py-0.5 bg-rose-500/20 text-rose-400 text-[9px] font-bold rounded">
                                  BANNED
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-[#A1A1AA] truncate">
                              {v.caption || v.soundTitle}
                            </p>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                adminUpdateVideoModeration(v.id, { isFeatured: !v.isFeatured })
                              }
                              title="Feature Video"
                              className={`p-2 rounded-lg text-xs cursor-pointer ${
                                v.isFeatured
                                  ? 'bg-amber-500 text-black'
                                  : 'bg-white/10 text-[#A1A1AA] hover:text-white'
                              }`}
                            >
                              <Sparkles className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                adminUpdateVideoModeration(v.id, {
                                  status: v.status === 'ACTIVE' ? 'REMOVED' : 'ACTIVE',
                                })
                              }
                              title={v.status === 'ACTIVE' ? 'Ban Video' : 'Restore Video'}
                              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer ${
                                v.status === 'ACTIVE'
                                  ? 'bg-amber-500/20 text-amber-300 hover:bg-amber-500 hover:text-black'
                                  : 'bg-emerald-500/20 text-emerald-400'
                              }`}
                            >
                              {v.status === 'ACTIVE' ? 'Ban' : 'Restore'}
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                await deleteVideoPost(v.id);
                                onNotify('Video permanently deleted.');
                              }}
                              title="Delete Forever"
                              className="p-2 rounded-lg bg-rose-500/20 text-rose-400 hover:bg-rose-500 hover:text-white cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {users.map((u) => (
                        <div
                          key={u.uid}
                          className="bg-black border border-white/10 rounded-xl p-3 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <p className="text-xs font-bold text-white truncate">
                                @{u.username}
                              </p>
                              <span className="px-1.5 py-0.5 rounded bg-white/10 text-[9px] font-bold uppercase text-[#20D5EC]">
                                {u.role || 'user'}
                              </span>
                              {u.isSuspended && (
                                <span className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-400 text-[9px] font-bold">
                                  SUSPENDED
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-[#A1A1AA] truncate">
                              <Coins className="w-3 h-3 inline mr-1 text-amber-400" />
                              {u.coinsBalance ?? 0} Coins · {u.diamondsBalance ?? 0} Diamonds ·{' '}
                              {u.followersCount} followers
                            </p>
                          </div>

                          {u.role !== 'owner' && (
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => adminSetUserVerified(u.uid, !u.isVerified)}
                                title="Toggle Verified Badge"
                                className={`p-2 rounded-lg cursor-pointer ${
                                  u.isVerified
                                    ? 'bg-[#20D5EC] text-black'
                                    : 'bg-white/10 text-[#A1A1AA] hover:text-white'
                                }`}
                              >
                                <BadgeCheck className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => adminSetUserSuspended(u.uid, !u.isSuspended)}
                                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer flex items-center gap-1 ${
                                  u.isSuspended
                                    ? 'bg-emerald-500/20 text-emerald-400'
                                    : 'bg-rose-500/20 text-rose-400 hover:bg-rose-500 hover:text-white'
                                }`}
                              >
                                <Ban className="w-3 h-3" />
                                <span>{u.isSuspended ? 'Unsuspend' : 'Suspend'}</span>
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* TAB 5: APP CONTROLS */}
              {activeTab === 'controls' && (
                <form onSubmit={handleSaveControls} className="space-y-3.5">
                  <div className="bg-black border border-white/10 rounded-xl p-3.5 flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <Power className="w-4 h-4 text-[#FE2C55]" />
                      <div>
                        <p className="text-xs font-bold text-white">App Maintenance Mode</p>
                        <p className="text-[11px] text-[#A1A1AA]">
                          Shows maintenance screen to regular users while keeping Owner Vault open
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setConfig({ ...config, maintenanceMode: !config.maintenanceMode })
                      }
                      className={`w-11 h-6 rounded-full p-0.5 transition-colors cursor-pointer shrink-0 ${
                        config.maintenanceMode ? 'bg-[#FE2C55]' : 'bg-white/20'
                      }`}
                    >
                      <span
                        className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                          config.maintenanceMode ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>

                  <div className="bg-black border border-white/10 rounded-xl p-3.5 flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <AlertTriangle className="w-4 h-4 text-[#20D5EC]" />
                      <div>
                        <p className="text-xs font-bold text-white">Global Platform Ads</p>
                        <p className="text-[11px] text-[#A1A1AA]">
                          Master switch for feed monetization &amp; sponsored cards
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setConfig({ ...config, adsGlobalEnabled: !config.adsGlobalEnabled })
                      }
                      className={`w-11 h-6 rounded-full p-0.5 transition-colors cursor-pointer shrink-0 ${
                        config.adsGlobalEnabled ? 'bg-[#20D5EC]' : 'bg-white/20'
                      }`}
                    >
                      <span
                        className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                          config.adsGlobalEnabled ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-[11px] text-[#A1A1AA]">Min Followers to Earn</label>
                      <input
                        type="number"
                        min={0}
                        value={config.minFollowersToEarn}
                        onChange={(e) =>
                          setConfig({ ...config, minFollowersToEarn: Number(e.target.value) })
                        }
                        className="w-full min-h-[40px] bg-black border border-white/10 rounded-xl px-3 text-sm text-white"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] text-[#A1A1AA]">Min Views to Earn</label>
                      <input
                        type="number"
                        min={0}
                        value={config.minViewsToEarn}
                        onChange={(e) =>
                          setConfig({ ...config, minViewsToEarn: Number(e.target.value) })
                        }
                        className="w-full min-h-[40px] bg-black border border-white/10 rounded-xl px-3 text-sm text-white"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] text-[#A1A1AA]">Min Withdraw Diamonds</label>
                      <input
                        type="number"
                        min={10}
                        value={config.minWithdrawDiamonds}
                        onChange={(e) =>
                          setConfig({ ...config, minWithdrawDiamonds: Number(e.target.value) })
                        }
                        className="w-full min-h-[40px] bg-black border border-white/10 rounded-xl px-3 text-sm text-white"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] text-[#A1A1AA]">Platform Fee %</label>
                      <input
                        type="number"
                        min={0}
                        max={80}
                        value={config.platformFeePct}
                        onChange={(e) =>
                          setConfig({ ...config, platformFeePct: Number(e.target.value) })
                        }
                        className="w-full min-h-[40px] bg-black border border-white/10 rounded-xl px-3 text-sm text-white"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] text-[#A1A1AA]">Rewards USD / 1K Views</label>
                      <input
                        type="number"
                        step="0.01"
                        value={config.creatorRewardsUsdPer1kViews}
                        onChange={(e) =>
                          setConfig({
                            ...config,
                            creatorRewardsUsdPer1kViews: Number(e.target.value),
                          })
                        }
                        className="w-full min-h-[40px] bg-black border border-white/10 rounded-xl px-3 text-sm text-white"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] text-[#A1A1AA]">USD to LKR Rate</label>
                      <input
                        type="number"
                        step="1"
                        value={config.usdToLkrRate}
                        onChange={(e) =>
                          setConfig({ ...config, usdToLkrRate: Number(e.target.value) })
                        }
                        className="w-full min-h-[40px] bg-black border border-white/10 rounded-xl px-3 text-sm text-white"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={savingConfig}
                    className="w-full min-h-[44px] bg-[#FE2C55] hover:bg-[#E51937] text-white text-xs font-bold rounded-xl cursor-pointer"
                  >
                    {savingConfig ? 'Saving to Firestore...' : 'Save Live App Controls'}
                  </button>
                </form>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
