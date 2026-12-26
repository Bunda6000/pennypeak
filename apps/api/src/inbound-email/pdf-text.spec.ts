import { readFile } from 'node:fs/promises';
import { readAttachment } from '@pennypeak/shared';
import { describe, expect, it } from 'vitest';
import { isPdfName, readPdfs, readPdfText } from './pdf-text.js';

const file = async (name: string) =>
  new Uint8Array(await readFile(new URL(`../testing/pdfs/${name}`, import.meta.url)));

describe('readPdfText', () => {
  it('reads a Macedonian bill whose values are printed below their labels', async () => {
    const text = (await readPdfText(await file('invoice-mk.pdf')))!;
    expect(text).toContain('Рок на плаќање: 28.12.2026');
    expect(readAttachment({ fileName: 'x.pdf', text })).toMatchObject({
      kind: 'invoice',
      amountMinor: 328_500,
      dueDate: '2026-12-28',
      reference: '2026-118842',
    });
  });

  it('reads an English bill with its values at the end of the line', async () => {
    const text = (await readPdfText(await file('invoice-en.pdf')))!;
    expect(readAttachment({ fileName: 'x.pdf', text })).toMatchObject({
      kind: 'invoice',
      amountMinor: 4_800,
      dueDate: '2026-12-28',
      reference: 'WTR-2026-77',
      customerRef: 'AC-100200',
    });
  });

  it('gives nothing for a scan, a locked file, or something that is not a PDF', async () => {
    expect(await readPdfText(await file('scan.pdf'))).toBeNull();
    expect(await readPdfText(await file('locked.pdf'))).toBeNull();
    expect(await readPdfText(new TextEncoder().encode('%PDF-1.7 broken'))).toBeNull();
    expect(await readPdfText(new TextEncoder().encode('hello'))).toBeNull();
  });

  it('stops when time is up', async () => {
    let time = 0;
    expect(await readPdfText(await file('invoice-en.pdf'), () => (time += 60_000))).toBeNull();
  });
});

describe('readPdfs', () => {
  it('opens the first three, and counts those it cannot read', async () => {
    let opened = 0;
    const load = async () => {
      opened += 1;
      return opened === 1 ? null : file('invoice-en.pdf');
    };
    const pdfs = Array.from({ length: 5 }, (_, i) => ({ fileName: `${i}.pdf`, load }));
    const { read, unreadable } = await readPdfs(pdfs);
    expect([opened, read.length, unreadable]).toEqual([3, 2, 1]);
  });
});

describe('isPdfName', () => {
  it('goes by the type or the name', () => {
    expect(isPdfName('', 'application/pdf; name="x"')).toBe(true);
    expect(isPdfName('Bill.PDF', 'application/octet-stream')).toBe(true);
    expect(isPdfName('pdf.png', 'image/png')).toBe(false);
  });
});
