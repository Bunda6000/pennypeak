/**
 * Nest only hashes module names to tell its own modules apart. That is a lookup key, not a
 * secret, so a small non-cryptographic hash is enough in the browser (two 53-bit hashes, cyrb53).
 */
function cyrb53(text: string, seed: number): number {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

export function createHash(...args: [algorithm: string]) {
  void args;
  let text = '';
  return {
    update(data: string) {
      text += data;
      return this;
    },
    digest(...enc: [encoding?: string]): string {
      void enc;
      return [1, 2, 3, 4].map((seed) => cyrb53(text, seed).toString(16).padStart(14, '0')).join('');
    },
  };
}

export const createHmac = createHash;
export const timingSafeEqual = (a: Uint8Array, b: Uint8Array): boolean =>
  a.length === b.length && a.every((v, i) => v === b[i]);
export const randomUUID = (): string => globalThis.crypto.randomUUID();
