import { pdfPageLines, type PdfTextItem } from '@pennypeak/shared';
import { readPhoto } from './readPhoto';

/** Pages read from a PDF: an invoice is one or two pages, and a long file should not freeze the phone. */
const MAX_PAGES = 5;
/** A PDF with less text than this is a scan (a picture of a page), so it is read like a photo. */
const MIN_TEXT = 40;

/**
 * Reads a PDF on this device. A PDF made by a billing system already holds its text, which is read
 * directly and is exact. A scanned PDF has none, so its first page is drawn and read like a photo.
 */
export async function readPdf(
  file: Blob,
  onProgress?: (fraction: number) => void,
): Promise<string> {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = (
    await import('pdfjs-dist/build/pdf.worker.min.mjs?url')
  ).default;
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  const doc = await task.promise;
  try {
    const pages = Math.min(doc.numPages, MAX_PAGES);
    let text = '';
    for (let n = 1; n <= pages; n++) {
      onProgress?.(0.1 + (0.5 * (n - 1)) / pages);
      const content = await (await doc.getPage(n)).getTextContent();
      text += `${pdfPageLines(content.items as PdfTextItem[]).join('\n')}\n`;
    }
    if (text.replace(/\s/g, '').length >= MIN_TEXT) return text;

    const page = await doc.getPage(1);
    const viewport = page.getViewport({ scale: 2 });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    await page.render({ canvas, viewport }).promise;
    const picture = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/png'),
    );
    return picture ? await readPhoto(picture, (f) => onProgress?.(0.6 + f * 0.4)) : '';
  } finally {
    void task.destroy();
  }
}
