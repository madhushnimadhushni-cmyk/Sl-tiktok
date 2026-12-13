import { MASTER_OWNER_EMAIL } from '../lib/firebase';
import { OwnerBankVault, UserProfile } from '../types';

const LOCAL_ACCOUNTS_KEY = 'sltiktok_local_accounts_v1';
const LOCAL_SESSION_KEY = 'sltiktok_local_session_v1';
const LOCAL_BANK_VAULT_KEY = 'sltiktok_owner_bank_vault_v1';

interface LocalAccountRecord {
  uid: string;
  email: string;
  password: string;
  profile: UserProfile;
}

export const LOCAL_AUTH_UPDATED_EVENT = 'sltiktok_local_auth_updated';

export function isFirebaseDomainOrPreviewBlocked(err: unknown): boolean {
  const code = String((err as { code?: string })?.code || '');
  const msg = String((err as { message?: string })?.message || '').toLowerCase();
  return (
    code === 'auth/unauthorized-domain' ||
    code === 'auth/operation-not-allowed' ||
    code === 'auth/popup-blocked' ||
    code === 'auth/popup-closed-by-user' ||
    code === 'auth/cancelled-popup-request' ||
    code === 'auth/network-request-failed' ||
    code === 'auth/internal-error' ||
    msg.includes('unauthorized-domain') ||
    msg.includes('operation-not-allowed') ||
    msg.includes('domain')
  );
}

function readLocalAccounts(): Record<string, LocalAccountRecord> {
  try {
    const raw = localStorage.getItem(LOCAL_ACCOUNTS_KEY);
    if (raw) return JSON.parse(raw) as Record<string, LocalAccountRecord>;
  } catch {
    // Ignore corrupt JSON
  }
  return {};
}

function writeLocalAccounts(accounts: Record<string, LocalAccountRecord>): void {
  localStorage.setItem(LOCAL_ACCOUNTS_KEY, JSON.stringify(accounts));
}

function makeLocalUid(email: string): string {
  const slug = email
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '_')
    .slice(0, 20);
  return `local_${slug}_${Math.abs(
    email.split('').reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) | 0, 7)
  ).toString(36)}`;
}

function makeDefaultLocalProfile(email: string, displayName?: string): UserProfile {
  const cleanEmail = email.trim().toLowerCase();
  const uid = makeLocalUid(cleanEmail);
  const handleBase = cleanEmail.split('@')[0].replace(/[^a-z0-9_.]/g, '_') || 'creator';
  const isOwner = cleanEmail === MASTER_OWNER_EMAIL;
  return {
    uid,
    username: handleBase.slice(0, 24),
    displayName: (displayName || handleBase).trim().slice(0, 64) || 'Creator',
    bio: '',
    avatarUrl: '/src/assets/images/sl_creator_avatar_1796749679195.jpg',
    coverUrl: '/src/assets/images/sl_colombo_night_1796749677863.jpg',
    role: isOwner ? 'owner' : 'user',
    isPrivate: false,
    isSuspended: false,
    isVerified: false,
    followersCount: 0,
    followingCount: 0,
    totalLikesCount: 0,
    coinsBalance: 0,
    diamondsBalance: 0,
    adEarningsUsd: 0,
    createdAt: null,
  };
}

