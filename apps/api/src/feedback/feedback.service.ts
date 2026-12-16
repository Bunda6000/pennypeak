import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  ErrorCode,
  FEEDBACK_ATTACHMENT_MAX_BYTES,
  type FeedbackData,
  type FeedbackResponse,
} from '@pennypeak/shared';
import { EMAIL_SENDER, type EmailSender } from '../auth/email-sender.js';
import { ApiException } from '../common/api.exception.js';
import { Clock } from '../common/clock.js';
import { FEEDBACK_REPOSITORY, type FeedbackRepository } from './feedback.repository.js';

/** Until the app has its own domain, feedback goes to the Mijak Forge contact mailbox. Change it with FEEDBACK_EMAIL_TO. */
export const DEFAULT_FEEDBACK_EMAIL = 'contact@mijakforge.com';

/** A person can send this many in an hour: plenty for real feedback, too few to flood a mailbox. */
export const FEEDBACK_PER_HOUR = 5;
const HOUR_MS = 60 * 60 * 1000;

/** Every JPEG starts with these three bytes. Anything else is not a picture the app made. */
const JPEG_START = [0xff, 0xd8, 0xff];
const isJpeg = (bytes: Buffer) =>
  bytes.length > JPEG_START.length && JPEG_START.every((byte, i) => bytes[i] === byte);

const KIND_LABEL = { suggestion: 'Suggestion', bug: 'Bug report', other: 'Feedback' } as const;

/** Header values must stay on one line, and a subject has no use for more than a glance. */
const oneLine = (text: string, max: number) => {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
};

/**
 * Saves feedback and emails it to the owner. The copy in the database is what counts: the email
 * sender never throws, so a failed delivery must not turn into an error for the person who wrote it.
 */
@Injectable()
export class FeedbackService {
  constructor(
    @Inject(FEEDBACK_REPOSITORY) private readonly repository: FeedbackRepository,
    @Inject(EMAIL_SENDER) private readonly email: EmailSender,
    private readonly clock: Clock,
  ) {}

  /** `linkBase` is the address of this API, so the email can link to each picture. */
  /** The picture behind an emailed link. The token is unguessable, so it is the only key. */
  async attachment(token: string): Promise<Buffer> {
    const bytes = await this.repository.findAttachment(token);
    if (!bytes) {
      throw new ApiException(HttpStatus.NOT_FOUND, ErrorCode.NotFound, 'Picture not found.');
    }
    return bytes;
  }

  async submit(userId: string, data: FeedbackData, linkBase = ''): Promise<FeedbackResponse> {
    const pictures = (data.attachments ?? []).map((item) => Buffer.from(item.data, 'base64'));
    if (pictures.some((bytes) => bytes.length > FEEDBACK_ATTACHMENT_MAX_BYTES || !isJpeg(bytes))) {
      throw new ApiException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.ValidationFailed,
        'One of the pictures could not be read. Please pick it again.',
      );
    }

    const now = this.clock.now();
    const recent = await this.repository.countSince(userId, new Date(now.getTime() - HOUR_MS));
    if (recent >= FEEDBACK_PER_HOUR) {
      throw new ApiException(
        HttpStatus.TOO_MANY_REQUESTS,
        ErrorCode.TooManyRequests,
        'You have sent a lot of feedback in the last hour. Please try again a little later.',
      );
    }

    const saved = await this.repository.save({
      userId,
      kind: data.kind,
      message: data.message,
      page: data.page || null,
      attachments: pictures,
    });

    const label = KIND_LABEL[data.kind];
    const pictureLinks = saved.attachmentTokens.map(
      (token, index) => `Picture ${index + 1}: ${linkBase}/feedback/attachments/${token}`,
    );
    await this.email.send({
      to: process.env.FEEDBACK_EMAIL_TO?.trim() || DEFAULT_FEEDBACK_EMAIL,
      subject: `[PennyPeak] ${label}: ${oneLine(data.message, 60)}`,
      text: [
        `${label} from ${saved.userEmail}`,
        `Screen: ${data.page || 'not given'}`,
        `Sent: ${saved.createdAt.toISOString()}`,
        `Reply to the sender at ${saved.userEmail}.`,
        '',
        data.message,
        ...(pictureLinks.length ? ['', ...pictureLinks] : []),
      ].join('\n'),
    });

    return { id: saved.id };
  }
}
