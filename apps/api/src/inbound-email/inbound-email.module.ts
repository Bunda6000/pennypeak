import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module.js';
import { BillsModule } from '../bills/bills.module.js';
import { CategoriesModule } from '../categories/categories.module.js';
import { Clock } from '../common/clock.js';
import { ObligationsModule } from '../obligations/obligations.module.js';
import { PushModule } from '../push/push.module.js';
import { RatesModule } from '../rates/rates.module.js';
import { TransactionsModule } from '../transactions/transactions.module.js';
import { UsersModule } from '../users/users.module.js';
import { InboundEmailController, InboxController } from './inbound-email.controller.js';
import { InboundEmailService } from './inbound-email.service.js';
import { INBOX_REPOSITORY } from './inbox.repository.js';
import { PrismaInboxRepository } from './prisma-inbox.repository.js';

@Module({
  imports: [
    AiModule,
    BillsModule,
    CategoriesModule,
    ObligationsModule,
    PushModule,
    RatesModule,
    TransactionsModule,
    UsersModule,
  ],
  controllers: [InboundEmailController, InboxController],
  providers: [
    InboundEmailService,
    Clock,
    { provide: INBOX_REPOSITORY, useClass: PrismaInboxRepository },
  ],
  exports: [InboundEmailService],
})
export class InboundEmailModule {}
