import { createAccessController } from './access.js';
/** Browser singleton. Endpoint and timings are build-time settings (see docs/ONLINE_ONLY.md). */
export const access = createAccessController({
  url: import.meta.env.VITE_HEARTBEAT_URL || undefined,
  interval: import.meta.env.VITE_HEARTBEAT_INTERVAL_MS,
  maxAge: import.meta.env.VITE_HEARTBEAT_MAX_AGE_MS,
  timeout: import.meta.env.VITE_HEARTBEAT_TIMEOUT_MS,
});
/**
 * Remove everything an earlier release left behind that could run the application without the
 * network: service workers and their application-shell caches. Business data (IndexedDB) is untouched.
 */
export async function purgeOfflineShell() {
  try {
    const regs = (await navigator.serviceWorker?.getRegistrations?.()) || [];
    await Promise.all(regs.map((r) => r.unregister()));
    for (const key of (await globalThis.caches?.keys?.()) || [])
      if (key.startsWith('servixa-shell-')) await caches.delete(key);
  } catch {
    /* best effort: the heartbeat gate does not depend on this cleanup */
  }
}
