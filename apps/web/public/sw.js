// PennyPeak service worker. It does two things:
//  1. Shows a friendly offline screen when a page cannot load.
//  2. For people who keep their data on their own device (storage mode "device"), keeps a copy of
//     the app itself so it opens without a network. That copy is switched on and off by the page
//     with a message, and does not exist for anyone else: for cloud users nothing is stored and
//     every deploy shows up straight away.
// See docs/adr/041-installable-app.md and docs/adr/061-offline-app-shell.md.

// Bump the version only when offline.html changes; the old copy is then deleted.
const CACHE = 'pennypeak-offline-v2';
const OFFLINE_URL = '/offline.html';

// The app copy for device mode. The FLAG entry is how this worker knows it is switched on
// (a worker can be stopped at any time, so it cannot keep that in a variable).
const APP_CACHE = 'pennypeak-app';
const FLAG = '/__offline_shell__';
const SHELL = '/index.html';
const MANIFEST = '/offline-manifest.json';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.add(new Request(OFFLINE_URL, { cache: 'reload' })))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(
        names
          .filter((name) => name !== CACHE && name !== APP_CACHE)
          .map((name) => caches.delete(name)),
      );
      // Starts the page request while the worker wakes up, so pages are not slowed down.
      if (self.registration.navigationPreload) await self.registration.navigationPreload.enable();
      await self.clients.claim();
    })(),
  );
});

async function isOn() {
  if (!(await caches.has(APP_CACHE))) return false;
  const cache = await caches.open(APP_CACHE);
  return Boolean(await cache.match(FLAG));
}

// Files of the built app that are the same until the next deploy (their names carry a hash), plus
// the on-device engine and the bill reader (/ocr). Everything else, and every API call, is never touched.
function isAppFile(pathname) {
  return (
    pathname.startsWith('/assets/') ||
    pathname.startsWith('/device/') ||
    pathname.startsWith('/icons/') ||
    pathname.startsWith('/ocr/') ||
    pathname === '/manifest.webmanifest'
  );
}

// The one app file whose name does not change with its content.
const ALWAYS_FRESH = '/device/worker.js';

function storable(response, pathname) {
  if (!response.ok || response.status !== 200) return false;
  // An unknown path is answered with the home page; never keep that under a file's name.
  const type = response.headers.get('content-type') || '';
  return pathname === SHELL || !type.includes('text/html');
}

async function handleNavigate(event) {
  try {
    const preloaded = await event.preloadResponse;
    const response = preloaded || (await fetch(event.request));
    if (response.ok && (await isOn())) {
      const type = response.headers.get('content-type') || '';
      if (type.includes('text/html')) {
        const cache = await caches.open(APP_CACHE);
        await cache.put(SHELL, response.clone());
      }
    }
    return response;
  } catch {
    if (await isOn()) {
      const cache = await caches.open(APP_CACHE);
      const shell = await cache.match(SHELL);
      if (shell) return shell;
    }
    const offline = await caches.match(OFFLINE_URL, { cacheName: CACHE });
    return offline ?? Response.error();
  }
}

async function handleAppFile(request, pathname) {
  if (!(await isOn())) return fetch(request);
  const cache = await caches.open(APP_CACHE);
  if (pathname !== ALWAYS_FRESH) {
    const hit = await cache.match(request);
    if (hit) return hit;
  }
  try {
    const response = await fetch(request);
    if (storable(response, pathname)) await cache.put(request, response.clone());
    return response;
  } catch (error) {
    const hit = await cache.match(request);
    if (hit) return hit;
    throw error;
  }
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  if (request.mode === 'navigate') {
    event.respondWith(handleNavigate(event));
    return;
  }
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !isAppFile(url.pathname)) return;
  event.respondWith(handleAppFile(request, url.pathname));
});

// What the download is doing, for the progress bar. The page asks for it with "offline-shell:status"
// and is also told as it changes. A worker can be stopped at any time, so the cache decides what
// "ready" means: the FLAG says it is switched on and COMPLETE says a whole version was stored once.
const COMPLETE = '/__offline_complete__';
let job = { state: 'idle', done: 0, total: 0 };
let cancelled = false;
let lastTold = 0;

async function tell(target, force) {
  const now = Date.now();
  if (!force && now - lastTold < 150) return;
  lastTold = now;
  const message = { type: 'offline-shell:state', ...job };
  if (target) target.postMessage(message);
  else
    for (const client of await self.clients.matchAll({ includeUncontrolled: true }))
      client.postMessage(message);
}

