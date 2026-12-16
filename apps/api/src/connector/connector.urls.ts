import { allowedOrigins } from '../common/origins.js';

/** The public address people and apps use (the web app, which forwards /api/v1 to the API). */
export function publicBase(env: NodeJS.ProcessEnv = process.env): string {
  return (env.CONNECTOR_PUBLIC_URL?.trim() || allowedOrigins(env)[0]!).replace(/\/+$/, '');
}

export const mcpUrl = (base: string): string => `${base}/api/v1/mcp`;

/** OAuth server metadata (RFC 8414). The consent page is a screen of the web app. */
export function authorizationServerMetadata(base: string) {
  return {
    issuer: base,
    authorization_endpoint: `${base}/connect/authorize`,
    token_endpoint: `${base}/api/v1/oauth/token`,
    registration_endpoint: `${base}/api/v1/oauth/register`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    scopes_supported: ['read'],
  };
}

/** Protected resource metadata (RFC 9728): tells an app which server signs people in for the MCP address. */
export function protectedResourceMetadata(base: string) {
  return {
    resource: mcpUrl(base),
    authorization_servers: [base],
    scopes_supported: ['read'],
    bearer_methods_supported: ['header'],
  };
}
