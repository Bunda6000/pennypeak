import { type Area, findPaper } from './paper';

/** What the camera tells the person to fix, most important first; "good" means ready to shoot. */
export type Hint = 'find' | 'closer' | 'dark' | 'glare' | 'finger' | 'blur' | 'steady' | 'good';

export interface FrameStats {
  /** Where the paper is, as fractions of the frame, or null when none was found. */
  paper: Area | null;
  /** Average brightness (0-255) of the paper, or of the whole frame when no paper was found. */
  brightness: number;
  /** Share (0-1) of the paper that is blown out to pure white. */
  glare: number;
  /** How steep the print's edges are (0-100): low means out of focus. */
  sharpness: number;
  /** Share (0-1) of the box that is print: clearly darker than the paper. Near 0 for a bare table. */
  ink: number;
  /** Share (0-1) of the frame that is skin colour. */
  skin: number;
  /** How much the picture changed since the last check (0 = still). */
  motion: number;
}

/** The width a frame is shrunk to before it is looked at: enough to see print blur, cheap to scan. */
export const ANALYSIS_WIDTH = 320;

/** Brightness below which print cannot be told from paper. */
export const MIN_BRIGHTNESS = 70;
/** More than this share of blown-out pixels on the paper hides the print. */
export const MAX_GLARE = 0.3;
/** More skin than this in the frame means a finger is on, or near, the paper. */
export const MAX_SKIN = 0.06;
/** Less print than this share of the box means there is no bill in front of the camera. */
export const MIN_INK = 0.02;
/** The paper must be at least this wide (share of the frame) for print to be big enough. */
export const MIN_PAPER_WIDTH = 0.3;
/** Below this the print is out of focus: sharp photos of receipts measure 39-52, blurred ones 16-29. */
export const MIN_SHARPNESS = 30;
/** Above this the phone is still moving. */
export const MAX_MOTION = 3.5;

const luma = (r: number, g: number, b: number) => (r * 299 + g * 587 + b * 114) / 1000;

/** A pixel the colour of skin (a rule of thumb that holds across skin tones in ordinary light). */
function isSkin(r: number, g: number, b: number): boolean {
  return r > 95 && g > 40 && b > 20 && r > g && r > b && r - Math.min(g, b) > 15 && r - g > 12;
}

/**
 * Looks at one frame (RGBA pixels, `width` x `height`). `previous` is the grey picture of the last
 * frame, to measure movement; the grey picture of this one is returned for the next call.
 */
export function analyseFrame(
  rgba: ArrayLike<number>,
  width: number,
  height: number,
  previous: Float32Array | null,
): { stats: FrameStats; grey: Float32Array } {
  const size = width * height;
  const grey = new Float32Array(size);
  let skinCount = 0;
  for (let i = 0; i < size; i++) {
    const r = rgba[i * 4]!;
    const g = rgba[i * 4 + 1]!;
    const b = rgba[i * 4 + 2]!;
    grey[i] = luma(r, g, b);
    if (isSkin(r, g, b)) skinCount++;
  }

  let motion = 0;
  if (previous && previous.length === size) {
    let sum = 0;
    for (let i = 0; i < size; i++) sum += Math.abs(grey[i]! - previous[i]!);
    motion = sum / size;
  }

  const paper = findPaper(grey, width, height);
  const x0 = Math.floor((paper?.x0 ?? 0) * width);
  const x1 = Math.max(x0 + 1, Math.ceil((paper?.x1 ?? 1) * width));
  const y0 = Math.floor((paper?.y0 ?? 0) * height);
  const y1 = Math.max(y0 + 1, Math.ceil((paper?.y1 ?? 1) * height));

  // The paper is the bright part of its box; the print is what is darker than it.
  const histogram = new Array<number>(256).fill(0);
  let sum = 0;
  let count = 0;
  let fine = 0;
  let coarse = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const v = grey[y * width + x]!;
      histogram[Math.min(255, Math.round(v))]!++;
      sum += v;
      count++;
      if (x >= x0 + 3 && y >= y0 + 3) {
        // Gradient energy over one pixel and over three. A sharp edge changes in one pixel, a
        // blurred one over many, so blur shrinks the first against the second whatever the print.
        const a = v - grey[y * width + x - 1]!;
        const b = v - grey[(y - 1) * width + x]!;
        const c = v - grey[y * width + x - 3]!;
        const d = v - grey[(y - 3) * width + x]!;
        fine += a * a + b * b;
        coarse += c * c + d * d;
      }
    }
  }
  const at = (share: number) => {
    let seen = 0;
    for (let level = 0; level < 256; level++) {
      seen += histogram[level]!;
      if (seen >= count * share) return level;
    }
    return 255;
  };
  const high = at(0.9);
  let ink = 0;
  let blown = 0;
  for (let level = 0; level < 256; level++) {
    if (level < high * 0.65) ink += histogram[level]!;
    if (level >= 252) blown += histogram[level]!;
  }
  const stats: FrameStats = {
    paper,
    brightness: count ? sum / count : 0,
    glare: count ? blown / count : 0,
    ink: count ? ink / count : 0,
    sharpness: coarse > 0 ? (fine / coarse) * 100 : 0,
    skin: size ? skinCount / size : 0,
    motion,
  };
  return { stats, grey };
}

/** What to tell the person, from the most important problem down to "good". */
export function hintFor(stats: FrameStats): Hint {
  if (stats.brightness < MIN_BRIGHTNESS) return 'dark';
  // Paper that fills the frame has no edges to find; print on a bright frame says it is paper.
  if (!stats.paper && stats.ink < MIN_INK) return 'find';
  if (stats.glare > MAX_GLARE) return 'glare';
  if (stats.skin > MAX_SKIN) return 'finger';
  if (stats.paper && stats.paper.x1 - stats.paper.x0 < MIN_PAPER_WIDTH) return 'closer';
  if (stats.motion > MAX_MOTION) return 'steady';
  if (stats.sharpness < MIN_SHARPNESS) return 'blur';
  return 'good';
}
