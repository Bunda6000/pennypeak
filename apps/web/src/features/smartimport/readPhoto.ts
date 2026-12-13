import { getLanguage, type Language } from '../../i18n/language';
import { type Area, type Corners, findPaper, findPaperCorners } from './paper';
import { cornersInPixels, straightSize, warpQuad, widened, worthStraightening } from './straighten';

/** Longest side a whole photo is scaled to before reading: sharp enough for small print, small enough to be quick. */
const MAX_SIDE = 2000;
/** When only the paper is cut out, its short side is scaled to about this: print is then big enough to read. */
const PAPER_SHORT_SIDE = 1100;
/** ...and its long side is never taller than this, so a long receipt stays within what a phone can handle. */
const PAPER_LONG_SIDE = 3600;
const MAX_UPSCALE = 2.5;
const WHOLE: Area = { x0: 0, y0: 0, x1: 1, y1: 1 };
/** A photo is shrunk to at most this on its long side before a tilted bill is straightened. */
const WORK_SIDE = 3000;
/** The side used to tell which way up the photo is: only the amount of readable text matters there. */
const PROBE_SIDE = 1400;
/** Below this, a pass found hardly any readable words. */
const MIN_SCORE = 600;
/** A first look this sure is the right way up: reads the wrong way round never got past about 250. */
const EARLY_SCORE = 800;
/** A straightened bill must read this much better than the plain crop to be used. */
const STRAIGHT_GAIN = 1.03;
/** Surroundings darker than this share of the paper's brightness are not paper. */
const PAPER_BACKGROUND = 0.68;

async function load(file: Blob): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    return await createImageBitmap(file);
  }
}

/** How much to scale an area of the photo (in photo pixels) before reading it. */
function scaleFor(width: number, height: number, cut: boolean, longest: number): number {
  const long = Math.max(width, height);
  if (!cut) return Math.min(1, longest / long);
  return Math.min(PAPER_SHORT_SIDE / Math.min(width, height), longest / long, MAX_UPSCALE);
}

/** Looks for the paper of the bill in the photo; the whole photo when it is mostly paper already. */
function paperOf(bitmap: ImageBitmap): { area: Area; cut: boolean; corners: Corners | null } {
  const scale = 300 / Math.max(bitmap.width, bitmap.height);
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bitmap, 0, 0, w, h);
  const px = ctx.getImageData(0, 0, w, h).data;
  const grey = new Float32Array(w * h);
  for (let i = 0; i < grey.length; i++) {
    grey[i] = (px[i * 4]! * 299 + px[i * 4 + 1]! * 587 + px[i * 4 + 2]! * 114) / 1000;
  }
  const area = findPaper(grey, w, h);
  return area
    ? { area, cut: true, corners: findPaperCorners(grey, w, h) }
    : { area: WHOLE, cut: false, corners: null };
}

/** The `area` of the photo as grey, contrast-stretched pixels on a canvas, turned `quarter` × 90° clockwise. */
function draw(bitmap: ImageBitmap, area: Area, scale: number, quarter: number): HTMLCanvasElement {
  const sx = area.x0 * bitmap.width;
  const sy = area.y0 * bitmap.height;
  const sw = (area.x1 - area.x0) * bitmap.width;
  const sh = (area.y1 - area.y0) * bitmap.height;
  const w = Math.round(sw * scale);
  const h = Math.round(sh * scale);
  const turned = quarter % 2 === 1;
  const canvas = document.createElement('canvas');
  canvas.width = turned ? h : w;
  canvas.height = turned ? w : h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((quarter * Math.PI) / 2);
  ctx.drawImage(bitmap, sx, sy, sw, sh, -w / 2, -h / 2, w, h);
  ctx.setTransform(1, 0, 0, 1, 0, 0);

  return binarize(canvas);
}

