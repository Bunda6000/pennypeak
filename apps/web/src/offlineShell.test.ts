import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import { syncOfflineShell } from './serviceWorker';

const ORIGIN = 'https://app.test';
const abs = (input: string | Request) =>
  new URL(typeof input === 'string' ? input : input.url, ORIGIN).href;

class FakeCache {
  readonly items = new Map<string, Response>();
  async match(input: string | Request) {
    return this.items.get(abs(input))?.clone();
  }
  async put(input: string | Request, response: Response) {
    this.items.set(abs(input), response.clone());
  }
  async keys() {
    return [...this.items.keys()].map((url) => new Request(url));
  }
  async delete(input: string | Request) {
    return this.items.delete(abs(input));
  }
  paths() {
    return [...this.items.keys()].map((url) => new URL(url).pathname).sort();
  }
}

/** Like the browser's Request, which accepts a path and reads it against the site. */
class SiteRequest extends Request {
  constructor(input: string | Request, init?: RequestInit) {
    super(typeof input === 'string' ? new URL(input, ORIGIN).href : input, init);
  }
}

type Handler = (event: Record<string, unknown>) => void;

/** Loads public/sw.js with a fake network and fake caches, the way a browser would run it. */
function loadWorker(files: Record<string, string>) {
  const stores = new Map<string, FakeCache>();
  const handlers = new Map<string, Handler>();
  const state = { online: true, fetched: [] as string[] };
  stores.set('pennypeak-offline-v2', new FakeCache());
  void stores.get('pennypeak-offline-v2')!.put('/offline.html', new Response('offline page'));

  const open = async (name: string) => {
    if (!stores.has(name)) stores.set(name, new FakeCache());
    return stores.get(name)!;
  };
  const caches = {
    open,
    has: async (name: string) => stores.has(name),
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
    match: async (input: string, options?: { cacheName?: string }) =>
      options?.cacheName ? stores.get(options.cacheName)?.match(input) : undefined,
  };
  const network = async (input: string | Request) => {
    const url = new URL(abs(input));
    state.fetched.push(url.pathname);
    if (!state.online) throw new TypeError('offline');
    const body = files[url.pathname];
    if (body === undefined) {
      // The real site answers unknown paths with the home page.
      return new Response(files['/index.html'], { headers: { 'content-type': 'text/html' } });
    }
    const type = url.pathname.endsWith('.json')
      ? 'application/json'
      : url.pathname.endsWith('.html')
        ? 'text/html'
        : 'application/javascript';
    return new Response(body, { headers: { 'content-type': type } });
  };
  const self = {
    location: { origin: ORIGIN },
    registration: { navigationPreload: undefined },
    clients: { claim: async () => undefined },
    skipWaiting: async () => undefined,
    addEventListener: (type: string, handler: Handler) => handlers.set(type, handler),
  };
  runInNewContext(readFileSync(resolve(process.cwd(), 'public/sw.js'), 'utf8'), {
    self,
    caches,
    fetch: network,
    Request: SiteRequest,
    Response,
    URL,
    Promise,
    Boolean,
    Set,
    console,
  });

  async function dispatchFetch(path: string, mode: 'navigate' | 'no-cors' = 'no-cors') {
    const request = new Request(`${ORIGIN}${path}`);
    Object.defineProperty(request, 'mode', { value: mode });
    let answer: Promise<Response> | undefined;
    handlers.get('fetch')!({
      request,
      preloadResponse: Promise.resolve(undefined),
      respondWith: (response: Promise<Response>) => (answer = response),
    });
    return answer;
  }
  async function message(type: string) {
    const waits: Promise<unknown>[] = [];
    handlers.get('message')!({ data: { type }, waitUntil: (p: Promise<unknown>) => waits.push(p) });
    await Promise.all(waits);
  }
  return { stores, state, dispatchFetch, message };
}

const SITE = {
  '/index.html': '<html>app v1</html>',
  '/offline-manifest.json': JSON.stringify({
    shell: '/index.html',
    files: ['/assets/app-AAA.js', '/device/worker.js', '/device/assets/engine-111.wasm'],
  }),
  '/assets/app-AAA.js': 'app code',
  '/device/worker.js': 'worker v1',
  '/device/assets/engine-111.wasm': 'engine',
};

