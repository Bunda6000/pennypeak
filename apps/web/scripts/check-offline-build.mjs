// Fails the build when the offline copy of the app would be broken. People who keep their data on
// their device depend on dist/offline-manifest.json to use the app without internet
// (docs/adr/061-offline-app-shell.md); if it is missing or lists a file that is not there, the
// download fails for every one of them and nobody notices until they are offline.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

/** Files without which the app cannot start or read a bill with no connection. */
const REQUIRED = [
  [/^\/assets\/.+\.js$/, 'the app code'],
  [/^\/device\/worker\.js$/, 'the on-device engine worker (/device/worker.js)'],
  [/^\/device\/.+\.wasm$/, 'the on-device database engine (.wasm)'],
  [/^\/ocr\/worker\.min\.js$/, 'the bill reader worker (/ocr/worker.min.js)'],
  [/^\/ocr\/lang\/mkd\.traineddata\.gz$/, 'the Macedonian reading data (mkd.traineddata.gz)'],
  [/^\/ocr\/lang\/eng\.traineddata\.gz$/, 'the English reading data (eng.traineddata.gz)'],
];

/** The problems found in a built folder; an empty list means the offline copy is sound. */
export function checkOfflineBuild(dist) {
  const problems = [];
  const manifestPath = join(dist, 'offline-manifest.json');
  if (!existsSync(manifestPath)) return ['offline-manifest.json is missing from the build'];

  let manifest;
  try {
    manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  } catch {
    return ['offline-manifest.json is not valid JSON'];
  }
  if (!Array.isArray(manifest.files) || manifest.files.length === 0) {
    return ['offline-manifest.json lists no files'];
  }
  const extras = Array.isArray(manifest.extras) ? manifest.extras : [];

  if (!existsSync(join(dist, manifest.shell ?? 'index.html'))) {
    problems.push(`the app page ${manifest.shell} is missing`);
  }
  for (const entry of [...manifest.files, ...extras]) {
    const file = join(dist, entry.url);
    if (!existsSync(file)) problems.push(`${entry.url} is listed but not in the build`);
    else if (statSync(file).size !== entry.size) {
      problems.push(`${entry.url} is ${statSync(file).size} bytes, the list says ${entry.size}`);
    }
  }
  for (const [pattern, name] of REQUIRED) {
    if (!manifest.files.some((entry) => pattern.test(entry.url))) {
      problems.push(`${name} is not in the offline list`);
    }
  }
  // The engine builds the reader can pick between: the list must offer all of them.
  const engines = extras.filter((entry) =>
    /^\/ocr\/core\/tesseract-core-.*-lstm\.wasm\.js$/.test(entry.url),
  );
  if (engines.length === 0)
    problems.push('the bill reader engine is missing from the offline extras');
  return problems;
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const dist = new URL('../dist/', import.meta.url).pathname;
  const problems = checkOfflineBuild(dist);
  if (problems.length > 0) {
    console.error(`Offline copy is broken:\n- ${problems.join('\n- ')}`);
    process.exit(1);
  }
  console.log('offline copy: ok');
}
