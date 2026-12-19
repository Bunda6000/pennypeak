import { Module } from '@nestjs/common';
import { Clock } from '../common/clock.js';
import { InboundEmailModule } from '../inbound-email/inbound-email.module.js';
import { GmailProvider } from './gmail.provider.js';
import { MAIL_PROVIDERS } from './mail-provider.js';
import { MailboxController } from './mailbox.controller.js';
import { MAILBOX_REPOSITORY } from './mailbox.repository.js';
import { MailboxService, TOKEN_CIPHER } from './mailbox.service.js';
import { OutlookProvider } from './outlook.provider.js';
import { PrismaMailboxRepository } from './prisma-mailbox.repository.js';
import { TokenCipher } from './token-cipher.js';

@Module({
  imports: [InboundEmailModule],
  controllers: [MailboxController],
  providers: [
    MailboxService,
    Clock,
    { provide: MAILBOX_REPOSITORY, useClass: PrismaMailboxRepository },
    { provide: TOKEN_CIPHER, useFactory: () => TokenCipher.fromEnv() },
    { provide: MAIL_PROVIDERS, useFactory: () => [new OutlookProvider(), new GmailProvider()] },
  ],
  exports: [MailboxService],
})
export class MailboxModule {}
