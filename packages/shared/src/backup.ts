import { z } from 'zod';

/**
 * A full copy of one person's PennyPeak data, used to move it between the PennyPeak cloud and a
 * device (docs/adr/060-storage-modes.md). It is a plain JSON file: amounts and dates are tagged so
 * they come back exactly (`{ "$n": "1250" }` is a whole number, `{ "$d": "…" }` a date).
 */
export const BACKUP_FORMAT = 'pennypeak-backup';
export const BACKUP_VERSION = 1;

export const backupSchema = z.object({
  format: z.literal(BACKUP_FORMAT),
  version: z.literal(BACKUP_VERSION),
  exportedAt: z.string(),
  user: z.object({
    baseCurrency: z.string().length(3),
    /** Missing in backups made before 26 December 2026. */
    country: z.string().length(2).nullable().optional(),
    locale: z.string().max(10),
    navBar: z.array(z.string().max(40)).max(20),
  }),
  tables: z.record(z.string(), z.array(z.record(z.string(), z.unknown()))),
});

export type BackupFile = z.infer<typeof backupSchema>;

/**
 * "restore" fills an empty account. "merge" adds a backup to an account that already has data:
 * rows that are already there are skipped, so adding the same file twice changes nothing.
 */
export const backupModeSchema = z.enum(['restore', 'merge']).default('restore');
export type BackupMode = z.infer<typeof backupModeSchema>;

export interface BackupImportResponse {
  /** How many rows were added. */
  rows: number;
  /** Rows of the file that the account already had (merge only). */
  skipped: number;
}
