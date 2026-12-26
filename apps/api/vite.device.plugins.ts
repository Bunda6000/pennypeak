import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';

const src = (path: string) => fileURLToPath(new URL(`./src/${path}`, import.meta.url));

/**
 * What the device build swaps in (docs/adr/060-storage-modes.md). The API source stays as it is;
 * only these imports are redirected, so a repository written for the server runs unchanged
 * on a phone.
 *  - the database client: PGlite in the browser instead of a Postgres connection
 *  - the generated Prisma client: the build made for edge runtimes, which needs no Node
 *  - the AI provider: absent, so nothing a person types leaves the device
 *  - the reader of PDFs in emails: absent, because a device receives no email
 */
export function deviceAliases(): Plugin {
  return {
    name: 'pennypeak-device-aliases',
    enforce: 'pre',
    async resolveId(source, importer, options) {
      if (source === '@nestjs/platform-express') {
        // Nest itself also reaches for it when it builds a web server, which a device never does.
        return src('device/platform-express.stub.ts');
      }
      // Emails and their PDFs arrive at the server only.
      if (source === 'unpdf') return src('device/unavailable.ts');
      if (!importer || importer.includes('node_modules')) return null;
      let target: string | null = null;
      if (/(^|\/)prisma\/prisma\.service\.js$/.test(source)) {
        target = src('device/prisma.service.device.ts');
      } else if (/(^|\/)anthropic-merchant-classifier\.js$/.test(source)) {
        target = src('device/unavailable.ts');
      } else if (/(^|\/)generated\/prisma\//.test(source) && !source.includes('prisma-local')) {
        const rest = source.slice(source.indexOf('generated/prisma/') + 'generated/prisma/'.length);
        target = src(`generated/prisma-local/${rest}`).replace(/\.js$/, '.ts');
      }
      if (!target) return null;
      return this.resolve(target, importer, { ...options, skipSelf: true });
    },
  };
}

/** Prisma's edge client asks for `x.wasm?module`; in a browser that is a compiled WebAssembly.Module. */
export function wasmModule(options: { node?: boolean } = {}): Plugin {
  return {
    name: 'pennypeak-wasm-module',
    enforce: 'pre',
    async resolveId(source, importer, options) {
      if (!source.endsWith('.wasm?module')) return null;
      const resolved = await this.resolve(
        source.replace(/\?module$/, options.node ? '' : '?url'),
        importer,
        {
          ...options,
          skipSelf: true,
        },
      );
      return resolved ? `\0wasm-module:${resolved.id}` : null;
    },
    load(id) {
      if (!id.startsWith('\0wasm-module:')) return null;
      const url = id.slice('\0wasm-module:'.length);
      // Tests run in Node, where the file is read from disk instead of fetched.
      if (options.node) {
        const file = JSON.stringify(url.split('?')[0]);
        return `import { readFileSync } from 'node:fs';\nexport default await WebAssembly.compile(readFileSync(${file}));`;
      }
      return `import url from ${JSON.stringify(url)};\nexport default await WebAssembly.compileStreaming(fetch(url));`;
    },
  };
}
