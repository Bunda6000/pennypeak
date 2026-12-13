import 'reflect-metadata';
import { PGlite } from '@electric-sql/pglite';
import { type INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { type BackupFile, type BackupImportResponse, type BackupMode } from '@pennypeak/shared';
import { BackupService } from '../backup/backup.service.js';
import { PrismaService } from './prisma.service.device.js';
import { DEVICE_USER_EMAIL, DEVICE_USER_ID } from './device-user.js';
import { deviceModule } from './device.module.js';
import { Dispatcher, type DeviceRequest, type DeviceResponse } from './dispatcher.js';

export interface Migration {
  name: string;
  sql: string;
}

export interface EngineOptions {
  /** Where PGlite keeps its files, e.g. `idb://pennypeak`. Leave out for memory only (tests). */
  dataDir?: string;
  migrations: Migration[];
}

/**
 * PennyPeak's API running on one device: a Postgres in the browser, the same services and
 * controllers as the server, and one fixed person. See docs/adr/060-storage-modes.md.
 */
export class DeviceEngine {
  private constructor(
    private readonly db: PGlite,
    private readonly prisma: PrismaService,
    private readonly app: INestApplicationContext,
    private readonly dispatcher: Dispatcher,
  ) {}

  static async start(options: EngineOptions): Promise<DeviceEngine> {
    const db = options.dataDir ? new PGlite(options.dataDir) : new PGlite();
    await db.waitReady;
    await applyMigrations(db, options.migrations);
    const prisma = new PrismaService(db);
    const app = await NestFactory.createApplicationContext(
      deviceModule(prisma as unknown as Parameters<typeof deviceModule>[0]),
      { logger: false, abortOnError: false },
    );
    const engine = new DeviceEngine(db, prisma, app, new Dispatcher(app));
    await engine.ensureUser();
    return engine;
  }

  async handle(request: DeviceRequest): Promise<DeviceResponse> {
    await this.ensureUser();
    return this.dispatcher.handle(request);
  }

  exportBackup(): Promise<BackupFile> {
    return this.app.get(BackupService).export(DEVICE_USER_ID);
  }

  async importBackup(
    file: BackupFile,
    mode: BackupMode = 'restore',
  ): Promise<BackupImportResponse> {
    await this.ensureUser();
    const backups = this.app.get(BackupService);
    return mode === 'merge'
      ? backups.merge(DEVICE_USER_ID, file)
      : backups.import(DEVICE_USER_ID, file);
  }

  /** Deletes everything the person has here and starts again with an empty account. */
  async wipe(): Promise<void> {
    await this.prisma.user.deleteMany({ where: { id: DEVICE_USER_ID } });
    await this.ensureUser();
  }

  async close(): Promise<void> {
    await this.app.close();
    await this.prisma.$disconnect();
    await this.db.close();
  }

  private async ensureUser(): Promise<void> {
    await this.prisma.user.upsert({
      where: { id: DEVICE_USER_ID },
      update: {},
      // The password hash is never checked: nobody signs in on a device.
      create: { id: DEVICE_USER_ID, email: DEVICE_USER_EMAIL, passwordHash: '!' },
    });
  }
}

/** Runs the server's own migration files, once each, in order. Row security is for the hosted database only. */
async function applyMigrations(db: PGlite, migrations: Migration[]): Promise<void> {
  await db.exec('CREATE TABLE IF NOT EXISTS _device_migrations (name text PRIMARY KEY)');
  const done = new Set(
    (await db.query<{ name: string }>('SELECT name FROM _device_migrations')).rows.map(
      (r) => r.name,
    ),
  );
  for (const migration of [...migrations].sort((a, b) => a.name.localeCompare(b.name))) {
    if (done.has(migration.name)) continue;
    const sql = migration.sql
      .split('\n')
      .filter((line) => !/ROW LEVEL SECURITY/i.test(line))
      .join('\n');
    await db.transaction(async (tx) => {
      await tx.exec(sql);
      await tx.query('INSERT INTO _device_migrations (name) VALUES ($1)', [migration.name]);
    });
  }
}
