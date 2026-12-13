import crypto from 'crypto';
import dotenv from 'dotenv';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import fs from 'fs';
import net from 'net';
import path from 'path';
import { Readable } from 'stream';
import type { ReadableStream as NodeWebReadableStream } from 'stream/web';

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;
const UPLOADS_DIR = path.resolve(process.cwd(), 'uploads');
const DATA_DIR = path.resolve(process.cwd(), 'data');
fs.mkdirSync(UPLOADS_DIR, { recursive: true });
fs.mkdirSync(DATA_DIR, { recursive: true });

const ADMIN_AUTH_FILE = path.join(DATA_DIR, 'admin_auth.json');
const BANK_VAULT_FILE = path.join(DATA_DIR, 'bank_vault.json');
const PLATFORM_CONFIG_FILE = path.join(DATA_DIR, 'platform_config.json');
const PAYOUTS_FILE = path.join(DATA_DIR, 'payouts.json');
const PAYMENT_ORDERS_FILE = path.join(DATA_DIR, 'payment_orders.json');
const VERIFIED_LEDGER_FILE = path.join(DATA_DIR, 'verified_ledger.json');
const SHARED_VIDEOS_FILE = path.join(DATA_DIR, 'videos.json');

const SESSION_SIGNING_SECRET =
  process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

const FIREBASE_PROJECT_ID = (() => {
  const envPid = (process.env.VITE_FIREBASE_PROJECT_ID || '').trim();
  if (envPid) return envPid;
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { projectId?: string };
      return String(parsed.projectId || '').trim();
    }
  } catch {
    // Ignore missing config
  }
  return '';
})();

const ALLOWED_MIME_EXT: Record<string, string> = {
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
  'video/x-m4v': '.mp4',
  'video/3gpp': '.3gp',
  'video/x-matroska': '.mkv',
  'video/ogg': '.ogv',
  'application/octet-stream': '.mp4',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/heic': '.heic',
  'audio/mpeg': '.mp3',
  'audio/mp3': '.mp3',
  'audio/mp4': '.m4a',
  'audio/x-m4a': '.m4a',
  'audio/wav': '.wav',
  'audio/ogg': '.ogg',
  'audio/webm': '.webm',
};

const CATEGORY_DEFAULT_TERMS: Record<string, string> = {
  all: 'trending hits',
  sinhala: 'sinhala songs',
  english: 'top english pop',
  hindi: 'hindi bollywood hits',
  tamil: 'tamil hits',
  trending: 'viral tiktok hits',
  viral_beats: 'phonk beat instrumental',
};

interface ITunesResultItem {
  trackId?: number;
  trackName?: string;
  artistName?: string;
  collectionName?: string;
  artworkUrl100?: string;
  previewUrl?: string;
  trackTimeMillis?: number;
  primaryGenreName?: string;
}

interface AdminAuthRecord {
  email: string;
  passwordSalt: string;
  passwordHash: string;
  pinSalt: string;
  pinHash: string;
  claimedAt: number;
}

interface PlatformConfig {
  platformFeePct: number;
  creatorRewardsUsdPer1kViews: number;
  diamondUsdValue: number;
  usdToLkrRate: number;
  minWithdrawDiamonds: number;
  adsGlobalEnabled: boolean;
  adsRevenueSharePct: number;
  maintenanceBanner: string;
}

interface PayoutRecord {
  id: string;
  uid: string;
  username: string;
  amountDiamonds: number;
  amountUsd: number;
  amountLkr: number;
  method: string;
  destinationLabel: string;
  status: 'PENDING' | 'APPROVED' | 'PAID' | 'REJECTED';
  createdAt: number;
}

interface ServerCoinPackage {
  id: string;
  coins: number;
  priceLkr: number;
  priceUsd: number;
}

const SERVER_COIN_PACKAGES: ServerCoinPackage[] = [
  { id: 'p1', coins: 100, priceLkr: 300, priceUsd: 1 },
  { id: 'p2', coins: 500, priceLkr: 1500, priceUsd: 5 },
  { id: 'p3', coins: 1200, priceLkr: 3000, priceUsd: 10 },
  { id: 'p4', coins: 5000, priceLkr: 12000, priceUsd: 40 },
];

interface PaymentOrderRecord {
  orderId: string;
  uid: string;
  purpose: 'COIN_PURCHASE' | 'VIDEO_BOOST' | 'VERIFIED_BADGE';
  packageId?: string;
  coins: number;
  amountUsd: number;
  amountLkr: number;
  gateway: 'PayHere' | 'Stripe' | 'PayPal' | 'GooglePlay';
  gatewaySessionId?: string;
  status: 'PENDING' | 'PAID' | 'FAILED';
  verifiedByGateway: boolean;
  fulfillmentSignature?: string;
  createdAt: number;
  verifiedAt?: number;
}

interface VerifiedLedgerTx {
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

interface VerifiedLedgerState {
  totalCoinSalesLkr: number;
  totalBoostRevenueLkr: number;
  totalVerifiedBadgeLkr: number;
  totalPayoutFeesLkr: number;
  transactions: VerifiedLedgerTx[];
  settlements?: OwnerSettlementRecord[];
}

const DEFAULT_PLATFORM_CONFIG: PlatformConfig = {
  platformFeePct: 20,
  creatorRewardsUsdPer1kViews: 0.5,
  diamondUsdValue: 0.005,
  usdToLkrRate: 300,
  minWithdrawDiamonds: 100,
  adsGlobalEnabled: true,
  adsRevenueSharePct: 55,
  maintenanceBanner: '',
};

const ALLOWED_TIKTOK_DOMAINS = [
  'tiktok.com',
  'tiktokcdn.com',
  'tiktokcdn-us.com',
  'tiktokcdn-eu.com',
  'tiktokcdn-in.com',
  'tiktokcdn-sg.com',
  'tiktokv.com',
  'tikwm.com',
  'muscdn.com',
  'ibytedtos.com',
  'ibyteimg.com',
  'byteoversea.com',
  'ttwstatic.com',
];

interface SharedVideoRecord {
  id: string;
  creatorId: string;
  creatorUsername: string;
  creatorAvatarUrl: string;
  videoUrl: string;
  thumbnailUrl: string;
  caption: string;
  hashtags: string[];
  soundTitle: string;
  soundUrl?: string;
  soundCoverUrl?: string;
  templateId?: string;
  templateName?: string;
  templateType?: 'NONE' | 'APP' | 'CAPCUT';
  slideUrls?: string[];
  capcutTemplateUrl?: string;
  textOverlay?: string;
  textOverlayPos?: 'top' | 'center' | 'bottom';
  stickers?: string[];
  filterName?: string;
  allowComments?: boolean;
  allowDuetStitch?: boolean;
  muteOriginalAudio?: boolean;
  originalAudioVolume?: number;
  soundVolume?: number;
  trimStartSec?: number;
  trimEndSec?: number;
  durationMs: number;
  viewsCount: number;
  likesCount: number;
  dislikesCount: number;
  commentsCount: number;
  savesCount: number;
  visibility: 'PUBLIC' | 'FRIENDS' | 'PRIVATE';
  status: 'ACTIVE' | 'REMOVED';
  createdAtMs: number;
}

function isSafeSharedMediaRef(raw: string): boolean {
  const val = raw.trim();
  if (!val || val.length > 1024) return false;
  if (val.startsWith('blob:') || val.startsWith('idb:') || /^javascript:/i.test(val)) return false;
  return (
    val.startsWith('/uploads/') ||
    val.startsWith('/src/assets/') ||
    val.startsWith('reel://') ||
    val.startsWith('https://')
  );
}

interface TikwmRawVideo {
  video_id?: string;
  id?: string;
  title?: string;
  cover?: string;
  origin_cover?: string;
  play?: string;
  hdplay?: string;
  wmplay?: string;
  duration?: number;
  play_count?: number;
  digg_count?: number;
  comment_count?: number;
  share_count?: number;
  music?: string;
  music_info?: {
    title?: string;
    author?: string;
    cover?: string;
    play?: string;
  };
  author?: {
    id?: string;
    unique_id?: string;
    nickname?: string;
    avatar?: string;
  };
}

interface MappedTikTokVideo {
  id: string;
  title: string;
  coverUrl: string;
  playUrl: string;
  hdPlayUrl: string;
  durationSec: number;
  viewsCount: number;
  likesCount: number;
  commentsCount: number;
  sharesCount: number;
  musicTitle: string;
  musicUrl: string;
  authorId: string;
  authorUsername: string;
  authorDisplayName: string;
  authorAvatarUrl: string;
  tiktokWebUrl: string;
}

interface MappedTikTokUser {
  uid: string;
  username: string;
  displayName: string;
  avatarUrl: string;
  bio: string;
  verified: boolean;
  followersCount: number;
  likesCount: number;
  videoCount: number;
  tiktokProfileUrl: string;
}

function pickAllowedHttpsUrl(raw?: string): string {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const normalized = trimmed.startsWith('//') ? `https:${trimmed}` : trimmed;
  return isPublicHostnameAllowed(normalized) ? normalized : '';
}

function mapTikwmVideo(v: TikwmRawVideo): MappedTikTokVideo | null {
  const rawId = String(v.video_id || v.id || '').trim();
  const playUrl = pickAllowedHttpsUrl(v.play || v.hdplay || v.wmplay);
  const hdPlayUrl = pickAllowedHttpsUrl(v.hdplay || v.play || v.wmplay);
  if (!rawId || !playUrl) return null;
  const uniqueId = String(v.author?.unique_id || 'tiktok_creator')
    .replace(/[^a-zA-Z0-9_.]/g, '')
    .slice(0, 40) || 'tiktok_creator';
  const coverUrl = pickAllowedHttpsUrl(v.cover || v.origin_cover);
  const avatarUrl = pickAllowedHttpsUrl(v.author?.avatar);
  const musicUrl = pickAllowedHttpsUrl(v.music_info?.play || v.music);
  const musicTitle = v.music_info?.title
    ? v.music_info.author
      ? `${v.music_info.title} · ${v.music_info.author}`
      : v.music_info.title
    : `Original Sound - @${uniqueId}`;
  return {
    id: rawId,
    title: String(v.title || '').trim().slice(0, 300),
    coverUrl,
    playUrl,
    hdPlayUrl: hdPlayUrl || playUrl,
    durationSec: Math.max(1, Number(v.duration || 15)),
    viewsCount: Math.max(0, Number(v.play_count || 0)),
    likesCount: Math.max(0, Number(v.digg_count || 0)),
    commentsCount: Math.max(0, Number(v.comment_count || 0)),
    sharesCount: Math.max(0, Number(v.share_count || 0)),
    musicTitle: musicTitle.slice(0, 120),
    musicUrl,
    authorId: String(v.author?.id || uniqueId).slice(0, 64),
    authorUsername: uniqueId,
    authorDisplayName: String(v.author?.nickname || uniqueId).slice(0, 64),
    authorAvatarUrl: avatarUrl,
    tiktokWebUrl: `https://www.tiktok.com/@${encodeURIComponent(uniqueId)}/video/${encodeURIComponent(rawId)}`,
  };
}

function isPublicHostnameAllowed(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    if (!host || host === 'localhost' || net.isIP(host) !== 0) return null;
    const matchesDomain = ALLOWED_TIKTOK_DOMAINS.some(
      (dom) => host === dom || host.endsWith(`.${dom}`)
    );
    return matchesDomain ? parsed : null;
  } catch {
    return null;
  }
}

function readJsonFile<T>(filePath: string, fallback: T): T {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, 'utf8');
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJsonFile(filePath: string, data: unknown): void {
  const resolved = path.resolve(filePath);
  if (!resolved.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid storage path');
  }
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(resolved, JSON.stringify(data, null, 2), 'utf8');
}

function hashSecret(value: string, saltHex: string): string {
  return crypto.scryptSync(value, Buffer.from(saltHex, 'hex'), 64).toString('hex');
}

