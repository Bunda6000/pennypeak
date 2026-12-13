import { relaxedSimd, simd } from 'wasm-feature-detect';
import type { Language } from '../../i18n/language';

/**
 * Where the bill reader's engine and language data come from.
 *
 * In the built app they are PennyPeak's own files (scripts/offline-manifest.mjs copies them into
 * /ocr), so they can be kept in the offline copy and a bill can be read with no connection.
 * While developing there is no /ocr folder and the reader uses its public CDN as before.
 */
const SELF_HOSTED = import.meta.env.PROD;
const BASE = '/ocr';

/** Options for the reader's createWorker, or none while developing. */
export function readerSources(): Record<string, unknown> {
  if (!SELF_HOSTED) return {};
  const origin = window.location.origin;
  return {
    workerPath: `${origin}${BASE}/worker.min.js`,
    corePath: `${origin}${BASE}/core`,
    langPath: `${origin}${BASE}/lang`,
    // The worker is started from its own file, not from a blob, so the offline copy serves it.
    workerBlobURL: false,
  };
}

/** The engine build this browser will pick (the same choice the reader makes by itself). */
export async function coreFileFor(
  support: { simd: () => Promise<boolean>; relaxedSimd: () => Promise<boolean> } = {
    simd,
    relaxedSimd,
  },
): Promise<string> {
  if (await support.relaxedSimd()) return 'tesseract-core-relaxedsimd-lstm.wasm.js';
  if (await support.simd()) return 'tesseract-core-simd-lstm.wasm.js';
  return 'tesseract-core-lstm.wasm.js';
}

/**
 * The optional files of the offline copy that this person needs: the engine build their browser
 * uses, and the language data for German or French when the app is used in them. Macedonian and
 * English are part of every offline copy.
 */
export async function readerExtras(languages: string): Promise<string[]> {
  if (!SELF_HOSTED) return [];
  const wanted = languages.split('+').filter((lang) => lang !== 'mkd' && lang !== 'eng');
  return [
    `${BASE}/core/${await coreFileFor()}`,
    ...wanted.map((lang) => `${BASE}/lang/${lang}.traineddata.gz`),
  ];
}

/**
 * The language packs the reader loads. Macedonian and English are always there, since that is what
 * most bills are printed in; German or French is added when the app is used in that language, so
 * people who do not need them never download them.
 */
export function ocrLanguages(language: Language): string {
  const extra = { en: '', mk: '', de: '+deu', fr: '+fra' }[language];
  return `mkd+eng${extra}`;
}

const READER_LOADED_KEY = 'pennypeak.readerLoaded';
const READER_LOADED_EVENT = 'pennypeak:reader-loaded';

/**
 * Whether the reading engine has been loaded on this device before. After the first time its
 * language data is kept by the browser, so reading a photo works without a connection.
 */
export function readerLoadedBefore(): boolean {
  try {
    return window.localStorage.getItem(READER_LOADED_KEY) === '1';
  } catch {
    return false;
  }
}

/** The reader is ready on this device: loaded once, or kept in the offline copy. */
export function rememberReaderLoaded() {
  try {
    window.localStorage.setItem(READER_LOADED_KEY, '1');
  } catch {
    // Storage blocked: the note about the first load simply stays.
  }
  window.dispatchEvent(new Event(READER_LOADED_EVENT));
}

export function onReaderLoaded(listener: () => void): () => void {
  window.addEventListener(READER_LOADED_EVENT, listener);
  return () => window.removeEventListener(READER_LOADED_EVENT, listener);
}