/** Black and white print on a white page: ink only where a pixel is clearly darker than around it. */
function binarize(canvas: HTMLCanvasElement): HTMLCanvasElement {
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const px = image.data;
  const { width, height } = canvas;
  const grey = new Float32Array(width * height);
  for (let i = 0; i < grey.length; i++) {
    grey[i] = (px[i * 4]! * 299 + px[i * 4 + 1]! * 587 + px[i * 4 + 2]! * 114) / 1000;
  }
  // Adaptive black and white: a pixel is ink when clearly darker than its surroundings. Printed
  // letters pass; the soft grain of a table under the receipt does not.
  const radius = Math.max(8, Math.round(Math.max(width, height) / 80));
  const stride = width + 1;
  const sums = new Float64Array(stride * (height + 1));
  for (let y = 0; y < height; y++) {
    let row = 0;
    for (let x = 0; x < width; x++) {
      row += grey[y * width + x]!;
      sums[(y + 1) * stride + x + 1] = sums[y * stride + x + 1]! + row;
    }
  }
  const meanAround = (x: number, y: number, r: number) => {
    const y0 = Math.max(0, y - r);
    const y1 = Math.min(height, y + r + 1);
    const x0 = Math.max(0, x - r);
    const x1 = Math.min(width, x + r + 1);
    const sum =
      sums[y1 * stride + x1]! -
      sums[y0 * stride + x1]! -
      sums[y1 * stride + x0]! +
      sums[y0 * stride + x0]!;
    return sum / ((x1 - x0) * (y1 - y0));
  };
  // The paper is the brightest thing in the frame. Where the wide surroundings are clearly darker
  // (the table, a thumb) nothing is ink, so grain and skin never turn into fake letters.
  const sorted = Float32Array.from(grey).sort();
  const paper = sorted[Math.floor(sorted.length * 0.9)]!;
  const wide = radius * 3;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const onPaper = meanAround(x, y, wide) >= paper * PAPER_BACKGROUND;
      const v = onPaper && grey[y * width + x]! < meanAround(x, y, radius) * 0.82 ? 0 : 255;
      const i = (y * width + x) * 4;
      px[i] = px[i + 1] = px[i + 2] = v;
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

/**
 * The bill cut out along its four `corners` and stretched flat, turned `quarter` × 90° clockwise,
 * as black and white print. For a bill photographed at an angle this gives straight lines of text,
 * which the reader handles far better than tilted ones.
 */
function drawStraight(
  bitmap: ImageBitmap,
  corners: Corners,
  longest: number,
  quarter: number,
): HTMLCanvasElement {
  // Work on a copy no bigger than needed: a phone photo can be 12 megapixels or more.
  const k = Math.min(1, WORK_SIDE / Math.max(bitmap.width, bitmap.height));
  const work = document.createElement('canvas');
  work.width = Math.max(1, Math.round(bitmap.width * k));
  work.height = Math.max(1, Math.round(bitmap.height * k));
  const workCtx = work.getContext('2d', { willReadFrequently: true })!;
  workCtx.drawImage(bitmap, 0, 0, work.width, work.height);
  const source = workCtx.getImageData(0, 0, work.width, work.height);
  const quad = widened(cornersInPixels(corners, work.width, work.height));
  const size = straightSize(quad);
  const scale = scaleFor(size.width, size.height, true, longest);
  const flat = warpQuad(
    source,
    quad,
    Math.max(1, Math.round(size.width * scale)),
    Math.max(1, Math.round(size.height * scale)),
  );
  const straight = document.createElement('canvas');
  straight.width = flat.width;
  straight.height = flat.height;
  const image = new ImageData(flat.width, flat.height);
  image.data.set(flat.data);
  straight.getContext('2d')!.putImageData(image, 0, 0);
  if (quarter === 0) return binarize(straight);
  const turned = document.createElement('canvas');
  const sideways = quarter % 2 === 1;
  turned.width = sideways ? flat.height : flat.width;
  turned.height = sideways ? flat.width : flat.height;
  const ctx = turned.getContext('2d', { willReadFrequently: true })!;
  ctx.translate(turned.width / 2, turned.height / 2);
  ctx.rotate((quarter * Math.PI) / 2);
  ctx.drawImage(straight, -flat.width / 2, -flat.height / 2);
  return binarize(turned);
}

/**
 * Which way the lines of text run, from the photo alone. Text lines make the edge strength jump up
 * and down from row to row (when horizontal) or from column to column (when vertical).
 */
function textRunsVertically(bitmap: ImageBitmap, area: Area, cut: boolean): boolean {
  const sw = (area.x1 - area.x0) * bitmap.width;
  const sh = (area.y1 - area.y0) * bitmap.height;
  const canvas = draw(bitmap, area, scaleFor(sw, sh, cut, 480), 0);
  const { width, height } = canvas;
  const { data } = canvas
    .getContext('2d', { willReadFrequently: true })!
    .getImageData(0, 0, width, height);
  const rows = new Float64Array(height);
  const cols = new Float64Array(width);
  for (let y = 1; y < height; y++) {
    for (let x = 1; x < width; x++) {
      const i = (y * width + x) * 4;
      const dx = Math.abs(data[i]! - data[i - 4]!);
      const dy = Math.abs(data[i]! - data[i - width * 4]!);
      // Vertical strokes (dx) fill the rows of horizontal text; so a row/column rhythm shows in both.
      rows[y]! += dy;
      cols[x]! += dx;
    }
  }
  const spread = (values: Float64Array) => {
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    const variance = values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length;
    return Math.sqrt(variance) / (mean || 1);
  };
  // Measured on real receipts: upright ones swing more across columns than down rows.
  return spread(rows) > spread(cols);
}

interface OcrWord {
  text: string;
  confidence: number;
}
interface OcrData {
  text: string;
  confidence: number;
  blocks?: { paragraphs: { lines: { words: OcrWord[] }[] }[] }[] | null;
}
interface Worker {
  recognize(
    image: HTMLCanvasElement,
    options?: object,
    output?: object,
  ): Promise<{ data: OcrData }>;
  terminate(): Promise<unknown>;
}

/** Words the reader is sure about. Noise (wood grain, a sideways page) comes out as many words, all unsure. */
const SURE = 70;

/** Below this a word is a guess; with digits in it a lower bar, because prices print small. */
const UNSURE = 40;
const UNSURE_NUMBER = 25;
const UNSURE_DATE = 5;

/**
 * The text of a read without its guesses. A photo of a room or a screen still makes the reader
 * invent a few words ("EERE"); keeping only the sure ones turns that into an empty read, so the
 * person is told there is no bill instead of being handed made-up fields.
 */
function sureText(data: OcrData): string {
  if (!data.blocks) return data.text;
  return data.blocks
    .flatMap((b) => b.paragraphs.flatMap((p) => p.lines))
    .map((line) =>
      line.words
        .filter(
          (w) =>
            w.confidence >= (/\d/.test(w.text) ? UNSURE_NUMBER : UNSURE) ||
            // A date is checked later by the parser, so a faint read of one is worth keeping.
            (w.confidence >= UNSURE_DATE && /^\d{1,2}[./-]\d{1,2}[./-]\d{2,4}$/.test(w.text)),
        )
        .map((w) => w.text)
        .join(' '),
    )
    .filter((line) => line.trim() !== '')
    .join('\n');
}

/** How much readable text a pass found: only words the reader is confident about count. */
function score(data: OcrData): number {
  const words = (data.blocks ?? []).flatMap((b) =>
    b.paragraphs.flatMap((p) => p.lines.flatMap((l) => l.words)),
  );
  let total = 0;
  for (const word of words) {
    if (word.confidence >= SURE && (word.text.match(/[\p{L}\d]/gu)?.length ?? 0) >= 3) {
      total += word.confidence;
    }
  }
  return total;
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

type Progress = { status: string; progress: number };
let progressTo: ((m: Progress) => void) | null = null;
let reader: { languages: string; ready: Promise<Worker> } | null = null;
let parkTimer: ReturnType<typeof setTimeout> | undefined;

/** How long the engine stays loaded after a read; it holds tens of megabytes of language data. */
const PARK_AFTER_MS = 3 * 60 * 1000;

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

function rememberReaderLoaded() {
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

/**
 * The reading engine, started once and kept for the next bill. Starting it means downloading and
 * compiling the language packs, which on a phone takes longer than reading the photo itself.
 */
function readerWorker(): Promise<Worker> {
  clearTimeout(parkTimer);
  const languages = ocrLanguages(getLanguage());
  if (reader && reader.languages === languages) return reader.ready;
  const old = reader;
  if (old) void old.ready.then((w) => w.terminate()).catch(() => undefined);
  const ready = (async () => {
    const { createWorker } = (await import('tesseract.js')).default;
    const worker = (await createWorker(languages, 1, {
      logger: (m: Progress) => progressTo?.(m),
    })) as unknown as Worker;
    rememberReaderLoaded();
    return worker;
  })();
  // A failed start must not be remembered, or every later bill would fail the same way.
  ready.catch(() => {
    if (reader?.ready === ready) reader = null;
  });
  reader = { languages, ready };
  return ready;
}

function parkReader() {
  clearTimeout(parkTimer);
  parkTimer = setTimeout(() => {
    const current = reader;
    reader = null;
    void current?.ready.then((w) => w.terminate()).catch(() => undefined);
  }, PARK_AFTER_MS);
}

/** Starts the engine ahead of time, e.g. when the scan page opens, so the first bill is not slower. */
export function warmUpReader(): void {
  void readerWorker().then(parkReader, () => undefined);
}

/**
 * Reads the text of a bill photo on this device. Phones often hand over a photo lying on its side,
 * so the direction of the text lines is measured first, then the two turns that fit are tried and the better one is read at full size.
 */
export async function readPhoto(
  file: Blob,
  onProgress?: (fraction: number) => void,
): Promise<string> {
  // Progress is a share of the whole job: engine start-up, the quick passes that find which way up
  // the photo is, then the full read. It never goes backwards.
  let shown = 0;
  let from = 0;
  let to = 0.1;
  const report = (fraction: number) => {
    shown = Math.max(shown, Math.min(fraction, 0.99));
    onProgress?.(shown);
  };
  progressTo = (m) => {
    if (m.status === 'recognizing text') report(from + (to - from) * m.progress);
  };
  const worker = await readerWorker();
  report(0.08);
  try {
    const bitmap = await load(file);
    // A bill photographed on a table is a thin strip of paper in the frame; cut the paper out first.
    const { area, cut, corners } = paperOf(bitmap);
    const sw = (area.x1 - area.x0) * bitmap.width;
    const sh = (area.y1 - area.y0) * bitmap.height;
    let best = 0;
    let bestScore = -1;
    // Only the two turns that put the lines level are tried; they differ by upside-down.
    const likely = textRunsVertically(bitmap, area, cut) ? [1, 3] : [0, 2];
    const unlikely = [0, 1, 2, 3].filter((q) => !likely.includes(q));
    const tryTurns = async (turns: number[]) => {
      for (const quarter of turns) {
        from = Math.min(shown, 0.35);
        to = Math.min(from + 0.15, 0.4);
        const { data } = await worker.recognize(
          draw(bitmap, area, scaleFor(sw, sh, cut, PROBE_SIDE), quarter),
          {},
          { blocks: true },
        );
        const s = score(data);
        if (s > bestScore) {
          bestScore = s;
          best = quarter;
        }
      }
    };
    await tryTurns(likely.slice(0, 1));
    // The first look is clearly upright: the upside-down check would only cost time.
    if (bestScore < EARLY_SCORE) await tryTurns(likely.slice(1));
    // Little readable text: the line direction guess was probably wrong, so try the other turns too.
    if (bestScore < MIN_SCORE) await tryTurns(unlikely);
    // A bill photographed at an angle is straightened first, but only kept when it reads better.
    const tilted =
      cut && corners && worthStraightening(cornersInPixels(corners, bitmap.width, bitmap.height));
    let straight = false;
    if (tilted) {
      from = Math.min(shown, 0.37);
      to = Math.min(from + 0.03, 0.4);
      const { data } = await worker.recognize(
        drawStraight(bitmap, corners, PROBE_SIDE, best),
        {},
        { blocks: true },
      );
      straight = score(data) > bestScore * STRAIGHT_GAIN;
    }
    from = 0.4;
    to = 0.98;
    const { data } = await worker.recognize(
      straight && corners
        ? drawStraight(bitmap, corners, PAPER_LONG_SIDE, best)
        : draw(bitmap, area, scaleFor(sw, sh, cut, cut ? PAPER_LONG_SIDE : MAX_SIDE), best),
      {},
      { blocks: true },
    );
    bitmap.close();
    return sureText(data);
  } finally {
    progressTo = null;
    parkReader();
  }
}
