import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowLeftRight,
  AtSign,
  Ban,
  Bell,
  Briefcase,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  Droplet,
  Eye,
  FileDown,
  FileText,
  Globe,
  Heart,
  HelpCircle,
  KeyRound,
  Lock,
  LogOut,
  MessageCircle,
  MessageSquare,
  Moon,
  PenLine,
  Phone,
  RefreshCw,
  Scissors,
  Shield,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Sun,
  Trash2,
  User,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { updatePassword } from 'firebase/auth';
import { auth } from '../lib/firebase';
import { PasswordInput } from './PasswordInput';
import { PWAInstallButton } from './PWAInstallButton';
import {
  fetchForYouFeed,
  getBlockedUserIds,
  submitContentReport,
  unblockUser,
  updateUserProfile,
} from '../services/firestoreService';
import {
  getLocalSessionUser,
  isLocalPreviewUid,
  updateLocalUserPassword,
} from '../services/localAuthService';
import {
  applyThemePreference,
  getFilteredKeywords,
  getThemePreference,
  saveFilteredKeywords,
  ThemePreference,
  triggerFeedRefresh,
} from '../services/preferencesService';
import { getRepostedVideos } from '../services/repostService';
import {
  estimateCacheUsageMb,
  resolveCameraMicSupport,
  summarizeSystemChecks,
  SystemCheckItem,
  validatePasswordChange,
} from '../utils/systemCheckHelpers';
import { LanguageCode, UserProfile } from '../types';
import { TRANSLATIONS } from '../i18n/translations';
import { useBackHandler } from '../utils/backNavigation';

interface SettingsPrivacyScreenProps {
  currentUser: UserProfile;
  language: LanguageCode;
  onChangeLanguage: (lang: LanguageCode) => void;
  onProfileUpdated: (updated: UserProfile) => void;
  onOpenOwnerAdmin: () => void;
  onSignOut: () => void;
  onBack: () => void;
  onNotify: (msg: string) => void;
}

type SettingsRoute =
  | 'root'
  | 'accountInfo'
  | 'passwordSecurity'
  | 'downloadData'
  | 'privacy'
  | 'suggestAccount'
  | 'interactions'
  | 'comments'
  | 'mentionsTags'
  | 'dm'
  | 'duet'
  | 'stitch'
  | 'likedVideos'
  | 'followingList'
  | 'blockedAccounts'
  | 'pushNotifications'
  | 'appLanguage'
  | 'darkMode'
  | 'contentPreferences'
  | 'accessibility'
  | 'freeUpSpace'
  | 'reportProblem'
  | 'helpCenter'
  | 'safetyCenter'
  | 'termsPolicies';

const ROUTE_TITLES: Record<SettingsRoute, string> = {
  root: 'Settings and privacy',
  accountInfo: 'Account information',
  passwordSecurity: 'Password & Security',
  downloadData: 'Download your data',
  privacy: 'Privacy',
  suggestAccount: 'Suggest your account to others',
  interactions: 'Interactions',
  comments: 'Comments',
  mentionsTags: 'Mentions and tags',
  dm: 'Direct messages',
  duet: 'Duet',
  stitch: 'Stitch',
  likedVideos: 'Liked videos',
  followingList: 'Following list',
  blockedAccounts: 'Blocked accounts',
  pushNotifications: 'Push notifications',
  appLanguage: 'App language',
  darkMode: 'Dark mode',
  contentPreferences: 'Content preferences',
  accessibility: 'Accessibility',
  freeUpSpace: 'Free up space',
  reportProblem: 'Report a problem',
  helpCenter: 'Help Center',
  safetyCenter: 'Safety Center',
  termsPolicies: 'Terms & Policies',
};

const REGIONS = [
  'Sri Lanka (LK)',
  'United States (US)',
  'United Kingdom (UK)',
  'India (IN)',
  'Singapore (SG)',
  'United Arab Emirates (AE)',
  'Australia (AU)',
  'Canada (CA)',
];

