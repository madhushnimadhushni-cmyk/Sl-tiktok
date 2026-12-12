export type ThemePreference = 'dark' | 'light' | 'system';

export const PREFS_UPDATED_EVENT = 'sltiktok_prefs_updated';
export const FEED_REFRESH_EVENT = 'sltiktok_refresh_feed';

export function getThemePreference(): ThemePreference {
  const val = localStorage.getItem('sl_pref_theme');
  if (val === 'light' || val === 'system' || val === 'dark') return val;
  return 'dark';
}

export function applyThemePreference(pref: ThemePreference): void {
  localStorage.setItem('sl_pref_theme', pref);
  const root = document.documentElement;
  const prefersDark =
    typeof window !== 'undefined' &&
    window.matchMedia &&
    window.matchMedia('(prefers-color-scheme: dark)').matches;

  const effectiveDark = pref === 'dark' || (pref === 'system' && prefersDark);
  if (effectiveDark) {
    root.classList.add('dark');
    root.classList.remove('theme-light');
  } else {
    root.classList.remove('dark');
    root.classList.add('theme-light');
  }
  window.dispatchEvent(new CustomEvent(PREFS_UPDATED_EVENT));
}

export function initThemeOnBoot(): void {
  applyThemePreference(getThemePreference());
}

export function getFilteredKeywords(): string[] {
  try {
    const raw = localStorage.getItem('sl_pref_filtered_keywords');
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((k) => typeof k === 'string') : [];
  } catch {
    return [];
  }
}

export function saveFilteredKeywords(keywords: string[]): void {
  localStorage.setItem('sl_pref_filtered_keywords', JSON.stringify(keywords));
  window.dispatchEvent(new CustomEvent(PREFS_UPDATED_EVENT));
}

export function triggerFeedRefresh(): void {
  window.dispatchEvent(new CustomEvent(FEED_REFRESH_EVENT));
}
