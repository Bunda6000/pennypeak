import { describe, expect, it } from 'vitest';
import { claudeInstallLink, denyLink, readAuthorizeRequest } from './connectLinks';

describe('claudeInstallLink', () => {
  it('fills in the name and the encoded address', () => {
    const link = claudeInstallLink('https://pennypeak.mijakforge.com/api/v1/mcp');
    expect(link).toBe(
      'https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=PennyPeak&connectorUrl=https%3A%2F%2Fpennypeak.mijakforge.com%2Fapi%2Fv1%2Fmcp',
    );
  });
});

describe('readAuthorizeRequest', () => {
  const ok =
    '?client_id=c1&redirect_uri=https%3A%2F%2Fa.example%2Fcb&code_challenge=x&code_challenge_method=S256&state=s1';

  it('reads a complete request', () => {
    expect(readAuthorizeRequest(ok)).toEqual({
      clientId: 'c1',
      redirectUri: 'https://a.example/cb',
      codeChallenge: 'x',
      codeChallengeMethod: 'S256',
      state: 's1',
    });
  });

  it('rejects a request with a missing part or a plain challenge', () => {
    expect(readAuthorizeRequest('')).toBeNull();
    expect(readAuthorizeRequest(ok.replace('client_id=c1&', ''))).toBeNull();
    expect(readAuthorizeRequest(ok.replace('S256', 'plain'))).toBeNull();
  });
});

describe('denyLink', () => {
  it('sends the person back with access_denied and the state', () => {
    const link = denyLink({
      clientId: 'c1',
      redirectUri: 'https://a.example/cb?x=1',
      codeChallenge: 'x',
      codeChallengeMethod: 'S256',
      state: 's1',
    });
    expect(link).toBe('https://a.example/cb?x=1&error=access_denied&state=s1');
  });
});
