/* Modified for DSH Workbench to integrate the DeepSeek Harness host. */
import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { pageDataCache } from '../lib/page-data-cache';

const disabledPage = { data: null, error: '', status: undefined, loading: false, refreshing: false };

export function usePageData<T>(path: string, enabled = true) {
  const subscribe = useCallback(
    (listener: () => void) => enabled ? pageDataCache.subscribe(path, listener) : () => {},
    [path, enabled],
  );
  const snapshot = useCallback(() => enabled ? pageDataCache.getSnapshot<T>(path) : disabledPage, [path, enabled]);
  const data = useSyncExternalStore(subscribe, snapshot, snapshot);
  const refresh = useCallback(() => enabled ? pageDataCache.refresh(path, true) : Promise.resolve(), [path, enabled]);
  const update = useCallback(
    (change: (current: T | null) => T | null) => pageDataCache.update(path, change),
    [path],
  );
  useEffect(() => {
    if (!enabled) return;
    void pageDataCache.refresh(path);
    const focus = () => void refresh();
    window.addEventListener('focus', focus);
    return () => {
      window.removeEventListener('focus', focus);
    };
  }, [path, refresh, enabled]);
  return { ...data, refresh, update };
}

export function prefetchPageData(paths: string[]) {
  for (const path of paths) void pageDataCache.refresh(path);
}
