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
