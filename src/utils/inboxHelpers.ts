import { AppNotification, NotificationCategory } from '../types';

export function categorizeNotification(item: Pick<AppNotification, 'category' | 'title' | 'body'>): NotificationCategory {
  if (item.category === 'FOLLOWERS' || item.category === 'ACTIVITY' || item.category === 'SYSTEM') {
    return item.category;
  }
  const text = `${item.title || ''} ${item.body || ''}`.toLowerCase();
  if (text.includes('follow')) {
    return 'FOLLOWERS';
  }
  if (
    text.includes('system') ||
    text.includes('official') ||
    text.includes('security') ||
    text.includes('monetization') ||
    text.includes('payout') ||
    text.includes('update') ||
    text.includes('welcome')
  ) {
    return 'SYSTEM';
  }
  return 'ACTIVITY';
}

export function countUnreadByCategory(
  items: AppNotification[],
  readIds: Set<string>
): Record<NotificationCategory, number> {
  const counts: Record<NotificationCategory, number> = {
    FOLLOWERS: 0,
    ACTIVITY: 0,
    SYSTEM: 0,
  };
  for (const item of items) {
    if (item.isRead || readIds.has(item.id)) continue;
    const cat = categorizeNotification(item);
    counts[cat] += 1;
  }
  return counts;
}

export function formatAudioDuration(durationMs?: number): string {
  const secs = Math.max(1, Math.round((durationMs || 0) / 1000));
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function isEmojiOnlyMessage(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 16) return false;
  // Match 1 to 4 emoji codepoints (no alphanumeric ASCII characters)
  if (/[a-zA-Z0-9]/.test(trimmed)) return false;
  return /\p{Extended_Pictographic}/u.test(trimmed);
}

export function filterInboxItems<T extends { username?: string; displayName?: string; subtitle?: string }>(
  items: T[],
  rawQuery: string
): T[] {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return items;
  return items.filter((item) => {
    const hay = `${item.username || ''} ${item.displayName || ''} ${item.subtitle || ''}`.toLowerCase();
    return hay.includes(q);
  });
}
