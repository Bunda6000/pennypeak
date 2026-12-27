import { Module } from '@nestjs/common';
import { Clock } from '../common/clock.js';
import { BillsModule } from '../bills/bills.module.js';
import { CoachModule } from '../coach/coach.module.js';
import { UsersModule } from '../users/users.module.js';
import { WeeklyChecksModule } from '../weekly-checks/weekly-checks.module.js';
import { BillNotifier } from './bill-notifier.js';
import { PrismaPushRepository } from './prisma-push.repository.js';
import { PushController } from './push.controller.js';
import { PUSH_REPOSITORY } from './push.repository.js';
import { PUSH_SENDER, WebPushSender } from './push.sender.js';
import { CategorySpendingModule } from '../category-spending/category-spending.module.js';
import { LimitNotifier } from './limit-notifier.js';
import { WeeklyNotifier } from './weekly-notifier.js';
import { PushService } from './push.service.js';

@Module({
  imports: [BillsModule, CoachModule, UsersModule, WeeklyChecksModule, CategorySpendingModule],
  controllers: [PushController],
  providers: [
    PushService,
    BillNotifier,
    WeeklyNotifier,
    LimitNotifier,
    Clock,
    { provide: PUSH_REPOSITORY, useClass: PrismaPushRepository },
    { provide: PUSH_SENDER, useClass: WebPushSender },
  ],
  exports: [PushService, BillNotifier, WeeklyNotifier, LimitNotifier],
})
export class PushModule {}
