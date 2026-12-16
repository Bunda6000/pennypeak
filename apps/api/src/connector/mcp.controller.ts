import { Body, Controller, Get, HttpStatus, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { Public } from '../auth/public.decorator.js';
import { ConnectorService } from './connector.service.js';
import { mcpUrl, publicBase } from './connector.urls.js';
import { type JsonRpcRequest, McpService } from './mcp.service.js';

/**
 * The MCP address people paste into Claude or ChatGPT. It is @Public() for the app's own login
 * (JwtAuthGuard) because it uses its own, separate tokens: the ones OAuth hands out here.
 */
@Controller('mcp')
export class McpController {
  constructor(
    private readonly connectors: ConnectorService,
    private readonly mcp: McpService,
  ) {}

  @Public()
  @Post()
  async post(@Req() req: Request, @Res() res: Response, @Body() body: unknown): Promise<void> {
    res.setHeader('Cache-Control', 'no-store');
    const token = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '')?.[1];
    const grant = token ? await this.connectors.authenticate(token) : null;
    if (!grant) {
      // Tells the app where to learn how to sign the person in (RFC 9728).
      res
        .status(HttpStatus.UNAUTHORIZED)
        .setHeader(
          'WWW-Authenticate',
          `Bearer resource_metadata="${publicBase()}/.well-known/oauth-protected-resource"`,
        )
        .json({ error: 'unauthorized' });
      return;
    }
    if (Array.isArray(body) || !body || typeof body !== 'object') {
      res
        .status(HttpStatus.OK)
        .json({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid request.' } });
      return;
    }
    const answer = await this.mcp.handle(
      { userId: grant.userId, scope: grant.scope, appName: grant.clientName },
      body as JsonRpcRequest,
    );
    if (!answer) {
      res.status(HttpStatus.ACCEPTED).end();
      return;
    }
    res.status(HttpStatus.OK).json(answer);
  }

  /** This server never pushes messages, so there is no event stream to open. */
  @Public()
  @Get()
  get(@Res() res: Response): void {
    res
      .status(HttpStatus.METHOD_NOT_ALLOWED)
      .setHeader('Allow', 'POST')
      .json({ url: mcpUrl(publicBase()) });
  }
}
