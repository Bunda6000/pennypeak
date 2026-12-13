import { describe, expect, it } from 'vitest';
import { analyseFrame, hintFor } from './cameraGuide';

const W = 160;
const H = 240;

type Pixel = [number, number, number];

function frame(paint: (x: number, y: number) => Pixel, width = W, height = H): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b] = paint(x, y);
      const i = (y * width + x) * 4;
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = 255;
    }
  }
  return data;
}

/** Lines of print with gaps between words, like a receipt: ink 3 rows in every 8. */
function printed(x: number, y: number, shift = 0): boolean {
  const row = Math.floor(y / 8);
  return y % 8 < 3 && (Math.floor((x + shift) / 3) * 7 + row * 13) % 11 < 8;
}

const paperWithPrint =
  (paper = 232, ink = 40, shift = 0) =>
  (x: number, y: number): Pixel => {
    const v = printed(x, y, shift) ? ink : paper;
    return [v, v, v];
  };

/** The same print as a photo out of focus: every pixel averaged with its neighbours. */
function blurred(data: Uint8ClampedArray, passes: number): Uint8ClampedArray {
  let current = data;
  for (let p = 0; p < passes; p++) {
    const next = new Uint8ClampedArray(current.length);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        let sum = 0;
        let n = 0;
        for (let dy = -2; dy <= 2; dy++) {
          for (let dx = -2; dx <= 2; dx++) {
            const xx = x + dx;
            const yy = y + dy;
            if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
            sum += current[(yy * W + xx) * 4]!;
            n++;
          }
        }
        const v = sum / n;
        const i = (y * W + x) * 4;
        next[i] = next[i + 1] = next[i + 2] = v;
        next[i + 3] = 255;
      }
    }
    current = next;
  }
  return current;
}

const hint = (data: Uint8ClampedArray, previous: Float32Array | null = null) =>
  hintFor(analyseFrame(data, W, H, previous).stats);

describe('camera guidance', () => {
  it('says good for a bright, sharp bill that fills the frame', () => {
    expect(hint(frame(paperWithPrint()))).toBe('good');
  });

  it('asks for a bill when only a plain surface is in view', () => {
    expect(hint(frame(() => [140, 138, 135]))).toBe('find');
  });

  it('says it is too dark', () => {
    expect(hint(frame(paperWithPrint(40, 8)))).toBe('dark');
  });

  it('warns about glare when most of the paper is blown out', () => {
    expect(hint(frame(paperWithPrint(255, 120)))).toBe('glare');
  });

  it('asks to move a finger that covers part of the paper', () => {
    const paint = paperWithPrint();
    const data = frame((x, y): Pixel => (x < W * 0.3 ? [205, 140, 110] : paint(x, y)));
    expect(hint(data)).toBe('finger');
  });

  it('says to move closer when the bill is a narrow strip in the frame', () => {
    const good = analyseFrame(frame(paperWithPrint()), W, H, null).stats;
    const narrow = { ...good, paper: { x0: 0.4, y0: 0.2, x1: 0.62, y1: 0.8 } };
    expect(hintFor(narrow)).toBe('closer');
    expect(hintFor({ ...narrow, paper: { x0: 0.2, y0: 0.2, x1: 0.8, y1: 0.8 } })).toBe('good');
  });

  it('measures a smeared picture as less sharp, and calls a very soft one out of focus', () => {
    const sharp = analyseFrame(frame(paperWithPrint()), W, H, null).stats;
    const soft = analyseFrame(blurred(frame(paperWithPrint()), 3), W, H, null).stats;
    expect(soft.sharpness).toBeLessThan(sharp.sharpness * 0.6);
    expect(hintFor({ ...sharp, sharpness: 10 })).toBe('blur');
  });

  it('asks to hold still while the picture is moving, then calls it good', () => {
    const first = analyseFrame(frame(paperWithPrint()), W, H, null);
    const moved = frame(paperWithPrint(232, 40, 3));
    expect(hint(moved, first.grey)).toBe('steady');
    const same = frame(paperWithPrint());
    expect(hint(same, first.grey)).toBe('good');
  });
});
