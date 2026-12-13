import { describe, expect, it } from 'vitest';
import { findPaperCorners } from './paper';
import {
  cornersInPixels,
  straightSize,
  warpQuad,
  widened,
  worthStraightening,
  type Pixels,
} from './straighten';

const rotate = (x: number, y: number, cx: number, cy: number, degrees: number) => {
  const a = (degrees * Math.PI) / 180;
  const dx = x - cx;
  const dy = y - cy;
  return {
    x: cx + dx * Math.cos(a) - dy * Math.sin(a),
    y: cy + dx * Math.sin(a) + dy * Math.cos(a),
  };
};

/** A picture of a bill (bars every 10 px) turned by `degrees` on a dark table. */
function scene(degrees: number, width = 400, height = 500) {
  const bill = { w: 160, h: 300 };
  const cx = width / 2;
  const cy = height / 2;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      // Where this photo pixel is on the bill: turn it back by the same angle.
      const back = rotate(x, y, cx, cy, -degrees);
      const u = back.x - (cx - bill.w / 2);
      const v = back.y - (cy - bill.h / 2);
      const onBill = u >= 0 && u < bill.w && v >= 0 && v < bill.h;
      const bar = Math.floor(v / 10) % 2 === 0 && u > 20 && u < bill.w - 20;
      const value = onBill ? (bar ? 30 : 235) : 20 + ((x * 7 + y * 13) % 21);
      const i = (y * width + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = value;
      data[i + 3] = 255;
    }
  }
  const corners = [
    rotate(cx - bill.w / 2, cy - bill.h / 2, cx, cy, degrees),
    rotate(cx + bill.w / 2, cy - bill.h / 2, cx, cy, degrees),
    rotate(cx + bill.w / 2, cy + bill.h / 2, cx, cy, degrees),
    rotate(cx - bill.w / 2, cy + bill.h / 2, cx, cy, degrees),
  ];
  return { pixels: { data, width, height } as Pixels, corners, bill };
}

describe('worthStraightening', () => {
  it('leaves a bill that sits square to the photo alone', () => {
    const { corners } = scene(0);
    expect(worthStraightening(corners)).toBe(false);
    expect(worthStraightening(scene(0.5).corners)).toBe(false);
  });

  it('straightens a bill that is turned or seen at an angle', () => {
    expect(worthStraightening(scene(9).corners)).toBe(true);
    expect(worthStraightening(scene(-14).corners)).toBe(true);
    const tapered = [
      { x: 60, y: 20 },
      { x: 240, y: 20 },
      { x: 270, y: 380 },
      { x: 30, y: 380 },
    ];
    expect(worthStraightening(tapered)).toBe(true);
  });

  it('ignores a patch that cannot be a bill', () => {
    const sliver = [
      { x: 0, y: 0 },
      { x: 200, y: 4 },
      { x: 200, y: 8 },
      { x: 0, y: 4 },
    ];
    expect(worthStraightening(sliver)).toBe(false);
    const ragged = [
      { x: 10, y: 10 },
      { x: 300, y: 10 },
      { x: 120, y: 300 },
      { x: 10, y: 260 },
    ];
    expect(worthStraightening(ragged)).toBe(false);
  });
});

describe('warpQuad', () => {
  it('turns a tilted bill back into straight bars', () => {
    const { pixels, corners, bill } = scene(11);
    const size = straightSize(corners);
    expect(Math.abs(size.width - bill.w)).toBeLessThan(3);
    expect(Math.abs(size.height - bill.h)).toBeLessThan(3);
    const flat = warpQuad(pixels, corners, size.width, size.height);
    // Compare with the bill as it would look photographed straight on.
    const straight = scene(0).pixels;
    const ox = (400 - bill.w) / 2;
    const oy = (500 - bill.h) / 2;
    let error = 0;
    let n = 0;
    for (let y = 6; y < flat.height - 6; y++) {
      for (let x = 6; x < flat.width - 6; x++) {
        const a = flat.data[(y * flat.width + x) * 4]!;
        const b = straight.data[((y + oy) * 400 + (x + ox)) * 4]!;
        error += Math.abs(a - b);
        n++;
      }
    }
    expect(error / n).toBeLessThan(18);
  });

  it('fills what lies outside the photo with white instead of failing', () => {
    const { pixels } = scene(0);
    const out = warpQuad(
      pixels,
      [
        { x: -50, y: -50 },
        { x: 100, y: -50 },
        { x: 100, y: 100 },
        { x: -50, y: 100 },
      ],
      20,
      20,
    );
    expect(out.data[0]).toBe(255);
  });
});

describe('finding the corners of a bill on a table', () => {
  it('finds a turned bill within a few pixels of its real corners', () => {
    const { pixels, corners } = scene(10);
    const grey = new Float32Array(pixels.width * pixels.height);
    for (let i = 0; i < grey.length; i++) grey[i] = pixels.data[i * 4]!;
    const found = findPaperCorners(grey, pixels.width, pixels.height);
    expect(found).not.toBeNull();
    const px = cornersInPixels(found!, pixels.width, pixels.height);
    px.forEach((p, i) => {
      expect(Math.hypot(p.x - corners[i]!.x, p.y - corners[i]!.y)).toBeLessThan(14);
    });
  });

  it('widens the corners a little around their middle', () => {
    const square = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
      { x: 0, y: 100 },
    ];
    const wide = widened(square, 0.05);
    expect(wide[0]!.x).toBeLessThan(0);
    expect(wide[2]!.x).toBeGreaterThan(100);
  });
});
