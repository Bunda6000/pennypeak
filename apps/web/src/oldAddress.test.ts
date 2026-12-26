import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

const html = readFileSync('index.html', 'utf8');
const script = /<script id="old-address">([\s\S]*?)<\/script>/.exec(html)![1]!;

/** Runs the script of index.html as if the app was opened at this address. */
async function open(address: string, storage: string | null, databases: string[] = []) {
  const { hostname, pathname, search, hash } = new URL(address);
  const replace = vi.fn();
  new Function('location', 'localStorage', 'indexedDB', script)(
    { hostname, pathname, search, hash, replace },
    { getItem: (key: string) => (key === 'pennypeak.storage' ? storage : null) },
    { databases: async () => databases.map((name) => ({ name })) },
  );
  await new Promise((done) => setTimeout(done));
  return replace.mock.calls[0]?.[0] as string | undefined;
}

describe('the old web address', () => {
  it('sends people to the same page on the new one', async () => {
    expect(await open('https://pennypeak.vercel.app/reset-password?token=a#b', null)).toBe(
      'https://pennypeak.mijakforge.com/reset-password?token=a#b',
    );
    expect(await open('https://pennypeak.vercel.app/', 'cloud')).toBe(
      'https://pennypeak.mijakforge.com/',
    );
  });

  it('leaves people alone whose data is on this device', async () => {
    expect(await open('https://pennypeak.vercel.app/', 'device')).toBeUndefined();
    expect(
      await open('https://pennypeak.vercel.app/', null, ['/pglite/pennypeak']),
    ).toBeUndefined();
  });

  it('does nothing anywhere else', async () => {
    expect(await open('https://pennypeak.mijakforge.com/', null)).toBeUndefined();
    expect(await open('http://localhost:5173/', null)).toBeUndefined();
  });
});