describe('offline app shell (service worker)', () => {
  it('stores nothing and passes everything through until device mode is switched on', async () => {
    const { stores, dispatchFetch } = loadWorker(SITE);
    const response = await (await dispatchFetch('/assets/app-AAA.js'))!;
    expect(await response.text()).toBe('app code');
    expect(stores.has('pennypeak-app')).toBe(false);
  });

  it('answers a page load offline with the offline screen for cloud users', async () => {
    const { state, dispatchFetch } = loadWorker(SITE);
    state.online = false;
    const response = await (await dispatchFetch('/bills', 'navigate'))!;
    expect(await response.text()).toBe('offline page');
  });

  it('keeps the whole app when switched on, and opens it with no network', async () => {
    const { stores, state, message, dispatchFetch } = loadWorker(SITE);
    await message('offline-shell:on');
    expect(stores.get('pennypeak-app')!.paths()).toEqual([
      '/__offline_shell__',
      '/assets/app-AAA.js',
      '/device/assets/engine-111.wasm',
      '/device/worker.js',
      '/index.html',
    ]);

    state.online = false;
    const page = await (await dispatchFetch('/bills', 'navigate'))!;
    expect(await page.text()).toBe('<html>app v1</html>');
    const script = await (await dispatchFetch('/assets/app-AAA.js'))!;
    expect(await script.text()).toBe('app code');
    const engine = await (await dispatchFetch('/device/assets/engine-111.wasm'))!;
    expect(await engine.text()).toBe('engine');
  });

  it('does not touch API calls or other sites', async () => {
    const { message, dispatchFetch } = loadWorker(SITE);
    await message('offline-shell:on');
    expect(await dispatchFetch('/api/v1/me')).toBeUndefined();
  });

  it('takes a new engine worker when online, and a new page, and drops files of old versions', async () => {
    const { stores, message } = loadWorker(SITE);
    await message('offline-shell:on');

    const next = {
      ...SITE,
      '/index.html': '<html>app v2</html>',
      '/offline-manifest.json': JSON.stringify({
        shell: '/index.html',
        files: ['/assets/app-BBB.js', '/device/worker.js', '/device/assets/engine-111.wasm'],
      }),
      '/assets/app-BBB.js': 'app code 2',
      '/device/worker.js': 'worker v2',
    };
    const second = loadWorker(next);
    second.stores.set('pennypeak-app', stores.get('pennypeak-app')!);
    await second.message('offline-shell:on');

    const paths = second.stores.get('pennypeak-app')!.paths();
    expect(paths).toContain('/assets/app-BBB.js');
    expect(paths).not.toContain('/assets/app-AAA.js');
    const worker = await (await second.dispatchFetch('/device/worker.js'))!;
    expect(await worker.text()).toBe('worker v2');
    const page = await (await second.dispatchFetch('/bills', 'navigate'))!;
    expect(await page.text()).toBe('<html>app v2</html>');
  });

  it('never keeps the home page under a file’s name', async () => {
    const { stores, message, dispatchFetch } = loadWorker(SITE);
    await message('offline-shell:on');
    await dispatchFetch('/assets/gone-ZZZ.js');
    expect(stores.get('pennypeak-app')!.paths()).not.toContain('/assets/gone-ZZZ.js');
  });

  it('deletes the copy when switched off', async () => {
    const { stores, state, message, dispatchFetch } = loadWorker(SITE);
    await message('offline-shell:on');
    await message('offline-shell:off');
    expect(stores.has('pennypeak-app')).toBe(false);
    state.online = false;
    const response = await (await dispatchFetch('/bills', 'navigate'))!;
    expect(await response.text()).toBe('offline page');
  });
});

describe('syncOfflineShell', () => {
  const nav = (postMessage: () => void) =>
    ({
      serviceWorker: { ready: Promise.resolve({ active: { postMessage } }) },
    }) as unknown as Navigator;

  it('tells the worker to keep the app in device mode and to drop it in cloud mode', async () => {
    const post = vi.fn();
    await syncOfflineShell('device', nav(post), true);
    await syncOfflineShell('cloud', nav(post), true);
    expect(post).toHaveBeenNthCalledWith(1, { type: 'offline-shell:on' });
    expect(post).toHaveBeenNthCalledWith(2, { type: 'offline-shell:off' });
  });

  it('does nothing in development or without service workers', async () => {
    const post = vi.fn();
    await syncOfflineShell('device', nav(post), false);
    await syncOfflineShell('device', {} as Navigator, true);
    expect(post).not.toHaveBeenCalled();
  });
});
