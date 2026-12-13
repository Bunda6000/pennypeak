// Writes dist/offline-manifest.json: every file the app needs to start without a network.
// The service worker (public/sw.js) caches exactly this list for people who keep their data on
// their device (docs/adr/061-offline-app-shell.md). Run after `vite build`.
//
// First it copies the bill reader's engine and language data into dist/ocr, so the reader runs
// from PennyPeak's own site instead of a public CDN. That is what lets scanning work offline.
//  - "files" are always downloaded: the app, and the reader's worker plus the base languages.
//  - "extras" are optional: the reader engine comes in three builds and a phone only uses one,
//    and German/French data is only needed for people who use the app in those languages. The
//    page names the ones it wants when it asks for the download.
import { copyFileSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative, sep } from 'node:path';

const dist = new URL('../dist/', import.meta.url).pathname;
const require = createRequire(import.meta.url);

/** Folder of an installed package, found from its package.json. */
const packageDir = (name) => dirname(require.resolve(`${name}/package.json`));

/** The engine builds that read with the newer text model, one of which a browser picks. */
export const CORE_FILES = [
  'tesseract-core-relaxedsimd-lstm.wasm.js',
  'tesseract-core-simd-lstm.wasm.js',
  'tesseract-core-lstm.wasm.js',
];
/** Languages every person needs (Macedonian and English bills), and the optional ones. */
export const BASE_LANGUAGES = ['mkd', 'eng'];
export const EXTRA_LANGUAGES = ['deu', 'fra'];

function copyReaderAssets() {
  const out = join(dist, 'ocr');
  mkdirSync(join(out, 'core'), { recursive: true });
  mkdirSync(join(out, 'lang'), { recursive: true });
  copyFileSync(
    join(packageDir('tesseract.js'), 'dist', 'worker.min.js'),
    join(out, 'worker.min.js'),
  );
  for (const file of CORE_FILES) {
    copyFileSync(join(packageDir('tesseract.js-core'), file), join(out, 'core', file));
  }
  for (const lang of [...BASE_LANGUAGES, ...EXTRA_LANGUAGES]) {
    const file = `${lang}.traineddata.gz`;
    copyFileSync(
      join(packageDir(`@tesseract.js-data/${lang}`), '4.0.0_best_int', file),
      join(out, 'lang', file),
    );
  }
}

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

const urlOf = (file) => `/${relative(dist, file).split(sep).join('/')}`;
// The size lets the app show a progress bar and tell people how much a download is.
const entry = (url) => ({ url, size: statSync(join(dist, url)).size });

copyReaderAssets();

const files = ['assets', 'device', 'icons']
  .flatMap((folder) => walk(join(dist, folder)))
  .map(urlOf)
  .filter((url) => !url.endsWith('.map'));
const required = [
  '/ocr/worker.min.js',
  ...BASE_LANGUAGES.map((l) => `/ocr/lang/${l}.traineddata.gz`),
];
const extras = walk(join(dist, 'ocr'))
  .map(urlOf)
  .filter((url) => !required.includes(url));

writeFileSync(
  join(dist, 'offline-manifest.json'),
  `${JSON.stringify({
    shell: '/index.html',
    files: [...files, ...required].sort().map(entry),
    extras: extras.sort().map(entry),
  })}\n`,
);
console.log(
  `offline-manifest.json: ${files.length + required.length} files, ${extras.length} optional`,
);
