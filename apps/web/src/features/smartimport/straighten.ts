import type { Corners, Point } from './paper';

/** RGBA pixels, row by row. */
export interface Pixels {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

/** Tilts smaller than this (in degrees) and side lengths within this share are not worth fixing. */
const MIN_TILT_DEGREES = 1.5;
const MIN_TAPER = 0.04;
/** The corners are moved out from the middle by this share of the bill's size, so no print is cut. */
const OUTWARD = 0.015;

const dist = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);

/** The corners as photo pixels, in the order top left, top right, bottom right, bottom left. */
export function cornersInPixels(c: Corners, width: number, height: number): Point[] {
  const scale = (p: Point): Point => ({ x: p.x * width, y: p.y * height });
  return [scale(c.tl), scale(c.tr), scale(c.br), scale(c.bl)];
}

/** How far a line from `a` to `b` is from running along `axis` ("x" or "y"), in degrees. */
function tilt(a: Point, b: Point, axis: 'x' | 'y'): number {
  const along = axis === 'x' ? b.x - a.x : b.y - a.y;
  const across = axis === 'x' ? b.y - a.y : b.x - a.x;
  return Math.abs((Math.atan2(across, Math.abs(along)) * 180) / Math.PI);
}

/**
 * True when the paper is a believable bill that sits at an angle: its sides lean, or the top is
 * clearly wider than the bottom (the phone was held tilted). A bill that is already square to the
 * photo is left alone, and so is a patch that cannot be a bill (a bent or tiny shape).
 */
export function worthStraightening(corners: Point[]): boolean {
  const [tl, tr, br, bl] = corners as [Point, Point, Point, Point];
  const top = dist(tl, tr);
  const bottom = dist(bl, br);
  const left = dist(tl, bl);
  const right = dist(tr, br);
  if (Math.min(top, bottom, left, right) < 20) return false;
  // A bill is a tall strip or a page: the shorter pair of sides is a fair share of the longer.
  const long = Math.max(top, bottom, left, right);
  const short = Math.min(top, bottom, left, right);
  if (short / long < 0.08) return false;
  // Opposite sides of a real bill are similar in length; corners picked from a ragged patch are not.
  if (Math.max(top, bottom) / Math.min(top, bottom) > 1.6) return false;
  if (Math.max(left, right) / Math.min(left, right) > 1.6) return false;
  const leaning = Math.max(
    tilt(tl, tr, 'x'),
    tilt(bl, br, 'x'),
    tilt(tl, bl, 'y'),
    tilt(tr, br, 'y'),
  );
  const taper = Math.max(
    Math.abs(top - bottom) / Math.max(top, bottom),
    Math.abs(left - right) / Math.max(left, right),
  );
  return leaning >= MIN_TILT_DEGREES || taper >= MIN_TAPER;
}

/** The size the straightened bill should have: the average of each pair of opposite sides. */
export function straightSize(corners: Point[]): { width: number; height: number } {
  const [tl, tr, br, bl] = corners as [Point, Point, Point, Point];
  return {
    width: Math.round((dist(tl, tr) + dist(bl, br)) / 2),
    height: Math.round((dist(tl, bl) + dist(tr, br)) / 2),
  };
}

/** The corners pushed a little outwards from their centre. */
export function widened(corners: Point[], by = OUTWARD): Point[] {
  const cx = corners.reduce((s, p) => s + p.x, 0) / corners.length;
  const cy = corners.reduce((s, p) => s + p.y, 0) / corners.length;
  return corners.map((p) => ({ x: p.x + (p.x - cx) * by * 2, y: p.y + (p.y - cy) * by * 2 }));
}

/**
 * Maps a point of the unit square (u, v) to the quadrilateral `quad` (top left, top right, bottom
 * right, bottom left), the way a flat page is seen from an angle.
 */
function projection(quad: Point[]): (u: number, v: number) => Point {
  const [p0, p1, p2, p3] = quad as [Point, Point, Point, Point];
  const sx = p0.x - p1.x + p2.x - p3.x;
  const sy = p0.y - p1.y + p2.y - p3.y;
  let g = 0;
  let h = 0;
  if (Math.abs(sx) > 1e-9 || Math.abs(sy) > 1e-9) {
    const dx1 = p1.x - p2.x;
    const dx2 = p3.x - p2.x;
    const dy1 = p1.y - p2.y;
    const dy2 = p3.y - p2.y;
    const den = dx1 * dy2 - dx2 * dy1;
    if (Math.abs(den) > 1e-12) {
      g = (sx * dy2 - dx2 * sy) / den;
      h = (dx1 * sy - sx * dy1) / den;
    }
  }
  const a = p1.x - p0.x + g * p1.x;
  const b = p3.x - p0.x + h * p3.x;
  const d = p1.y - p0.y + g * p1.y;
  const e = p3.y - p0.y + h * p3.y;
  return (u, v) => {
    const w = g * u + h * v + 1;
    return { x: (a * u + b * v + p0.x) / w, y: (d * u + e * v + p0.y) / w };
  };
}

/**
 * Cuts the quadrilateral `quad` (photo pixels: top left, top right, bottom right, bottom left) out
 * of `source` and stretches it to a flat `width` x `height` picture, so a bill photographed at an
 * angle comes out square on, with straight lines of print.
 */
export function warpQuad(source: Pixels, quad: Point[], width: number, height: number): Pixels {
  const map = projection(quad);
  const out = new Uint8ClampedArray(width * height * 4);
  const { data, width: sw, height: sh } = source;
  for (let oy = 0; oy < height; oy++) {
    const v = (oy + 0.5) / height;
    for (let ox = 0; ox < width; ox++) {
      const { x, y } = map((ox + 0.5) / width, v);
      const o = (oy * width + ox) * 4;
      const fx = x - 0.5;
      const fy = y - 0.5;
      const x0 = Math.floor(fx);
      const y0 = Math.floor(fy);
      if (x0 < -1 || y0 < -1 || x0 >= sw || y0 >= sh) {
        out[o] = out[o + 1] = out[o + 2] = 255;
        out[o + 3] = 255;
        continue;
      }
      const tx = fx - x0;
      const ty = fy - y0;
      const cx0 = Math.min(sw - 1, Math.max(0, x0));
      const cx1 = Math.min(sw - 1, Math.max(0, x0 + 1));
      const cy0 = Math.min(sh - 1, Math.max(0, y0));
      const cy1 = Math.min(sh - 1, Math.max(0, y0 + 1));
      const i00 = (cy0 * sw + cx0) * 4;
      const i10 = (cy0 * sw + cx1) * 4;
      const i01 = (cy1 * sw + cx0) * 4;
      const i11 = (cy1 * sw + cx1) * 4;
      for (let c = 0; c < 3; c++) {
        const top = data[i00 + c]! * (1 - tx) + data[i10 + c]! * tx;
        const bottom = data[i01 + c]! * (1 - tx) + data[i11 + c]! * tx;
        out[o + c] = top * (1 - ty) + bottom * ty;
      }
      out[o + 3] = 255;
    }
  }
  return { data: out, width, height };
}
