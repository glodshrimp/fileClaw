import React, { useEffect, useRef } from 'react';
import { useSyncStore } from '../../sync/useSyncStore';

const FOCUS_SYNC_COOLDOWN_MS = 5 * 60 * 1000; // 5 minutes

export const SyncDaemon: React.FC = () => {
  const initSync = useSyncStore((s) => s.initSync);
  const syncNow = useSyncStore((s) => s.syncNow);
  const startedRef = useRef(false);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;

    const bootTimer = window.setTimeout(async () => {
      await initSync();
      const cfg = useSyncStore.getState().config;
      if (cfg?.enabled && cfg.autoSync && cfg.githubToken && cfg.masterPassword) {
        syncNow({ silent: true, mode: 'merge' });
      }
    }, 2500);

    const handleWindowFocus = () => {
      const cfg = useSyncStore.getState().config;
      const status = useSyncStore.getState().status;
      if (!cfg?.enabled || !cfg.autoSync || status === 'syncing') return;
      if (!cfg.githubToken || !cfg.masterPassword) return;

      const lastMs = cfg.lastSyncAt ? Date.parse(cfg.lastSyncAt) : 0;
      if (!lastMs || Date.now() - lastMs > FOCUS_SYNC_COOLDOWN_MS) {
        syncNow({ silent: true, mode: 'merge' });
      }
    };

    window.addEventListener('focus', handleWindowFocus);
    return () => {
      window.clearTimeout(bootTimer);
      window.removeEventListener('focus', handleWindowFocus);
    };
  }, [initSync, syncNow]);

  return null;
};
