// Writes dist/offline-manifest.json: every file the app needs to start without a network.
// The service worker (public/sw.js) caches exactly this list for people who keep their data on
// their device (docs/adr/061-offline-app-shell.md). Run after `vite build`.
import { readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const dist = new URL('../dist/', import.meta.url).pathname;

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

const urlOf = (file) => `/${relative(dist, file).split(sep).join('/')}`;
const files = ['assets', 'device', 'icons']
  .flatMap((folder) => walk(join(dist, folder)))
  .map(urlOf)
  .filter((url) => !url.endsWith('.map'))
  .sort()
  // The size lets the app show a progress bar and tell people how much a download is.
  .map((url) => ({ url, size: statSync(join(dist, url)).size }));

writeFileSync(
  join(dist, 'offline-manifest.json'),
  `${JSON.stringify({ shell: '/index.html', files })}\n`,
);
console.log(`offline-manifest.json: ${files.length} files`);
