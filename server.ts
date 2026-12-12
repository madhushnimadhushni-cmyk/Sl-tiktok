import crypto from 'crypto';
import dotenv from 'dotenv';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import fs from 'fs';
import net from 'net';
import path from 'path';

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

const SESSION_SIGNING_SECRET =
  process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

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

const DEFAULT_PLATFORM_CONFIG: PlatformConfig = {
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
  'tiktokv.com',
  'tikwm.com',
  'muscdn.com',
];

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

  // Creator Payout Requests (Persisted on server for real Payout History & Owner Admin Approvals)
  app.get('/api/payouts/mine', (req, res) => {
    const uid = typeof req.query.uid === 'string' ? req.query.uid.trim() : '';
    if (!uid) {
      res.status(400).json({ error: 'Missing uid' });
      return;
    }
    const all = readJsonFile<PayoutRecord[]>(PAYOUTS_FILE, []);
    res.json({ payouts: all.filter((p) => p.uid === uid) });
  });

  app.post('/api/payouts', jsonParser, (req, res) => {
    const { uid, username, amountDiamonds, method, destinationLabel } = req.body || {};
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

    const record: PayoutRecord = {
      id: `pay_${crypto.randomUUID().slice(0, 12)}`,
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

    const all = readJsonFile<PayoutRecord[]>(PAYOUTS_FILE, []);
    all.unshift(record);
    writeJsonFile(PAYOUTS_FILE, all.slice(0, 500));
    res.status(201).json({ payout: record });
  });

  // Owner Admin Authentication Status & Verification
  app.get('/api/admin/status', (req, res) => {
    const envConfigured = hasEnvAdminCredentials();
    const pinEnvConfigured = hasEnvOwnerPin();
    const passwordEnvConfigured = Boolean(process.env.OWNER_ADMIN_PASSWORD?.trim());
    const claimedRecord = readJsonFile<AdminAuthRecord | null>(ADMIN_AUTH_FILE, null);
    const defaultPinActive = !pinEnvConfigured && !claimedRecord?.pinHash;
    const lock = getLockoutState(req.ip || 'unknown');
    res.json({
      envConfigured: envConfigured || pinEnvConfigured || defaultPinActive,
      pinEnvConfigured,
      passwordEnvConfigured,
      defaultPinActive,
      claimed: Boolean(claimedRecord?.pinHash),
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
      fs.writeFileSync(ADMIN_AUTH_FILE, JSON.stringify(record, null, 2), {
        encoding: 'utf8',
        flag: 'wx',
      });
    } catch {
      res.status(409).json({ error: 'Owner account has already been claimed.' });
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
      const defaultPin = '123456';
      if (!safeEqualText(pin, defaultPin)) {
        const fail = recordFailedVerifyAttempt(clientIp);
        res.status(fail.locked ? 423 : 403).json({
          error: fail.locked
            ? 'Locked out after 3 failed attempts. Try again in 15 minutes.'
            : `Invalid 6-digit PIN (default 123456). ${fail.attemptsRemaining} attempt(s) remaining.`,
          attemptsRemaining: fail.attemptsRemaining,
          lockedUntil: fail.lockedUntil || null,
        });
        return;
      }
      verifyAttempts.delete(clientIp);
      res.json({ token: signOwnerToken(email), email });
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
    all[idx] = { ...all[idx], status };
    writeJsonFile(PAYOUTS_FILE, all);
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

  // PayHere Sri Lanka Server-Side Hash Preparation (Secret stays strictly on server)
  app.post('/api/payhere/prepare', jsonParser, (req, res) => {
    const merchantId = typeof req.body?.merchantId === 'string' ? req.body.merchantId.trim() : '';
    const orderId = typeof req.body?.orderId === 'string' ? req.body.orderId.trim() : '';
    const amountNum = Number(req.body?.amountLkr);

    if (!merchantId || !/^[a-zA-Z0-9_\-]+$/.test(orderId) || !Number.isFinite(amountNum) || amountNum <= 0) {
      res.status(400).json({ error: 'Invalid PayHere checkout parameters.' });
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

    res.status(200).send('OK');
  });

  // Payment Gateways Non-Sensitive Status & Stripe / PayPal Server Hooks
  app.get('/api/payments/gateways', (_req, res) => {
    const saved = readJsonFile<{ payhereMerchantId?: string; payhereSandbox?: boolean } | null>(
      BANK_VAULT_FILE,
      null
    );
    const payhereMerchantId =
      saved?.payhereMerchantId || (process.env.VITE_PAYHERE_MERCHANT_ID || '').trim();
    res.json({
      payhereConfigured: Boolean(payhereMerchantId && process.env.PAYHERE_MERCHANT_SECRET?.trim()),
      stripeLiveConfigured: Boolean(process.env.STRIPE_SECRET_KEY?.trim()),
      paypalLiveConfigured: Boolean(
        process.env.PAYPAL_CLIENT_ID?.trim() && process.env.PAYPAL_CLIENT_SECRET?.trim()
      ),
    });
  });

  app.post('/api/payments/checkout-hook', jsonParser, async (req, res) => {
    const { uid, coins, priceUsd, priceLkr, gateway } = req.body || {};
    const validGateways = ['Stripe', 'PayPal', 'GooglePlay'];
    if (
      typeof uid !== 'string' ||
      !uid.trim() ||
      !validGateways.includes(String(gateway)) ||
      !Number.isFinite(Number(coins)) ||
      Number(coins) <= 0 ||
      !Number.isFinite(Number(priceUsd)) ||
      Number(priceUsd) <= 0
    ) {
      res.status(400).json({ error: 'Invalid payment checkout parameters.' });
      return;
    }

    const orderId = `${String(gateway).toUpperCase()}_${Date.now()}_${crypto
      .randomUUID()
      .slice(0, 8)}`;
    const amountUsd = Number(Number(priceUsd).toFixed(2));
    const amountLkr = Number(Number(priceLkr || amountUsd * 300).toFixed(2));
    const safeCoins = Math.min(50000, Math.floor(Number(coins)));

    if (gateway === 'Stripe' && process.env.STRIPE_SECRET_KEY?.trim()) {
      try {
        const origin =
          (typeof req.headers.origin === 'string' && req.headers.origin) ||
          process.env.APP_URL ||
          `http://localhost:${PORT}`;
        const form = new URLSearchParams({
          mode: 'payment',
          success_url: `${origin}/?payment=stripe_success&order=${orderId}`,
          cancel_url: `${origin}/?payment=stripe_cancelled`,
          'line_items[0][price_data][currency]': 'usd',
          'line_items[0][price_data][product_data][name]': `SL TIKTOK ${safeCoins} Coins`,
          'line_items[0][price_data][unit_amount]': String(Math.round(amountUsd * 100)),
          'line_items[0][quantity]': '1',
          client_reference_id: uid.trim().slice(0, 128),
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
        if (stripeRes.ok) {
          const session = (await stripeRes.json()) as { id?: string; url?: string };
          res.json({
            ok: true,
            mode: 'live',
            gateway: 'Stripe',
            orderId: session.id || orderId,
            checkoutUrl: session.url || null,
            coins: safeCoins,
            amountUsd,
            amountLkr,
          });
          return;
        }
      } catch {
        // Fall through to structured hook response
      }
    }

    if (
      gateway === 'PayPal' &&
      process.env.PAYPAL_CLIENT_ID?.trim() &&
      process.env.PAYPAL_CLIENT_SECRET?.trim()
    ) {
      try {
        const authToken = Buffer.from(
          `${process.env.PAYPAL_CLIENT_ID.trim()}:${process.env.PAYPAL_CLIENT_SECRET.trim()}`
        ).toString('base64');
        const ppBase =
          process.env.PAYPAL_ENV === 'live'
            ? 'https://api-m.paypal.com'
            : 'https://api-m.sandbox.paypal.com';
        const ppRes = await fetch(`${ppBase}/v2/checkout/orders`, {
          method: 'POST',
          headers: {
            Authorization: `Basic ${authToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            intent: 'CAPTURE',
            purchase_units: [
              {
                reference_id: orderId,
                description: `SL TIKTOK ${safeCoins} Creator Coins`,
                amount: { currency_code: 'USD', value: amountUsd.toFixed(2) },
              },
            ],
          }),
          signal: AbortSignal.timeout(9000),
        });
        if (ppRes.ok) {
          const ppOrder = (await ppRes.json()) as {
            id?: string;
            links?: Array<{ rel?: string; href?: string }>;
          };
          const approveLink = ppOrder.links?.find((l) => l.rel === 'approve')?.href || null;
          res.json({
            ok: true,
            mode: 'live',
            gateway: 'PayPal',
            orderId: ppOrder.id || orderId,
            checkoutUrl: approveLink,
            coins: safeCoins,
            amountUsd,
            amountLkr,
          });
          return;
        }
      } catch {
        // Fall through to structured hook response
      }
    }

    res.json({
      ok: true,
      mode: 'sandbox',
      gateway,
      orderId,
      checkoutUrl: null,
      coins: safeCoins,
      amountUsd,
      amountLkr,
    });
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
