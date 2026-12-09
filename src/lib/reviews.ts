// Reviews data access + the annotation model shared by the desk, the flattener and agents.
// Images live in the private storage bucket "reviews" under '<user_id>/...'.
import { supabase } from '@/lib/supabase';

export const REVIEW_BUCKET = 'reviews';
export const MAX_REVIEW_BYTES = 25 * 1024 * 1024;
export type ReviewStatus = 'inbox' | 'reviewed' | 'archived' | 'processed';
/** Gold the desk pays for finishing a review (thrown north). Archiving pays nothing. */
export const REVIEW_GOLD = 2;
export type ReviewMime = 'image/png' | 'image/jpeg' | 'image/webp';

export type Review = {
  id: string; user_id: string; title: string; batch: string | null; source: string | null;
  image_path: string; mime: ReviewMime; width: number | null; height: number | null;
  status: ReviewStatus; verdict: string | null; annotations: Shape[]; annotated_path: string | null;
  created_at: string; reviewed_at: string | null; updated_at: string;
  /** Agent processing (resolve_review): what it changed, who, when. Kept as the previous attempt after a reopen. */
  processed_at: string | null; processed_by: string | null; resolution: string | null;
  /** Gold already paid for finishing this review (0 = not paid). */
  gold_paid: number;
};

const COLS = 'id,user_id,title,batch,source,image_path,mime,width,height,status,verdict,annotations,annotated_path,created_at,reviewed_at,updated_at,processed_at,processed_by,resolution,gold_paid';

// ---------- annotation model ----------
// All coordinates are normalised 0..1 relative to the image (x by width, y by height), so an agent can map them
// onto any rendition. `n` is the number drawn as a badge on the flattened image and listed in its legend.
export const COLOR_NAMES = ['red', 'orange', 'yellow', 'green', 'blue', 'purple', 'white', 'black'] as const;
export type ColorName = (typeof COLOR_NAMES)[number];
export const COLORS: Record<ColorName, string> = {
  red: '#e5484d', orange: '#f76b15', yellow: '#ffd60a', green: '#30a46c',
  blue: '#3e8ef7', purple: '#a855f7', white: '#ffffff', black: '#111111',
};
/** Text colour that reads on a badge of this colour. */
export const ON_COLOR: Record<ColorName, string> = {
  red: '#fff', orange: '#fff', yellow: '#111', green: '#fff', blue: '#fff', purple: '#fff', white: '#111', black: '#fff',
};
export const SHAPE_TYPES = ['circle', 'rect', 'arrow', 'freehand', 'text'] as const;
export type ShapeType = (typeof SHAPE_TYPES)[number];
export const STROKES = [1, 2, 4] as const; // thin / medium / thick (multiplied by strokeBase)

export type Shape = {
  id: string;
  n: number;
  type: ShapeType;
  color: ColorName;
  stroke: number;
  /** circle (ellipse inside the box), rect, text: top-left x,y and size w,h (normalised). */
  x?: number; y?: number; w?: number; h?: number;
  /** arrow: tail (x1,y1) to head (x2,y2). */
  x1?: number; y1?: number; x2?: number; y2?: number;
  /** freehand: the pen path. */
  points?: [number, number][];
  /** freehand drawn with a stylus (Apple Pencil): pressure 0..1 per point (same length as points). */
  pressure?: number[];
  /** text shape: the words written on the image; size = font height as a fraction of image height. */
  text?: string; size?: number;
  /** Jacob's comment attached to this mark (shown in the numbered legend). */
  comment?: string;
};

/** Stroke unit in image pixels: scales with the image so marks look the same on big and small shots. */
export const strokeBase = (w: number, h: number) => Math.max(1.5, Math.max(w, h) / 340);

