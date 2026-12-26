import { Module } from '@nestjs/common';
import { Clock } from '../common/clock.js';
import { BillsModule } from '../bills/bills.module.js';
import { CoachModule } from '../coach/coach.module.js';
import { UsersModule } from '../users/users.module.js';
import { BillNotifier } from './bill-notifier.js';
import { PrismaPushRepository } from './prisma-push.repository.js';
import { PushController } from './push.controller.js';
import { PUSH_REPOSITORY } from './push.repository.js';
import { PUSH_SENDER, WebPushSender } from './push.sender.js';
import { PushService } from './push.service.js';

@Module({
  imports: [BillsModule, CoachModule, UsersModule],
  controllers: [PushController],
  providers: [
    PushService,
    BillNotifier,
    Clock,
    { provide: PUSH_REPOSITORY, useClass: PrismaPushRepository },
    { provide: PUSH_SENDER, useClass: WebPushSender },
  ],
  exports: [PushService, BillNotifier],
})
export class PushModule {}
