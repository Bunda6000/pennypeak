import { Module } from '@nestjs/common';
import { BillsModule } from '../bills/bills.module.js';
import { Clock } from '../common/clock.js';
import { InboxController } from './inbound-email.controller.js';
import { InboundEmailService } from './inbound-email.service.js';
import { INBOX_REPOSITORY } from './inbox.repository.js';
import { PrismaInboxRepository } from './prisma-inbox.repository.js';

@Module({
  imports: [BillsModule],
  controllers: [InboxController],
  providers: [
    InboundEmailService,
    Clock,
    { provide: INBOX_REPOSITORY, useClass: PrismaInboxRepository },
  ],
})
export class InboundEmailModule {}
