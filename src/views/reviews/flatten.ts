// Render the reviewed photo at full resolution with its marks, numbered badges and a legend strip.
// The legend lists every numbered comment in plain words, so an agent reading only the PNG gets the verdict.
import { COLORS, ON_COLOR, canvasPixelLimit, legendLine, normalizeShapes, type Shape } from '@/lib/reviews';
import { arrowParts, badgePos, freehandPath, strokePx, textFontPx, type Px } from './geometry';

const FONT = `'Alegreya', 'DejaVu Sans', Arial, sans-serif`;

export function measureText(text: string, fontPx: number) {
  const c = document.createElement('canvas').getContext('2d')!;
  c.font = `600 ${fontPx}px ${FONT}`;
  const lines = text.split('\n');
  return { w: Math.max(...lines.map((l) => c.measureText(l).width)), h: lines.length * fontPx * 1.2 };
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number) {
  const out: string[] = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const word of para.split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;
      if (ctx.measureText(next).width > maxW && line) { out.push(line); line = word; }
      else line = next;
    }
    out.push(line);
  }
  return out;
}

export function drawShapes(ctx: CanvasRenderingContext2D, shapes: Shape[], px: Px) {
  for (const s of shapes) {
    const col = COLORS[s.color];
    const sw = strokePx(s, px);
    const halo = s.color === 'black' ? 'rgba(255,255,255,0.55)' : 'rgba(0,0,0,0.45)';
    ctx.save();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const strokeTwice = (path: () => void) => {
      ctx.strokeStyle = halo; ctx.lineWidth = sw + Math.max(2, sw * 0.6); path(); ctx.stroke();
      ctx.strokeStyle = col; ctx.lineWidth = sw; path(); ctx.stroke();
    };
    if (s.type === 'rect') {
      strokeTwice(() => { ctx.beginPath(); ctx.rect(s.x! * px.W, s.y! * px.H, s.w! * px.W, s.h! * px.H); });
    } else if (s.type === 'circle') {
      strokeTwice(() => { ctx.beginPath(); ctx.ellipse((s.x! + s.w! / 2) * px.W, (s.y! + s.h! / 2) * px.H, Math.max(1, s.w! * px.W / 2), Math.max(1, s.h! * px.H / 2), 0, 0, Math.PI * 2); });
    } else if (s.type === 'arrow') {
      const a = arrowParts(s, px);
      strokeTwice(() => { ctx.beginPath(); ctx.moveTo(a.shaft.x1, a.shaft.y1); ctx.lineTo(a.shaft.x2, a.shaft.y2); });
      ctx.beginPath(); a.head.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath();
      ctx.strokeStyle = halo; ctx.lineWidth = Math.max(2, sw * 0.6); ctx.stroke();
      ctx.fillStyle = col; ctx.fill();
    } else if (s.type === 'freehand') {
      const p = new Path2D(freehandPath(s, px));
      ctx.strokeStyle = halo; ctx.lineWidth = Math.max(2, sw * 0.6); ctx.stroke(p);
      ctx.fillStyle = col; ctx.fill(p);
    } else if (s.type === 'text') {
      const f = textFontPx(s, px);
      ctx.font = `600 ${f}px ${FONT}`; ctx.textBaseline = 'top';
      ctx.lineWidth = Math.max(3, f * 0.18); ctx.strokeStyle = s.color === 'black' ? '#fff' : '#000';
      (s.text ?? '').split('\n').forEach((line, i) => {
        const y = s.y! * px.H + i * f * 1.2;
        ctx.strokeText(line, s.x! * px.W, y);
        ctx.fillStyle = col; ctx.fillText(line, s.x! * px.W, y);
      });
    }
    ctx.restore();
  }
  for (const s of shapes) drawBadge(ctx, s, px);
}

