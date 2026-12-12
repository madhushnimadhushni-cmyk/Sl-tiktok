import { useEffect, useState } from 'react';
import { getCachedIdbUrl, isIdbUrl, resolveIdbUrl } from '../services/indexedDbService';

export function useResolvedMediaUrl(rawUrl?: string | null): string {
  const [resolved, setResolved] = useState<string>(() => getCachedIdbUrl(rawUrl));

  useEffect(() => {
    if (!rawUrl) {
      setResolved('');
      return;
    }
    if (!isIdbUrl(rawUrl)) {
      setResolved(rawUrl);
      return;
    }
    const cached = getCachedIdbUrl(rawUrl);
    if (cached) {
      setResolved(cached);
      return;
    }
    let active = true;
    resolveIdbUrl(rawUrl).then((nextUrl) => {
      if (active) setResolved(nextUrl);
    });
    return () => {
      active = false;
    };
  }, [rawUrl]);

  return resolved;
}
