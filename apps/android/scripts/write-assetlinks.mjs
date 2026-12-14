// Writes apps/web/public/.well-known/assetlinks.json from one or more SHA-256 certificate fingerprints.
// Usage: node apps/android/scripts/write-assetlinks.mjs "AA:BB:...:FF" ["<second fingerprint>" ...]
// Use the Play App Signing fingerprint (Play Console -> Setup -> App signing). Add the upload key's
// fingerprint too only if you want to test a locally signed build without the browser bar.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const PACKAGE_NAME = 'com.mijakforge.pennypeak';
const fingerprints = process.argv.slice(2).map((f) => f.trim().toUpperCase());
const valid = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/;

if (fingerprints.length === 0 || fingerprints.some((f) => !valid.test(f))) {
  console.error('Give one or more SHA-256 fingerprints, each like AA:BB:...:FF (32 pairs).');
  process.exit(1);
}

const out = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../web/public/.well-known/assetlinks.json',
);
mkdirSync(dirname(out), { recursive: true });
const statements = [
  {
    relation: ['delegate_permission/common.handle_all_urls'],
    target: {
      namespace: 'android_app',
      package_name: PACKAGE_NAME,
      sha256_cert_fingerprints: fingerprints,
    },
  },
];
writeFileSync(out, JSON.stringify(statements, null, 2) + '\n');
console.log(`Wrote ${out}`);
