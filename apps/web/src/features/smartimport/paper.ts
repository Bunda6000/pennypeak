/** A rectangle as fractions of the photo: 0 to 1 from the top left. */
export interface Area {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** The paper must cover at least this share of the photo, else it is probably something else. */
const MIN_SHARE = 0.03;
/** Above this the photo is already (nearly) all paper, so there is nothing to cut away. */
const MAX_SHARE = 0.9;

/** The brightness that best splits dark from light pixels (Otsu's method). */
function splitLevel(grey: ArrayLike<number>): number {
  const histogram = new Array<number>(256).fill(0);
  for (let i = 0; i < grey.length; i++)
    histogram[Math.min(255, Math.max(0, Math.round(grey[i]!)))]!++;
  const total = grey.length;
  let sumAll = 0;
  for (let i = 0; i < 256; i++) sumAll += i * histogram[i]!;
  let sumDark = 0;
  let countDark = 0;
  let best = -1;
  let level = 128;
  for (let t = 0; t < 256; t++) {
    countDark += histogram[t]!;
    if (countDark === 0) continue;
    const countLight = total - countDark;
    if (countLight === 0) break;
    sumDark += t * histogram[t]!;
    const gap = sumDark / countDark - (sumAll - sumDark) / countLight;
    const spread = countDark * countLight * gap * gap;
    if (spread > best) {
      best = spread;
      level = t;
    }
  }
  return level;
}

/**
 * Where the paper of a bill is in a photo: the biggest connected patch of bright pixels, a little
 * bigger on every side. Receipts are usually photographed on something darker, and OCR reads far
 * better when it only sees the paper, scaled up, than when the paper is a thin strip in the frame.
 * Returns null when the photo is mostly paper already, or no clear patch of paper is found.
 */
export function findPaper(grey: ArrayLike<number>, width: number, height: number): Area | null {
  const found = locatePaper(grey, width, height);
  if (!found) return null;
  const { box } = found;
  const margin = 0.04;
  return {
    x0: Math.max(0, box.x0 / width - margin),
    y0: Math.max(0, box.y0 / height - margin),
    x1: Math.min(1, (box.x1 + 1) / width + margin),
    y1: Math.min(1, (box.y1 + 1) / height + margin),
  };
}

/** A point as fractions of the photo: 0 to 1 from the top left. */
export interface Point {
  x: number;
  y: number;
}

/** The four corners of the paper, as fractions of the photo. */
export interface Corners {
  tl: Point;
  tr: Point;
  br: Point;
  bl: Point;
}

/**
 * The corners of the paper (see `findPaper`), for straightening a bill photographed at an angle.
 * Null in the same cases as `findPaper`.
 */
export function findPaperCorners(
  grey: ArrayLike<number>,
  width: number,
  height: number,
): Corners | null {
  const found = locatePaper(grey, width, height);
  if (!found) return null;
  const at = (p: number): Point => ({
    x: ((p % width) + 0.5) / width,
    y: (Math.floor(p / width) + 0.5) / height,
  });
  const { corners } = found;
  return { tl: at(corners.tl), tr: at(corners.tr), br: at(corners.br), bl: at(corners.bl) };
}

function locatePaper(
  grey: ArrayLike<number>,
  width: number,
  height: number,
): {
  box: { x0: number; y0: number; x1: number; y1: number };
  corners: { tl: number; tr: number; br: number; bl: number };
} | null {
  const level = splitLevel(grey);
  const bright = new Uint8Array(width * height);
  for (let i = 0; i < bright.length; i++) bright[i] = grey[i]! > level * 0.9 ? 1 : 0;

  // Label patches by flood fill, keeping the biggest.
  const seen = new Uint8Array(width * height);
  const stack: number[] = [];
  let bestSize = 0;
  let box = { x0: 0, y0: 0, x1: 0, y1: 0 };
  let best = { tl: 0, tr: 0, br: 0, bl: 0 };
  for (let start = 0; start < bright.length; start++) {
    if (!bright[start] || seen[start]) continue;
    let size = 0;
    let x0 = width;
    let y0 = height;
    let x1 = 0;
    let y1 = 0;
    // The corners of a patch are its points furthest along each diagonal.
    let tl = start;
    let tr = start;
    let br = start;
    let bl = start;
    stack.push(start);
    seen[start] = 1;
    while (stack.length) {
      const p = stack.pop()!;
      const x = p % width;
      const y = (p - x) / width;
      size++;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      if (x + y < (tl % width) + Math.floor(tl / width)) tl = p;
      if (x + y > (br % width) + Math.floor(br / width)) br = p;
      if (x - y > (tr % width) - Math.floor(tr / width)) tr = p;
      if (x - y < (bl % width) - Math.floor(bl / width)) bl = p;
      const next: number[] = [];
      if (x > 0) next.push(p - 1);
      if (x < width - 1) next.push(p + 1);
      if (y > 0) next.push(p - width);
      for (const q of next) {
        if (bright[q] && !seen[q]) {
          seen[q] = 1;
          stack.push(q);
        }
      }
      if (y < height - 1 && bright[p + width] && !seen[p + width]) {
        seen[p + width] = 1;
        stack.push(p + width);
      }
    }
    if (size > bestSize) {
      bestSize = size;
      box = { x0, y0, x1, y1 };
      best = { tl, tr, br, bl };
    }
  }

  // The printed text leaves holes in the paper, so judge by the box the patch spans.
  const share = ((box.x1 - box.x0 + 1) * (box.y1 - box.y0 + 1)) / (width * height);
  if (bestSize === 0 || share < MIN_SHARE || share > MAX_SHARE) return null;

  return { box, corners: best };
}
