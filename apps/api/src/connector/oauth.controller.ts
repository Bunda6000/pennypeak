import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { type AuthenticatedUser, CurrentUser } from '../auth/current-user.decorator.js';
import { Public } from '../auth/public.decorator.js';
import { ApiException } from '../common/api.exception.js';
import { UuidParamPipe } from '../common/uuid-param.pipe.js';
import { ErrorCode } from '@pennypeak/shared';
import { ConnectorTrashService } from './connector-trash.service.js';
import { ConnectorService, OAuthError } from './connector.service.js';
import {
  authorizationServerMetadata,
  mcpUrl,
  protectedResourceMetadata,
  publicBase,
} from './connector.urls.js';

const approveSchema = z.object({
  clientId: z.string().max(2000),
  redirectUri: z.string().max(2000),
  codeChallenge: z.string().max(200),
  codeChallengeMethod: z.string().max(20),
  scope: z.enum(['read', 'write', 'full']).optional(),
  state: z.string().max(2000).optional(),
});

/** Runs an OAuth step and answers errors in the shape the protocol defines. */
async function oauth(
  res: Response,
  run: () => Promise<unknown>,
  status = HttpStatus.OK,
): Promise<void> {
  res.setHeader('Cache-Control', 'no-store');
  try {
    res.status(status).json(await run());
  } catch (error) {
    if (!(error instanceof OAuthError)) throw error;
    res.status(error.status).json({ error: error.error, error_description: error.message });
  }
}

@Controller('oauth')
export class OAuthController {
  constructor(
    private readonly connectors: ConnectorService,
    private readonly trash: ConnectorTrashService,
  ) {}

  @Public()
  @Get('metadata/authorization-server')
  authorizationServer() {
    return authorizationServerMetadata(publicBase());
  }

  @Public()
  @Get('metadata/protected-resource')
  protectedResource() {
    return protectedResourceMetadata(publicBase());
  }

  /** Dynamic client registration (RFC 7591): an app announces its name and return addresses. */
  @Public()
  @Post('register')
  register(@Body() body: Record<string, unknown>, @Res() res: Response): Promise<void> {
    return oauth(res, () => this.connectors.register(body ?? {}), HttpStatus.CREATED);
  }

  @Public()
  @Post('token')
  token(@Body() body: Record<string, unknown>, @Res() res: Response): Promise<void> {
    return oauth(res, () => this.connectors.token(body ?? {}));
  }

  /** For the consent screen: which app is asking. */
  @Get('authorize-info')
  info(
    @Query('client_id') clientId: string,
    @Query('redirect_uri') redirectUri: string,
    @Res() res: Response,
  ): Promise<void> {
    return oauth(res, () =>
      this.connectors.describeRequest(String(clientId ?? ''), String(redirectUri ?? '')),
    );
  }

  /** The person pressed Allow. Returns where to send their browser. */
  @Post('authorize')
  authorize(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: unknown,
    @Res() res: Response,
  ): Promise<void> {
    const parsed = approveSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.ValidationFailed,
        'Some fields are invalid.',
      );
    }
    return oauth(res, () => this.connectors.approve(user.id, parsed.data));
  }

  /** Apps this person has connected, and the address to give them, for Settings. */
  @Get('grants')
  async grants(@CurrentUser() user: AuthenticatedUser) {
    const grants = await this.connectors.listGrants(user.id);
    return {
      mcpUrl: mcpUrl(publicBase()),
      grants: grants.map((g) => ({
        id: g.id,
        clientName: g.clientName,
        createdAt: g.createdAt.toISOString(),
        scope: g.scope,
        lastUsedAt: g.lastUsedAt?.toISOString() ?? null,
      })),
    };
  }

  @Delete('grants/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async disconnect(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', UuidParamPipe) id: string,
  ): Promise<void> {
    if (!(await this.connectors.revoke(user.id, id))) {
      throw new ApiException(
        HttpStatus.NOT_FOUND,
        ErrorCode.NotFound,
        'That connection was not found.',
      );
    }
  }

  /** What apps deleted for this person in the last 30 days, which can be put back. */
  @Get('trash')
  async listTrash(@CurrentUser() user: AuthenticatedUser) {
    return { items: await this.trash.list(user.id) };
  }

  @Post('trash/:id/restore')
  async restore(@CurrentUser() user: AuthenticatedUser, @Param('id', UuidParamPipe) id: string) {
    return this.trash.restore(user.id, id);
  }
}
