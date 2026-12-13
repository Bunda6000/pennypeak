import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import {
  type BackupFile,
  type BackupImportResponse,
  type BackupMode,
  backupModeSchema,
  backupSchema,
} from '@pennypeak/shared';
import { type AuthenticatedUser, CurrentUser } from '../auth/current-user.decorator.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { BackupService } from './backup.service.js';

@Controller('backup')
export class BackupController {
  constructor(private readonly backup: BackupService) {}

  /** Everything the person owns, as one file they can move to another place (ADR-060). */
  @Get()
  download(@CurrentUser() user: AuthenticatedUser): Promise<BackupFile> {
    return this.backup.export(user.id);
  }

  /**
   * Restores a backup into an empty account, or with `?mode=merge` adds it to an account that
   * already has data, skipping what is already there.
   */
  @Post()
  restore(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe<BackupFile>(backupSchema)) body: BackupFile,
    @Query('mode', new ZodValidationPipe<BackupMode>(backupModeSchema)) mode: BackupMode,
  ): Promise<BackupImportResponse> {
    return mode === 'merge' ? this.backup.merge(user.id, body) : this.backup.import(user.id, body);
  }
}
