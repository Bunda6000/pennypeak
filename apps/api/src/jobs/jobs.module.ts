import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { BillsModule } from '../bills/bills.module.js';
import { ConnectorModule } from '../connector/connector.module.js';
import { MailboxModule } from '../mailbox/mailbox.module.js';
import { PushModule } from '../push/push.module.js';
import { UsersModule } from '../users/users.module.js';
import { JobsController } from './jobs.controller.js';
import { MonthlyJobService } from './monthly-job.service.js';

@Module({
  imports: [AuthModule, BillsModule, ConnectorModule, MailboxModule, PushModule, UsersModule],
  controllers: [JobsController],
  providers: [MonthlyJobService],
})
export class JobsModule {}
