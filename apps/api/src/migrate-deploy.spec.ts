import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JavaScript script
import { failedMigrations } from '../scripts/migrate-deploy.mjs';

describe('failedMigrations', () => {
  it('reads the stuck migration names from the Prisma message', () => {
    const text =
      'The `20261212120000_idea_dismissals` migration started at 2026-12-12 11:12:59.355667 UTC failed\n' +
      'The `20261212130000_push_time_zone` migration started at 2026-12-12 12:00:00 UTC failed';
    expect(failedMigrations(text)).toEqual([
      '20261212120000_idea_dismissals',
      '20261212130000_push_time_zone',
    ]);
  });

  it('finds nothing in other errors', () => {
    expect(failedMigrations('ERROR: column "x" already exists')).toEqual([]);
  });
});
