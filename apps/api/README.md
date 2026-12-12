## Deploying and migrations

The Vercel build runs `prisma migrate deploy`. If a build is stopped while a migration is running,
the database keeps a half-recorded row and every later build fails with `P3009`. Check the table
actually exists, then mark the row as done (`prisma migrate resolve --applied <name>`, or set
`finished_at` and `applied_steps_count` on the row in `_prisma_migrations`). If the migration did
not run, use `--rolled-back` instead.

Builds that change nothing under `apps/api` are skipped by Vercel and show as "Canceled". That is
expected, not a failure.

`pnpm prisma:deploy` now runs `scripts/migrate-deploy.mjs`: when Prisma reports a migration stuck
from a stopped build, it marks that migration rolled back and tries once more. Write new
migrations so that running them twice is harmless (`CREATE TABLE IF NOT EXISTS`,
`ADD COLUMN IF NOT EXISTS`), because a stopped build can leave the changes in place but the record
unfinished. If the rerun still fails, the build stops and the steps above apply.