export function getLocalSessionUser(): { email: string; profile: UserProfile } | null {
  try {
    const raw = localStorage.getItem(LOCAL_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { email?: string; profile?: UserProfile };
    if (parsed?.profile?.uid && parsed?.email) {
      return { email: parsed.email, profile: parsed.profile };
    }
  } catch {
    // Ignore
  }
  return null;
}

export function setLocalSessionUser(email: string, profile: UserProfile): void {
  localStorage.setItem(LOCAL_SESSION_KEY, JSON.stringify({ email, profile }));
  window.dispatchEvent(new CustomEvent(LOCAL_AUTH_UPDATED_EVENT));
}

const LOCAL_GUEST_CREATOR_KEY = 'sltiktok_guest_creator_v1';

export function getOrCreateGuestCreatorProfile(): UserProfile {
  const existingSession = getLocalSessionUser();
  if (existingSession?.profile?.uid) {
    return existingSession.profile;
  }
  try {
    const raw = localStorage.getItem(LOCAL_GUEST_CREATOR_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as UserProfile;
      if (parsed?.uid && parsed?.username) return parsed;
    }
  } catch {
    // Ignore corrupt cache
  }
  const suffix = Math.random().toString(36).slice(2, 6);
  const guestProfile: UserProfile = {
    uid: `local_guest_${suffix}_${Date.now().toString(36)}`,
    username: `sl_creator_${suffix}`,
    displayName: `SL Creator ${suffix.toUpperCase()}`,
    bio: '',
    avatarUrl: '/src/assets/images/sl_creator_avatar_1796749679195.jpg',
    coverUrl: '/src/assets/images/sl_colombo_night_1796749677863.jpg',
    role: 'user',
    isPrivate: false,
    isSuspended: false,
    isVerified: false,
    followersCount: 0,
    followingCount: 0,
    totalLikesCount: 0,
    coinsBalance: 0,
    diamondsBalance: 0,
    adEarningsUsd: 0,
    createdAt: null,
  };
  try {
    localStorage.setItem(LOCAL_GUEST_CREATOR_KEY, JSON.stringify(guestProfile));
  } catch {
    // Ignore quota errors
  }
  return guestProfile;
}

export function clearLocalSessionUser(): void {
  localStorage.removeItem(LOCAL_SESSION_KEY);
  window.dispatchEvent(new CustomEvent(LOCAL_AUTH_UPDATED_EVENT));
}

export function hasLocalAccount(email: string): boolean {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail) return false;
  const accounts = readLocalAccounts();
  return Boolean(accounts[cleanEmail]);
}

export function signUpWithLocalFallback(params: {
  email: string;
  password: string;
  displayName?: string;
}): UserProfile {
  const cleanEmail = params.email.trim().toLowerCase();
  const accounts = readLocalAccounts();
  const existing = accounts[cleanEmail];
  if (existing) {
    if (existing.password && params.password && existing.password !== params.password) {
      throw new Error('An account with this email already exists. Please sign in with your password.');
    }
    if (params.displayName?.trim()) {
      existing.profile.displayName = params.displayName.trim().slice(0, 64);
    }
    accounts[cleanEmail] = existing;
    writeLocalAccounts(accounts);
    setLocalSessionUser(cleanEmail, existing.profile);
    return existing.profile;
  }

  const profile = makeDefaultLocalProfile(cleanEmail, params.displayName);
  accounts[cleanEmail] = {
    uid: profile.uid,
    email: cleanEmail,
    password: params.password,
    profile,
  };
  writeLocalAccounts(accounts);
  setLocalSessionUser(cleanEmail, profile);
  return profile;
}

export function signInWithLocalFallback(params: {
  email: string;
  password: string;
  displayName?: string;
  requireExisting?: boolean;
}): UserProfile {
  const cleanEmail = params.email.trim().toLowerCase();
  const accounts = readLocalAccounts();
  const existing = accounts[cleanEmail];
  if (existing) {
    if (existing.password && existing.password !== params.password) {
      throw new Error('Incorrect password. Please check your credentials.');
    }
    setLocalSessionUser(cleanEmail, existing.profile);
    return existing.profile;
  }

  if (params.requireExisting) {
    throw new Error('No account found with this email. Create an account first.');
  }

  // Provision cleanly for Google / preview quick sign-in
  const profile = makeDefaultLocalProfile(cleanEmail, params.displayName);
  accounts[cleanEmail] = {
    uid: profile.uid,
    email: cleanEmail,
    password: params.password,
    profile,
  };
  writeLocalAccounts(accounts);
  setLocalSessionUser(cleanEmail, profile);
  return profile;
}

