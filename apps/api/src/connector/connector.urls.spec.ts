import { describe, expect, it } from 'vitest';
import { mcpUrl, publicBase } from './connector.urls.js';

describe('publicBase', () => {
  it('uses the Play Store address in production and the web origin elsewhere', () => {
    expect(publicBase({ NODE_ENV: 'production' })).toBe('https://pennypeak.mijakforge.com');
    expect(publicBase({ WEB_ORIGIN: 'http://localhost:5173' })).toBe('http://localhost:5173');
  });

  it('lets CONNECTOR_PUBLIC_URL win and drops a trailing slash', () => {
    expect(publicBase({ NODE_ENV: 'production', CONNECTOR_PUBLIC_URL: 'https://a.example/' })).toBe(
      'https://a.example',
    );
    expect(mcpUrl('https://a.example')).toBe('https://a.example/api/v1/mcp');
  });
});