export function drawBadge(ctx: CanvasRenderingContext2D, s: Shape, px: Px) {
  const { cx, cy, r } = badgePos(s, px);
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = COLORS[s.color]; ctx.fill();
  ctx.lineWidth = Math.max(2, r * 0.18); ctx.strokeStyle = s.color === 'white' ? '#111' : '#fff'; ctx.stroke();
  ctx.fillStyle = ON_COLOR[s.color];
  ctx.font = `700 ${r * 1.15}px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(String(s.n), cx, cy + r * 0.05);
  ctx.restore();
}

/** Returns a PNG of the full-resolution image + marks + legend strip. */
export async function flattenReview(image: Blob, shapesIn: Shape[], meta: { title: string; verdict: string }): Promise<Blob> {
  const shapes = normalizeShapes(shapesIn);
  // Full resolution, unless the canvas (image + legend strip) would pass the browser's limit: iPhone/iPad Safari
  // caps canvases at ~16.7M pixels, desktop browsers far higher. Annotations are normalised 0..1, so they still
  // land in the right place; the legend says when the export was downscaled.
  const MAX = canvasPixelLimit();
  const probeBmp = await createImageBitmap(image);
  const W0 = probeBmp.width, H0 = probeBmp.height;
  let W = W0, H = H0;
  let bmp = probeBmp;
  const budget = MAX * 0.8; // leave room for the legend strip
  if (W * H > budget) {
    const k = Math.sqrt(budget / (W * H)); W = Math.floor(W * k); H = Math.floor(H * k);
    // Decode straight at the target size where supported (less memory on iPad); drawImage scales either way.
    try { const small = await createImageBitmap(image, { resizeWidth: W, resizeHeight: H, resizeQuality: 'high' }); probeBmp.close(); bmp = small; } catch { /* keep full bitmap */ }
  }
  const downscaled = W !== W0;
  const px = { W, H };

  // Legend layout (measure first, then size the canvas).
  const fs = Math.max(16, Math.round(W / 55));
  const pad = Math.round(fs * 0.9);
  const probe = document.createElement('canvas').getContext('2d')!;
  probe.font = `500 ${fs}px ${FONT}`;
  const rows: { s?: Shape; lines: string[]; head?: boolean }[] = [];
  const textW = W - pad * 2 - fs * 2.2;
  rows.push({ head: true, lines: wrap(probe, `REVIEW: ${meta.title}`, W - pad * 2) });
  if (meta.verdict.trim()) rows.push({ lines: wrap(probe, `Note: ${meta.verdict.trim()}`, W - pad * 2) });
  for (const s of shapes) rows.push({ s, lines: wrap(probe, legendLine(s).replace(/^\d+\.\s/, ''), textW) });
  if (!shapes.length && !meta.verdict.trim()) rows.push({ lines: ['No marks: approved.'] });
  if (downscaled) rows.push({ lines: wrap(probe, `(Exported at ${W}×${H}; the original is ${W0}×${H0}. Mark positions are relative, so they match the original.)`, W - pad * 2) });
  const lineH = fs * 1.3;
  const legendH = pad * 2 + rows.reduce((h, r) => h + r.lines.length * lineH + fs * 0.35, 0);

  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = Math.min(Math.ceil(H + legendH), Math.floor(MAX / W));
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(bmp, 0, 0, W, H);
  bmp.close();
  drawShapes(ctx, shapes, px);

  // Legend strip: parchment, dark ink, numbered badges matching the image.
  ctx.fillStyle = '#efe6d2'; ctx.fillRect(0, H, W, legendH);
  ctx.fillStyle = '#8a7a5c'; ctx.fillRect(0, H, W, Math.max(2, fs * 0.15));
  let y = H + pad;
  for (const r of rows) {
    ctx.font = `${r.head ? 700 : 500} ${fs}px ${FONT}`; ctx.fillStyle = '#2a2016'; ctx.textBaseline = 'top'; ctx.textAlign = 'left';
    let x = pad;
    if (r.s) {
      const br = fs * 0.62;
      ctx.beginPath(); ctx.arc(pad + br, y + lineH / 2 - fs * 0.05, br, 0, Math.PI * 2);
      ctx.fillStyle = COLORS[r.s.color]; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = '#2a2016'; ctx.stroke();
      ctx.fillStyle = ON_COLOR[r.s.color]; ctx.font = `700 ${fs * 0.8}px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(r.s.n), pad + br, y + lineH / 2);
      ctx.font = `500 ${fs}px ${FONT}`; ctx.fillStyle = '#2a2016'; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
      x = pad + fs * 2.2;
    }
    for (const line of r.lines) { ctx.fillText(line, x, y + (lineH - fs) / 2); y += lineH; }
    y += fs * 0.35;
  }
  const out = await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('PNG encode failed (image too large for this device?)'))), 'image/png'));
  canvas.width = canvas.height = 0; // release the backing store right away (iOS memory)
  return out;
}
