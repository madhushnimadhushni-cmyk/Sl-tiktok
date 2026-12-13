declare global {
  interface Window {
    adsbygoogle?: Array<Record<string, unknown>>;
  }
}

const RAW_CLIENT_ID = ((import.meta.env.VITE_ADSENSE_CLIENT_ID as string) || '').trim();
const RAW_FEED_SLOT = ((import.meta.env.VITE_ADSENSE_FEED_SLOT_ID as string) || '').trim();
const RAW_BANNER_SLOT = ((import.meta.env.VITE_ADSENSE_BANNER_SLOT_ID as string) || '').trim();

export const ADSENSE_CLIENT_ID = /^ca-pub-\d{10,20}$/.test(RAW_CLIENT_ID) ? RAW_CLIENT_ID : '';
export const ADSENSE_FEED_SLOT_ID = /^\d{6,16}$/.test(RAW_FEED_SLOT) ? RAW_FEED_SLOT : '';
export const ADSENSE_BANNER_SLOT_ID = /^\d{6,16}$/.test(RAW_BANNER_SLOT) ? RAW_BANNER_SLOT : '';

export function isAdSenseConfigured(): boolean {
  return Boolean(ADSENSE_CLIENT_ID);
}

let scriptPromise: Promise<boolean> | null = null;

export function ensureAdSenseScriptLoaded(): Promise<boolean> {
  if (!ADSENSE_CLIENT_ID || typeof document === 'undefined') {
    return Promise.resolve(false);
  }
  if (scriptPromise) return scriptPromise;

  scriptPromise = new Promise<boolean>((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src*="pagead2.googlesyndication.com/pagead/js/adsbygoogle.js"]'
    );
    if (existing) {
      resolve(true);
      return;
    }

    const script = document.createElement('script');
    script.async = true;
    script.crossOrigin = 'anonymous';
    script.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(
      ADSENSE_CLIENT_ID
    )}`;
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.head.appendChild(script);
  });

  return scriptPromise;
}
