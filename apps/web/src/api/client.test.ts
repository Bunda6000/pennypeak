import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { gunzipSync } from 'node:zlib';
import { apiSend, cloudApi } from './client';

const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const sent = () => fetchMock.mock.calls[0]![1] as RequestInit;

describe('apiSend', () => {
  it('sends the body of a DELETE when it has one (deleting the account needs the password)', async () => {
    await apiSend('DELETE', '/me', { password: 'secret' }, 'token');
    expect(sent().method).toBe('DELETE');
    expect(sent().body).toBe(JSON.stringify({ password: 'secret' }));
    expect((sent().headers as Record<string, string>)['Content-Type']).toBe('application/json');
  });

  it('sends nothing with a plain DELETE', async () => {
    await apiSend('DELETE', '/bills/b1', undefined, 'token');
    expect(sent().body).toBeUndefined();
    expect((sent().headers as Record<string, string>)['Content-Type']).toBeUndefined();
  });

  it('sends an empty object when a POST has no body', async () => {
    await apiSend('POST', '/auth/refresh');
    expect(sent().body).toBe('{}');
  });
});

describe('large requests', () => {
  const big = { rows: Array.from({ length: 20_000 }, (_, i) => ({ id: i, note: `note ${i}` })) };

  it('compresses a big body, and the server can unpack it to the same JSON', async () => {
    const plain = JSON.stringify(big);
    expect(plain.length).toBeGreaterThan(600 * 1024);
    await cloudApi('POST', '/backup', big, 'token');
    const headers = sent().headers as Record<string, string>;
    expect(headers['Content-Encoding']).toBe('gzip');
    expect(headers['Content-Type']).toBe('application/json');
    const packed = Buffer.from(await (sent().body as Blob).arrayBuffer());
    expect(packed.length).toBeLessThan(plain.length / 3);
    expect(gunzipSync(packed).toString()).toBe(plain);
  });

  it('sends a small body as plain text, as before', async () => {
    await cloudApi('POST', '/backup', { a: 1 }, 'token');
    expect(sent().body).toBe('{"a":1}');
    expect((sent().headers as Record<string, string>)['Content-Encoding']).toBeUndefined();
  });

  it('says so, without sending anything, when even compressed it cannot fit', async () => {
    // Random text does not compress.
    const noise = Array.from({ length: 9_000 }, () =>
      Array.from({ length: 1_000 }, () => Math.random().toString(36)[2] ?? 'a').join(''),
    ).join('');
    await expect(cloudApi('POST', '/backup', { noise }, 'token')).rejects.toMatchObject({
      status: 413,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses a huge body in browsers that cannot compress', async () => {
    vi.stubGlobal('CompressionStream', undefined);
    await expect(
      cloudApi('POST', '/backup', { text: 'x'.repeat(4_400_000) }, 'token'),
    ).rejects.toMatchObject({ status: 413 });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