async function status() {
  if (job.state === 'downloading' || job.state === 'failed') return job;
  if (await caches.has(APP_CACHE)) {
    const cache = await caches.open(APP_CACHE);
    if ((await cache.match(FLAG)) && (await cache.match(COMPLETE))) {
      return { state: 'ready', done: 0, total: 0 };
    }
  }
  return { state: 'idle', done: 0, total: 0 };
}

// Reads a file while counting what has arrived, so the bar moves during the big ones too.
async function download(url) {
  const response = await fetch(url);
  if (!response.ok || !response.body) return response;
  const reader = response.body.getReader();
  const chunks = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (cancelled) {
      await reader.cancel();
      throw new Error('cancelled');
    }
    chunks.push(value);
    job.done += value.byteLength;
    await tell(null, false);
  }
  return new Response(new Blob(chunks), {
    status: response.status,
    headers: response.headers,
  });
}

// Switch the app copy on: keep every file of this version, then drop what older versions left.
async function turnOn(extraUrls) {
  if (job.state === 'downloading') return;
  cancelled = false;
  job = { state: 'downloading', done: 0, total: 0 };
  try {
    const cache = await caches.open(APP_CACHE);
    await cache.put(FLAG, new Response('on'));
    const manifest = await (await fetch(MANIFEST, { cache: 'reload' })).json();
    // Optional files (the reader engine build a phone uses, extra languages) only when asked for.
    const asked = new Set(Array.isArray(extraUrls) ? extraUrls : []);
    const chosen = [
      ...manifest.files,
      ...(manifest.extras || []).filter((file) => asked.has(file.url)),
    ];
    const wanted = new Set([SHELL, ...chosen.map((file) => file.url)]);
    await cache.put(SHELL, await fetch(SHELL, { cache: 'reload' }));

    // The worker file keeps its name between versions, so it is always fetched again.
    const queue = [];
    for (const file of chosen) {
      if (file.url === ALWAYS_FRESH || !(await cache.match(file.url))) queue.push(file);
    }
    job.total = queue.reduce((sum, file) => sum + file.size, 0);
    await tell(null, true);

    // A few at a time: the engine is about 20 MB and must not be held in memory all at once.
    const next = async () => {
      for (let file = queue.shift(); file; file = queue.shift()) {
        const response = await download(file.url);
        if (cancelled) throw new Error('cancelled');
        // A listed file that is missing (answered with the home page) is a broken download.
        if (!storable(response, file.url)) throw new Error(`${file.url}: ${response.status}`);
        await cache.put(file.url, response);
      }
    };
    await Promise.all([next(), next(), next()]);

    for (const request of await cache.keys()) {
      const path = new URL(request.url).pathname;
      if (path !== FLAG && path !== COMPLETE && !wanted.has(path)) await cache.delete(request);
    }
    await cache.put(COMPLETE, new Response('done'));
    job = { state: 'ready', done: job.total, total: job.total };
  } catch {
    // Stopped on purpose, or the connection dropped: what was stored stays, and the next try
    // only fetches what is missing.
    job = cancelled
      ? { state: 'idle', done: 0, total: 0 }
      : { state: 'failed', done: job.done, total: job.total };
  }
  await tell(null, true);
}

self.addEventListener('message', (event) => {
  const type = event.data && event.data.type;
  if (type === 'offline-shell:on') event.waitUntil(turnOn(event.data.extras));
  else if (type === 'offline-shell:off') {
    cancelled = true;
    job = { state: 'idle', done: 0, total: 0 };
    event.waitUntil(caches.delete(APP_CACHE).then(() => tell(null, true)));
  } else if (type === 'offline-shell:status') {
    const from = event.source;
    event.waitUntil(
      status().then((now) => from && from.postMessage({ type: 'offline-shell:state', ...now })),
    );
  }
});

// Notifications about bills and from the coach (Web Push). The server sends { title, body, url }; nothing is stored.
self.addEventListener('push', (event) => {
  let data;
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  const title = typeof data.title === 'string' && data.title ? data.title : 'PennyPeak';
  const options = {
    body: typeof data.body === 'string' ? data.body : '',
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    data: { url: typeof data.url === 'string' && data.url.startsWith('/') ? data.url : '/coach' },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || '/coach';
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of windows) {
        if ('focus' in client) {
          await client.focus();
          if ('navigate' in client) await client.navigate(url).catch(() => undefined);
          return;
        }
      }
      await self.clients.openWindow(url);
    })(),
  );
});
