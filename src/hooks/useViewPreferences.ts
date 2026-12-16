import { useEffect, useState } from 'react';

/** Device-local presentation only. Use a stable, module-specific key and options. */
export function useViewPreferences<K extends string>(storageKey: string, labels: Readonly<Record<K,string>>, fallback: K) {
  const [mode,setMode] = useState<K>(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved && Object.prototype.hasOwnProperty.call(labels,saved)) return saved as K;
    } catch { /* unavailable storage must not prevent viewing */ }
    return fallback;
  });
  useEffect(() => {
    try { localStorage.setItem(storageKey,mode); } catch { /* local preference only */ }
  },[storageKey,mode]);
  return [mode,setMode] as const;
}