export function bbox(s: Shape): { x: number; y: number; w: number; h: number } {
  if (s.type === 'arrow') {
    const x = Math.min(s.x1!, s.x2!), y = Math.min(s.y1!, s.y2!);
    return { x, y, w: Math.abs(s.x2! - s.x1!), h: Math.abs(s.y2! - s.y1!) };
  }
  if (s.type === 'freehand') {
    const xs = (s.points ?? []).map((p) => p[0]), ys = (s.points ?? []).map((p) => p[1]);
    if (!xs.length) return { x: 0, y: 0, w: 0, h: 0 };
    const x = Math.min(...xs), y = Math.min(...ys);
    return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
  }
  return { x: s.x ?? 0, y: s.y ?? 0, w: s.w ?? 0, h: s.h ?? 0 };
}

const r4 = (v: number) => Math.round(v * 10000) / 10000;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Clean shapes for storage: renumber 1..N, round coords, drop empty geometry, add bbox for agents. */
export function normalizeShapes(shapes: Shape[]): (Shape & { bbox: { x: number; y: number; w: number; h: number } })[] {
  return shapes
    .filter((s) => s.type !== 'text' || (s.text ?? '').trim())
    .map((s, i) => {
      const o: Shape = { id: s.id, n: i + 1, type: s.type, color: s.color, stroke: s.stroke };
      if (s.type === 'arrow') Object.assign(o, { x1: r4(s.x1!), y1: r4(s.y1!), x2: r4(s.x2!), y2: r4(s.y2!) });
      else if (s.type === 'freehand') {
        o.points = (s.points ?? []).map(([x, y]) => [r4(x), r4(y)] as [number, number]);
        if (s.pressure && s.pressure.length === o.points.length) o.pressure = s.pressure.map((v) => Math.round(clamp01(v) * 100) / 100);
      }
      else Object.assign(o, { x: r4(s.x!), y: r4(s.y!), w: r4(s.w!), h: r4(s.h!) });
      if (s.type === 'text') { o.text = s.text!.trim().slice(0, 2000); o.size = r4(s.size ?? 0.04); }
      if (s.comment?.trim()) o.comment = s.comment.trim().slice(0, 4000);
      const b = bbox(o);
      return { ...o, bbox: { x: r4(clamp01(b.x)), y: r4(clamp01(b.y)), w: r4(b.w), h: r4(b.h) } };
    });
}

/** Where on the image a box sits, in words ("upper left", "centre", ...). */
export function region(b: { x: number; y: number; w: number; h: number }) {
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  const v = cy < 1 / 3 ? 'upper' : cy > 2 / 3 ? 'lower' : 'middle';
  const h = cx < 1 / 3 ? 'left' : cx > 2 / 3 ? 'right' : 'centre';
  return v === 'middle' && h === 'centre' ? 'centre' : v === 'middle' ? `middle ${h}` : `${v} ${h}`;
}

/** One legend line per shape, the same text the flattened PNG's legend strip shows. */
export function legendLine(s: Shape) {
  const what = s.type === 'rect' ? 'box' : s.type === 'freehand' ? 'scribble' : s.type;
  const words = s.type === 'text' ? `"${s.text}"` : '';
  const comment = s.comment?.trim();
  return `${s.n}. ${[s.color, what, words].filter(Boolean).join(' ')} (${region(bbox(s))})${comment ? `: ${comment}` : ''}`;
}

// ---------- file checks ----------
/** Real type from the first bytes; never trust the extension or the browser's guess. */
export async function sniffImage(file: Blob): Promise<ReviewMime | null> {
  const b = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return 'image/png';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 12 && String.fromCharCode(...b.slice(0, 4)) === 'RIFF' && String.fromCharCode(...b.slice(8, 12)) === 'WEBP') return 'image/webp';
  return null;
}

/** iOS Safari's canvas limit is ~16.7M pixels (width x height); bigger canvases silently fail to draw/encode. */
export const IOS_CANVAS_PIXELS = 16_000_000;
const isAppleTouch = () => typeof navigator !== 'undefined'
  && (/iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1));
export const canvasPixelLimit = () => (isAppleTouch() ? IOS_CANVAS_PIXELS : 120_000_000);

