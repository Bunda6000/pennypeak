import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { checkOfflineBuild } from './check-offline-build.mjs';

const made = [];
afterEach(() => made.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true })));

const GOOD = {
  '/index.html': 'page',
  '/assets/app-1.js': 'code',
  '/device/worker.js': 'worker',
  '/device/assets/engine-1.wasm': 'engine',
  '/ocr/worker.min.js': 'ocr',
  '/ocr/lang/mkd.traineddata.gz': 'mkd',
  '/ocr/lang/eng.traineddata.gz': 'eng',
  '/ocr/core/tesseract-core-simd-lstm.wasm.js': 'core',
};

/** A fake built folder; `manifest` can be changed or left out to break it. */
function build(files = GOOD, change = (m) => m) {
  const dist = mkdtempSync(join(tmpdir(), 'pp-dist-'));
  made.push(dist);
  for (const [url, body] of Object.entries(files)) {
    mkdirSync(dirname(join(dist, url)), { recursive: true });
    writeFileSync(join(dist, url), body);
  }
  const list = (urls) => urls.map((url) => ({ url, size: files[url]?.length ?? 1 }));
  const extras = Object.keys(files).filter((url) => url.startsWith('/ocr/core/'));
  const manifest = {
    shell: '/index.html',
    files: list(Object.keys(files).filter((url) => url !== '/index.html' && !extras.includes(url))),
    extras: list(extras),
  };
  const final = change(manifest);
  if (final) writeFileSync(join(dist, 'offline-manifest.json'), JSON.stringify(final));
  return dist;
}

describe('offline build check', () => {
  it('accepts a sound build', () => {
    expect(checkOfflineBuild(build())).toEqual([]);
  });

  it('fails when the manifest is missing', () => {
    expect(checkOfflineBuild(build(GOOD, () => null))).toEqual([
      'offline-manifest.json is missing from the build',
    ]);
  });

  it('fails when the manifest is not JSON or lists nothing', () => {
    const dist = build(GOOD, () => null);
    writeFileSync(join(dist, 'offline-manifest.json'), '<html>');
    expect(checkOfflineBuild(dist)).toEqual(['offline-manifest.json is not valid JSON']);
    writeFileSync(join(dist, 'offline-manifest.json'), '{"files":[]}');
    expect(checkOfflineBuild(dist)).toEqual(['offline-manifest.json lists no files']);
  });

  it('fails when a listed file is not in the build or has another size', () => {
    const missing = build(GOOD, (m) => ({
      ...m,
      files: [...m.files, { url: '/assets/gone.js', size: 4 }],
    }));
    expect(checkOfflineBuild(missing)).toContain('/assets/gone.js is listed but not in the build');
    const wrong = build(GOOD, (m) => ({
      ...m,
      files: m.files.map((f) => (f.url === '/assets/app-1.js' ? { ...f, size: 999 } : f)),
    }));
    expect(checkOfflineBuild(wrong).join()).toMatch(/app-1\.js is 4 bytes, the list says 999/);
  });

  it('fails when the app engine or the bill reader would not be kept', () => {
    const noEngine = build(GOOD, (m) => ({
      ...m,
      files: m.files.filter((f) => !f.url.endsWith('.wasm')),
    }));
    expect(checkOfflineBuild(noEngine).join()).toMatch(/database engine/);
    const noReader = build(GOOD, (m) => ({
      ...m,
      files: m.files.filter((f) => !f.url.startsWith('/ocr/')),
      extras: [],
    }));
    const found = checkOfflineBuild(noReader).join('\n');
    expect(found).toMatch(/Macedonian reading data/);
    expect(found).toMatch(/bill reader engine is missing/);
  });
});
