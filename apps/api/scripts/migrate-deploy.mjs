/* eslint-disable no-undef */
// Runs `prisma migrate deploy`. If an earlier build was stopped while a migration was running,
// Prisma refuses to go on (P3009) until that migration is marked rolled back. This marks those
// migrations rolled back and tries once more, so a stopped build cannot block every later one.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/** Names of migrations Prisma reports as started but failed, from its error text. */
export function failedMigrations(output) {
  const names = [...output.matchAll(/The `([^`]+)` migration started at [^\n]*? failed/g)];
  return [...new Set(names.map((m) => m[1]))];
}

function prisma(args) {
  const run = spawnSync('npx', ['prisma', ...args], { encoding: 'utf8' });
  const text = `${run.stdout ?? ''}${run.stderr ?? ''}`;
  process.stdout.write(text);
  return { ok: run.status === 0, text };
}

function main() {
  let result = prisma(['migrate', 'deploy']);
  if (!result.ok) {
    const stuck = failedMigrations(result.text);
    if (stuck.length === 0) process.exit(1);
    for (const name of stuck) {
      console.log(`Marking stuck migration ${name} as rolled back, then trying again.`);
      if (!prisma(['migrate', 'resolve', '--rolled-back', name]).ok) process.exit(1);
    }
    result = prisma(['migrate', 'deploy']);
  }
  process.exit(result.ok ? 0 : 1);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