export function updateLocalUserProfile(
  uid: string,
  updates: Partial<
    Pick<
      UserProfile,
      'bio' | 'isPrivate' | 'avatarUrl' | 'coverUrl' | 'displayName' | 'username'
    >
  >
): UserProfile | null {
  const session = getLocalSessionUser();
  const accounts = readLocalAccounts();
  let updatedProfile: UserProfile | null = null;

  for (const key of Object.keys(accounts)) {
    if (accounts[key].profile.uid === uid) {
      accounts[key].profile = { ...accounts[key].profile, ...updates };
      updatedProfile = accounts[key].profile;
    }
  }
  writeLocalAccounts(accounts);

  if (session && session.profile.uid === uid) {
    const merged = updatedProfile || { ...session.profile, ...updates };
    setLocalSessionUser(session.email, merged);
    return merged;
  }
  return updatedProfile;
}

export function getLocalUserProfileByUid(uid: string): UserProfile | null {
  const session = getLocalSessionUser();
  if (session && session.profile.uid === uid) return session.profile;
  const accounts = readLocalAccounts();
  for (const key of Object.keys(accounts)) {
    if (accounts[key].profile.uid === uid) {
      return accounts[key].profile;
    }
  }
  return null;
}

export function adjustLocalUserWallet(
  uid: string,
  deltas: {
    coinsDelta?: number;
    diamondsDelta?: number;
    isVerified?: boolean;
  }
): UserProfile | null {
  const session = getLocalSessionUser();
  const accounts = readLocalAccounts();
  let updatedProfile: UserProfile | null = null;

  const applyDelta = (prof: UserProfile): UserProfile => {
    const nextCoins = Math.max(
      0,
      Math.floor(Number(prof.coinsBalance ?? 0) + (deltas.coinsDelta || 0))
    );
    const nextDiamonds = Math.max(
      0,
      Math.floor(Number(prof.diamondsBalance ?? 0) + (deltas.diamondsDelta || 0))
    );
    return {
      ...prof,
      coinsBalance: nextCoins,
      diamondsBalance: nextDiamonds,
      isVerified: deltas.isVerified !== undefined ? deltas.isVerified : prof.isVerified,
    };
  };

  for (const key of Object.keys(accounts)) {
    if (accounts[key].profile.uid === uid) {
      accounts[key].profile = applyDelta(accounts[key].profile);
      updatedProfile = accounts[key].profile;
    }
  }
  writeLocalAccounts(accounts);

  if (session && session.profile.uid === uid) {
    const merged = updatedProfile || applyDelta(session.profile);
    setLocalSessionUser(session.email, merged);
    return merged;
  }
  return updatedProfile;
}

export function updateLocalUserPassword(
  uid: string,
  email: string,
  newPassword: string
): boolean {
  const cleanEmail = email.trim().toLowerCase();
  const accounts = readLocalAccounts();
  let updated = false;

  for (const key of Object.keys(accounts)) {
    if (accounts[key].profile.uid === uid || (cleanEmail && accounts[key].email === cleanEmail)) {
      accounts[key].password = newPassword;
      updated = true;
    }
  }

  if (!updated && cleanEmail) {
    const session = getLocalSessionUser();
    if (session) {
      accounts[cleanEmail] = {
        uid: session.profile.uid,
        email: cleanEmail,
        password: newPassword,
        profile: session.profile,
      };
      updated = true;
    }
  }

  if (updated) {
    writeLocalAccounts(accounts);
  }
  return updated;
}

export function isLocalPreviewUid(uid: string | undefined): boolean {
  return Boolean(uid && uid.startsWith('local_'));
}

export function saveLocalBankVault(vault: OwnerBankVault): void {
  localStorage.setItem(LOCAL_BANK_VAULT_KEY, JSON.stringify(vault));
}

export function loadLocalBankVault(): OwnerBankVault | null {
  try {
    const raw = localStorage.getItem(LOCAL_BANK_VAULT_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as OwnerBankVault;
  } catch {
    return null;
  }
}
