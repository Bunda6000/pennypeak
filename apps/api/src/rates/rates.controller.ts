import { Controller, Get, Header, HttpStatus, Query } from '@nestjs/common';
import { ErrorCode, isoDateSchema, type RatesResponse } from '@pennypeak/shared';
import { Public } from '../auth/public.decorator.js';
import { ApiException } from '../common/api.exception.js';
import { Clock } from '../common/clock.js';
import { ExchangeRates } from './exchange-rates.js';

const EARLIEST = '2015-01-01';

/**
 * Exchange rates for a scanned receipt. Open to everyone, because people who keep their data on the
 * device have no account; all that is asked is a day, and nothing about the person or the receipt.
 */
@Public()
@Controller('rates')
export class RatesController {
  constructor(
    private readonly rates: ExchangeRates,
    private readonly clock: Clock,
  ) {}

  @Get()
  @Header('Cache-Control', 'public, max-age=3600')
  async list(@Query('day') day: string): Promise<RatesResponse> {
    if (!isoDateSchema.safeParse(day).success || day < EARLIEST) {
      throw new ApiException(HttpStatus.BAD_REQUEST, ErrorCode.ValidationFailed, 'Not a day.');
    }
    // A day still to come has no list yet: the newest one is used.
    const today = this.clock.now().toISOString().slice(0, 10);
    const rates = await this.rates.list(day < today ? day : today);
    if (!rates) throw new ApiException(HttpStatus.NOT_FOUND, ErrorCode.NotFound, 'No rates.');
    return rates;
  }
}
