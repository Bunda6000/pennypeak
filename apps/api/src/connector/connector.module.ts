import { Module } from '@nestjs/common';
import { BillsModule } from '../bills/bills.module.js';
import { CategoriesModule } from '../categories/categories.module.js';
import { Clock } from '../common/clock.js';
import { ForecastModule } from '../forecast/forecast.module.js';
import { GoalsModule } from '../goals/goals.module.js';
import { HealthScoreModule } from '../health-score/health-score.module.js';
import { IncomeModule } from '../income/income.module.js';
import { InsightsModule } from '../insights/insights.module.js';
import { SummaryModule } from '../summary/summary.module.js';
import { TransactionsModule } from '../transactions/transactions.module.js';
import { UsersModule } from '../users/users.module.js';
import { loadAuthConfig } from '../auth/auth.config.js';
import { CLIENT_REGISTRY, ClientRegistry } from './client-registry.js';
import { CONNECTOR_REPOSITORY } from './connector.repository.js';
import { ConnectorTrashService } from './connector-trash.service.js';
import { ConnectorService } from './connector.service.js';
import { McpController } from './mcp.controller.js';
import { McpService } from './mcp.service.js';
import { OAuthController } from './oauth.controller.js';
import { PrismaConnectorRepository } from './prisma-connector.repository.js';

/** Connect Claude, ChatGPT and other MCP apps to a person's data, (ADR-062). */
@Module({
  imports: [
    BillsModule,
    CategoriesModule,
    ForecastModule,
    GoalsModule,
    HealthScoreModule,
    IncomeModule,
    InsightsModule,
    SummaryModule,
    TransactionsModule,
    UsersModule,
  ],
  controllers: [OAuthController, McpController],
  providers: [
    Clock,
    ConnectorService,
    ConnectorTrashService,
    McpService,
    { provide: CLIENT_REGISTRY, useFactory: () => new ClientRegistry(loadAuthConfig().jwtSecret) },
    { provide: CONNECTOR_REPOSITORY, useClass: PrismaConnectorRepository },
  ],
  exports: [ConnectorService, ConnectorTrashService],
})
export class ConnectorModule {}
