const DB_NAME = 'sltiktok_media_db_v1';
const DB_VERSION = 1;
const STORE_NAME = 'media_blobs';
const IDB_PREFIX = 'idb://';
const WALLPAPER_KEY_PREFIX = 'sltiktok_inbox_bg_v1_';

export const INBOX_WALLPAPER_UPDATED_EVENT = 'sltiktok_inbox_wallpaper_updated';

interface StoredBlobEntry {
  key: string;
  blob: Blob;
  mimeType: string;
  updatedAt: number;
}

const resolvedUrlCache = new Map<string, string>();
let dbPromise: Promise<IDBDatabase> | null = null;

function openMediaDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('IndexedDB unavailable'));
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error || new Error('Failed to open media DB'));
    };
  });
  return dbPromise;
}

export function isIdbUrl(url?: string | null): boolean {
  return Boolean(url && url.startsWith(IDB_PREFIX));
}

export function getCachedIdbUrl(url?: string | null): string {
  if (!url) return '';
  if (!isIdbUrl(url)) return url;
  return resolvedUrlCache.get(url) || '';
}

export async function saveBlobToIdb(
  prefix: string,
  blob: Blob,
  fixedKey?: string
): Promise<string> {
  const key =
    fixedKey ||
    `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  const idbUrl = `${IDB_PREFIX}${key}`;

  try {
    const db = await openMediaDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const entry: StoredBlobEntry = {
        key,
        blob,
        mimeType: blob.type || 'application/octet-stream',
        updatedAt: Date.now(),
      };
      store.put(entry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('IndexedDB write failed'));
    });

    const prevObjUrl = resolvedUrlCache.get(idbUrl);
    if (prevObjUrl && prevObjUrl.startsWith('blob:')) {
      URL.revokeObjectURL(prevObjUrl);
    }
    const objUrl = URL.createObjectURL(blob);
    resolvedUrlCache.set(idbUrl, objUrl);
    return idbUrl;
  } catch {
    return URL.createObjectURL(blob);
  }
}

export async function resolveIdbUrl(url?: string | null): Promise<string> {
  if (!url) return '';
  if (!isIdbUrl(url)) return url;

  const cached = resolvedUrlCache.get(url);
  if (cached) return cached;

  const key = url.slice(IDB_PREFIX.length);
  try {
    const db = await openMediaDb();
    const entry = await new Promise<StoredBlobEntry | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => resolve(req.result as StoredBlobEntry | undefined);
      req.onerror = () => reject(req.error);
    });
    if (!entry?.blob) return '';
    const objUrl = URL.createObjectURL(entry.blob);
    resolvedUrlCache.set(url, objUrl);
    return objUrl;
  } catch {
    return '';
  }
}

export async function deleteIdbUrl(url?: string | null): Promise<void> {
  if (!isIdbUrl(url) || !url) return;
  const key = url.slice(IDB_PREFIX.length);
  const cached = resolvedUrlCache.get(url);
  if (cached && cached.startsWith('blob:')) {
    URL.revokeObjectURL(cached);
  }
  resolvedUrlCache.delete(url);
  try {
    const db = await openMediaDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore cleanup errors
  }
}

export async function saveInboxWallpaper(uid: string, file: Blob): Promise<string> {
  const key = `inbox_bg_${uid}`;
  const storedRef = await saveBlobToIdb('inbox_bg', file, key);
  try {
    localStorage.setItem(`${WALLPAPER_KEY_PREFIX}${uid}`, storedRef);
  } catch {
    // Ignore quota errors
  }
  window.dispatchEvent(new CustomEvent(INBOX_WALLPAPER_UPDATED_EVENT, { detail: { uid } }));
  return await resolveIdbUrl(storedRef);
}

export async function getInboxWallpaperUrl(uid: string): Promise<string | null> {
  try {
    const saved = localStorage.getItem(`${WALLPAPER_KEY_PREFIX}${uid}`);
    if (!saved) return null;
    if (isIdbUrl(saved)) {
      const resolved = await resolveIdbUrl(saved);
      return resolved || null;
    }
    return saved;
  } catch {
    return null;
  }
}

export async function clearInboxWallpaper(uid: string): Promise<void> {
  try {
    const saved = localStorage.getItem(`${WALLPAPER_KEY_PREFIX}${uid}`);
    if (saved && isIdbUrl(saved)) {
      await deleteIdbUrl(saved);
    }
    localStorage.removeItem(`${WALLPAPER_KEY_PREFIX}${uid}`);
  } catch {
    // Ignore
  }
  window.dispatchEvent(new CustomEvent(INBOX_WALLPAPER_UPDATED_EVENT, { detail: { uid } }));
}
