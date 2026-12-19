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

/** Scope changes must never copy the previous floor's view into the next floor. */
export function useScopedViewPreferences<K extends string>(storageKey: string, labels: Readonly<Record<K,string>>, fallback: K) {
  const [overrides, setOverrides] = useState<Record<string,K>>({});
  let saved: K | undefined = overrides[storageKey];
  if (!saved) {
    try {
      const value = localStorage.getItem(storageKey);
      if (value && Object.prototype.hasOwnProperty.call(labels, value)) saved = value as K;
    } catch { /* local storage is optional */ }
  }
  const setMode = (next: K) => {
    if (!Object.prototype.hasOwnProperty.call(labels, next)) return;
    setOverrides(prev => ({...prev, [storageKey]: next}));
    try { localStorage.setItem(storageKey, next); } catch { /* device preference only */ }
  };
  return [saved ?? fallback, setMode] as const;
}