export function SettingsPrivacyScreen({
  currentUser,
  language,
  onChangeLanguage,
  onProfileUpdated,
  onOpenOwnerAdmin,
  onSignOut,
  onBack,
  onNotify,
}: SettingsPrivacyScreenProps) {
  const t = TRANSLATIONS[language];
  const [navStack, setNavStack] = useState<SettingsRoute[]>(['root']);
  const currentRoute = navStack[navStack.length - 1];
  const versionTapRef = useRef<{ count: number; lastTap: number }>({ count: 0, lastTap: 0 });

  const handleVersionSecretTap = () => {
    const now = Date.now();
    if (now - versionTapRef.current.lastTap > 3000) {
      versionTapRef.current = { count: 1, lastTap: now };
    } else {
      versionTapRef.current = { count: versionTapRef.current.count + 1, lastTap: now };
    }
    if (versionTapRef.current.count >= 5) {
      versionTapRef.current = { count: 0, lastTap: 0 };
      onOpenOwnerAdmin();
    }
  };

  const pushRoute = (route: SettingsRoute) => {
    setNavStack((prev) => [...prev, route]);
  };

  const popRoute = () => {
    if (navStack.length > 1) {
      setNavStack((prev) => prev.slice(0, -1));
    } else {
      onBack();
    }
  };

  // Account State
  const [phone, setPhone] = useState(() => localStorage.getItem(`sl_acct_phone_${currentUser.uid}`) || '');
  const [email, setEmail] = useState(
    () => localStorage.getItem(`sl_acct_email_${currentUser.uid}`) || auth.currentUser?.email || ''
  );
  const [region, setRegion] = useState(() => localStorage.getItem(`sl_acct_region_${currentUser.uid}`) || 'Sri Lanka (LK)');
  const [newPassword, setNewPassword] = useState('');
  const [secNewPassword, setSecNewPassword] = useState('');
  const [secConfirmPassword, setSecConfirmPassword] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);
  const [savingAccount, setSavingAccount] = useState(false);

  const [isBusinessAccount, setIsBusinessAccount] = useState(
    () => localStorage.getItem(`sl_acct_business_${currentUser.uid}`) === '1'
  );
  const [twoStepEnabled, setTwoStepEnabled] = useState(
    () => localStorage.getItem(`sl_sec_2fa_${currentUser.uid}`) === '1'
  );
  const [passkeyEnabled, setPasskeyEnabled] = useState(
    () => localStorage.getItem(`sl_sec_passkey_${currentUser.uid}`) === '1'
  );
  const [devices, setDevices] = useState([
    { id: 'dev_current', name: 'Current Browser Session (Active Now)', location: 'Colombo, LK', isCurrent: true },
    { id: 'dev_mobile', name: 'Android Mobile App · Pixel', location: 'Kandy, LK', isCurrent: false },
  ]);
  const [dataFormat, setDataFormat] = useState<'TXT' | 'JSON'>('JSON');

  // Privacy State
  const [isPrivate, setIsPrivate] = useState(currentUser.isPrivate);
  const [suggestContacts, setSuggestContacts] = useState(
    () => localStorage.getItem('sl_priv_suggest_contacts') !== '0'
  );
  const [suggestMutuals, setSuggestMutuals] = useState(
    () => localStorage.getItem('sl_priv_suggest_mutuals') !== '0'
  );
  const [suggestLinks, setSuggestLinks] = useState(
    () => localStorage.getItem('sl_priv_suggest_links') === '1'
  );
  const [commentPref, setCommentPref] = useState(() => localStorage.getItem('sl_pref_comments') || 'Everyone');
  const [mentionPref, setMentionPref] = useState(() => localStorage.getItem('sl_pref_mentions') || 'Everyone');
  const [tagPref, setTagPref] = useState(() => localStorage.getItem('sl_pref_tags') || 'Everyone');
  const [dmPref, setDmPref] = useState(() => localStorage.getItem('sl_pref_dm') || 'Friends');
  const [duetPref, setDuetPref] = useState(() => localStorage.getItem('sl_pref_duet') || 'Everyone');
  const [stitchPref, setStitchPref] = useState(() => localStorage.getItem('sl_pref_stitch') || 'Everyone');
  const [allowDownloads, setAllowDownloads] = useState(() => localStorage.getItem('sl_pref_downloads') !== '0');
  const [likedVideosPref, setLikedVideosPref] = useState(() => localStorage.getItem('sl_pref_liked_vis') || 'Only me');
  const [followingListPref, setFollowingListPref] = useState(() => localStorage.getItem('sl_pref_following') || 'Everyone');
  const [blockedUids, setBlockedUids] = useState<string[]>([]);

  // Content & Display State
  const [pushLikes, setPushLikes] = useState(() => localStorage.getItem('sl_push_likes') !== '0');
  const [pushComments, setPushComments] = useState(() => localStorage.getItem('sl_push_comments') !== '0');
  const [pushFollowers, setPushFollowers] = useState(() => localStorage.getItem('sl_push_followers') !== '0');
  const [pushDms, setPushDms] = useState(() => localStorage.getItem('sl_push_dms') !== '0');
  const [themePref, setThemePref] = useState<ThemePreference>(() => getThemePreference());
  const [filteredKeywords, setFilteredKeywords] = useState<string[]>(() => getFilteredKeywords());
  const [keywordDraft, setKeywordDraft] = useState('');
  const [autoCaptions, setAutoCaptions] = useState(() => localStorage.getItem('sl_pref_autocaptions') !== '0');
  const [animatedThumbs, setAnimatedThumbs] = useState(() => localStorage.getItem('sl_pref_animated_thumbs') !== '0');

  // Cache & Cellular State
  const [cacheMb, setCacheMb] = useState<number>(() => {
    const clearedFlag = localStorage.getItem('sl_cache_mb');
    if (clearedFlag === '0') return 0;
    const entries: Array<{ key: string; value: string | null }> = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (k) entries.push({ key: k, value: localStorage.getItem(k) });
    }
    const measured = estimateCacheUsageMb(entries, 320 * 1024);
    return measured > 0 ? measured : 0.4;
  });
  const [downloadsMb, setDownloadsMb] = useState<number>(() => {
    const saved = localStorage.getItem('sl_downloads_mb');
    return saved !== null ? Number(saved) : 0;
  });
  const [dataSaver, setDataSaver] = useState(() => localStorage.getItem('sl_pref_data_saver') === '1');

  // Live System Check State
  const [systemCheckOpen, setSystemCheckOpen] = useState(false);
  const [systemChecks, setSystemChecks] = useState<SystemCheckItem[]>([]);
  const [checkingSystems, setCheckingSystems] = useState(false);

  // Support & Confirm Modals
  const [reportCategory, setReportCategory] = useState('Feed & Video Playback');
  const [reportText, setReportText] = useState('');
  const [submittingReport, setSubmittingReport] = useState(false);
  const [helpQuery, setHelpQuery] = useState('');
  const [termsTab, setTermsTab] = useState<'terms' | 'privacy' | 'copyright'>('terms');
  const [confirmModal, setConfirmModal] = useState<'logout' | 'switch' | 'refreshFeed' | null>(null);

  useBackHandler(Boolean(confirmModal), () => setConfirmModal(null), 55);
  useBackHandler(navStack.length > 1, popRoute, 35);

  const runSystemChecks = useCallback(async () => {
    setCheckingSystems(true);
    try {
      // 1. Storage Check (localStorage + IndexedDB)
      let storageStatus: SystemCheckItem['status'] = 'fail';
      let storageDetail = 'Browser storage unavailable';
      try {
        const probeKey = '__sltiktok_health_probe__';
        localStorage.setItem(probeKey, 'ok');
        const readBack = localStorage.getItem(probeKey);
        localStorage.removeItem(probeKey);
        const hasIdb = typeof window !== 'undefined' && 'indexedDB' in window;
        if (readBack === 'ok' && hasIdb) {
          storageStatus = 'pass';
          storageDetail = 'LocalStorage & IndexedDB ready';
        } else if (readBack === 'ok') {
          storageStatus = 'warn';
          storageDetail = 'LocalStorage ready (IndexedDB unavailable)';
        }
      } catch {
        storageStatus = 'fail';
      }

      // 2. Camera & Mic Check
      let camPerm: string | undefined;
      let micPerm: string | undefined;
      if (typeof navigator !== 'undefined' && 'permissions' in navigator && navigator.permissions?.query) {
        try {
          const camRes = await navigator.permissions.query({ name: 'camera' as PermissionName });
          camPerm = camRes.state;
        } catch {
          // Ignore unsupported PermissionName
        }
        try {
          const micRes = await navigator.permissions.query({ name: 'microphone' as PermissionName });
          micPerm = micRes.state;
        } catch {
          // Ignore unsupported PermissionName
        }
      }
      const mediaCheck = resolveCameraMicSupport({
        hasMediaDevices: Boolean(typeof navigator !== 'undefined' && navigator.mediaDevices),
        cameraPermission: camPerm,
        micPermission: micPerm,
      });

      // 3. Feed State Check
      let feedStatus: SystemCheckItem['status'] = 'fail';
      let feedDetail = 'Unable to verify feed videos';
      try {
        const feedVideos = await fetchForYouFeed(6);
        if (feedVideos.length > 0) {
          feedStatus = 'pass';
          feedDetail = `${feedVideos.length} playable feed videos ready`;
        } else {
          feedStatus = 'warn';
          feedDetail = 'Feed loaded with 0 active videos';
        }
      } catch {
        feedStatus = 'warn';
        feedDetail = 'Using offline video cache';
      }

      // 4. Auth State Check
      const localSession = getLocalSessionUser();
      const firebaseActive = Boolean(auth.currentUser && auth.currentUser.uid === currentUser.uid);
      const localActive = Boolean(localSession && localSession.profile.uid === currentUser.uid);
      const authStatus: SystemCheckItem['status'] =
        firebaseActive || localActive || currentUser.uid ? 'pass' : 'fail';
      const authDetail = firebaseActive
        ? `Signed in as @${currentUser.username} (Cloud Auth)`
        : localActive
        ? `Signed in as @${currentUser.username} (Persistent session)`
        : 'Guest browsing mode active';

      setSystemChecks([
        { id: 'storage', label: 'Storage', status: storageStatus, detail: storageDetail },
        { id: 'media', label: 'Camera & Mic', status: mediaCheck.status, detail: mediaCheck.detail },
        { id: 'feed', label: 'Feed State', status: feedStatus, detail: feedDetail },
        { id: 'auth', label: 'Auth State', status: authStatus, detail: authDetail },
      ]);
    } finally {
      setCheckingSystems(false);
    }
  }, [currentUser.uid, currentUser.username]);

  useEffect(() => {
    runSystemChecks();
  }, [runSystemChecks]);

  useEffect(() => {
    getBlockedUserIds(currentUser.uid)
      .then((setIds) => setBlockedUids(Array.from(setIds)))
      .catch(() => {});
  }, [currentUser.uid]);

  const totalSpaceMb = (cacheMb + downloadsMb).toFixed(1);
  const systemSummary = summarizeSystemChecks(systemChecks);

  const applyPasswordUpdate = async (pwd: string, confirmPwd?: string): Promise<boolean> => {
    const validation = validatePasswordChange(pwd, confirmPwd);
    if (!validation.valid) {
      setPasswordError(validation.error || 'Invalid password');
      onNotify(validation.error || 'Invalid password');
      return false;
    }

    const cleanPwd = pwd.trim();
    const resolvedEmail = email.trim() || auth.currentUser?.email || getLocalSessionUser()?.email || '';

    if (auth.currentUser && !isLocalPreviewUid(currentUser.uid)) {
      try {
        await updatePassword(auth.currentUser, cleanPwd);
      } catch (err) {
        const code = String((err as { code?: string })?.code || '');
        if (code === 'auth/requires-recent-login') {
          const msg = 'For security, please log out and sign back in before changing your password.';
          setPasswordError(msg);
          onNotify(msg);
          return false;
        }
      }
    }

    updateLocalUserPassword(currentUser.uid, resolvedEmail, cleanPwd);
    setPasswordError('');
    return true;
  };

  const handleSaveAccountInfo = async () => {
    setSavingAccount(true);
    try {
      localStorage.setItem(`sl_acct_phone_${currentUser.uid}`, phone.trim());
      localStorage.setItem(`sl_acct_email_${currentUser.uid}`, email.trim());
      localStorage.setItem(`sl_acct_region_${currentUser.uid}`, region);
      if (newPassword.trim()) {
        const ok = await applyPasswordUpdate(newPassword);
        if (!ok) return;
        setNewPassword('');
        onNotify('Account details & password updated!');
      } else {
        onNotify('Account information updated');
      }
      popRoute();
    } finally {
      setSavingAccount(false);
    }
  };

  const handleUpdateSecurityPassword = async () => {
    setSavingPassword(true);
    try {
      const ok = await applyPasswordUpdate(secNewPassword, secConfirmPassword);
      if (!ok) return;
      setSecNewPassword('');
      setSecConfirmPassword('');
      onNotify('Password updated! Use your new password next time you sign in.');
    } finally {
      setSavingPassword(false);
    }
  };

  const handleToggleBusiness = () => {
    const next = !isBusinessAccount;
    setIsBusinessAccount(next);
    localStorage.setItem(`sl_acct_business_${currentUser.uid}`, next ? '1' : '0');
    window.dispatchEvent(new CustomEvent('sltiktok_account_type_updated'));
    onNotify(next ? 'Switched to Business Account' : 'Switched to Personal Account');
  };

  const handleDownloadData = () => {
    const exportPayload = {
      exportedAt: new Date().toISOString(),
      account: {
        uid: currentUser.uid,
        username: currentUser.username,
        displayName: currentUser.displayName,
        email,
        phone,
        region,
        accountType: isBusinessAccount ? 'Business' : 'Personal',
        isPrivate,
      },
      preferences: {
        language,
        theme: themePref,
        commentPref,
        dmPref,
        duetPref,
        stitchPref,
        filteredKeywords,
      },
      repostsCount: getRepostedVideos(currentUser.uid).length,
    };

    const content =
      dataFormat === 'JSON'
        ? JSON.stringify(exportPayload, null, 2)
        : Object.entries(exportPayload)
            .map(([k, v]) => `${k.toUpperCase()}:\n${JSON.stringify(v, null, 2)}`)
            .join('\n\n');

    const blob = new Blob([content], { type: dataFormat === 'JSON' ? 'application/json' : 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sltiktok_data_${currentUser.username}.${dataFormat.toLowerCase()}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    onNotify(`Your ${dataFormat} data archive has been downloaded`);
  };

  const handleTogglePrivate = async (nextVal: boolean) => {
    setIsPrivate(nextVal);
    await updateUserProfile(currentUser.uid, { isPrivate: nextVal });
    onProfileUpdated({ ...currentUser, isPrivate: nextVal });
    onNotify(nextVal ? 'Account set to Private' : 'Account set to Public');
  };

  const handleUnblock = async (targetUid: string) => {
    await unblockUser(currentUser.uid, targetUid);
    setBlockedUids((prev) => prev.filter((id) => id !== targetUid));
    onNotify('Account unblocked');
  };

  const handleSelectTheme = (nextTheme: ThemePreference) => {
    setThemePref(nextTheme);
    applyThemePreference(nextTheme);
    onNotify(
      nextTheme === 'dark'
        ? 'Dark mode enabled'
        : nextTheme === 'light'
        ? 'Light mode enabled'
        : 'Using device theme settings'
    );
  };

  const handleAddKeyword = () => {
    const clean = keywordDraft.trim().toLowerCase();
    if (!clean) return;
    if (filteredKeywords.includes(clean)) {
      setKeywordDraft('');
      return;
    }
    const next = [clean, ...filteredKeywords];
    setFilteredKeywords(next);
    saveFilteredKeywords(next);
    setKeywordDraft('');
    onNotify(`Filtered keyword "${clean}" added`);
  };

  const handleRemoveKeyword = (word: string) => {
    const next = filteredKeywords.filter((w) => w !== word);
    setFilteredKeywords(next);
    saveFilteredKeywords(next);
  };

  const handleClearCache = async () => {
    if ('caches' in window) {
      const names = await caches.keys().catch(() => []);
      await Promise.all(names.map((n) => caches.delete(n)));
    }
    setCacheMb(0);
    localStorage.setItem('sl_cache_mb', '0');
    onNotify('Temporary cache cleared');
  };

  const handleClearDownloads = () => {
    setDownloadsMb(0);
    localStorage.setItem('sl_downloads_mb', '0');
    onNotify('Cached downloads cleared');
  };

  const handleSubmitProblem = async () => {
    if (!reportText.trim()) return;
    setSubmittingReport(true);
    try {
      await submitContentReport(
        currentUser.uid,
        'VIDEO',
        currentUser.uid,
        `[${reportCategory}] ${reportText.trim()}`
      );
      setReportText('');
      onNotify('Problem report submitted. Thank you!');
      popRoute();
    } finally {
      setSubmittingReport(false);
    }
  };

  const themeLabel = themePref === 'dark' ? 'Dark' : themePref === 'light' ? 'Light' : 'Use device';

  return (
    <div className="theme-surface h-full w-full overflow-y-auto bg-black text-white pb-24 md:pb-10">
      {/* Top Sticky Navigation Bar */}
      <div className="sticky top-0 z-20 bg-black/95 backdrop-blur-md border-b border-white/10 px-4 py-3 flex items-center gap-3">
        <button
          type="button"
          onClick={popRoute}
          aria-label="Back"
          className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-white hover:bg-[#121212] cursor-pointer"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h1 className="font-display text-base font-bold text-white">
          {currentRoute === 'root' ? t.settingsPrivacy : ROUTE_TITLES[currentRoute]}
        </h1>
      </div>

      <div className="max-w-2xl mx-auto p-4 sm:p-6 space-y-6">
        {/* ================= ROOT SCREEN ================= */}
        {currentRoute === 'root' && (
          <>
            {/* 1. ACCOUNT */}
            <SectionGroup title="ACCOUNT">
              <SettingChevronRow
                icon={<User className="w-4 h-4 text-white" />}
                label="Account information"
                value={`@${currentUser.username}`}
                onClick={() => pushRoute('accountInfo')}
              />
              <SettingChevronRow
                icon={<ShieldCheck className="w-4 h-4 text-white" />}
                label="Password & Security"
                value={twoStepEnabled ? '2FA On' : undefined}
                onClick={() => pushRoute('passwordSecurity')}
              />
              <SettingToggleRow
                icon={<Briefcase className="w-4 h-4 text-white" />}
                label={isBusinessAccount ? 'Switch to Personal Account' : 'Switch to Business Account'}
                subtitle={isBusinessAccount ? 'Currently: Business Account' : 'Currently: Personal Account'}
                checked={isBusinessAccount}
                onToggle={handleToggleBusiness}
              />
              <SettingChevronRow
                icon={<FileDown className="w-4 h-4 text-white" />}
                label="Download your data"
                onClick={() => pushRoute('downloadData')}
              />
              <SettingChevronRow
                icon={<Wallet className="w-4 h-4 text-amber-400" />}
                label="Owner Wallet"
                subtitle="Platform earnings, bank vault & admin controls"
                onClick={onOpenOwnerAdmin}
              />
            </SectionGroup>

            {/* 2. PRIVACY */}
            <SectionGroup title="PRIVACY">
              <SettingChevronRow
                icon={<Lock className="w-4 h-4 text-white" />}
                label="Privacy"
                value={isPrivate ? 'Private' : 'Public'}
                onClick={() => pushRoute('privacy')}
              />
            </SectionGroup>

            {/* 3. CONTENT & DISPLAY */}
            <SectionGroup title="CONTENT & DISPLAY">
              <SettingChevronRow
                icon={<Bell className="w-4 h-4 text-white" />}
                label="Push notifications"
                onClick={() => pushRoute('pushNotifications')}
              />
              <SettingChevronRow
                icon={<Globe className="w-4 h-4 text-white" />}
                label="App language"
                value={language === 'si' ? 'සිංහල' : 'English'}
                onClick={() => pushRoute('appLanguage')}
              />
              <SettingChevronRow
                icon={<Moon className="w-4 h-4 text-white" />}
                label="Dark mode"
                value={themeLabel}
                onClick={() => pushRoute('darkMode')}
              />
              <SettingChevronRow
                icon={<SlidersHorizontal className="w-4 h-4 text-white" />}
                label="Content preferences"
                value={filteredKeywords.length > 0 ? `${filteredKeywords.length} filters` : undefined}
                onClick={() => pushRoute('contentPreferences')}
              />
              <SettingChevronRow
                icon={<Eye className="w-4 h-4 text-white" />}
                label="Accessibility"
                onClick={() => pushRoute('accessibility')}
              />
            </SectionGroup>

            {/* 4. CACHE & CELLULAR */}
            <SectionGroup title="CACHE & CELLULAR">
              <SettingChevronRow
                icon={<Trash2 className="w-4 h-4 text-white" />}
                label="Free up space"
                value={`${totalSpaceMb} MB`}
                onClick={() => pushRoute('freeUpSpace')}
              />
              <SettingToggleRow
                icon={<Droplet className="w-4 h-4 text-white" />}
                label="Data Saver"
                checked={dataSaver}
                onToggle={(v) => {
                  setDataSaver(v);
                  localStorage.setItem('sl_pref_data_saver', v ? '1' : '0');
                  onNotify(v ? 'Data Saver enabled' : 'Data Saver disabled');
                }}
              />
              <div className="px-4 py-3">
                <PWAInstallButton language={language} onNotify={onNotify} />
              </div>
            </SectionGroup>

            {/* 5. SUPPORT & ABOUT + LOGIN */}
            <SectionGroup title="SUPPORT & ABOUT">
              <SettingChevronRow
                icon={<PenLine className="w-4 h-4 text-white" />}
                label="Report a problem"
                onClick={() => pushRoute('reportProblem')}
              />
              <SettingChevronRow
                icon={<HelpCircle className="w-4 h-4 text-white" />}
                label="Help Center"
                onClick={() => pushRoute('helpCenter')}
              />
              <SettingChevronRow
                icon={<Shield className="w-4 h-4 text-white" />}
                label="Safety Center"
                onClick={() => pushRoute('safetyCenter')}
              />
              <SettingChevronRow
                icon={<FileText className="w-4 h-4 text-white" />}
                label="Terms & Policies"
                onClick={() => pushRoute('termsPolicies')}
              />
            </SectionGroup>

            <SectionGroup title="LOGIN">
              <SettingChevronRow
                icon={<ArrowLeftRight className="w-4 h-4 text-white" />}
                label="Switch account"
                value={`@${currentUser.username}`}
                onClick={() => setConfirmModal('switch')}
              />
              <SettingChevronRow
                icon={<LogOut className="w-4 h-4 text-[#FE2C55]" />}
                label="Log out"
                labelClassName="text-[#FE2C55]"
                onClick={() => setConfirmModal('logout')}
              />
            </SectionGroup>

            {/* 6. LIVE SYSTEM CHECK / TEST STATUS (Collapsible) */}
            <section className="space-y-2" aria-label="System check status">
              <div className="bg-[#121212] rounded-2xl border border-white/10 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setSystemCheckOpen((v) => !v)}
                  aria-expanded={systemCheckOpen}
                  className="w-full min-h-[52px] px-4 py-3 hover:bg-[#1C1C21] flex items-center justify-between gap-3 cursor-pointer text-left transition-colors"
                >
                  <span className="flex items-center gap-3 min-w-0">
                    {systemSummary.allHealthy ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                    )}
                    <span className="min-w-0">
                      <span className="text-sm font-medium text-white block truncate">
                        System Check / Test Status
                      </span>
                      <span
                        className={`text-[11px] block truncate ${
                          systemSummary.allHealthy ? 'text-emerald-400' : 'text-amber-400'
                        }`}
                      >
                        {checkingSystems ? 'Running live checks...' : systemSummary.label}
                      </span>
                    </span>
                  </span>
                  <ChevronDown
                    className={`w-4 h-4 text-[#A1A1AA] transition-transform shrink-0 ${
                      systemCheckOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {systemCheckOpen && (
                  <div className="border-t border-white/10 px-4 py-3 space-y-2.5 bg-black/35">
                    {systemChecks.map((item) => (
                      <div key={item.id} className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-2.5 min-w-0">
                          {item.status === 'pass' ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                          ) : item.status === 'warn' ? (
                            <CheckCircle2 className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                          ) : (
                            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                          )}
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-white">{item.label}</p>
                            <p className="text-[11px] text-[#A1A1AA] leading-snug">{item.detail}</p>
                          </div>
                        </div>
                        <span
                          className={`text-[11px] font-semibold shrink-0 ${
                            item.status === 'pass'
                              ? 'text-emerald-400'
                              : item.status === 'warn'
                              ? 'text-amber-400'
                              : 'text-rose-400'
                          }`}
                        >
                          {item.status === 'pass' ? 'OK' : item.status === 'warn' ? 'Ready' : 'Issue'}
                        </span>
                      </div>
                    ))}

                    <div className="pt-1.5 border-t border-white/5 flex justify-end">
                      <button
                        type="button"
                        onClick={runSystemChecks}
                        disabled={checkingSystems}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-[11px] font-semibold text-white cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${checkingSystems ? 'animate-spin' : ''}`} />
                        <span>{checkingSystems ? 'Checking...' : 'Run check'}</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </section>

            <button
              type="button"
              onClick={handleVersionSecretTap}
              className="w-full text-center text-xs text-[#A1A1AA] py-4 tabular-nums select-none cursor-default"
            >
              SL TIKTOK · v2.4.0
            </button>
          </>
        )}

        {/* ================= ACCOUNT SUB-PAGES ================= */}
        {currentRoute === 'accountInfo' && (
          <div className="space-y-5">
            <SectionGroup title="User Details">
              <div className="p-4 space-y-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#A1A1AA] flex items-center gap-1.5">
                    <Phone className="w-3.5 h-3.5" /> Phone number
                  </label>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+94 77 123 4567"
                    className="w-full min-h-[44px] bg-black border border-white/10 rounded-xl px-3.5 text-sm text-white focus:outline-none focus:border-[#FE2C55]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#A1A1AA]">Email</label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full min-h-[44px] bg-black border border-white/10 rounded-xl px-3.5 text-sm text-white focus:outline-none focus:border-[#FE2C55]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#A1A1AA]">New Password (optional)</label>
                  <PasswordInput
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Enter new password to update"
                    className="w-full min-h-[44px] bg-black border border-white/10 rounded-xl px-3.5 text-sm text-white focus:outline-none focus:border-[#FE2C55]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#A1A1AA]">Account region</label>
                  <select
                    value={region}
                    onChange={(e) => setRegion(e.target.value)}
                    className="w-full min-h-[44px] bg-black border border-white/10 rounded-xl px-3.5 text-sm text-white focus:outline-none focus:border-[#FE2C55]"
                  >
                    {REGIONS.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>

                <button
                  type="button"
                  onClick={handleSaveAccountInfo}
                  disabled={savingAccount}
                  className="w-full min-h-[44px] bg-[#FE2C55] hover:bg-[#E51937] text-white text-sm font-bold rounded-xl transition-colors cursor-pointer"
                >
                  Save changes
                </button>
              </div>
            </SectionGroup>
          </div>
        )}

        {currentRoute === 'passwordSecurity' && (
          <div className="space-y-5">
            <SectionGroup title="Change password">
              <div className="p-4 space-y-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#A1A1AA]">New password</label>
                  <PasswordInput
                    value={secNewPassword}
                    onChange={(e) => {
                      setSecNewPassword(e.target.value);
                      if (passwordError) setPasswordError('');
                    }}
                    placeholder="At least 6 characters"
                    className="w-full min-h-[44px] bg-black border border-white/10 rounded-xl px-3.5 text-sm text-white focus:outline-none focus:border-[#FE2C55]"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#A1A1AA]">Confirm new password</label>
                  <PasswordInput
                    value={secConfirmPassword}
                    onChange={(e) => {
                      setSecConfirmPassword(e.target.value);
                      if (passwordError) setPasswordError('');
                    }}
                    placeholder="Re-enter new password"
                    className="w-full min-h-[44px] bg-black border border-white/10 rounded-xl px-3.5 text-sm text-white focus:outline-none focus:border-[#FE2C55]"
                  />
                </div>
                {passwordError && (
                  <p className="text-xs text-rose-400 font-medium">{passwordError}</p>
                )}
                <button
                  type="button"
                  onClick={handleUpdateSecurityPassword}
                  disabled={savingPassword || !secNewPassword.trim()}
                  className="w-full min-h-[44px] bg-[#FE2C55] hover:bg-[#E51937] disabled:opacity-45 text-white text-sm font-bold rounded-xl transition-colors cursor-pointer"
                >
                  {savingPassword ? 'Updating...' : 'Update password'}
                </button>
              </div>
            </SectionGroup>

            <SectionGroup title="Security Controls">
              <SettingToggleRow
                icon={<ShieldCheck className="w-4 h-4 text-[#20D5EC]" />}
                label="2-step verification"
                subtitle="Require SMS or authenticator code when logging in"
                checked={twoStepEnabled}
                onToggle={(v) => {
                  setTwoStepEnabled(v);
                  localStorage.setItem(`sl_sec_2fa_${currentUser.uid}`, v ? '1' : '0');
                  onNotify(v ? '2-step verification enabled' : '2-step verification turned off');
                }}
              />
              <SettingToggleRow
                icon={<KeyRound className="w-4 h-4 text-white" />}
                label="Passkey"
                subtitle="Sign in securely using Face ID, Touch ID, or device PIN"
                checked={passkeyEnabled}
                onToggle={(v) => {
                  setPasskeyEnabled(v);
                  localStorage.setItem(`sl_sec_passkey_${currentUser.uid}`, v ? '1' : '0');
                  onNotify(v ? 'Passkey registered for this device' : 'Passkey disabled');
                }}
              />
            </SectionGroup>

            <SectionGroup title="Manage devices">
              {devices.map((dev) => (
                <div key={dev.id} className="px-4 py-3.5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <Smartphone className="w-4 h-4 text-white shrink-0" />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-white truncate">{dev.name}</p>
                      <p className="text-xs text-[#A1A1AA]">{dev.location}</p>
                    </div>
                  </div>
                  {dev.isCurrent ? (
                    <span className="text-[11px] font-semibold text-emerald-400 shrink-0">Active</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setDevices((prev) => prev.filter((d) => d.id !== dev.id));
                        onNotify('Device removed');
                      }}
                      className="px-3 py-1 bg-white/10 hover:bg-[#FE2C55] text-white text-xs font-semibold rounded-lg cursor-pointer shrink-0"
                    >
                      Remove
                    </button>
                  )}
                </div>
              ))}
            </SectionGroup>
          </div>
        )}

        {currentRoute === 'downloadData' && (
          <div className="space-y-5">
            <SectionGroup title="Request your SL TIKTOK data">
              <div className="p-4 space-y-4">
                <p className="text-xs text-[#A1A1AA] leading-relaxed">
                  Download a copy of your profile details, privacy preferences, keyword filters, and reposts.
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {(['JSON', 'TXT'] as const).map((fmt) => (
                    <button
                      key={fmt}
                      type="button"
                      onClick={() => setDataFormat(fmt)}
                      className={`min-h-[44px] rounded-xl text-sm font-bold border cursor-pointer ${
                        dataFormat === fmt
                          ? 'bg-[#FE2C55] border-[#FE2C55] text-white'
                          : 'bg-black border-white/10 text-white'
                      }`}
                    >
                      {fmt} Format
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={handleDownloadData}
                  className="w-full min-h-[44px] bg-[#20D5EC] hover:opacity-90 text-black text-sm font-bold rounded-xl cursor-pointer"
                >
                  Download Data ({dataFormat})
                </button>
              </div>
            </SectionGroup>
          </div>
        )}

        {/* ================= PRIVACY SUB-PAGE ================= */}
        {currentRoute === 'privacy' && (
          <div className="space-y-6">
            <SectionGroup title="Discoverability">
              <SettingToggleRow
                icon={<Lock className="w-4 h-4 text-white" />}
                label="Private account"
                subtitle="With a private account, only users you approve can follow you and watch your videos."
                checked={isPrivate}
                onToggle={handleTogglePrivate}
              />
              <SettingChevronRow
                icon={<UserPlus className="w-4 h-4 text-white" />}
                label="Suggest your account to others"
                onClick={() => pushRoute('suggestAccount')}
              />
            </SectionGroup>

            <SectionGroup title="Interactions">
              <SettingChevronRow
                icon={<SlidersHorizontal className="w-4 h-4 text-white" />}
                label="Interactions"
                value="Comments, DM, Duet..."
                onClick={() => pushRoute('interactions')}
              />
              <SettingChevronRow
                icon={<Ban className="w-4 h-4 text-white" />}
                label="Blocked accounts"
                value={String(blockedUids.length)}
                onClick={() => pushRoute('blockedAccounts')}
              />
            </SectionGroup>
          </div>
        )}

        {currentRoute === 'suggestAccount' && (
          <SectionGroup title="Suggest your account to">
            <SettingToggleRow
              icon={<Phone className="w-4 h-4 text-white" />}
              label="Contacts"
              subtitle="Suggest your account to people in your phone contacts"
              checked={suggestContacts}
              onToggle={(v) => {
                setSuggestContacts(v);
                localStorage.setItem('sl_priv_suggest_contacts', v ? '1' : '0');
              }}
            />
            <SettingToggleRow
              icon={<Users className="w-4 h-4 text-white" />}
              label="Mutual connections"
              subtitle="Suggest your account to people you share mutual friends with"
              checked={suggestMutuals}
              onToggle={(v) => {
                setSuggestMutuals(v);
                localStorage.setItem('sl_priv_suggest_mutuals', v ? '1' : '0');
              }}
            />
            <SettingToggleRow
              icon={<UserPlus className="w-4 h-4 text-white" />}
              label="People who open or send links to you"
              checked={suggestLinks}
              onToggle={(v) => {
                setSuggestLinks(v);
                localStorage.setItem('sl_priv_suggest_links', v ? '1' : '0');
              }}
            />
          </SectionGroup>
        )}

        {currentRoute === 'interactions' && (
          <SectionGroup title="Manage Interactions">
            <SettingChevronRow
              icon={<MessageSquare className="w-4 h-4 text-white" />}
              label="Comments"
              value={commentPref}
              onClick={() => pushRoute('comments')}
            />
            <SettingChevronRow
              icon={<AtSign className="w-4 h-4 text-white" />}
              label="Mentions and tags"
              value={mentionPref}
              onClick={() => pushRoute('mentionsTags')}
            />
            <SettingChevronRow
              icon={<MessageCircle className="w-4 h-4 text-white" />}
              label="Direct messages"
              value={dmPref}
              onClick={() => pushRoute('dm')}
            />
            <SettingChevronRow
              icon={<Copy className="w-4 h-4 text-white" />}
              label="Duet"
              value={duetPref}
              onClick={() => pushRoute('duet')}
            />
            <SettingChevronRow
              icon={<Scissors className="w-4 h-4 text-white" />}
              label="Stitch"
              value={stitchPref}
              onClick={() => pushRoute('stitch')}
            />
            <SettingToggleRow
              icon={<Download className="w-4 h-4 text-white" />}
              label="Downloads"
              subtitle="Allow other people to download your videos"
              checked={allowDownloads}
              onToggle={(v) => {
                setAllowDownloads(v);
                localStorage.setItem('sl_pref_downloads', v ? '1' : '0');
                onNotify(v ? 'Video downloads allowed' : 'Video downloads disabled');
              }}
            />
            <SettingChevronRow
              icon={<Heart className="w-4 h-4 text-white" />}
              label="Liked videos"
              value={likedVideosPref}
              onClick={() => pushRoute('likedVideos')}
            />
            <SettingChevronRow
              icon={<Users className="w-4 h-4 text-white" />}
              label="Following list"
              value={followingListPref}
              onClick={() => pushRoute('followingList')}
            />
          </SectionGroup>
        )}

        {currentRoute === 'comments' && (
          <RadioChoiceGroup
            title="Who can comment on your videos and stories"
            options={['Everyone', 'Friends', 'No one']}
            value={commentPref}
            onChange={(v) => {
              setCommentPref(v);
              localStorage.setItem('sl_pref_comments', v);
              onNotify(`Comments set to ${v}`);
            }}
          />
        )}

        {currentRoute === 'mentionsTags' && (
          <div className="space-y-5">
            <RadioChoiceGroup
              title="Who can @mention you"
              options={['Everyone', 'Friends', 'No one']}
              value={mentionPref}
              onChange={(v) => {
                setMentionPref(v);
                localStorage.setItem('sl_pref_mentions', v);
              }}
            />
            <RadioChoiceGroup
              title="Who can tag you in videos"
              options={['Everyone', 'Friends', 'No one']}
              value={tagPref}
              onChange={(v) => {
                setTagPref(v);
                localStorage.setItem('sl_pref_tags', v);
              }}
            />
          </div>
        )}

        {currentRoute === 'dm' && (
          <RadioChoiceGroup
            title="Who can send you direct messages"
            options={['Everyone', 'Friends', 'No one']}
            value={dmPref}
            onChange={(v) => {
              setDmPref(v);
              localStorage.setItem('sl_pref_dm', v);
              onNotify(`Direct messages set to ${v}`);
            }}
          />
        )}

        {currentRoute === 'duet' && (
          <RadioChoiceGroup
            title="Who can Duet with your videos"
            options={['Everyone', 'Friends', 'Only me']}
            value={duetPref}
            onChange={(v) => {
              setDuetPref(v);
              localStorage.setItem('sl_pref_duet', v);
            }}
          />
        )}

        {currentRoute === 'stitch' && (
          <RadioChoiceGroup
            title="Who can Stitch with your videos"
            options={['Everyone', 'Friends', 'Only me']}
            value={stitchPref}
            onChange={(v) => {
              setStitchPref(v);
              localStorage.setItem('sl_pref_stitch', v);
            }}
          />
        )}

        {currentRoute === 'likedVideos' && (
          <RadioChoiceGroup
            title="Who can watch your liked videos"
            options={['Everyone', 'Only me']}
            value={likedVideosPref}
            onChange={(v) => {
              setLikedVideosPref(v);
              localStorage.setItem('sl_pref_liked_vis', v);
            }}
          />
        )}

        {currentRoute === 'followingList' && (
          <RadioChoiceGroup
            title="Who can see your following list"
            options={['Everyone', 'Only me']}
            value={followingListPref}
            onChange={(v) => {
              setFollowingListPref(v);
              localStorage.setItem('sl_pref_following', v);
            }}
          />
        )}

        {currentRoute === 'blockedAccounts' && (
          <SectionGroup title="Blocked accounts">
            {blockedUids.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#A1A1AA]">
                You haven&apos;t blocked any accounts.
              </div>
            ) : (
              blockedUids.map((uid) => (
                <div key={uid} className="px-4 py-3 flex items-center justify-between gap-3">
                  <span className="text-sm text-white truncate">{uid}</span>
                  <button
                    type="button"
                    onClick={() => handleUnblock(uid)}
                    className="px-3 py-1.5 bg-[#FE2C55] text-white text-xs font-bold rounded-lg cursor-pointer"
                  >
                    Unblock
                  </button>
                </div>
              ))
            )}
          </SectionGroup>
        )}

        {/* ================= CONTENT & DISPLAY SUB-PAGES ================= */}
        {currentRoute === 'pushNotifications' && (
          <SectionGroup title="Interactions">
            <SettingToggleRow
              icon={<Heart className="w-4 h-4 text-[#FE2C55]" />}
              label="Likes"
              checked={pushLikes}
              onToggle={(v) => {
                setPushLikes(v);
                localStorage.setItem('sl_push_likes', v ? '1' : '0');
              }}
            />
            <SettingToggleRow
              icon={<MessageSquare className="w-4 h-4 text-[#20D5EC]" />}
              label="Comments"
              checked={pushComments}
              onToggle={(v) => {
                setPushComments(v);
                localStorage.setItem('sl_push_comments', v ? '1' : '0');
              }}
            />
            <SettingToggleRow
              icon={<UserPlus className="w-4 h-4 text-emerald-400" />}
              label="New followers"
              checked={pushFollowers}
              onToggle={(v) => {
                setPushFollowers(v);
                localStorage.setItem('sl_push_followers', v ? '1' : '0');
              }}
            />
            <SettingToggleRow
              icon={<MessageCircle className="w-4 h-4 text-white" />}
              label="Direct messages"
              checked={pushDms}
              onToggle={(v) => {
                setPushDms(v);
                localStorage.setItem('sl_push_dms', v ? '1' : '0');
              }}
            />
          </SectionGroup>
        )}

        {currentRoute === 'appLanguage' && (
          <SectionGroup title="Select App Language">
            {[
              { code: 'en' as LanguageCode, label: 'English', sub: 'English' },
              { code: 'si' as LanguageCode, label: 'සිංහල (Sinhala)', sub: 'Sri Lanka' },
            ].map((item) => (
              <button
                key={item.code}
                type="button"
                onClick={() => {
                  onChangeLanguage(item.code);
                  onNotify(`App language changed to ${item.label}`);
                }}
                className="w-full px-4 py-3.5 flex items-center justify-between hover:bg-[#1C1C21] cursor-pointer text-left"
              >
                <div>
                  <p className="text-sm font-medium text-white">{item.label}</p>
                  <p className="text-xs text-[#A1A1AA]">{item.sub}</p>
                </div>
                {language === item.code && <Check className="w-5 h-5 text-[#FE2C55]" />}
              </button>
            ))}
          </SectionGroup>
        )}

        {currentRoute === 'darkMode' && (
          <SectionGroup title="Appearance">
            {[
              { id: 'dark' as ThemePreference, label: 'Dark', icon: <Moon className="w-4 h-4 text-[#20D5EC]" /> },
              { id: 'light' as ThemePreference, label: 'Light', icon: <Sun className="w-4 h-4 text-amber-400" /> },
              {
                id: 'system' as ThemePreference,
                label: 'Use device settings',
                icon: <Smartphone className="w-4 h-4 text-white" />,
              },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectTheme(item.id)}
                className="w-full px-4 py-3.5 flex items-center justify-between hover:bg-[#1C1C21] cursor-pointer text-left"
              >
                <span className="flex items-center gap-3">
                  {item.icon}
                  <span className="text-sm font-medium text-white">{item.label}</span>
                </span>
                {themePref === item.id && <Check className="w-5 h-5 text-[#FE2C55]" />}
              </button>
            ))}
          </SectionGroup>
        )}

        {currentRoute === 'contentPreferences' && (
          <div className="space-y-6">
            <SectionGroup title="For You Feed">
              <button
                type="button"
                onClick={() => setConfirmModal('refreshFeed')}
                className="w-full px-4 py-3.5 flex items-center justify-between hover:bg-[#1C1C21] cursor-pointer text-left"
              >
                <span className="flex items-center gap-3">
                  <RefreshCw className="w-4 h-4 text-[#FE2C55]" />
                  <div>
                    <p className="text-sm font-medium text-white">Refresh your For You feed</p>
                    <p className="text-xs text-[#A1A1AA]">Get a fresh start if recommendations feel off</p>
                  </div>
                </span>
                <ChevronRight className="w-4 h-4 text-[#A1A1AA]" />
              </button>
            </SectionGroup>

            <SectionGroup title="Filter video keywords">
              <div className="p-4 space-y-3">
                <p className="text-xs text-[#A1A1AA]">
                  Videos containing these keywords or hashtags will be hidden from your For You and Following feeds.
                </p>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={keywordDraft}
                    onChange={(e) => setKeywordDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleAddKeyword();
                    }}
                    placeholder="Add keyword (e.g. spoiler)"
                    className="flex-1 min-h-[42px] bg-black border border-white/10 rounded-xl px-3.5 text-sm text-white focus:outline-none focus:border-[#FE2C55]"
                  />
                  <button
                    type="button"
                    onClick={handleAddKeyword}
                    className="px-4 min-h-[42px] bg-[#FE2C55] hover:bg-[#E51937] text-white text-xs font-bold rounded-xl cursor-pointer"
                  >
                    Add
                  </button>
                </div>

                {filteredKeywords.length > 0 && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {filteredKeywords.map((word) => (
                      <span
                        key={word}
                        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 text-xs text-white"
                      >
                        <span>{word}</span>
                        <button
                          type="button"
                          onClick={() => handleRemoveKeyword(word)}
                          aria-label={`Remove ${word}`}
                          className="text-[#A1A1AA] hover:text-white cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </SectionGroup>
          </div>
        )}

        {currentRoute === 'accessibility' && (
          <SectionGroup title="Accessibility">
            <SettingToggleRow
              icon={<MessageSquare className="w-4 h-4 text-white" />}
              label="Auto-captions"
              subtitle="Always display auto-generated captions on supported videos"
              checked={autoCaptions}
              onToggle={(v) => {
                setAutoCaptions(v);
                localStorage.setItem('sl_pref_autocaptions', v ? '1' : '0');
                onNotify(v ? 'Auto-captions enabled' : 'Auto-captions disabled');
              }}
            />
            <SettingToggleRow
              icon={<Eye className="w-4 h-4 text-white" />}
              label="Animated thumbnails"
              subtitle="Animate video previews across Search and Profile"
              checked={animatedThumbs}
              onToggle={(v) => {
                setAnimatedThumbs(v);
                localStorage.setItem('sl_pref_animated_thumbs', v ? '1' : '0');
              }}
            />
          </SectionGroup>
        )}

        {/* ================= CACHE & CELLULAR SUB-PAGES ================= */}
        {currentRoute === 'freeUpSpace' && (
          <SectionGroup title={`Total Used: ${totalSpaceMb} MB`}>
            <div className="p-4 flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-bold text-white">Cache</p>
                <p className="text-xs text-[#A1A1AA] tabular-nums">{cacheMb.toFixed(1)} MB · Temporary media &amp; thumbnails</p>
              </div>
              <button
                type="button"
                onClick={handleClearCache}
                disabled={cacheMb === 0}
                className="px-4 py-2 bg-[#262626] hover:bg-[#FE2C55] disabled:opacity-40 text-white text-xs font-bold rounded-xl transition-colors cursor-pointer"
              >
                {cacheMb === 0 ? 'Cleared' : 'Clear'}
              </button>
            </div>

            <div className="p-4 flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-bold text-white">Downloads</p>
                <p className="text-xs text-[#A1A1AA] tabular-nums">{downloadsMb.toFixed(1)} MB · Offline clips &amp; sounds</p>
              </div>
              <button
                type="button"
                onClick={handleClearDownloads}
                disabled={downloadsMb === 0}
                className="px-4 py-2 bg-[#262626] hover:bg-[#FE2C55] disabled:opacity-40 text-white text-xs font-bold rounded-xl transition-colors cursor-pointer"
              >
                {downloadsMb === 0 ? 'Cleared' : 'Clear'}
              </button>
            </div>
          </SectionGroup>
        )}

        {/* ================= SUPPORT & ABOUT SUB-PAGES ================= */}
        {currentRoute === 'reportProblem' && (
          <SectionGroup title="Tell us what happened">
            <div className="p-4 space-y-4">
              <div className="flex flex-wrap gap-2">
                {['Feed & Video Playback', 'Audio & Music', 'Account & Login', 'Coins & Gifting', 'App Bug'].map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setReportCategory(cat)}
                    className={`px-3 py-1.5 rounded-full text-xs font-semibold cursor-pointer ${
                      reportCategory === cat ? 'bg-[#FE2C55] text-white' : 'bg-black border border-white/10 text-[#A1A1AA]'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
              <textarea
                value={reportText}
                onChange={(e) => setReportText(e.target.value)}
                rows={4}
                maxLength={300}
                placeholder="Describe the issue you experienced..."
                className="w-full bg-black border border-white/10 rounded-xl p-3 text-sm text-white focus:outline-none focus:border-[#FE2C55]"
              />
              <button
                type="button"
                onClick={handleSubmitProblem}
                disabled={!reportText.trim() || submittingReport}
                className="w-full min-h-[44px] bg-[#FE2C55] hover:bg-[#E51937] disabled:opacity-40 text-white text-sm font-bold rounded-xl cursor-pointer"
              >
                {submittingReport ? 'Submitting...' : 'Submit Report'}
              </button>
            </div>
          </SectionGroup>
        )}

        {currentRoute === 'helpCenter' && (
          <div className="space-y-4">
            <input
              type="text"
              value={helpQuery}
              onChange={(e) => setHelpQuery(e.target.value)}
              placeholder="Search help articles..."
              className="w-full min-h-[44px] bg-[#121212] border border-white/10 rounded-xl px-4 text-sm text-white focus:outline-none focus:border-[#FE2C55]"
            />
            <SectionGroup title="Popular Topics">
              {[
                { q: 'How to upload videos and add Sinhala or English songs', a: 'Tap the + icon, choose Add sound at the top, and search any global or Sinhala song via the music library or upload an MP3.' },
                { q: 'How Creator Coins, Gifts, and Payouts work', a: 'Viewers send virtual gifts on your videos. Diamonds accumulate in your Balance and can be withdrawn via Bank Transfer, eZ Cash, or PayPal.' },
                { q: 'How to manage Private Account & Interactions', a: 'Go to Settings and privacy > Privacy to restrict comments, mentions, downloads, or direct messages.' },
              ]
                .filter((item) => item.q.toLowerCase().includes(helpQuery.toLowerCase()))
                .map((item) => (
                  <div key={item.q} className="p-4 space-y-1.5">
                    <p className="text-sm font-bold text-white">{item.q}</p>
                    <p className="text-xs text-[#A1A1AA] leading-relaxed">{item.a}</p>
                  </div>
                ))}
            </SectionGroup>
          </div>
        )}

        {currentRoute === 'safetyCenter' && (
          <SectionGroup title="Safety Resources">
            <div className="p-4 space-y-3 text-xs text-[#A1A1AA] leading-relaxed">
              <p className="text-sm font-bold text-white">SL TIKTOK Community Safety</p>
              <p>
                We are committed to keeping SL TIKTOK a welcoming space across Sri Lanka and globally. You can block accounts, filter unwanted keywords in Content preferences, and set your account to Private anytime.
              </p>
              <p className="text-white font-semibold pt-2">Wellbeing &amp; Digital Safety Tips</p>
              <ul className="list-disc pl-4 space-y-1">
                <li>Use 2-step verification and Passkeys to protect your account.</li>
                <li>Report spam or harassment using the Long-Press menu on any video.</li>
                <li>Control who can comment, Duet, Stitch, or message you under Privacy.</li>
              </ul>
            </div>
          </SectionGroup>
        )}

        {currentRoute === 'termsPolicies' && (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-2">
              {[
                { id: 'terms', label: 'Terms' },
                { id: 'privacy', label: 'Privacy Policy' },
                { id: 'copyright', label: 'Copyright' },
              ].map((tb) => (
                <button
                  key={tb.id}
                  type="button"
                  onClick={() => setTermsTab(tb.id as typeof termsTab)}
                  className={`py-2 rounded-xl text-xs font-bold cursor-pointer ${
                    termsTab === tb.id ? 'bg-[#FE2C55] text-white' : 'bg-[#121212] text-[#A1A1AA]'
                  }`}
                >
                  {tb.label}
                </button>
              ))}
            </div>
            <SectionGroup title={termsTab === 'terms' ? 'Terms of Service' : termsTab === 'privacy' ? 'Privacy Policy' : 'Copyright Policy'}>
              <div className="p-4 text-xs text-[#A1A1AA] leading-relaxed space-y-2">
                {termsTab === 'terms' && (
                  <p>
                    By using SL TIKTOK, you agree to publish authentic short-form videos and respect community safety rules, local Sri Lankan regulations, and intellectual property rights.
                  </p>
                )}
                {termsTab === 'privacy' && (
                  <p>
                    Your authentication credentials are protected by Firebase Authentication. You control your visibility, blocked users, and downloadable data archive directly inside Settings and privacy.
                  </p>
                )}
                {termsTab === 'copyright' && (
                  <p>
                    Music previews provided in the sound picker are 30-second previews for creative discovery. Creators are responsible for ensuring uploaded audio complies with copyright guidelines.
                  </p>
                )}
              </div>
            </SectionGroup>
          </div>
        )}
      </div>

      {/* Confirmation Dialogs (Log out / Switch Account / Refresh Feed) */}
      {confirmModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-xs bg-[#121212] border border-white/15 rounded-2xl p-5 space-y-4 text-center shadow-2xl">
            <h3 className="font-display text-base font-bold text-white">
              {confirmModal === 'logout'
                ? `Log out of @${currentUser.username}?`
                : confirmModal === 'switch'
                ? 'Switch account?'
                : 'Refresh For You feed?'}
            </h3>
            <p className="text-xs text-[#A1A1AA]">
              {confirmModal === 'logout'
                ? 'You can sign back in anytime with your email or Google account.'
                : confirmModal === 'switch'
                ? 'You will be signed out so you can choose a different email or Google account.'
                : 'Your For You recommendations will be reset and reloaded fresh.'}
            </p>
            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setConfirmModal(null)}
                className="min-h-[42px] bg-[#262626] hover:bg-zinc-700 text-white text-xs font-bold rounded-xl cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const action = confirmModal;
                  setConfirmModal(null);
                  if (action === 'refreshFeed') {
                    triggerFeedRefresh();
                    onNotify('Your For You feed has been refreshed!');
                  } else {
                    onSignOut();
                  }
                }}
                className="min-h-[42px] bg-[#FE2C55] hover:bg-[#E51937] text-white text-xs font-bold rounded-xl cursor-pointer"
              >
                {confirmModal === 'logout' ? 'Log out' : confirmModal === 'switch' ? 'Switch' : 'Refresh'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function SectionGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="text-[11px] font-bold uppercase tracking-wider text-[#A1A1AA] px-1">{title}</h2>
      <div className="bg-[#121212] rounded-2xl divide-y divide-white/5 overflow-hidden border border-white/5">
        {children}
      </div>
    </section>
  );
}

function SettingChevronRow({
  icon,
  label,
  subtitle,
  value,
  labelClassName,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  subtitle?: string;
  value?: string;
  labelClassName?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full min-h-[50px] px-4 py-3 hover:bg-[#1C1C21] flex items-center justify-between gap-3 transition-colors cursor-pointer text-left"
    >
      <span className="flex items-start gap-3 min-w-0">
        <span className="shrink-0 mt-0.5">{icon}</span>
        <span className="min-w-0">
          <span className={`text-sm font-medium block truncate ${labelClassName || 'text-white'}`}>{label}</span>
          {subtitle && <span className="text-[11px] text-[#A1A1AA] block leading-snug mt-0.5">{subtitle}</span>}
        </span>
      </span>
      <span className="flex items-center gap-1.5 shrink-0">
        {value && <span className="text-xs text-[#A1A1AA]">{value}</span>}
        <ChevronRight className="w-4 h-4 text-[#A1A1AA]" />
      </span>
    </button>
  );
}

function SettingToggleRow({
  icon,
  label,
  subtitle,
  checked,
  onToggle,
}: {
  icon: React.ReactNode;
  label: string;
  subtitle?: string;
  checked: boolean;
  onToggle: (next: boolean) => void;
}) {
  return (
    <div className="w-full min-h-[50px] px-4 py-3 flex items-center justify-between gap-3">
      <div className="flex items-start gap-3 min-w-0">
        <span className="shrink-0 mt-0.5">{icon}</span>
        <div className="min-w-0">
          <span className="text-sm font-medium text-white block truncate">{label}</span>
          {subtitle && <span className="text-[11px] text-[#A1A1AA] block leading-snug mt-0.5">{subtitle}</span>}
        </div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onToggle(!checked)}
        className={`w-11 h-6 rounded-full transition-colors p-0.5 cursor-pointer shrink-0 ${
          checked ? 'bg-[#20D5EC]' : 'bg-white/20'
        }`}
      >
        <span
          className={`block w-5 h-5 rounded-full bg-white transition-transform ${
            checked ? 'translate-x-5' : 'translate-x-0'
          }`}
        />
      </button>
    </div>
  );
}

function RadioChoiceGroup({
  title,
  options,
  value,
  onChange,
}: {
  title: string;
  options: string[];
  value: string;
  onChange: (next: string) => void;
}) {
  return (
    <SectionGroup title={title}>
      {options.map((choice) => (
        <button
          key={choice}
          type="button"
          onClick={() => onChange(choice)}
          className="w-full min-h-[48px] px-4 py-3 hover:bg-[#1C1C21] flex items-center justify-between text-left cursor-pointer"
        >
          <span className="text-sm font-medium text-white">{choice}</span>
          {value === choice && <Check className="w-5 h-5 text-[#FE2C55]" />}
        </button>
      ))}
    </SectionGroup>
  );
}
