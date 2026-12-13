import type { PGlite } from '@electric-sql/pglite';
import { PrismaPGlite } from 'pglite-prisma-adapter';
import { PrismaClient } from '../generated/prisma-local/client.js';

/**
 * The database client on a device (docs/adr/060-storage-modes.md). The device build of the API
 * swaps `prisma/prisma.service.ts` for this file, so every repository gets this client under the
 * same name. It talks to PGlite, a Postgres that runs inside the browser and keeps its files in
 * the browser's own storage, instead of to a server.
 */
export class PrismaService extends PrismaClient {
  constructor(db: PGlite) {
    super({ adapter: new PrismaPGlite(db) });
  }
}
