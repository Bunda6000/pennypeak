/** Address of Claude's "add a custom connector" screen, with the name and address filled in. */
export function claudeInstallLink(mcpUrl: string): string {
  const params = new URLSearchParams({
    modal: 'add-custom-connector',
    connectorName: 'PennyPeak',
    connectorUrl: mcpUrl,
  });
  return `https://claude.ai/customize/connectors?${params.toString()}`;
}

/** What an app sends to the Allow page. Anything missing or wrong means the request is invalid. */
export interface AuthorizeRequest {
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  codeChallengeMethod: string;
  state?: string;
}

export function readAuthorizeRequest(search: string): AuthorizeRequest | null {
  const q = new URLSearchParams(search);
  const clientId = q.get('client_id');
  const redirectUri = q.get('redirect_uri');
  const codeChallenge = q.get('code_challenge');
  const codeChallengeMethod = q.get('code_challenge_method');
  if (!clientId || !redirectUri || !codeChallenge || codeChallengeMethod !== 'S256') return null;
  return {
    clientId,
    redirectUri,
    codeChallenge,
    codeChallengeMethod,
    state: q.get('state') ?? undefined,
  };
}

/** The address to send the person back to when they say no. */
export function denyLink(request: AuthorizeRequest): string {
  const url = new URL(request.redirectUri);
  url.searchParams.set('error', 'access_denied');
  if (request.state) url.searchParams.set('state', request.state);
  return url.toString();
}
