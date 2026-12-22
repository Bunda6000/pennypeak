import type { INestApplication } from '@nestjs/common';
import { json, raw } from 'express';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ApiExceptionFilter } from './common/api-exception.filter.js';
import { allowedOrigins } from './common/origins.js';

/** Where backups are sent, and the most unpacked JSON one may hold. */
const BACKUP_PATH = 'api/v1/backup';
const BACKUP_JSON_LIMIT = '40mb';
/** Resend signs the exact bytes it sends, so this one webhook gets its body unparsed. */
const RESEND_WEBHOOK_PATH = 'api/v1/inbound/resend';

/** Shared HTTP setup for the running app and API tests. */
export function configureApp(app: INestApplication): void {
  // A backup can be sent compressed (gzip), and hosting caps a request at about 4.5 MB as sent, so
  // a history ten times that size still fits. This parser is registered first, so it reads
  // backups before the general one below, which then finds the body already read and leaves it.
  // Its limit is on the unpacked JSON and covers this one route only.
  app.use(`/${BACKUP_PATH}`, json({ limit: BACKUP_JSON_LIMIT }));
  app.use(`/${RESEND_WEBHOOK_PATH}`, raw({ type: '*/*', limit: '1mb' }));
  // Every other request: the default 100 kb ceiling is too small for a spreadsheet import's JSON,
  // and hosting refuses more than about 4.5 MB anyway, so this stays just below that.
  (app as NestExpressApplication).useBodyParser('json', { limit: '4mb' });
  app.setGlobalPrefix('api/v1');
  app.useGlobalFilters(new ApiExceptionFilter());
  app.enableCors({ origin: allowedOrigins(), credentials: true });
}