async function isHeic(file: Blob) {
  const name = (file as File).name?.toLowerCase() ?? '';
  if (/^image\/hei[cf]/.test(file.type) || /\.(heic|heif)$/.test(name)) return true;
  const b = new Uint8Array(await file.slice(4, 12).arrayBuffer());
  const tag = String.fromCharCode(...b);
  return /^ftyp(heic|heix|hevc|hevx|heim|heis|mif1|msf1)/.test(tag);
}

/**
 * Make a picked/dropped file uploadable. PNG/JPEG/WebP pass through untouched. iPhone HEIC photos: iOS Safari
 * normally hands <input accept="image/*"> a JPEG already, but if a HEIC/HEIF still arrives (Files app, AirDrop),
 * decode it with the browser (Safari can decode HEIC) and re-encode as JPEG (q 0.92), downscaled under the iOS
 * canvas limit. Browsers that can't decode HEIC get a clear error instead.
 */
export async function prepareUpload(file: File): Promise<{ file: File; note?: string }> {
  if (await sniffImage(file)) return { file };
  if (!(await isHeic(file))) return { file }; // let checkImageFile explain what's wrong
  let bmp: ImageBitmap;
  try { bmp = await createImageBitmap(file); }
  catch { throw new Error('This HEIC photo can\'t be read by this browser. On iPhone pick it from Photos (Safari converts it), or set Settings › Camera › Formats › Most Compatible.'); }
  let w = bmp.width, h = bmp.height; let note: string | undefined;
  const max = Math.min(canvasPixelLimit(), IOS_CANVAS_PIXELS);
  if (w * h > max) { const k = Math.sqrt(max / (w * h)); note = `downscaled from ${w}×${h}`; w = Math.floor(w * k); h = Math.floor(h * k); }
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  c.getContext('2d')!.drawImage(bmp, 0, 0, w, h); bmp.close();
  const blob = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/jpeg', 0.92));
  c.width = c.height = 0; // free the backing store now (iOS keeps a tight canvas memory budget)
  if (!blob) throw new Error('Could not convert the HEIC photo to JPEG');
  const base = (file.name || 'photo').replace(/\.[a-z0-9]+$/i, '');
  return { file: new File([blob], `${base}.jpg`, { type: 'image/jpeg' }), note: `HEIC converted to JPEG${note ? `, ${note}` : ''}` };
}

export async function checkImageFile(file: Blob): Promise<{ mime: ReviewMime; width: number; height: number }> {
  if (file.size > MAX_REVIEW_BYTES) throw new Error(`Too big (${(file.size / 1048576).toFixed(1)} MB; max 25 MB)`);
  if (file.size === 0) throw new Error('Empty file');
  const mime = await sniffImage(file);
  if (!mime) throw new Error('Not a PNG, JPEG, WebP (or iPhone HEIC) image');
  const bmp = await createImageBitmap(file).catch(() => { throw new Error('The image could not be decoded'); });
  const out = { mime, width: bmp.width, height: bmp.height };
  bmp.close();
  return out;
}

// ---------- data access ----------
function check<T>(res: { data: T; error: { message: string } | null }, what: string): T {
  if (res.error) throw new Error(`${what}: ${res.error.message}`);
  return res.data;
}

async function uid() {
  const { data } = await supabase.auth.getUser();
  if (!data.user) throw new Error('Not signed in');
  return data.user.id;
}

export async function listReviews(): Promise<Review[]> {
  const rows = check(await supabase.from('reviews').select(COLS).order('created_at', { ascending: true }).limit(2000), 'load reviews') as Review[];
  return rows.map((r) => ({ ...r, annotations: Array.isArray(r.annotations) ? r.annotations : [] }));
}

const EXT: Record<ReviewMime, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };

