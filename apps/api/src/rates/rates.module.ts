import { Module } from '@nestjs/common';
import { Clock } from '../common/clock.js';
import { ExchangeRates } from './exchange-rates.js';
import { RatesController } from './rates.controller.js';

@Module({
  controllers: [RatesController],
  providers: [ExchangeRates, Clock],
  exports: [ExchangeRates],
})
export class RatesModule {}
