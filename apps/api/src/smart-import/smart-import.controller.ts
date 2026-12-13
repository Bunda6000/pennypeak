import { Body, Controller, Get, Post } from '@nestjs/common';
import {
  type AiStatusResponse,
  type ClassifyNamesData,
  type ClassifyNamesResponse,
  classifyNamesSchema,
  detectLayoutSchema,
  type DetectLayoutData,
  type DetectLayoutResponse,
  type CommitImportData,
  type CommitImportResponse,
  commitImportSchema,
  type MerchantRulesResponse,
  type ReadBillData,
  type ReadBillResponse,
  readBillSchema,
} from '@pennypeak/shared';
import { type AuthenticatedUser, CurrentUser } from '../auth/current-user.decorator.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { SmartImportService } from './smart-import.service.js';

/** Scanning a bill and importing bank transactions both finish here. Files are read on the device. */
@Controller('smart-import')
export class SmartImportController {
  constructor(private readonly smartImport: SmartImportService) {}

  @Get('rules')
  rules(@CurrentUser() user: AuthenticatedUser): Promise<MerchantRulesResponse> {
    return this.smartImport.rules(user.id);
  }

  @Get('ai-status')
  aiStatus(): AiStatusResponse {
    return this.smartImport.aiStatus();
  }

  @Post('classify')
  classify(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe<ClassifyNamesData>(classifyNamesSchema)) body: ClassifyNamesData,
  ): Promise<ClassifyNamesResponse> {
    return this.smartImport.classify(user.id, body.names);
  }

  @Post('bill')
  readBill(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe<ReadBillData>(readBillSchema)) body: ReadBillData,
  ): Promise<ReadBillResponse> {
    return this.smartImport.readBill(user.id, body);
  }

  @Post('layout')
  detectLayout(
    @Body(new ZodValidationPipe<DetectLayoutData>(detectLayoutSchema)) body: DetectLayoutData,
  ): Promise<DetectLayoutResponse> {
    return this.smartImport.detectLayout(body.columns);
  }

  @Post('commit')
  commit(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe<CommitImportData>(commitImportSchema)) body: CommitImportData,
  ): Promise<CommitImportResponse> {
    return this.smartImport.commit(user.id, body);
  }
}