function safeEqualText(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function hasEnvAdminCredentials(): boolean {
  return Boolean(
    process.env.OWNER_ADMIN_EMAIL?.trim() &&
      process.env.OWNER_ADMIN_PASSWORD?.trim() &&
      process.env.OWNER_ADMIN_PIN?.trim()
  );
}

function hasEnvOwnerPin(): boolean {
  return Boolean(process.env.OWNER_ADMIN_PIN?.trim());
}

function getDefaultOwnerEmail(): string {
  return (
    process.env.OWNER_ADMIN_EMAIL?.trim() ||
    process.env.VITE_OWNER_EMAIL?.trim() ||
    'hirus8794@gmail.com'
  ).toLowerCase();
}

function signOwnerToken(email: string): string {
  const payload = {
    role: 'OWNER_ADMIN',
    email,
    exp: Date.now() + 2 * 60 * 60 * 1000,
    jti: crypto.randomUUID(),
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sigB64 = crypto
    .createHmac('sha256', SESSION_SIGNING_SECRET)
    .update(payloadB64)
    .digest('base64url');
  return `${payloadB64}.${sigB64}`;
}

function verifyOwnerToken(token: string): { email: string } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SIGNING_SECRET)
    .update(payloadB64)
    .digest('base64url');
  if (!safeEqualText(sigB64, expectedSig)) return null;
  try {
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      role?: string;
      email?: string;
      exp?: number;
    };
    if (payload.role !== 'OWNER_ADMIN' || !payload.email || !payload.exp) return null;
    if (Date.now() > payload.exp) return null;
    return { email: payload.email };
  } catch {
    return null;
  }
}

function requireOwnerAuth(req: Request, res: Response, next: NextFunction): void {
  const authHeader = String(req.headers.authorization || '');
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    res.status(401).json({ error: 'Owner authentication required.' });
    return;
  }
  const verified = verifyOwnerToken(match[1].trim());
  if (!verified) {
    res.status(403).json({ error: 'Invalid or expired Owner session.' });
    return;
  }
  next();
}

let cachedFirebaseCerts: { certs: Record<string, string>; expiresAt: number } | null = null;

async function getFirebasePublicCerts(): Promise<Record<string, string>> {
  if (cachedFirebaseCerts && Date.now() < cachedFirebaseCerts.expiresAt) {
    return cachedFirebaseCerts.certs;
  }
  const res = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com',
    { signal: AbortSignal.timeout(6000) }
  );
  if (!res.ok) {
    throw new Error('Unable to fetch Firebase verification certificates.');
  }
  const certs = (await res.json()) as Record<string, string>;
  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Math.max(60, Number(maxAgeMatch[1])) : 3600;
  cachedFirebaseCerts = { certs, expiresAt: Date.now() + maxAgeSec * 1000 };
  return certs;
}

