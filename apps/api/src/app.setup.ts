import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ApiExceptionFilter } from './common/api-exception.filter.js';
import { allowedOrigins } from './common/origins.js';

/** Shared HTTP setup for the running app and API tests. */
export function configureApp(app: INestApplication): void {
  // A backup file (ADR-060) is a few hundred kilobytes; the default 100 kb ceiling would refuse it.
  // Hosting caps a request at about 4.5 MB, so this stays just below that.
  (app as NestExpressApplication).useBodyParser('json', { limit: '4mb' });
  app.setGlobalPrefix('api/v1');
  app.useGlobalFilters(new ApiExceptionFilter());
  app.enableCors({ origin: allowedOrigins(), credentials: true });
}
