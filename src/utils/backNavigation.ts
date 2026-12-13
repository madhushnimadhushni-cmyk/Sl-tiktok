import { useEffect, useRef } from 'react';

interface BackHandlerEntry {
  id: number;
  priority: number;
  onBack: () => void;
}

let nextHandlerId = 1;
const activeHandlers: BackHandlerEntry[] = [];
const layerListeners = new Set<() => void>();

function notifyLayerListeners() {
  layerListeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // Ignore listener error
    }
  });
}

export function subscribeBackLayerChanges(cb: () => void): () => void {
  layerListeners.add(cb);
  return () => {
    layerListeners.delete(cb);
  };
}

export function getActiveBackHandlerCount(): number {
  return activeHandlers.length;
}

export function dispatchTopBackHandler(): boolean {
  if (activeHandlers.length === 0) return false;
  // Pick highest priority; break ties by most recently mounted/activated handler
  let bestIdx = activeHandlers.length - 1;
  for (let i = activeHandlers.length - 2; i >= 0; i--) {
    if (activeHandlers[i].priority > activeHandlers[bestIdx].priority) {
      bestIdx = i;
    }
  }
  const target = activeHandlers[bestIdx];
  if (!target) return false;
  target.onBack();
  return true;
}

export function syncHistorySentinel(hasActiveAppLayer: boolean): void {
  if (typeof window === 'undefined' || !window.history) return;
  try {
    if (hasActiveAppLayer && !window.history.state?.slNav) {
      window.history.pushState({ ...(window.history.state || {}), slNav: true }, '');
    }
  } catch {
    // Ignore history API restrictions in sandboxed environments
  }
}

export function useBackHandler(active: boolean, onBack: () => void, priority = 10): void {
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;

  useEffect(() => {
    if (!active) return;
    const id = nextHandlerId++;
    const entry: BackHandlerEntry = {
      id,
      priority,
      onBack: () => onBackRef.current(),
    };
    activeHandlers.push(entry);
    notifyLayerListeners();

    return () => {
      const idx = activeHandlers.findIndex((h) => h.id === id);
      if (idx !== -1) {
        activeHandlers.splice(idx, 1);
        notifyLayerListeners();
      }
    };
  }, [active, priority]);
}