async function verifyFirebaseBearerToken(
  token: string
): Promise<{ uid: string; email?: string; emailVerified: boolean } | null> {
  if (!FIREBASE_PROJECT_ID) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')) as {
      alg?: string;
      kid?: string;
    };
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as {
      iss?: string;
      aud?: string;
      sub?: string;
      exp?: number;
      iat?: number;
      email?: string;
      email_verified?: boolean;
    };
    if (header.alg !== 'RS256' || !header.kid) return null;
    if (payload.aud !== FIREBASE_PROJECT_ID) return null;
    if (payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) return null;
    if (!payload.sub || typeof payload.sub !== 'string') return null;
    const nowSec = Math.floor(Date.now() / 1000);
    if (!payload.exp || payload.exp <= nowSec) return null;
    if (payload.iat && payload.iat > nowSec + 300) return null;

    const certs = await getFirebasePublicCerts();
    const certPem = certs[header.kid];
    if (!certPem) return null;

    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${parts[0]}.${parts[1]}`);
    const valid = verifier.verify(certPem, parts[2], 'base64url');
    if (!valid) return null;

    return {
      uid: payload.sub,
      email: payload.email,
      emailVerified: Boolean(payload.email_verified),
    };
  } catch {
    return null;
  }
}

async function verifyCallerUid(
  req: Request,
  claimedUid: string
): Promise<{ ok: boolean; status: number; error?: string; verifiedFirebase?: boolean }> {
  const uid = claimedUid.trim();
  if (!uid || !/^[a-zA-Z0-9_\-]{3,128}$/.test(uid)) {
    return { ok: false, status: 400, error: 'Invalid user identifier.' };
  }
  const authHeader = String(req.headers.authorization || '');
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (match) {
    const decoded = await verifyFirebaseBearerToken(match[1].trim());
    if (!decoded) {
      return { ok: false, status: 401, error: 'Invalid or expired authentication token.' };
    }
    if (decoded.uid !== uid) {
      return { ok: false, status: 403, error: 'Authenticated user does not match request uid.' };
    }
    return { ok: true, status: 200, verifiedFirebase: true };
  }
  if (uid.startsWith('local_') && isSandboxPaymentsAllowed()) {
    return { ok: true, status: 200, verifiedFirebase: false };
  }
  return {
    ok: false,
    status: 401,
    error: 'Authentication Bearer token required for account transactions.',
  };
}

function isProductionServer(): boolean {
  return process.env.NODE_ENV === 'production' || process.env.npm_lifecycle_event === 'start';
}

function isSandboxPaymentsAllowed(): boolean {
  if (String(process.env.ALLOW_SANDBOX_PAYMENTS || '').toLowerCase() === 'false') {
    return false;
  }
  if (isProductionServer() && String(process.env.ALLOW_SANDBOX_PAYMENTS || '').toLowerCase() !== 'true') {
    return false;
  }
  return true;
}

function signFulfillmentReceipt(params: {
  orderId: string;
  uid: string;
  coins: number;
  amountLkr: number;
  gateway: string;
  verifiedByGateway: boolean;
}): string {
  const payload = `${params.orderId}|${params.uid}|${params.coins}|${params.amountLkr.toFixed(2)}|${params.gateway}|${params.verifiedByGateway ? 'LIVE' : 'SANDBOX'}`;
  return crypto
    .createHmac('sha256', SESSION_SIGNING_SECRET)
    .update(payload)
    .digest('hex')
    .slice(0, 48);
}

function resolveAuthoritativeCoinPackage(params: {
  packageId?: string;
  coins?: number;
}): ServerCoinPackage | null {
  if (params.packageId) {
    const byId = SERVER_COIN_PACKAGES.find((p) => p.id === params.packageId);
    if (byId) return byId;
  }
  if (typeof params.coins === 'number') {
    const byCoins = SERVER_COIN_PACKAGES.find((p) => p.coins === Math.floor(params.coins!));
    if (byCoins) return byCoins;
  }
  return null;
}

function readPaymentOrders(): PaymentOrderRecord[] {
  return readJsonFile<PaymentOrderRecord[]>(PAYMENT_ORDERS_FILE, []);
}

function savePaymentOrder(order: PaymentOrderRecord): void {
  const all = readPaymentOrders();
  const idx = all.findIndex((o) => o.orderId === order.orderId);
  if (idx >= 0) {
    all[idx] = order;
  } else {
    all.unshift(order);
  }
  writeJsonFile(PAYMENT_ORDERS_FILE, all.slice(0, 1000));
}

function readVerifiedLedger(): VerifiedLedgerState {
  const parsed = readJsonFile<VerifiedLedgerState>(VERIFIED_LEDGER_FILE, {
    totalCoinSalesLkr: 0,
    totalBoostRevenueLkr: 0,
    totalVerifiedBadgeLkr: 0,
    totalPayoutFeesLkr: 0,
    transactions: [],
    settlements: [],
  });
  return {
    ...parsed,
    transactions: Array.isArray(parsed.transactions) ? parsed.transactions : [],
    settlements: Array.isArray(parsed.settlements) ? parsed.settlements : [],
  };
}

function markOrderPaidIdempotent(
  orderId: string,
  verifiedByGateway: boolean,
  gatewayRef?: string
): PaymentOrderRecord | null {
  const all = readPaymentOrders();
  const idx = all.findIndex(
    (o) => o.orderId === orderId || (gatewayRef && o.gatewaySessionId === gatewayRef)
  );
  if (idx === -1) return null;
  const existingOrder = all[idx];
  if (existingOrder.status === 'PAID' && existingOrder.fulfillmentSignature) {
    return existingOrder;
  }
  const sig = signFulfillmentReceipt({
    orderId: existingOrder.orderId,
    uid: existingOrder.uid,
    coins: existingOrder.coins,
    amountLkr: existingOrder.amountLkr,
    gateway: existingOrder.gateway,
    verifiedByGateway,
  });
  const paidOrder: PaymentOrderRecord = {
    ...existingOrder,
    status: 'PAID',
    verifiedByGateway,
    fulfillmentSignature: sig,
    verifiedAt: Date.now(),
  };
  all[idx] = paidOrder;
  writeJsonFile(PAYMENT_ORDERS_FILE, all.slice(0, 1000));

  const ledger = readVerifiedLedger();
  if (!ledger.transactions.some((tx) => tx.orderId === paidOrder.orderId)) {
    ledger.transactions.unshift({
      id: `vtx_${crypto.randomUUID().slice(0, 12)}`,
      orderId: paidOrder.orderId,
      uid: paidOrder.uid,
      purpose: paidOrder.purpose,
      coins: paidOrder.coins,
      amountUsd: paidOrder.amountUsd,
      amountLkr: paidOrder.amountLkr,
      gateway: paidOrder.gateway,
      verifiedByGateway,
      createdAt: Date.now(),
    });
    if (paidOrder.purpose === 'COIN_PURCHASE') {
      ledger.totalCoinSalesLkr = Number((ledger.totalCoinSalesLkr + paidOrder.amountLkr).toFixed(2));
    } else if (paidOrder.purpose === 'VIDEO_BOOST') {
      ledger.totalBoostRevenueLkr = Number(
        (ledger.totalBoostRevenueLkr + paidOrder.amountLkr).toFixed(2)
      );
    } else if (paidOrder.purpose === 'VERIFIED_BADGE') {
      ledger.totalVerifiedBadgeLkr = Number(
        (ledger.totalVerifiedBadgeLkr + paidOrder.amountLkr).toFixed(2)
      );
    }
    ledger.transactions = ledger.transactions.slice(0, 1000);
    writeJsonFile(VERIFIED_LEDGER_FILE, ledger);
  }
  return paidOrder;
}

async function getPayPalAccessToken(): Promise<{ accessToken: string; ppBase: string }> {
  const clientId = (process.env.PAYPAL_CLIENT_ID || '').trim();
  const clientSecret = (process.env.PAYPAL_CLIENT_SECRET || '').trim();
  if (!clientId || !clientSecret) {
    throw new Error('PayPal credentials are not configured.');
  }
  const ppBase =
    process.env.PAYPAL_ENV === 'live'
      ? 'https://api-m.paypal.com'
      : 'https://api-m.sandbox.paypal.com';
  const basicAuth = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
  const tokenRes = await fetch(`${ppBase}/v1/oauth2/token`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${basicAuth}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials',
    signal: AbortSignal.timeout(9000),
  });
  if (!tokenRes.ok) {
    throw new Error('PayPal OAuth2 authentication failed.');
  }
  const tokenData = (await tokenRes.json()) as { access_token?: string };
  if (!tokenData.access_token) {
    throw new Error('PayPal OAuth2 returned no access token.');
  }
  return { accessToken: tokenData.access_token, ppBase };
}

const LOCKOUT_MAX_ATTEMPTS = 3;
const LOCKOUT_DURATION_MS = 15 * 60 * 1000;
const verifyAttempts = new Map<string, { count: number; lockedUntil: number }>();

function getLockoutState(ip: string): { locked: boolean; lockedUntil: number; attemptsRemaining: number } {
  const now = Date.now();
  const entry = verifyAttempts.get(ip);
  if (!entry) {
    return { locked: false, lockedUntil: 0, attemptsRemaining: LOCKOUT_MAX_ATTEMPTS };
  }
  if (entry.lockedUntil > 0 && now < entry.lockedUntil) {
    return { locked: true, lockedUntil: entry.lockedUntil, attemptsRemaining: 0 };
  }
  if (entry.lockedUntil > 0 && now >= entry.lockedUntil) {
    verifyAttempts.delete(ip);
    return { locked: false, lockedUntil: 0, attemptsRemaining: LOCKOUT_MAX_ATTEMPTS };
  }
  return {
    locked: false,
    lockedUntil: 0,
    attemptsRemaining: Math.max(0, LOCKOUT_MAX_ATTEMPTS - entry.count),
  };
}

function recordFailedVerifyAttempt(ip: string): {
  locked: boolean;
  lockedUntil: number;
  attemptsRemaining: number;
} {
  const now = Date.now();
  const current = verifyAttempts.get(ip);
  const nextCount = (current && current.lockedUntil === 0 ? current.count : 0) + 1;
  if (nextCount >= LOCKOUT_MAX_ATTEMPTS) {
    const lockedUntil = now + LOCKOUT_DURATION_MS;
    verifyAttempts.set(ip, { count: nextCount, lockedUntil });
    return { locked: true, lockedUntil, attemptsRemaining: 0 };
  }
  verifyAttempts.set(ip, { count: nextCount, lockedUntil: 0 });
  return {
    locked: false,
    lockedUntil: 0,
    attemptsRemaining: LOCKOUT_MAX_ATTEMPTS - nextCount,
  };
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Stripe Webhook MUST receive raw Buffer body before express.json() parses it
  app.post(
    '/api/webhooks/stripe',
    express.raw({ type: 'application/json', limit: '256kb' }),
    (req, res) => {
      const webhookSecret = (process.env.STRIPE_WEBHOOK_SECRET || '').trim();
      if (!webhookSecret) {
        res.status(503).send('STRIPE_WEBHOOK_SECRET is not configured.');
        return;
      }
      const sigHeader = String(req.headers['stripe-signature'] || '');
      const parts = sigHeader.split(',').reduce<Record<string, string>>((acc, part) => {
        const [k, v] = part.split('=');
        if (k && v) acc[k.trim()] = v.trim();
        return acc;
      }, {});
      const timestamp = Number(parts.t);
      const signatureV1 = parts.v1 || '';
      const rawBody = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '';
      if (
        !Number.isFinite(timestamp) ||
        Math.abs(Math.floor(Date.now() / 1000) - timestamp) > 300 ||
        !signatureV1 ||
        !rawBody
      ) {
        res.status(400).send('Invalid Stripe webhook signature timestamp or body.');
        return;
      }
      const expectedSig = crypto
        .createHmac('sha256', webhookSecret)
        .update(`${timestamp}.${rawBody}`)
        .digest('hex');
      if (!safeEqualText(expectedSig, signatureV1)) {
        res.status(400).send('Invalid Stripe webhook signature.');
        return;
      }
      try {
        const evt = JSON.parse(rawBody) as {
          type?: string;
          data?: {
            object?: {
              id?: string;
              payment_status?: string;
              metadata?: { orderId?: string };
            };
          };
        };
        if (
          evt.type === 'checkout.session.completed' &&
          evt.data?.object?.payment_status === 'paid'
        ) {
          const orderId = evt.data.object.metadata?.orderId || '';
          const sessionId = evt.data.object.id || '';
          if (orderId || sessionId) {
            markOrderPaidIdempotent(orderId, true, sessionId);
          }
        }
        res.json({ received: true });
      } catch {
        res.status(400).send('Malformed webhook payload.');
      }
    }
  );

  const jsonParser = express.json({ limit: '1mb' });

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  app.use(
    '/uploads',
    express.static(UPLOADS_DIR, {
      maxAge: '1d',
      fallthrough: true,
    })
  );

  // Music Search API (iTunes Public API)
  app.get('/api/music/search', async (req, res) => {
    const rawQuery = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const category =
      typeof req.query.category === 'string' ? req.query.category.trim().toLowerCase() : 'all';

    const categoryTerm = CATEGORY_DEFAULT_TERMS[category] || '';
    const searchTerm = rawQuery
      ? category !== 'all' && category !== 'trending' && !rawQuery.toLowerCase().includes(category)
        ? `${rawQuery} ${category}`
        : rawQuery
      : categoryTerm || 'trending hits';

    try {
      const url = `https://itunes.apple.com/search?term=${encodeURIComponent(
        searchTerm
      )}&media=music&entity=song&limit=25`;
      const response = await fetch(url, {
        headers: { 'User-Agent': 'SL-TIKTOK-Web/1.0' },
        signal: AbortSignal.timeout(8000),
      });

      if (!response.ok) {
        res.status(502).json({ error: 'Music search provider unavailable.', tracks: [] });
        return;
      }

      const data = (await response.json()) as { results?: ITunesResultItem[] };
      const tracks = (data.results || [])
        .filter((item) => Boolean(item.previewUrl && item.trackName))
        .map((item) => ({
          id: String(item.trackId || crypto.randomUUID()),
          title: (item.trackName || 'Unknown Track').slice(0, 80),
          artist: (item.artistName || 'Unknown Artist').slice(0, 60),
          album: (item.collectionName || '').slice(0, 80),
          coverUrl: (item.artworkUrl100 || '').replace('100x100bb', '300x300bb'),
          previewUrl: item.previewUrl || '',
          durationMs: item.trackTimeMillis || 30000,
          genre: item.primaryGenreName || 'Music',
        }));

      res.json({ tracks, query: searchTerm });
    } catch {
      res.status(502).json({ error: 'Unable to reach music catalog.', tracks: [] });
    }
  });

  // Raw media upload
  app.post(
    '/api/media/upload',
    (req, res, next) => {
      express.raw({
        type: () => true,
        limit: '30mb',
      })(req, res, (err) => {
        if (err) {
          const status = (err as { status?: number }).status || 400;
          res.status(status).json({
            error:
              status === 413
                ? 'Video file exceeds the 30 MB server limit.'
                : 'Invalid media upload payload.',
          });
          return;
        }
        next();
      });
    },
    (req, res) => {
      try {
        const contentTypeHeader = String(req.headers['content-type'] || '')
          .split(';')[0]
          .trim()
          .toLowerCase();
        const ext =
          ALLOWED_MIME_EXT[contentTypeHeader] ||
          (contentTypeHeader.startsWith('video/')
            ? '.mp4'
            : contentTypeHeader.startsWith('audio/')
            ? '.webm'
            : contentTypeHeader.startsWith('image/')
            ? '.jpg'
            : null);
        if (!ext) {
          res.status(400).json({ error: 'Unsupported media format.' });
          return;
        }
        const buffer = req.body as Buffer;
        if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
          res.status(400).json({ error: 'Empty media payload.' });
          return;
        }
        const safeName = `${crypto.randomUUID()}${ext}`;
        const destPath = path.resolve(UPLOADS_DIR, safeName);
        if (!destPath.startsWith(UPLOADS_DIR + path.sep)) {
          res.status(400).json({ error: 'Invalid upload destination.' });
          return;
        }
        fs.writeFileSync(destPath, buffer);
        res.status(201).json({ url: `/uploads/${safeName}`, size: buffer.length });
      } catch {
        res.status(500).json({ error: 'Failed to store uploaded media.' });
      }
    }
  );

  // Original TikTok Video URL Resolver
  app.post('/api/tiktok/resolve', jsonParser, async (req, res) => {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    const parsedUrl = isPublicHostnameAllowed(rawUrl);
    if (!parsedUrl) {
      res.status(400).json({
        error: 'Please enter a valid https:// TikTok video URL (e.g. https://www.tiktok.com/@user/video/...).',
      });
      return;
    }

    let title = '';
    let authorName = '';
    let thumbnailUrl = '';
    let musicTitle = '';
    let localVideoUrl = '';

    // 1) Try TikTok official oEmbed API for verified metadata
    try {
      const oembedRes = await fetch(
        `https://www.tiktok.com/oembed?url=${encodeURIComponent(parsedUrl.toString())}`,
        { signal: AbortSignal.timeout(6000) }
      );
      if (oembedRes.ok) {
        const oData = (await oembedRes.json()) as {
          title?: string;
          author_name?: string;
          author_unique_id?: string;
          thumbnail_url?: string;
        };
        title = (oData.title || '').slice(0, 300);
        authorName = (oData.author_unique_id || oData.author_name || '').slice(0, 60);
        thumbnailUrl = (oData.thumbnail_url || '').slice(0, 500);
      }
    } catch {
      // Continue to resolver fallback
    }

    // 2) Try TikWM public API for direct watermark-free MP4 stream
    try {
      const tikwmRes = await fetch(
        `https://www.tikwm.com/api/?url=${encodeURIComponent(parsedUrl.toString())}`,
        { signal: AbortSignal.timeout(9000) }
      );
      if (tikwmRes.ok) {
        const tJson = (await tikwmRes.json()) as {
          code?: number;
          data?: {
            title?: string;
            cover?: string;
            play?: string;
            hdplay?: string;
            music_info?: { title?: string; author?: string };
            author?: { unique_id?: string; nickname?: string };
          };
        };
        const d = tJson.data;
        if (tJson.code === 0 && d) {
          if (!title && d.title) title = d.title.slice(0, 300);
          if (!authorName && (d.author?.unique_id || d.author?.nickname)) {
            authorName = String(d.author.unique_id || d.author.nickname).slice(0, 60);
          }
          if (!thumbnailUrl && d.cover) thumbnailUrl = d.cover.slice(0, 500);
          if (d.music_info?.title) {
            musicTitle = d.music_info.author
              ? `${d.music_info.title} · ${d.music_info.author}`
              : d.music_info.title;
          }

          const candidateMediaUrl = d.hdplay || d.play || '';
          const safeMediaUrl = isPublicHostnameAllowed(candidateMediaUrl);
          if (safeMediaUrl) {
            const videoResp = await fetch(safeMediaUrl.toString(), {
              signal: AbortSignal.timeout(15000),
            });
            if (videoResp.ok) {
              const arrayBuf = await videoResp.arrayBuffer();
              if (arrayBuf.byteLength > 0 && arrayBuf.byteLength <= 25 * 1024 * 1024) {
                const safeName = `${crypto.randomUUID()}.mp4`;
                const destPath = path.resolve(UPLOADS_DIR, safeName);
                if (destPath.startsWith(UPLOADS_DIR + path.sep)) {
                  fs.writeFileSync(destPath, Buffer.from(arrayBuf));
                  localVideoUrl = `/uploads/${safeName}`;
                }
              }
            }
          }
        }
      }
    } catch {
      // Metadata-only fallback if CDN download fails
    }

    if (!localVideoUrl && !title && !thumbnailUrl) {
      res.status(422).json({
        error:
          'Could not extract this TikTok video automatically. Download the MP4 file to your device and upload it below.',
      });
      return;
    }

    res.json({
      ok: true,
      videoUrl: localVideoUrl || null,
      metadataOnly: !localVideoUrl,
      title,
      authorName,
      thumbnailUrl,
      musicTitle,
    });
  });

  // Shared Cross-Device Public Videos Feed (allows anyone to upload & everyone to watch)
  app.get('/api/videos', (req, res) => {
    const maxItems = Math.min(200, Math.max(1, Number(req.query.limit || 60)));
    const creatorId = typeof req.query.creatorId === 'string' ? req.query.creatorId.trim() : '';
    const all = readJsonFile<SharedVideoRecord[]>(SHARED_VIDEOS_FILE, []);
    const filtered = all
      .filter((v) => v && v.status === 'ACTIVE')
      .filter((v) => (creatorId ? v.creatorId === creatorId : v.visibility === 'PUBLIC'))
      .sort((a, b) => Number(b.createdAtMs || 0) - Number(a.createdAtMs || 0))
      .slice(0, maxItems);
    res.json({ videos: filtered });
  });

  app.post('/api/videos', jsonParser, (req, res) => {
    const body = req.body || {};
    const id = typeof body.id === 'string' ? body.id.trim().slice(0, 128) : '';
    const creatorId = typeof body.creatorId === 'string' ? body.creatorId.trim().slice(0, 128) : '';
    const creatorUsername =
      typeof body.creatorUsername === 'string' && body.creatorUsername.trim().length >= 2
        ? body.creatorUsername.trim().slice(0, 32)
        : 'sl_creator';
    const videoUrl = typeof body.videoUrl === 'string' ? body.videoUrl.trim() : '';
    const thumbnailUrl = typeof body.thumbnailUrl === 'string' ? body.thumbnailUrl.trim() : '';

    if (!id || !/^[a-zA-Z0-9_\-]{4,128}$/.test(id) || !creatorId || !isSafeSharedMediaRef(videoUrl)) {
      res.status(400).json({ error: 'Invalid shared video payload or media reference.' });
      return;
    }

    const visibility =
      body.visibility === 'PRIVATE' || body.visibility === 'FRIENDS' ? body.visibility : 'PUBLIC';
    const safeThumb = isSafeSharedMediaRef(thumbnailUrl)
      ? thumbnailUrl
      : '/src/assets/images/sl_colombo_night_1796749677863.jpg';
    const safeAvatar =
      typeof body.creatorAvatarUrl === 'string' && isSafeSharedMediaRef(body.creatorAvatarUrl)
        ? body.creatorAvatarUrl.trim()
        : '/src/assets/images/sl_creator_avatar_1796749679195.jpg';

    const record: SharedVideoRecord = {
      id,
      creatorId,
      creatorUsername,
      creatorAvatarUrl: safeAvatar,
      videoUrl: videoUrl.slice(0, 1024),
      thumbnailUrl: safeThumb.slice(0, 512),
      caption: typeof body.caption === 'string' ? body.caption.trim().slice(0, 500) : '',
      hashtags: Array.isArray(body.hashtags)
        ? body.hashtags.filter((h: unknown): h is string => typeof h === 'string').slice(0, 10)
        : [],
      soundTitle:
        typeof body.soundTitle === 'string' && body.soundTitle.trim()
          ? body.soundTitle.trim().slice(0, 120)
          : `Original Sound - @${creatorUsername}`,
      soundUrl:
        typeof body.soundUrl === 'string' && body.soundUrl.startsWith('https://')
          ? body.soundUrl.slice(0, 1024)
          : undefined,
      soundCoverUrl:
        typeof body.soundCoverUrl === 'string' && isSafeSharedMediaRef(body.soundCoverUrl)
          ? body.soundCoverUrl.slice(0, 512)
          : undefined,
      templateId: typeof body.templateId === 'string' ? body.templateId.slice(0, 128) : undefined,
      templateName: typeof body.templateName === 'string' ? body.templateName.slice(0, 80) : undefined,
      templateType:
        body.templateType === 'APP' || body.templateType === 'CAPCUT' || body.templateType === 'NONE'
          ? body.templateType
          : undefined,
      slideUrls: Array.isArray(body.slideUrls)
        ? body.slideUrls.filter((u: unknown): u is string => typeof u === 'string' && isSafeSharedMediaRef(u)).slice(0, 10)
        : undefined,
      capcutTemplateUrl:
        typeof body.capcutTemplateUrl === 'string' && body.capcutTemplateUrl.startsWith('https://')
          ? body.capcutTemplateUrl.slice(0, 512)
          : undefined,
      textOverlay: typeof body.textOverlay === 'string' ? body.textOverlay.trim().slice(0, 140) : undefined,
      textOverlayPos:
        body.textOverlayPos === 'top' || body.textOverlayPos === 'bottom' || body.textOverlayPos === 'center'
          ? body.textOverlayPos
          : undefined,
      stickers: Array.isArray(body.stickers)
        ? body.stickers.filter((s: unknown): s is string => typeof s === 'string').slice(0, 10)
        : undefined,
      filterName: typeof body.filterName === 'string' ? body.filterName.slice(0, 32) : undefined,
      allowComments: typeof body.allowComments === 'boolean' ? body.allowComments : true,
      allowDuetStitch: typeof body.allowDuetStitch === 'boolean' ? body.allowDuetStitch : true,
      muteOriginalAudio: typeof body.muteOriginalAudio === 'boolean' ? body.muteOriginalAudio : false,
      originalAudioVolume:
        typeof body.originalAudioVolume === 'number'
          ? Math.max(0, Math.min(100, Math.round(body.originalAudioVolume)))
          : undefined,
      soundVolume:
        typeof body.soundVolume === 'number'
          ? Math.max(0, Math.min(100, Math.round(body.soundVolume)))
          : undefined,
      trimStartSec:
        typeof body.trimStartSec === 'number'
          ? Math.max(0, Math.min(600, body.trimStartSec))
          : undefined,
      trimEndSec:
        typeof body.trimEndSec === 'number'
          ? Math.max(0, Math.min(600, body.trimEndSec))
          : undefined,
      durationMs: Math.min(600000, Math.max(1000, Math.round(Number(body.durationMs || 15000)))),
      viewsCount: 0,
      likesCount: 0,
      dislikesCount: 0,
      commentsCount: 0,
      savesCount: 0,
      visibility,
      status: 'ACTIVE',
      createdAtMs: Date.now(),
    };

    const existing = readJsonFile<SharedVideoRecord[]>(SHARED_VIDEOS_FILE, []);
    const duplicate = existing.find((v) => v.id === record.id);
    if (duplicate) {
      res.status(200).json({ video: duplicate });
      return;
    }

    const next = [record, ...existing].slice(0, 250);
    writeJsonFile(SHARED_VIDEOS_FILE, next);
    res.status(201).json({ video: record });
  });

  app.post('/api/videos/:id/view', (req, res) => {
    const id = req.params.id;
    const existing = readJsonFile<SharedVideoRecord[]>(SHARED_VIDEOS_FILE, []);
    const idx = existing.findIndex((v) => v.id === id);
    if (idx === -1) {
      res.status(404).json({ ok: false });
      return;
    }
    existing[idx] = {
      ...existing[idx],
      viewsCount: Number(existing[idx].viewsCount || 0) + 1,
    };
    writeJsonFile(SHARED_VIDEOS_FILE, existing);
    res.json({ ok: true, viewsCount: existing[idx].viewsCount });
  });

  app.delete('/api/videos/:id', jsonParser, async (req, res) => {
    const id = req.params.id;
    const existing = readJsonFile<SharedVideoRecord[]>(SHARED_VIDEOS_FILE, []);
    const target = existing.find((v) => v.id === id);
    if (!target) {
      res.json({ ok: true });
      return;
    }
    const authHeader = String(req.headers.authorization || '');
    const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
    let authorized = false;
    if (bearerMatch) {
      const token = bearerMatch[1].trim();
      if (verifyOwnerToken(token)) {
        authorized = true;
      } else {
        const fb = await verifyFirebaseBearerToken(token);
        if (fb && fb.uid === target.creatorId) {
          authorized = true;
        }
      }
    }
    const claimedCreatorId = String(req.body?.creatorId || req.query.creatorId || '').trim();
    if (claimedCreatorId && claimedCreatorId === target.creatorId) {
      authorized = true;
    }
    if (!authorized) {
      res.status(403).json({ error: 'Only the video creator can delete this video.' });
      return;
    }
    writeJsonFile(
      SHARED_VIDEOS_FILE,
      existing.filter((v) => v.id !== id)
    );
    res.json({ ok: true });
  });

  // Original TikTok Trending Feed (LK region)
  app.get('/api/tiktok/trending', async (_req, res) => {
    try {
      const resp = await fetch('https://www.tikwm.com/api/feed/list?region=LK&count=16', {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: AbortSignal.timeout(9000),
      });
      if (!resp.ok) {
        res.status(502).json({ videos: [] });
        return;
      }
      const json = (await resp.json()) as { code?: number; data?: TikwmRawVideo[] };
      const videos = Array.isArray(json.data)
        ? json.data.map(mapTikwmVideo).filter((v): v is MappedTikTokVideo => v !== null)
        : [];
      res.json({ videos });
    } catch {
      res.status(502).json({ videos: [] });
    }
  });

  // Original TikTok Search (Videos + People / Creators + Pasted URL)
  app.get('/api/tiktok/search', async (req, res) => {
    const rawQ = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (!rawQ) {
      try {
        const resp = await fetch('https://www.tikwm.com/api/feed/list?region=LK&count=12', {
          headers: { 'User-Agent': 'Mozilla/5.0' },
          signal: AbortSignal.timeout(8000),
        });
        const json = resp.ok ? ((await resp.json()) as { data?: TikwmRawVideo[] }) : { data: [] };
        const videos = Array.isArray(json.data)
          ? json.data.map(mapTikwmVideo).filter((v): v is MappedTikTokVideo => v !== null)
          : [];
        res.json({ videos, users: [], query: '' });
        return;
      } catch {
        res.json({ videos: [], users: [], query: '' });
        return;
      }
    }

    const directTikTokUrl = isPublicHostnameAllowed(rawQ);
    if (directTikTokUrl && directTikTokUrl.hostname.includes('tiktok.com')) {
      try {
        const resp = await fetch(
          `https://www.tikwm.com/api/?url=${encodeURIComponent(directTikTokUrl.toString())}`,
          { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(9000) }
        );
        const json = resp.ok ? ((await resp.json()) as { code?: number; data?: TikwmRawVideo }) : {};
        const mapped = json.code === 0 && json.data ? mapTikwmVideo(json.data) : null;
        const users: MappedTikTokUser[] = mapped
          ? [
              {
                uid: `tt_user_${mapped.authorId}`,
                username: mapped.authorUsername,
                displayName: mapped.authorDisplayName,
                avatarUrl: mapped.authorAvatarUrl,
                bio: 'TikTok Creator',
                verified: false,
                followersCount: 0,
                likesCount: mapped.likesCount,
                videoCount: 1,
                tiktokProfileUrl: `https://www.tiktok.com/@${encodeURIComponent(mapped.authorUsername)}`,
              },
            ]
          : [];
        res.json({ videos: mapped ? [mapped] : [], users, query: rawQ });
        return;
      } catch {
        res.json({ videos: [], users: [], query: rawQ });
        return;
      }
    }

    const cleanKeyword = rawQ.replace(/^[#@]+/, '').trim();
    const compactTag = cleanKeyword.replace(/\s+/g, '').toLowerCase();
    const firstWord = cleanKeyword.split(/\s+/)[0]?.toLowerCase() || compactTag;

    const [usersOutcome, challengeOutcome] = await Promise.all([
      fetch(
        `https://www.tikwm.com/api/user/search?keywords=${encodeURIComponent(cleanKeyword)}&count=12`,
        { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(8500) }
      )
        .then(async (r) => (r.ok ? r.json() : null))
        .catch(() => null),
      fetch(
        `https://www.tikwm.com/api/challenge/search?keywords=${encodeURIComponent(compactTag || cleanKeyword)}&count=4`,
        { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(8500) }
      )
        .then(async (r) => (r.ok ? r.json() : null))
        .catch(() => null),
    ]);

    const rawUserList = (usersOutcome as {
      data?: {
        user_list?: Array<{
          user?: {
            id?: string;
            uniqueId?: string;
            nickname?: string;
            avatarLarger?: string;
            avatarMedium?: string;
            signature?: string;
            verified?: boolean;
          };
          stats?: {
            followerCount?: number;
            heartCount?: number;
            videoCount?: number;
          };
        }>;
      };
    } | null)?.data?.user_list;

    const users: MappedTikTokUser[] = Array.isArray(rawUserList)
      ? rawUserList
          .filter((item) => item?.user?.uniqueId)
          .map((item) => {
            const u = item.user!;
            const uname = String(u.uniqueId || '').slice(0, 48);
            return {
              uid: `tt_user_${String(u.id || uname).slice(0, 64)}`,
              username: uname,
              displayName: String(u.nickname || uname).slice(0, 64),
              avatarUrl: pickAllowedHttpsUrl(u.avatarLarger || u.avatarMedium),
              bio: String(u.signature || '').slice(0, 180),
              verified: Boolean(u.verified),
              followersCount: Math.max(0, Number(item.stats?.followerCount || 0)),
              likesCount: Math.max(0, Number(item.stats?.heartCount || 0)),
              videoCount: Math.max(0, Number(item.stats?.videoCount || 0)),
              tiktokProfileUrl: `https://www.tiktok.com/@${encodeURIComponent(uname)}`,
            };
          })
      : [];

    let challenges =
      ((challengeOutcome as {
        data?: { challenge_list?: Array<{ id?: string; cha_name?: string }> };
      } | null)?.data?.challenge_list || []);

    if (challenges.length === 0 && firstWord && firstWord !== compactTag) {
      try {
        const retryRes = await fetch(
          `https://www.tikwm.com/api/challenge/search?keywords=${encodeURIComponent(firstWord)}&count=3`,
          { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(7000) }
        );
        if (retryRes.ok) {
          const retryJson = (await retryRes.json()) as {
            data?: { challenge_list?: Array<{ id?: string; cha_name?: string }> };
          };
          challenges = retryJson.data?.challenge_list || [];
        }
      } catch {
        // Ignore fallback error
      }
    }

    const challengePosts = await Promise.all(
      challenges
        .map((c) => String(c.id || '').trim())
        .filter(Boolean)
        .slice(0, 2)
        .map((cid) =>
          fetch(
            `https://www.tikwm.com/api/challenge/posts?challenge_id=${encodeURIComponent(cid)}&count=12`,
            { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(8500) }
          )
            .then(async (r) => (r.ok ? r.json() : null))
            .catch(() => null)
        )
    );

    const videoMap = new Map<string, MappedTikTokVideo>();
    for (const payload of challengePosts) {
      const list = (payload as { data?: { videos?: TikwmRawVideo[] } } | null)?.data?.videos;
      if (Array.isArray(list)) {
        for (const rawVid of list) {
          const mapped = mapTikwmVideo(rawVid);
          if (mapped && !videoMap.has(mapped.id)) {
            videoMap.set(mapped.id, mapped);
          }
        }
      }
    }

    // Fallback to matching trending LK feed clips if hashtag search returned zero videos
    if (videoMap.size === 0) {
      try {
        const trRes = await fetch('https://www.tikwm.com/api/feed/list?region=LK&count=20', {
          headers: { 'User-Agent': 'Mozilla/5.0' },
          signal: AbortSignal.timeout(8000),
        });
        if (trRes.ok) {
          const trJson = (await trRes.json()) as { data?: TikwmRawVideo[] };
          const terms = cleanKeyword.toLowerCase().split(/\s+/).filter(Boolean);
          for (const rawVid of trJson.data || []) {
            const mapped = mapTikwmVideo(rawVid);
            if (!mapped) continue;
            const hay = `${mapped.title} ${mapped.authorUsername} ${mapped.authorDisplayName} ${mapped.musicTitle}`.toLowerCase();
            if (terms.some((t) => hay.includes(t))) {
              videoMap.set(mapped.id, mapped);
            }
          }
        }
      } catch {
        // Ignore
      }
    }

    res.json({
      videos: Array.from(videoMap.values()).slice(0, 24),
      users: users.slice(0, 15),
      query: rawQ,
    });
  });

  // SSRF-Protected Stream & Download Proxy for Original TikTok Video / Audio
  app.get('/api/tiktok/stream', async (req, res) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    const parsedUrl = isPublicHostnameAllowed(rawUrl);
    if (!parsedUrl) {
      res.status(400).json({ error: 'Invalid or disallowed TikTok media URL.' });
      return;
    }

    const wantDownload = req.query.download === '1' || req.query.download === 'true';
    const rawName = typeof req.query.filename === 'string' ? req.query.filename : 'sltiktok_video.mp4';
    const safeFilename = rawName.replace(/[^a-zA-Z0-9._\-]/g, '_').slice(0, 96) || 'sltiktok_video.mp4';

    try {
      const upstreamHeaders: Record<string, string> = {
        'User-Agent': 'Mozilla/5.0',
        Referer: 'https://www.tiktok.com/',
      };
      if (typeof req.headers.range === 'string' && req.headers.range.startsWith('bytes=')) {
        upstreamHeaders.Range = req.headers.range;
      }

      const upstream = await fetch(parsedUrl.toString(), {
        headers: upstreamHeaders,
        signal: AbortSignal.timeout(25000),
      });

      if (!upstream.ok && upstream.status !== 206) {
        res.status(502).json({ error: 'Unable to stream TikTok video right now.' });
        return;
      }

      const contentType = upstream.headers.get('content-type') || 'video/mp4';
      const contentLength = upstream.headers.get('content-length');
      const contentRange = upstream.headers.get('content-range');
      const acceptRanges = upstream.headers.get('accept-ranges') || 'bytes';

      res.status(upstream.status);
      res.setHeader('Content-Type', contentType);
      res.setHeader('Accept-Ranges', acceptRanges);
      res.setHeader('Cache-Control', 'public, max-age=300');
      if (contentLength) res.setHeader('Content-Length', contentLength);
      if (contentRange) res.setHeader('Content-Range', contentRange);
      if (wantDownload) {
        res.setHeader('Content-Disposition', `attachment; filename="${safeFilename}"`);
      }

      if (!upstream.body) {
        res.end();
        return;
      }

      const nodeStream = Readable.fromWeb(upstream.body as unknown as NodeWebReadableStream);
      nodeStream.on('error', () => {
        if (!res.headersSent) res.status(502).end();
        else res.end();
      });
      nodeStream.pipe(res);
    } catch {
      if (!res.headersSent) {
        res.status(502).json({ error: 'TikTok media stream timed out.' });
      }
    }
  });

  // Public Monetization Rates (non-sensitive platform config)
  app.get('/api/monetization/rates', (_req, res) => {
    const cfg = { ...DEFAULT_PLATFORM_CONFIG, ...readJsonFile(PLATFORM_CONFIG_FILE, {}) };
    res.json({
      creatorRewardsUsdPer1kViews: cfg.creatorRewardsUsdPer1kViews,
      diamondUsdValue: cfg.diamondUsdValue,
      usdToLkrRate: cfg.usdToLkrRate,
      minWithdrawDiamonds: cfg.minWithdrawDiamonds,
      adsGlobalEnabled: cfg.adsGlobalEnabled,
      adsRevenueSharePct: cfg.adsRevenueSharePct,
    });
  });

  // Creator Payout Requests (Caller Authenticated + Server Persisted)
  app.get('/api/payouts/mine', async (req, res) => {
    const uid = typeof req.query.uid === 'string' ? req.query.uid.trim() : '';
    const authCheck = await verifyCallerUid(req, uid);
    if (!authCheck.ok) {
      res.status(authCheck.status).json({ error: authCheck.error });
      return;
    }
    const all = readJsonFile<PayoutRecord[]>(PAYOUTS_FILE, []);
    res.json({ payouts: all.filter((p) => p.uid === uid) });
  });

  app.post('/api/payouts', jsonParser, async (req, res) => {
    const { id, uid, username, amountDiamonds, method, destinationLabel } = req.body || {};
    if (
      typeof uid !== 'string' ||
      !uid.trim() ||
      typeof username !== 'string' ||
      !username.trim() ||
      typeof method !== 'string' ||
      !method.trim() ||
      typeof destinationLabel !== 'string' ||
      !destinationLabel.trim()
    ) {
      res.status(400).json({ error: 'Invalid payout request fields.' });
      return;
    }

    const authCheck = await verifyCallerUid(req, uid);
    if (!authCheck.ok) {
      res.status(authCheck.status).json({ error: authCheck.error });
      return;
    }

    const cfg = { ...DEFAULT_PLATFORM_CONFIG, ...readJsonFile(PLATFORM_CONFIG_FILE, {}) };
    const diamonds = Math.floor(Number(amountDiamonds));
    if (!Number.isFinite(diamonds) || diamonds < cfg.minWithdrawDiamonds) {
      res.status(400).json({
        error: `Minimum withdrawal threshold is ${cfg.minWithdrawDiamonds} Diamonds.`,
      });
      return;
    }

    const amountUsd = Number((diamonds * cfg.diamondUsdValue).toFixed(2));
    const amountLkr = Number((amountUsd * cfg.usdToLkrRate).toFixed(2));
    const safeId =
      typeof id === 'string' && /^pay_[a-zA-Z0-9_\-]{4,80}$/.test(id.trim())
        ? id.trim()
        : `pay_${crypto.randomUUID().slice(0, 12)}`;

    const all = readJsonFile<PayoutRecord[]>(PAYOUTS_FILE, []);
    const existing = all.find((p) => p.id === safeId);
    if (existing) {
      res.status(200).json({ payout: existing });
      return;
    }

    const record: PayoutRecord = {
      id: safeId,
      uid: uid.trim().slice(0, 128),
      username: username.trim().slice(0, 64),
      amountDiamonds: diamonds,
      amountUsd,
      amountLkr,
      method: method.trim().slice(0, 40),
      destinationLabel: destinationLabel.trim().slice(0, 160),
      status: 'PENDING',
      createdAt: Date.now(),
    };

    all.unshift(record);
    writeJsonFile(PAYOUTS_FILE, all.slice(0, 500));
    res.status(201).json({ payout: record });
  });

  // Owner Admin Authentication Status & Verification (No hardcoded fallback PIN)
  app.get('/api/admin/status', (req, res) => {
    const envConfigured = hasEnvAdminCredentials();
    const pinEnvConfigured = hasEnvOwnerPin();
    const passwordEnvConfigured = Boolean(process.env.OWNER_ADMIN_PASSWORD?.trim());
    const claimedRecord = readJsonFile<AdminAuthRecord | null>(ADMIN_AUTH_FILE, null);
    const claimed = Boolean(claimedRecord?.pinHash);
    const lock = getLockoutState(req.ip || 'unknown');
    res.json({
      envConfigured: envConfigured || pinEnvConfigured,
      pinEnvConfigured,
      passwordEnvConfigured,
      defaultPinActive: false,
      needsClaim: !pinEnvConfigured && !claimed,
      claimed,
      defaultOwnerEmail: getDefaultOwnerEmail(),
      locked: lock.locked,
      lockedUntil: lock.lockedUntil,
      attemptsRemaining: lock.attemptsRemaining,
    });
  });

  app.post('/api/admin/claim', jsonParser, (req, res) => {
    const clientIp = req.ip || 'unknown';
    const lock = getLockoutState(clientIp);
    if (lock.locked) {
      res.status(423).json({
        error: 'Security lockout active after 3 failed attempts. Try again later.',
        lockedUntil: lock.lockedUntil,
        attemptsRemaining: 0,
      });
      return;
    }

    if (hasEnvAdminCredentials() || hasEnvOwnerPin()) {
      res.status(403).json({
        error: 'Owner PIN is already configured via environment secrets.',
      });
      return;
    }
    const existing = readJsonFile<AdminAuthRecord | null>(ADMIN_AUTH_FILE, null);
    if (existing?.pinHash) {
      res.status(403).json({ error: 'Owner account has already been claimed.' });
      return;
    }

    const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const email = rawEmail || getDefaultOwnerEmail();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const pin = typeof req.body?.pin === 'string' ? req.body.pin.trim() : '';

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Enter a valid Master Owner email address.' });
      return;
    }
    if (password.length > 0 && password.length < 6) {
      res.status(400).json({ error: 'Owner password must be at least 6 characters (or leave blank for PIN-only).' });
      return;
    }
    if (!/^\d{6}$/.test(pin)) {
      res.status(400).json({ error: 'Owner Security PIN must be exactly 6 digits.' });
      return;
    }

    const passwordSalt = password ? crypto.randomBytes(16).toString('hex') : '';
    const pinSalt = crypto.randomBytes(16).toString('hex');
    const record: AdminAuthRecord = {
      email,
      passwordSalt,
      passwordHash: password ? hashSecret(password, passwordSalt) : '',
      pinSalt,
      pinHash: hashSecret(pin, pinSalt),
      claimedAt: Date.now(),
    };

    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(ADMIN_AUTH_FILE, JSON.stringify(record, null, 2), {
        encoding: 'utf8',
        flag: 'wx',
      });
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === 'EEXIST') {
        res.status(409).json({ error: 'Owner account has already been claimed.' });
      } else {
        res.status(500).json({ error: 'Failed to initialize Owner security record.' });
      }
      return;
    }

    verifyAttempts.delete(clientIp);
    const token = signOwnerToken(email);
    res.status(201).json({ token, email });
  });

  app.post('/api/admin/verify', jsonParser, (req, res) => {
    const clientIp = req.ip || 'unknown';
    const lock = getLockoutState(clientIp);
    if (lock.locked) {
      res.status(423).json({
        error: 'Too many failed attempts. Owner vault locked for 15 minutes.',
        lockedUntil: lock.lockedUntil,
        attemptsRemaining: 0,
      });
      return;
    }

    const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const email = rawEmail || getDefaultOwnerEmail();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const pin = typeof req.body?.pin === 'string' ? req.body.pin.trim() : '';
    const firebaseVerified = Boolean(req.body?.firebaseVerified);

    if (!/^\d{6}$/.test(pin)) {
      const fail = recordFailedVerifyAttempt(clientIp);
      res.status(fail.locked ? 423 : 400).json({
        error: fail.locked
          ? 'Locked out after 3 failed attempts. Try again in 15 minutes.'
          : `6-digit Owner Security PIN is required. (${fail.attemptsRemaining} attempts left)`,
        attemptsRemaining: fail.attemptsRemaining,
        lockedUntil: fail.lockedUntil || null,
      });
      return;
    }

    if (hasEnvOwnerPin()) {
      const envEmail = (process.env.OWNER_ADMIN_EMAIL || getDefaultOwnerEmail()).trim().toLowerCase();
      const envPass = process.env.OWNER_ADMIN_PASSWORD || '';
      const envPin = String(process.env.OWNER_ADMIN_PIN).trim();
      const emailMatches = !process.env.OWNER_ADMIN_EMAIL?.trim() || safeEqualText(email, envEmail);
      const passwordMatches =
        !envPass.trim() || firebaseVerified || (Boolean(password) && safeEqualText(password, envPass));
      const pinMatches = safeEqualText(pin, envPin);
      const valid = emailMatches && passwordMatches && pinMatches;

      if (!valid) {
        const fail = recordFailedVerifyAttempt(clientIp);
        res.status(fail.locked ? 423 : 403).json({
          error: fail.locked
            ? 'Locked out after 3 failed attempts. Try again in 15 minutes.'
            : `Owner verification failed. ${fail.attemptsRemaining} attempt(s) remaining.`,
          attemptsRemaining: fail.attemptsRemaining,
          lockedUntil: fail.lockedUntil || null,
        });
        return;
      }
      verifyAttempts.delete(clientIp);
      res.json({ token: signOwnerToken(envEmail), email: envEmail });
      return;
    }

    const record = readJsonFile<AdminAuthRecord | null>(ADMIN_AUTH_FILE, null);
    if (!record) {
      res.status(428).json({
        error: 'Owner PIN has not been claimed yet. Complete First-Run Owner Setup first.',
        needsClaim: true,
      });
      return;
    }

    const passHash = password && record.passwordSalt ? hashSecret(password, record.passwordSalt) : '';
    const pinHash = hashSecret(pin, record.pinSalt);
    const passwordMatches =
      !record.passwordHash || firebaseVerified || (Boolean(passHash) && safeEqualText(passHash, record.passwordHash));
    const valid =
      safeEqualText(email, record.email) &&
      passwordMatches &&
      safeEqualText(pinHash, record.pinHash);

    if (!valid) {
      const fail = recordFailedVerifyAttempt(clientIp);
      res.status(fail.locked ? 423 : 403).json({
        error: fail.locked
          ? 'Locked out after 3 failed attempts. Try again in 15 minutes.'
          : `Invalid credentials or 6-digit Security PIN. ${fail.attemptsRemaining} attempt(s) remaining.`,
        attemptsRemaining: fail.attemptsRemaining,
        lockedUntil: fail.lockedUntil || null,
      });
      return;
    }

    verifyAttempts.delete(clientIp);
    res.json({ token: signOwnerToken(record.email), email: record.email });
  });

  app.post('/api/admin/lockout-hit', jsonParser, (req, res) => {
    const clientIp = req.ip || 'unknown';
    const fail = recordFailedVerifyAttempt(clientIp);
    res.status(fail.locked ? 423 : 200).json(fail);
  });

  // Protected Owner Admin Endpoints
  app.get('/api/admin/config', requireOwnerAuth, (_req, res) => {
    const cfg = { ...DEFAULT_PLATFORM_CONFIG, ...readJsonFile(PLATFORM_CONFIG_FILE, {}) };
    res.json({ config: cfg });
  });

  app.post('/api/admin/config', requireOwnerAuth, jsonParser, (req, res) => {
    const body = req.body || {};
    const current = { ...DEFAULT_PLATFORM_CONFIG, ...readJsonFile(PLATFORM_CONFIG_FILE, {}) };
    const next: PlatformConfig = {
      platformFeePct: Math.max(
        0,
        Math.min(80, Math.round(Number(body.platformFeePct ?? current.platformFeePct)))
      ),
      creatorRewardsUsdPer1kViews: Math.max(
        0,
        Math.min(20, Number(body.creatorRewardsUsdPer1kViews ?? current.creatorRewardsUsdPer1kViews))
      ),
      diamondUsdValue: Math.max(
        0.001,
        Math.min(1, Number(body.diamondUsdValue ?? current.diamondUsdValue))
      ),
      usdToLkrRate: Math.max(50, Math.min(2000, Number(body.usdToLkrRate ?? current.usdToLkrRate))),
      minWithdrawDiamonds: Math.max(
        10,
        Math.min(100000, Math.round(Number(body.minWithdrawDiamonds ?? current.minWithdrawDiamonds)))
      ),
      adsGlobalEnabled:
        typeof body.adsGlobalEnabled === 'boolean' ? body.adsGlobalEnabled : current.adsGlobalEnabled,
      adsRevenueSharePct: Math.max(
        10,
        Math.min(90, Math.round(Number(body.adsRevenueSharePct ?? current.adsRevenueSharePct)))
      ),
      maintenanceBanner:
        typeof body.maintenanceBanner === 'string'
          ? body.maintenanceBanner.trim().slice(0, 180)
          : current.maintenanceBanner,
    };
    writeJsonFile(PLATFORM_CONFIG_FILE, next);
    res.json({ config: next });
  });

  app.get('/api/admin/payouts', requireOwnerAuth, (_req, res) => {
    const all = readJsonFile<PayoutRecord[]>(PAYOUTS_FILE, []);
    res.json({ payouts: all });
  });

  app.get('/api/admin/ledger', requireOwnerAuth, (_req, res) => {
    const ledger = readVerifiedLedger();
    const orders = readPaymentOrders().slice(0, 100);
    const saved = readJsonFile<{ payhereMerchantId?: string; payhereSandbox?: boolean } | null>(
      BANK_VAULT_FILE,
      null
    );
    const payhereMerchantId =
      saved?.payhereMerchantId || (process.env.VITE_PAYHERE_MERCHANT_ID || '').trim();
    const adsenseClientId = (process.env.VITE_ADSENSE_CLIENT_ID || '').trim();
    res.json({
      ledger,
      orders,
      settlements: ledger.settlements || [],
      readiness: {
        payhereReady: Boolean(payhereMerchantId && process.env.PAYHERE_MERCHANT_SECRET?.trim()),
        payhereSandbox: saved?.payhereSandbox ?? true,
        stripeReady: Boolean(process.env.STRIPE_SECRET_KEY?.trim()),
        stripeWebhookReady: Boolean(process.env.STRIPE_WEBHOOK_SECRET?.trim()),
        paypalReady: Boolean(
          process.env.PAYPAL_CLIENT_ID?.trim() && process.env.PAYPAL_CLIENT_SECRET?.trim()
        ),
        paypalWebhookReady: Boolean(process.env.PAYPAL_WEBHOOK_ID?.trim()),
        adsenseReady: /^ca-pub-\d{10,20}$/.test(adsenseClientId),
        ownerEnvPinReady: hasEnvOwnerPin(),
        sandboxPaymentsAllowed: isSandboxPaymentsAllowed(),
      },
    });
  });

  app.post('/api/admin/settlements', requireOwnerAuth, jsonParser, (req, res) => {
    const savedVault = readJsonFile<{
      bankName?: string;
      branchName?: string;
      accountNumber?: string;
      accountHolderName?: string;
    } | null>(BANK_VAULT_FILE, null);

    const accNum = String(savedVault?.accountNumber || '').trim();
    const holder = String(savedVault?.accountHolderName || '').trim();
    if (!accNum || accNum.length < 4 || !holder) {
      res.status(400).json({
        error: 'Save your Sri Lankan Bank Account details in the Bank Settlement Vault first.',
      });
      return;
    }

    const amountLkr = Number(Number(req.body?.amountLkr || 0).toFixed(2));
    if (!Number.isFinite(amountLkr) || amountLkr <= 0) {
      res.status(400).json({ error: 'Enter a valid LKR settlement amount.' });
      return;
    }

    const allowedSources = ['PayHere', 'Stripe', 'PayPal', 'Combined'];
    const sourceGateway = allowedSources.includes(String(req.body?.sourceGateway))
      ? (String(req.body?.sourceGateway) as OwnerSettlementRecord['sourceGateway'])
      : 'Combined';
    const bankReference = String(req.body?.bankReference || '')
      .trim()
      .slice(0, 80);

    const ledger = readVerifiedLedger();
    const grossCashLkr =
      ledger.totalCoinSalesLkr + ledger.totalBoostRevenueLkr + ledger.totalVerifiedBadgeLkr;
    const allPayouts = readJsonFile<PayoutRecord[]>(PAYOUTS_FILE, []);
    const payoutsReservedLkr = allPayouts
      .filter((p) => p.status === 'PAID' || p.status === 'PENDING' || p.status === 'APPROVED')
      .reduce((acc, p) => acc + Number(p.amountLkr || 0), 0);
    const alreadySettledLkr = (ledger.settlements || []).reduce(
      (acc, s) => acc + Number(s.amountLkr || 0),
      0
    );
    const serverAvailableLkr = Math.max(
      0,
      Number((grossCashLkr - payoutsReservedLkr - alreadySettledLkr).toFixed(2))
    );

    if (serverAvailableLkr > 0 && amountLkr > serverAvailableLkr + 0.01) {
      res.status(400).json({
        error: `Requested settlement exceeds verified server withdrawable balance (LKR ${serverAvailableLkr.toLocaleString()}).`,
      });
      return;
    }

    const masked =
      accNum.length > 4
        ? `${'*'.repeat(Math.max(2, accNum.length - 4))}${accNum.slice(-4)}`
        : accNum;

    const record: OwnerSettlementRecord = {
      id: `stl_${crypto.randomUUID().slice(0, 12)}`,
      amountLkr,
      bankName: String(savedVault?.bankName || 'Sri Lankan Bank').slice(0, 80),
      branchName: String(savedVault?.branchName || '').slice(0, 80),
      accountNumberMasked: masked,
      accountHolderName: holder.slice(0, 80),
      sourceGateway,
      bankReference: bankReference || `SLB_${Date.now().toString().slice(-8)}`,
      status: 'PROCESSING',
      createdAt: Date.now(),
    };

    ledger.settlements = [record, ...(ledger.settlements || [])].slice(0, 200);
    writeJsonFile(VERIFIED_LEDGER_FILE, ledger);
    res.status(201).json({ settlement: record });
  });

  app.post('/api/admin/settlements/:id/settle', requireOwnerAuth, (_req, res) => {
    const ledger = readVerifiedLedger();
    const list = ledger.settlements || [];
    const idx = list.findIndex((s) => s.id === _req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Settlement batch not found.' });
      return;
    }
    list[idx] = {
      ...list[idx],
      status: 'SETTLED_TO_BANK',
      settledAt: Date.now(),
    };
    ledger.settlements = list;
    writeJsonFile(VERIFIED_LEDGER_FILE, ledger);
    res.json({ settlement: list[idx] });
  });

  app.post('/api/admin/payouts/:id/status', requireOwnerAuth, jsonParser, (req, res) => {
    const id = req.params.id;
    const status = req.body?.status;
    if (!['PENDING', 'APPROVED', 'PAID', 'REJECTED'].includes(status)) {
      res.status(400).json({ error: 'Invalid payout status.' });
      return;
    }
    const all = readJsonFile<PayoutRecord[]>(PAYOUTS_FILE, []);
    const idx = all.findIndex((p) => p.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'Payout request not found.' });
      return;
    }
    if (all[idx].status === 'PAID' || all[idx].status === 'REJECTED') {
      res.status(409).json({ error: 'This payout has already reached a final settled status.' });
      return;
    }
    all[idx] = { ...all[idx], status };
    writeJsonFile(PAYOUTS_FILE, all);
    if (status === 'PAID') {
      const cfg = { ...DEFAULT_PLATFORM_CONFIG, ...readJsonFile(PLATFORM_CONFIG_FILE, {}) };
      const feePct = Math.max(0, Math.min(80, Number(cfg.platformFeePct || 0)));
      const feeLkr = Number(((all[idx].amountLkr * feePct) / 100).toFixed(2));
      const ledger = readVerifiedLedger();
      ledger.totalPayoutFeesLkr = Number((ledger.totalPayoutFeesLkr + feeLkr).toFixed(2));
      writeJsonFile(VERIFIED_LEDGER_FILE, ledger);
    }
    res.json({ payout: all[idx] });
  });

  // Protected Owner Bank Vault (Sri Lankan Bank Settlement Storage)
  app.get('/api/admin/bank-vault', requireOwnerAuth, (_req, res) => {
    const saved = readJsonFile<Record<string, unknown> | null>(BANK_VAULT_FILE, null);
    res.json({
      bankVault: saved || {
        id: 'bank_vault',
        bankName: 'Commercial Bank',
        branchName: '',
        accountNumber: '',
        accountHolderName: '',
        payhereMerchantId: (process.env.VITE_PAYHERE_MERCHANT_ID || '').trim(),
        payhereSandbox: true,
        isLocked: false,
      },
    });
  });

  app.post('/api/admin/bank-vault', requireOwnerAuth, jsonParser, (req, res) => {
    const body = req.body || {};
    const bankVault = {
      id: 'bank_vault',
      bankName: String(body.bankName || 'Commercial Bank').trim().slice(0, 80),
      branchName: String(body.branchName || '').trim().slice(0, 80),
      accountNumber: String(body.accountNumber || '').trim().slice(0, 40),
      accountHolderName: String(body.accountHolderName || '').trim().slice(0, 80),
      payhereMerchantId: String(body.payhereMerchantId || '').trim().slice(0, 64),
      payhereSandbox: Boolean(body.payhereSandbox ?? true),
      isLocked: Boolean(body.isLocked ?? true),
      updatedAtMs: Date.now(),
    };
    writeJsonFile(BANK_VAULT_FILE, bankVault);
    res.json({ bankVault });
  });

  // Public non-sensitive PayHere checkout merchant configuration
  app.get('/api/payhere/public-config', (_req, res) => {
    const saved = readJsonFile<{ payhereMerchantId?: string; payhereSandbox?: boolean } | null>(
      BANK_VAULT_FILE,
      null
    );
    res.json({
      payhereMerchantId:
        saved?.payhereMerchantId || (process.env.VITE_PAYHERE_MERCHANT_ID || '').trim(),
      payhereSandbox: saved?.payhereSandbox ?? true,
    });
  });

  // PayHere Sri Lanka Server-Side Hash Preparation + Pending Order Registration
  app.post('/api/payhere/prepare', jsonParser, async (req, res) => {
    const merchantId = typeof req.body?.merchantId === 'string' ? req.body.merchantId.trim() : '';
    const orderId = typeof req.body?.orderId === 'string' ? req.body.orderId.trim() : '';
    const uid = typeof req.body?.uid === 'string' ? req.body.uid.trim() : '';
    const packageId = typeof req.body?.packageId === 'string' ? req.body.packageId.trim() : '';
    const purpose =
      req.body?.purpose === 'VIDEO_BOOST' || req.body?.purpose === 'VERIFIED_BADGE'
        ? req.body.purpose
        : 'COIN_PURCHASE';
    const rawAmountNum = Number(req.body?.amountLkr);

    if (!merchantId || !/^[a-zA-Z0-9_\-]+$/.test(orderId)) {
      res.status(400).json({ error: 'Invalid PayHere checkout parameters.' });
      return;
    }

    if (uid) {
      const authCheck = await verifyCallerUid(req, uid);
      if (!authCheck.ok) {
        res.status(authCheck.status).json({ error: authCheck.error });
        return;
      }
    }

    const pkg = resolveAuthoritativeCoinPackage({ packageId });
    const amountNum = purpose === 'COIN_PURCHASE' && pkg ? pkg.priceLkr : rawAmountNum;
    if (!Number.isFinite(amountNum) || amountNum <= 0) {
      res.status(400).json({ error: 'Invalid PayHere payment amount.' });
      return;
    }

    const amountFormatted = amountNum.toFixed(2);
    const currency = 'LKR';
    const merchantSecret = (process.env.PAYHERE_MERCHANT_SECRET || '').trim();

    if (!merchantSecret) {
      res.status(428).json({
        error: 'PAYHERE_MERCHANT_SECRET is not configured on the server.',
        secretConfigured: false,
      });
      return;
    }

    if (uid) {
      savePaymentOrder({
        orderId,
        uid,
        purpose,
        packageId: pkg?.id,
        coins: pkg ? pkg.coins : 0,
        amountUsd: pkg ? pkg.priceUsd : Number((amountNum / 300).toFixed(2)),
        amountLkr: Number(amountNum.toFixed(2)),
        gateway: 'PayHere',
        status: 'PENDING',
        verifiedByGateway: false,
        createdAt: Date.now(),
      });
    }

    const secretMd5Upper = crypto
      .createHash('md5')
      .update(merchantSecret)
      .digest('hex')
      .toUpperCase();

    const hash = crypto
      .createHash('md5')
      .update(`${merchantId}${orderId}${amountFormatted}${currency}${secretMd5Upper}`)
      .digest('hex')
      .toUpperCase();

    res.json({
      hash,
      amountFormatted,
      currency,
      secretConfigured: true,
    });
  });

  app.post('/api/payhere/notify', express.urlencoded({ extended: false }), (req, res) => {
    const merchantSecret = (process.env.PAYHERE_MERCHANT_SECRET || '').trim();
    const {
      merchant_id = '',
      order_id = '',
      payhere_amount = '',
      payhere_currency = '',
      status_code = '',
      md5sig = '',
    } = req.body || {};

    if (!merchantSecret) {
      res.status(503).send('Secret not configured');
      return;
    }

    const secretMd5Upper = crypto
      .createHash('md5')
      .update(merchantSecret)
      .digest('hex')
      .toUpperCase();
    const localMd5Sig = crypto
      .createHash('md5')
      .update(`${merchant_id}${order_id}${payhere_amount}${payhere_currency}${status_code}${secretMd5Upper}`)
      .digest('hex')
      .toUpperCase();

    if (!safeEqualText(localMd5Sig, String(md5sig).toUpperCase())) {
      res.status(400).send('Invalid signature');
      return;
    }

    if (String(status_code) === '2') {
      const existingOrder = readPaymentOrders().find((o) => o.orderId === String(order_id));
      const paidAmt = Number(payhere_amount);
      if (
        existingOrder &&
        String(payhere_currency).toUpperCase() === 'LKR' &&
        Math.abs(existingOrder.amountLkr - paidAmt) < 0.5
      ) {
        markOrderPaidIdempotent(String(order_id), true);
      }
    }

    res.status(200).send('OK');
  });

  app.post('/api/payhere/verify-order', jsonParser, async (req, res) => {
    const { uid, orderId } = req.body || {};
    if (typeof uid !== 'string' || typeof orderId !== 'string' || !orderId.trim()) {
      res.status(400).json({ error: 'Invalid PayHere verification request.' });
      return;
    }
    const authCheck = await verifyCallerUid(req, uid);
    if (!authCheck.ok) {
      res.status(authCheck.status).json({ error: authCheck.error });
      return;
    }
    const order = readPaymentOrders().find((o) => o.orderId === orderId.trim() && o.uid === uid.trim());
    if (!order) {
      res.status(404).json({ error: 'Payment order not found.' });
      return;
    }
    if (order.status === 'PAID' && order.fulfillmentSignature) {
      res.json({ ok: true, order });
      return;
    }
    const saved = readJsonFile<{ payhereSandbox?: boolean } | null>(BANK_VAULT_FILE, null);
    const isPayhereSandbox = saved?.payhereSandbox ?? true;
    if (isPayhereSandbox && isSandboxPaymentsAllowed()) {
      const paid = markOrderPaidIdempotent(order.orderId, false);
      res.json({ ok: true, order: paid });
      return;
    }
    res.status(402).json({
      error: 'Awaiting PayHere IPN server verification. Coins credit once PayHere confirms settlement.',
    });
  });

  // Payment Gateways Non-Sensitive Status & Stripe / PayPal Server Hooks
  app.get('/api/payments/gateways', (_req, res) => {
    const saved = readJsonFile<{ payhereMerchantId?: string; payhereSandbox?: boolean } | null>(
      BANK_VAULT_FILE,
      null
    );
    const payhereMerchantId =
      saved?.payhereMerchantId || (process.env.VITE_PAYHERE_MERCHANT_ID || '').trim();
    const adsenseClientId = (process.env.VITE_ADSENSE_CLIENT_ID || '').trim();
    res.json({
      payhereConfigured: Boolean(payhereMerchantId && process.env.PAYHERE_MERCHANT_SECRET?.trim()),
      stripeLiveConfigured: Boolean(process.env.STRIPE_SECRET_KEY?.trim()),
      stripeWebhookConfigured: Boolean(process.env.STRIPE_WEBHOOK_SECRET?.trim()),
      paypalLiveConfigured: Boolean(
        process.env.PAYPAL_CLIENT_ID?.trim() && process.env.PAYPAL_CLIENT_SECRET?.trim()
      ),
      paypalWebhookConfigured: Boolean(process.env.PAYPAL_WEBHOOK_ID?.trim()),
      adsenseConfigured: /^ca-pub-\d{10,20}$/.test(adsenseClientId),
      sandboxAllowed: isSandboxPaymentsAllowed(),
    });
  });

  app.post('/api/payments/checkout-hook', jsonParser, async (req, res) => {
    const { uid, packageId, coins, gateway } = req.body || {};
    const validGateways = ['Stripe', 'PayPal', 'GooglePlay'];
    if (typeof uid !== 'string' || !uid.trim() || !validGateways.includes(String(gateway))) {
      res.status(400).json({ error: 'Invalid payment checkout parameters.' });
      return;
    }

    const authCheck = await verifyCallerUid(req, uid);
    if (!authCheck.ok) {
      res.status(authCheck.status).json({ error: authCheck.error });
      return;
    }

    const pkg = resolveAuthoritativeCoinPackage({
      packageId: typeof packageId === 'string' ? packageId : undefined,
      coins: typeof coins === 'number' ? coins : undefined,
    });
    if (!pkg) {
      res.status(400).json({ error: 'Invalid coin package selected.' });
      return;
    }

    const orderId = `${String(gateway).toUpperCase()}_${Date.now()}_${crypto
      .randomUUID()
      .slice(0, 8)}`;
    const origin =
      (typeof req.headers.origin === 'string' && req.headers.origin) ||
      process.env.APP_URL ||
      `http://localhost:${PORT}`;

    if (gateway === 'Stripe' && process.env.STRIPE_SECRET_KEY?.trim()) {
      try {
        const form = new URLSearchParams({
          mode: 'payment',
          success_url: `${origin}/?payment=stripe_success&order=${orderId}&session_id={CHECKOUT_SESSION_ID}`,
          cancel_url: `${origin}/?payment=stripe_cancelled`,
          'line_items[0][price_data][currency]': 'usd',
          'line_items[0][price_data][product_data][name]': `SL TIKTOK ${pkg.coins} Coins`,
          'line_items[0][price_data][unit_amount]': String(Math.round(pkg.priceUsd * 100)),
          'line_items[0][quantity]': '1',
          client_reference_id: uid.trim().slice(0, 128),
          'metadata[orderId]': orderId,
          'metadata[uid]': uid.trim().slice(0, 128),
          'metadata[packageId]': pkg.id,
        });
        const stripeRes = await fetch('https://api.stripe.com/v1/checkout/sessions', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY.trim()}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: form.toString(),
          signal: AbortSignal.timeout(9000),
        });
        if (!stripeRes.ok) {
          res.status(502).json({ error: 'Stripe checkout session creation failed.' });
          return;
        }
        const session = (await stripeRes.json()) as { id?: string; url?: string };
        savePaymentOrder({
          orderId,
          uid: uid.trim(),
          purpose: 'COIN_PURCHASE',
          packageId: pkg.id,
          coins: pkg.coins,
          amountUsd: pkg.priceUsd,
          amountLkr: pkg.priceLkr,
          gateway: 'Stripe',
          gatewaySessionId: session.id,
          status: 'PENDING',
          verifiedByGateway: false,
          createdAt: Date.now(),
        });
        res.json({
          ok: true,
          mode: 'live',
          gateway: 'Stripe',
          orderId,
          checkoutUrl: session.url || null,
          coins: pkg.coins,
          amountUsd: pkg.priceUsd,
          amountLkr: pkg.priceLkr,
        });
        return;
      } catch {
        res.status(502).json({ error: 'Unable to reach Stripe API.' });
        return;
      }
    }

    if (
      gateway === 'PayPal' &&
      process.env.PAYPAL_CLIENT_ID?.trim() &&
      process.env.PAYPAL_CLIENT_SECRET?.trim()
    ) {
      try {
        const { accessToken, ppBase } = await getPayPalAccessToken();
        const ppRes = await fetch(`${ppBase}/v2/checkout/orders`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            intent: 'CAPTURE',
            purchase_units: [
              {
                reference_id: orderId,
                custom_id: `${uid.trim()}|${pkg.id}`,
                description: `SL TIKTOK ${pkg.coins} Creator Coins`,
                amount: { currency_code: 'USD', value: pkg.priceUsd.toFixed(2) },
              },
            ],
            application_context: {
              return_url: `${origin}/?payment=paypal_success&order=${orderId}`,
              cancel_url: `${origin}/?payment=paypal_cancelled`,
            },
          }),
          signal: AbortSignal.timeout(9000),
        });
        if (!ppRes.ok) {
          res.status(502).json({ error: 'PayPal order creation failed.' });
          return;
        }
        const ppOrder = (await ppRes.json()) as {
          id?: string;
          links?: Array<{ rel?: string; href?: string }>;
        };
        const approveLink = ppOrder.links?.find((l) => l.rel === 'approve')?.href || null;
        savePaymentOrder({
          orderId,
          uid: uid.trim(),
          purpose: 'COIN_PURCHASE',
          packageId: pkg.id,
          coins: pkg.coins,
          amountUsd: pkg.priceUsd,
          amountLkr: pkg.priceLkr,
          gateway: 'PayPal',
          gatewaySessionId: ppOrder.id,
          status: 'PENDING',
          verifiedByGateway: false,
          createdAt: Date.now(),
        });
        res.json({
          ok: true,
          mode: 'live',
          gateway: 'PayPal',
          orderId,
          paypalOrderId: ppOrder.id || null,
          checkoutUrl: approveLink,
          coins: pkg.coins,
          amountUsd: pkg.priceUsd,
          amountLkr: pkg.priceLkr,
        });
        return;
      } catch {
        res.status(502).json({ error: 'Unable to reach PayPal API.' });
        return;
      }
    }

    if (!isSandboxPaymentsAllowed()) {
      res.status(428).json({
        error: `${gateway} live credentials are required before accepting real payments.`,
      });
      return;
    }

    savePaymentOrder({
      orderId,
      uid: uid.trim(),
      purpose: 'COIN_PURCHASE',
      packageId: pkg.id,
      coins: pkg.coins,
      amountUsd: pkg.priceUsd,
      amountLkr: pkg.priceLkr,
      gateway: gateway as 'Stripe' | 'PayPal' | 'GooglePlay',
      status: 'PENDING',
      verifiedByGateway: false,
      createdAt: Date.now(),
    });
    const sandboxOrder = markOrderPaidIdempotent(orderId, false);
    res.json({
      ok: true,
      mode: 'sandbox',
      gateway,
      orderId,
      checkoutUrl: null,
      coins: pkg.coins,
      amountUsd: pkg.priceUsd,
      amountLkr: pkg.priceLkr,
      verifiedByGateway: false,
      fulfillmentSignature: sandboxOrder?.fulfillmentSignature || '',
    });
  });

  app.post('/api/payments/stripe/verify-session', jsonParser, async (req, res) => {
    const { uid, sessionId, orderId } = req.body || {};
    if (typeof uid !== 'string' || typeof sessionId !== 'string' || !sessionId.trim()) {
      res.status(400).json({ error: 'Missing Stripe session verification fields.' });
      return;
    }
    const authCheck = await verifyCallerUid(req, uid);
    if (!authCheck.ok) {
      res.status(authCheck.status).json({ error: authCheck.error });
      return;
    }
    const stripeSecret = (process.env.STRIPE_SECRET_KEY || '').trim();
    if (!stripeSecret) {
      res.status(428).json({ error: 'STRIPE_SECRET_KEY is not configured.' });
      return;
    }
    try {
      const sRes = await fetch(
        `https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId.trim())}`,
        {
          headers: { Authorization: `Bearer ${stripeSecret}` },
          signal: AbortSignal.timeout(9000),
        }
      );
      if (!sRes.ok) {
        res.status(502).json({ error: 'Unable to verify Stripe Checkout session.' });
        return;
      }
      const session = (await sRes.json()) as {
        id?: string;
        payment_status?: string;
        client_reference_id?: string;
        metadata?: { orderId?: string };
      };
      if (session.payment_status !== 'paid') {
        res.status(402).json({ error: 'Stripe payment has not been completed.' });
        return;
      }
      if (session.client_reference_id && session.client_reference_id !== uid.trim()) {
        res.status(403).json({ error: 'Stripe session does not belong to this user.' });
        return;
      }
      const targetOrderId = String(orderId || session.metadata?.orderId || '');
      const paid = markOrderPaidIdempotent(targetOrderId, true, session.id);
      if (!paid) {
        res.status(404).json({ error: 'Matching coin order not found.' });
        return;
      }
      res.json({ ok: true, order: paid });
    } catch {
      res.status(502).json({ error: 'Stripe verification request failed.' });
    }
  });

  app.post('/api/payments/paypal/capture', jsonParser, async (req, res) => {
    const { uid, paypalOrderId, orderId } = req.body || {};
    if (typeof uid !== 'string' || typeof paypalOrderId !== 'string' || !paypalOrderId.trim()) {
      res.status(400).json({ error: 'Missing PayPal order capture fields.' });
      return;
    }
    const authCheck = await verifyCallerUid(req, uid);
    if (!authCheck.ok) {
      res.status(authCheck.status).json({ error: authCheck.error });
      return;
    }
    try {
      const { accessToken, ppBase } = await getPayPalAccessToken();
      const capRes = await fetch(
        `${ppBase}/v2/checkout/orders/${encodeURIComponent(paypalOrderId.trim())}/capture`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          signal: AbortSignal.timeout(9000),
        }
      );
      if (!capRes.ok) {
        res.status(502).json({ error: 'PayPal capture failed or order not approved.' });
        return;
      }
      const capData = (await capRes.json()) as { id?: string; status?: string };
      if (capData.status !== 'COMPLETED') {
        res.status(402).json({ error: `PayPal order status is ${capData.status || 'incomplete'}.` });
        return;
      }
      const paid = markOrderPaidIdempotent(String(orderId || ''), true, capData.id || paypalOrderId.trim());
      if (!paid) {
        res.status(404).json({ error: 'Matching PayPal order record not found.' });
        return;
      }
      res.json({ ok: true, order: paid });
    } catch {
      res.status(502).json({ error: 'PayPal capture verification failed.' });
    }
  });

  app.post('/api/webhooks/paypal', jsonParser, async (req, res) => {
    const webhookId = (process.env.PAYPAL_WEBHOOK_ID || '').trim();
    if (!webhookId) {
      res.status(503).send('PAYPAL_WEBHOOK_ID is not configured.');
      return;
    }
    try {
      const { accessToken, ppBase } = await getPayPalAccessToken();
      const verifyRes = await fetch(`${ppBase}/v1/notifications/verify-webhook-signature`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          auth_algo: req.headers['paypal-auth-algo'],
          cert_url: req.headers['paypal-cert-url'],
          transmission_id: req.headers['paypal-transmission-id'],
          transmission_sig: req.headers['paypal-transmission-sig'],
          transmission_time: req.headers['paypal-transmission-time'],
          webhook_id: webhookId,
          webhook_event: req.body,
        }),
        signal: AbortSignal.timeout(9000),
      });
      if (!verifyRes.ok) {
        res.status(400).send('PayPal webhook verification failed.');
        return;
      }
      const verifyJson = (await verifyRes.json()) as { verification_status?: string };
      if (verifyJson.verification_status !== 'SUCCESS') {
        res.status(400).send('Invalid PayPal webhook signature.');
        return;
      }
      const evt = req.body as {
        event_type?: string;
        resource?: {
          supplementary_data?: { related_ids?: { order_id?: string } };
          custom_id?: string;
        };
      };
      if (evt.event_type === 'PAYMENT.CAPTURE.COMPLETED') {
        const ppOrderId = evt.resource?.supplementary_data?.related_ids?.order_id || '';
        if (ppOrderId) {
          markOrderPaidIdempotent('', true, ppOrderId);
        }
      }
      res.json({ received: true });
    } catch {
      res.status(500).send('PayPal webhook error.');
    }
  });

  const isProduction =
    process.env.NODE_ENV === 'production' || process.env.npm_lifecycle_event === 'start';

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SL TIKTOK server running on http://localhost:${PORT}`);
  });
}

startServer();
