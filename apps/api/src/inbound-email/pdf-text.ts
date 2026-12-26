import { type AttachedBill, pdfPageLines, type PdfTextItem } from '@pennypeak/shared';

/** A PDF that came with an email. It is downloaded only when the email itself does not say enough. */
export interface IncomingPdf {
  fileName: string;
  /** The file, or null when it is gone or bigger than `MAX_PDF_BYTES`. */
  load(): Promise<Uint8Array | null>;
}

/** Bills are small; anything bigger is a brochure or a scan. */
export const MAX_PDF_BYTES = 5 * 1024 * 1024;
/** The first PDFs of an email are opened, and the first pages of each. */
const MAX_PDFS = 3;
const MAX_PAGES = 5;
/** Reading stops after this long, so one odd file cannot hold up the rest. */
const MAX_READ_MS = 8_000;
/** With less text than this it is a picture of a page. */
const MIN_TEXT = 40;

export const isPdfName = (fileName: string, contentType: string): boolean =>
  /^application\/(?:x-)?pdf\b/i.test(contentType) || /\.pdf$/i.test(fileName.trim());

/** Reads a download, giving up as soon as it is bigger than a bill should be. */
export async function readLimited(reply: Response): Promise<Uint8Array | null> {
  if (Number(reply.headers.get('content-length') ?? 0) > MAX_PDF_BYTES) {
    await reply.body?.cancel();
    return null;
  }
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = reply.body?.getReader();
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_PDF_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return new Uint8Array(Buffer.concat(chunks));
}

/**
 * The text of a PDF, line by line; null when there is none to read (a scan, a password, a broken
 * file). Nothing is written to disk and the file is not kept.
 */
export async function readPdfText(
  data: Uint8Array,
  now: () => number = Date.now,
): Promise<string | null> {
  if (!Buffer.from(data.subarray(0, 1024)).includes('%PDF-')) return null;
  const until = now() + MAX_READ_MS;
  try {
    // Loaded only when a PDF arrives: it is big, and most requests never need it.
    const { getDocumentProxy } = await import('unpdf');
    const doc = await getDocumentProxy(data, { verbosity: 0 });
    try {
      const lines: string[] = [];
      for (let n = 1; n <= Math.min(doc.numPages, MAX_PAGES) && now() < until; n++) {
        const { items } = await (await doc.getPage(n)).getTextContent();
        lines.push(...pdfPageLines(items as PdfTextItem[]));
      }
      // The bar keeps a label at the end of one line from taking a number at the start of the next.
      const text = lines.join(' |\n');
      return text.replace(/[\s|]/g, '').length >= MIN_TEXT ? text : null;
    } finally {
      await doc.loadingTask.destroy();
    }
  } catch {
    return null;
  }
}

export interface ReadPdfs {
  read: AttachedBill[];
  /** How many PDFs could not be read. */
  unreadable: number;
}

export async function readPdfs(pdfs: IncomingPdf[]): Promise<ReadPdfs> {
  const result: ReadPdfs = { read: [], unreadable: 0 };
  for (const { fileName, load } of pdfs.slice(0, MAX_PDFS)) {
    const data = await load();
    const text = data && (await readPdfText(data));
    if (text) result.read.push({ fileName, text });
    else result.unreadable += 1;
  }
  return result;
}
