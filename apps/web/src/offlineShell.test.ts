import { Blob as NodeBlob } from 'node:buffer';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';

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
  const state = { online: true, fetched: [] as string[], told: [] as Record<string, unknown>[] };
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
    clients: {
      claim: async () => undefined,
      matchAll: async () => [{ postMessage: (m: Record<string, unknown>) => state.told.push(m) }],
    },
    skipWaiting: async () => undefined,
    addEventListener: (type: string, handler: Handler) => handlers.set(type, handler),
  };
  runInNewContext(readFileSync(resolve(process.cwd(), 'public/sw.js'), 'utf8'), {
    self,
    caches,
    fetch: network,
    Request: SiteRequest,
    Blob: NodeBlob,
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
  async function message(
    type: string,
    source?: { postMessage: (m: unknown) => void },
    extras?: string[],
  ) {
    const waits: Promise<unknown>[] = [];
    handlers.get('message')!({
      data: { type, extras },
      source,
      waitUntil: (p: Promise<unknown>) => waits.push(p),
    });
    await Promise.all(waits);
  }
  return { stores, state, dispatchFetch, message };
}

const SITE = {
  '/index.html': '<html>app v1</html>',
  '/offline-manifest.json': JSON.stringify({
    shell: '/index.html',
    files: [
      { url: '/assets/app-AAA.js', size: 8 },
      { url: '/device/worker.js', size: 9 },
      { url: '/device/assets/engine-111.wasm', size: 6 },
      { url: '/ocr/worker.min.js', size: 7 },
    ],
    extras: [
      { url: '/ocr/core/tesseract-core-simd-lstm.wasm.js', size: 20 },
      { url: '/ocr/core/tesseract-core-lstm.wasm.js', size: 21 },
      { url: '/ocr/lang/deu.traineddata.gz', size: 5 },
    ],
  }),
  '/assets/app-AAA.js': 'app code',
  '/device/worker.js': 'worker v1',
  '/device/assets/engine-111.wasm': 'engine',
  '/ocr/worker.min.js': 'ocr job',
  '/ocr/core/tesseract-core-simd-lstm.wasm.js': 'engine for fast phones',
  '/ocr/core/tesseract-core-lstm.wasm.js': 'engine for old phones',
  '/ocr/lang/deu.traineddata.gz': 'deutsch',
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
      '/__offline_complete__',
      '/__offline_shell__',
      '/assets/app-AAA.js',
      '/device/assets/engine-111.wasm',
      '/device/worker.js',
      '/index.html',
      '/ocr/worker.min.js',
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
        files: [
          { url: '/assets/app-BBB.js', size: 10 },
          { url: '/device/worker.js', size: 9 },
          { url: '/device/assets/engine-111.wasm', size: 6 },
        ],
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

describe('offline download progress', () => {
  const lastTold = (told: Record<string, unknown>[]) => told[told.length - 1];

  it('counts bytes as they arrive and ends ready with everything counted', async () => {
    const { state, message } = loadWorker(SITE);
    await message('offline-shell:on');
    // 8 + 9 + 6 + 7 bytes of files. The page is told the total first, then growing progress.
    const downloading = state.told.filter((m) => m.state === 'downloading');
    expect(downloading[0]).toMatchObject({ total: 30 });
    expect(lastTold(state.told)).toMatchObject({ state: 'ready', done: 30, total: 30 });
  });

  it('only fetches what changed when updating, plus the engine worker file', async () => {
    const first = loadWorker(SITE);
    await first.message('offline-shell:on');
    const second = loadWorker(SITE);
    second.stores.set('pennypeak-app', first.stores.get('pennypeak-app')!);
    await second.message('offline-shell:on');
    // Nothing new except the worker file, which always keeps its name: 9 bytes.
    expect(lastTold(second.state.told)).toMatchObject({ state: 'ready', total: 9 });
  });

  it('answers a status question: not downloaded, then ready', async () => {
    const { message } = loadWorker(SITE);
    const answers: Record<string, unknown>[] = [];
    const source = { postMessage: (m: unknown) => answers.push(m as Record<string, unknown>) };
    await message('offline-shell:status', source);
    await message('offline-shell:on');
    await message('offline-shell:status', source);
    expect(answers[0]).toMatchObject({ type: 'offline-shell:state', state: 'idle' });
    expect(answers[1]).toMatchObject({ type: 'offline-shell:state', state: 'ready' });
  });

  it('reports a failure, keeps what arrived, and finishes the rest on the next try', async () => {
    // The engine file is missing from the site: the download fails after the others arrive.
    const broken = { ...SITE } as Record<string, string>;
    delete broken['/device/assets/engine-111.wasm'];
    const flaky = loadWorker(broken);
    await flaky.message('offline-shell:on');
    expect(lastTold(flaky.state.told)).toMatchObject({ state: 'failed' });
    expect(flaky.stores.get('pennypeak-app')!.paths()).toContain('/assets/app-AAA.js');

    const retry = loadWorker(SITE);
    retry.stores.set('pennypeak-app', flaky.stores.get('pennypeak-app')!);
    await retry.message('offline-shell:on');
    expect(lastTold(retry.state.told)).toMatchObject({ state: 'ready' });
    // Only what was missing, plus the worker file, was fetched again.
    expect(retry.state.fetched).not.toContain('/assets/app-AAA.js');
  });
});

describe('offline copy of the bill reader', () => {
  const lastTold = (told: Record<string, unknown>[]) => told[told.length - 1];
  const SIMD = '/ocr/core/tesseract-core-simd-lstm.wasm.js';

  it('keeps the reader worker and base languages without being asked, and the engine only when asked', async () => {
    const plain = loadWorker(SITE);
    await plain.message('offline-shell:on');
    expect(plain.stores.get('pennypeak-app')!.paths()).toContain('/ocr/worker.min.js');
    expect(plain.stores.get('pennypeak-app')!.paths()).not.toContain(SIMD);

    const asked = loadWorker(SITE);
    await asked.message('offline-shell:on', undefined, [SIMD, '/ocr/lang/deu.traineddata.gz']);
    const paths = asked.stores.get('pennypeak-app')!.paths();
    expect(paths).toContain(SIMD);
    expect(paths).toContain('/ocr/lang/deu.traineddata.gz');
    // The engine build for old phones was not asked for, so it is not downloaded.
    expect(paths).not.toContain('/ocr/core/tesseract-core-lstm.wasm.js');
    // The progress bar counts what was asked for: 30 bytes of app + 20 + 5.
    expect(lastTold(asked.state.told)).toMatchObject({ state: 'ready', total: 55 });
  });

  it('ignores files that are not in the build list', async () => {
    const { stores, message, state } = loadWorker(SITE);
    await message('offline-shell:on', undefined, ['/api/v1/me', '/ocr/core/made-up.js']);
    expect(state.fetched).not.toContain('/api/v1/me');
    expect(stores.get('pennypeak-app')!.paths()).not.toContain('/ocr/core/made-up.js');
  });

  it('serves the reader files with no network once they are kept', async () => {
    const { state, message, dispatchFetch } = loadWorker(SITE);
    await message('offline-shell:on', undefined, [SIMD]);
    state.online = false;
    for (const path of ['/ocr/worker.min.js', SIMD]) {
      const response = await (await dispatchFetch(path))!;
      expect(response.status).toBe(200);
    }
  });

  it('keeps a reader file that was fetched while online, such as another language', async () => {
    const { stores, message, dispatchFetch } = loadWorker(SITE);
    await message('offline-shell:on');
    await (await dispatchFetch('/ocr/lang/deu.traineddata.gz'))!;
    expect(stores.get('pennypeak-app')!.paths()).toContain('/ocr/lang/deu.traineddata.gz');
  });
});
