// Geometry shared by the on-screen SVG and the flattened PNG, so both draw exactly the same marks.
import { getStroke } from 'perfect-freehand';
import { bbox, strokeBase, type Shape } from '@/lib/reviews';

export type Px = { W: number; H: number };

export function strokePx(s: Shape, { W, H }: Px) {
  return strokeBase(W, H) * (s.stroke || 2);
}

/** Filled outline of a freehand stroke, as an SVG path (works with Path2D too). */
export function freehandPath(s: Shape, px: Px) {
  const raw = s.points ?? [];
  if (!raw.length) return '';
  // Real stylus pressure (Apple Pencil) when we have it; otherwise perfect-freehand simulates it from speed.
  const pr = s.pressure && s.pressure.length === raw.length ? s.pressure : null;
  const pts = raw.map(([x, y], i) => (pr ? [x * px.W, y * px.H, pr[i]] : [x * px.W, y * px.H]));
  const outline = getStroke(pts, pr
    ? { size: strokePx(s, px) * 1.7, thinning: 0.6, smoothing: 0.5, streamline: 0.35, simulatePressure: false }
    : { size: strokePx(s, px) * 1.5, thinning: 0.45, smoothing: 0.5, streamline: 0.45, simulatePressure: true });
  if (!outline.length) return '';
  const d = outline.reduce<(string | number)[]>((acc, [x0, y0], i, arr) => {
    const [x1, y1] = arr[(i + 1) % arr.length];
    acc.push(x0.toFixed(1), y0.toFixed(1), ((x0 + x1) / 2).toFixed(1), ((y0 + y1) / 2).toFixed(1));
    return acc;
  }, ['M', outline[0][0].toFixed(1), outline[0][1].toFixed(1), 'Q']);
  return d.join(' ') + ' Z';
}

/** Arrow: shaft line end (stops short of the tip) and the head triangle points. */
export function arrowParts(s: Shape, px: Px) {
  const x1 = s.x1! * px.W, y1 = s.y1! * px.H, x2 = s.x2! * px.W, y2 = s.y2! * px.H;
  const sw = strokePx(s, px);
  const len = Math.hypot(x2 - x1, y2 - y1) || 1;
  const head = Math.min(len * 0.6, sw * 4.5 + 8);
  const ux = (x2 - x1) / len, uy = (y2 - y1) / len;
  const bx = x2 - ux * head, by = y2 - uy * head;
  const wing = head * 0.55;
  return {
    shaft: { x1, y1, x2: x2 - ux * head * 0.6, y2: y2 - uy * head * 0.6 },
    head: [[x2, y2], [bx - uy * wing, by + ux * wing], [bx + uy * wing, by - ux * wing]] as [number, number][],
  };
}

export function badgeRadius(px: Px) {
  return Math.max(12, Math.max(px.W, px.H) / 48);
}

/** Badge sits just outside the top-left of the mark (arrow: at its tail), kept inside the image. */
export function badgePos(s: Shape, px: Px) {
  const r = badgeRadius(px);
  let cx: number, cy: number;
  if (s.type === 'arrow') { cx = s.x1! * px.W; cy = s.y1! * px.H; }
  else {
    const b = bbox(s);
    cx = b.x * px.W - r * 0.6; cy = b.y * px.H - r * 0.6;
    if (s.type === 'circle') { cx = (b.x + b.w * 0.146) * px.W - r * 0.7; cy = (b.y + b.h * 0.146) * px.H - r * 0.7; }
  }
  return { cx: Math.min(px.W - r, Math.max(r, cx)), cy: Math.min(px.H - r, Math.max(r, cy)), r };
}

export function textFontPx(s: Shape, px: Px) {
  return Math.max(10, (s.size ?? 0.04) * px.H);
}
