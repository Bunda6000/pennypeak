/**
 * Registers the service worker that shows the offline screen (public/sw.js). It is only used
 * in the built app: during development it would get in the way of hot reloading.
 * `updateViaCache: 'none'` makes the browser check for a new worker on every visit.
 */
export function registerServiceWorker(
  nav: Pick<Navigator, 'serviceWorker'> | undefined = typeof navigator === 'undefined'
    ? undefined
    : navigator,
  enabled: boolean = import.meta.env.PROD,
): Promise<ServiceWorkerRegistration | undefined> {
  if (!enabled || !nav || !('serviceWorker' in nav)) return Promise.resolve(undefined);
  return nav.serviceWorker
    .register('/sw.js', { scope: '/', updateViaCache: 'none' })
    .catch(() => undefined);
}

/**
 * Tells the service worker whether this device keeps its data locally (docs/adr/061). In device
 * mode it stores a copy of the app so it opens offline; in cloud mode it deletes that copy.
 * Built app only, like the registration itself.
 */
export async function syncOfflineShell(
  mode: 'cloud' | 'device',
  nav: Pick<Navigator, 'serviceWorker'> | undefined = typeof navigator === 'undefined'
    ? undefined
    : navigator,
  enabled: boolean = import.meta.env.PROD,
): Promise<void> {
  if (!enabled || !nav || !('serviceWorker' in nav)) return;
  try {
    const registration = await nav.serviceWorker.ready;
    registration.active?.postMessage({
      type: mode === 'device' ? 'offline-shell:on' : 'offline-shell:off',
    });
  } catch {
    // No worker (private window, blocked): the app just needs a network, as before.
  }
}