export async function uploadReview(file: File | Blob, opts: { title?: string; batch?: string | null } = {}): Promise<Review> {
  const { mime, width, height } = await checkImageFile(file);
  const me = await uid();
  const path = `${me}/${crypto.randomUUID()}.${EXT[mime]}`;
  check(await supabase.storage.from(REVIEW_BUCKET).upload(path, file, { contentType: mime, upsert: false }), 'upload image');
  const name = (file as File).name?.replace(/\.[a-z0-9]+$/i, '') || `Pasted ${new Date().toLocaleString()}`;
  const res = await supabase.from('reviews').insert({
    title: (opts.title || name).slice(0, 300), batch: opts.batch ?? null, source: 'jacob',
    image_path: path, mime, width, height,
  }).select(COLS).single();
  if (res.error) { await supabase.storage.from(REVIEW_BUCKET).remove([path]); throw new Error(`save review: ${res.error.message}`); }
  return { ...(res.data as Review), annotations: [], gold_paid: 0 };
}

export async function downloadImage(path: string): Promise<Blob> {
  return check(await supabase.storage.from(REVIEW_BUCKET).download(path), 'download image') as Blob;
}

export async function signedUrls(paths: string[], seconds = 3600): Promise<Record<string, string>> {
  const uniq = [...new Set(paths.filter(Boolean))];
  if (!uniq.length) return {};
  const rows = check(await supabase.storage.from(REVIEW_BUCKET).createSignedUrls(uniq, seconds), 'sign urls') as { path: string | null; signedUrl: string | null }[];
  const out: Record<string, string> = {};
  for (const r of rows) if (r.path && r.signedUrl) out[r.path] = r.signedUrl;
  return out;
}

/** Thrown north: upload the flattened PNG (if any marks/notes), save the JSON, mark reviewed. */
export async function saveReviewed(r: Review, shapes: Shape[], verdict: string, flattened: Blob | null): Promise<Review> {
  let annotated_path: string | null = null;
  if (flattened) {
    annotated_path = `${r.user_id}/annotated/${r.id}.png`;
    check(await supabase.storage.from(REVIEW_BUCKET).upload(annotated_path, flattened, { contentType: 'image/png', upsert: true }), 'upload annotated image');
  } else if (r.annotated_path) {
    await supabase.storage.from(REVIEW_BUCKET).remove([r.annotated_path]); // approved now: no stale markup
  }
  const res = await supabase.from('reviews').update({
    status: 'reviewed', verdict: verdict.trim() || null, annotations: normalizeShapes(shapes), annotated_path,
  }).eq('id', r.id).select(COLS).single();
  return check(res, 'save review') as Review;
}

export async function setReviewStatus(id: string, status: ReviewStatus): Promise<Review> {
  return check(await supabase.from('reviews').update({ status }).eq('id', id).select(COLS).single(), 'update review') as Review;
}

/**
 * Pay for a finished review at most once: flips gold_paid 0 -> REVIEW_GOLD with a conditional update, so a second
 * throw (re-review, double tap, another tab) finds nothing to flip. Returns the gold to credit (0 if already paid).
 */
export async function claimReviewGold(id: string): Promise<number> {
  const res = await supabase.from('reviews').update({ gold_paid: REVIEW_GOLD }).eq('id', id).eq('gold_paid', 0).select('id');
  return check(res, 'pay review gold')?.length ? REVIEW_GOLD : 0;
}

/** Undo of a paid review: give the gold back only if this review still holds exactly that payment. */
export async function refundReviewGold(id: string, amount: number): Promise<number> {
  if (!amount) return 0;
  const res = await supabase.from('reviews').update({ gold_paid: 0 }).eq('id', id).eq('gold_paid', amount).select('id');
  return check(res, 'refund review gold')?.length ? amount : 0;
}

export function subscribeReviews(onChange: () => void) {
  const ch = supabase.channel(`reviews-${Math.random().toString(36).slice(2)}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'reviews' }, () => onChange())
    .subscribe();
  return () => { supabase.removeChannel(ch); };
}

/** Approved = reviewed with no marks and no note (same rule as the old Drive folder). */
export const isApproved = (r: Review) => (r.status === 'reviewed' || r.status === 'processed') && !r.annotations.length && !r.verdict?.trim();
