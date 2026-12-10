// Reviews tools: agents put images on Jacob's review desk and read his verdicts.
// Replaces the Google Drive "Reviews" folder flow:
//   inbox    = waiting on the stack (Drive: Reviews)
//   reviewed = he looked at it (Drive: Reviewed). No marks and no note = APPROVED (take the default).
//   archived = thrown aside on purpose (Drive: .Archive): usually covered by a comment on another image. Not approval.
//   processed = an agent made the changes (or confirmed an approval needs none) and recorded a resolution with
//               resolve_review. Leaves the Reviewed pile (the agents' to-do list); Jacob can reopen it.
// Every query is scoped to ctx.userId; images live in the private bucket "reviews" under '<user_id>/...'.
import { type Tool, type Ctx, ToolError, S, obj, READ, WRITE, DESTRUCTIVE, str, oneOf, check } from './tools.ts';

const BUCKET = 'reviews';
const STATUSES = ['inbox', 'reviewed', 'archived', 'processed'] as const;
const MAX_BYTES = 25 * 1024 * 1024;
const COLS = 'id,title,batch,source,image_path,mime,width,height,status,verdict,annotations,annotated_path,created_at,reviewed_at,updated_at,processed_at,processed_by,resolution';
const EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };

type Row = {
  id: string; title: string; batch: string | null; source: string | null; image_path: string; mime: string;
  width: number | null; height: number | null; status: string; verdict: string | null; annotations: Mark[];
  annotated_path: string | null; created_at: string; reviewed_at: string | null; updated_at: string;
  processed_at: string | null; processed_by: string | null; resolution: string | null;
};
type Mark = {
  n: number; type: string; color: string; comment?: string; text?: string;
  bbox?: { x: number; y: number; w: number; h: number };
  x1?: number; y1?: number; x2?: number; y2?: number;
};

/** Real type from the first bytes (never trust a filename or a header). */
function sniff(b: Uint8Array): string | null {
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return 'image/png';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 12 && String.fromCharCode(...b.slice(0, 4)) === 'RIFF' && String.fromCharCode(...b.slice(8, 12)) === 'WEBP') return 'image/webp';
  return null;
}

/** Width/height from the header bytes (PNG IHDR, JPEG SOFn, WebP VP8/VP8L/VP8X). Null if unknown. */
function dimensions(b: Uint8Array, mime: string): { width: number; height: number } | null {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  try {
    if (mime === 'image/png') return { width: dv.getUint32(16), height: dv.getUint32(20) };
    if (mime === 'image/jpeg') {
      let i = 2;
      while (i + 9 < b.length) {
        if (b[i] !== 0xff) { i++; continue; }
        const m = b[i + 1];
        if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { height: dv.getUint16(i + 5), width: dv.getUint16(i + 7) };
        i += 2 + dv.getUint16(i + 2);
      }
      return null;
    }
    if (mime === 'image/webp') {
      const kind = String.fromCharCode(...b.slice(12, 16));
      if (kind === 'VP8 ') return { width: dv.getUint16(26, true) & 0x3fff, height: dv.getUint16(28, true) & 0x3fff };
      if (kind === 'VP8L') { const v = dv.getUint32(21, true); return { width: (v & 0x3fff) + 1, height: ((v >> 14) & 0x3fff) + 1 }; }
      if (kind === 'VP8X') return { width: 1 + (b[24] | (b[25] << 8) | (b[26] << 16)), height: 1 + (b[27] | (b[28] << 8) | (b[29] << 16)) };
    }
  } catch { /* fall through */ }
  return null;
}

/** Private / loopback / link-local hosts are refused so the function can't be used to probe internal networks. */
function publicHttpsUrl(raw: string): URL {
  let u: URL;
  try { u = new URL(raw); } catch { throw new ToolError('"image" must be an https URL or base64 data'); }
  if (u.protocol !== 'https:') throw new ToolError('Image URLs must be https');
  const h = u.hostname.toLowerCase();
  if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal') || /^\[|^(127|10|0)\.|^169\.254\.|^192\.168\.|^172\.(1[6-9]|2\d|3[01])\./.test(h) || /^\d+$/.test(h)) {
    throw new ToolError('That image host is not allowed (private or local address)');
  }
  return u;
}

async function readCapped(res: Response): Promise<Uint8Array> {
  const declared = Number(res.headers.get('content-length') || 0);
  if (declared > MAX_BYTES) throw new ToolError('Image is larger than 25 MB');
  const reader = res.body?.getReader();
  if (!reader) throw new ToolError('Image download returned no body');
  const parts: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > MAX_BYTES) { await reader.cancel(); throw new ToolError('Image is larger than 25 MB'); }
    parts.push(value);
  }
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

async function loadImage(input: string): Promise<Uint8Array> {
  const s = input.trim();
  if (/^https:\/\//i.test(s)) {
    const u = publicHttpsUrl(s);
    const res = await fetch(u, { redirect: 'follow', signal: AbortSignal.timeout(20000) });
    if (!res.ok) throw new ToolError(`Image download failed: HTTP ${res.status}`);
    publicHttpsUrl(res.url || u.toString()); // a redirect must not land on a private host either
    return await readCapped(res);
  }
  if (/^http:\/\//i.test(s)) throw new ToolError('Image URLs must be https');
  const b64 = s.replace(/^data:[^;,]*;base64,/i, '').replace(/\s+/g, '');
  if (!/^[A-Za-z0-9+/_-]+=*$/.test(b64)) throw new ToolError('"image" must be an https URL, a data: URL, or base64 bytes');
  if (b64.length * 0.75 > MAX_BYTES + 4) throw new ToolError('Image is larger than 25 MB');
  try {
    const bin = atob(b64.replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(bin, (c) => c.charCodeAt(0));
  } catch {
    throw new ToolError('"image" is not valid base64');
  }
}

/** No marks and no note: the default stands. Stays true after processing (it was an approval). */
const isApproved = (r: Row) => (r.status === 'reviewed' || r.status === 'processed') && !(r.annotations?.length) && !r.verdict?.trim();

function verdictWord(r: Row) {
  if (r.status === 'inbox') return 'pending (still on the stack)';
  if (r.status === 'archived') return 'archived on purpose (not approved; usually covered by a comment on another image)';
  if (r.status === 'processed') return `PROCESSED (${isApproved(r) ? 'was approved' : 'changes made'}): ${r.resolution ?? ''}`;
  return isApproved(r) ? 'APPROVED (reviewed with no marks or note)' : `CHANGES REQUESTED (${r.annotations.length} mark${r.annotations.length === 1 ? '' : 's'}${r.verdict ? ' + note' : ''})`;
}

function where(b?: { x: number; y: number; w: number; h: number }) {
  if (!b) return '';
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  const v = cy < 1 / 3 ? 'upper' : cy > 2 / 3 ? 'lower' : 'middle';
  const h = cx < 1 / 3 ? 'left' : cx > 2 / 3 ? 'right' : 'centre';
  const name = v === 'middle' && h === 'centre' ? 'centre' : v === 'middle' ? `middle ${h}` : `${v} ${h}`;
  const pct = (n: number) => `${Math.round(n * 100)}%`;
  return `${name}; x ${pct(b.x)}-${pct(b.x + b.w)}, y ${pct(b.y)}-${pct(b.y + b.h)}`;
}

/** Plain-English list of the marks, numbered like the badges on the annotated PNG. */
function marksText(r: Row) {
  const marks = Array.isArray(r.annotations) ? r.annotations : [];
  if (!marks.length) return isApproved(r) ? '(no marks: approved as is)' : '(no marks)';
  return marks.map((m) => {
    const what = m.type === 'rect' ? 'box' : m.type === 'freehand' ? 'freehand scribble' : m.type;
    const words = m.type === 'text' && m.text ? ` reading "${m.text}"` : '';
    const arrow = m.type === 'arrow' && m.x2 !== undefined ? ` pointing at x ${Math.round(m.x2 * 100)}%, y ${Math.round(m.y2! * 100)}%` : '';
    return `${m.n}. ${m.color} ${what}${words}${arrow} (${where(m.bbox)})${m.comment ? `: ${m.comment}` : ''}`;
  }).join('\n');
}

function summary(r: Row) {
  return {
    id: r.id, title: r.title, batch: r.batch, source: r.source, status: r.status,
    verdict: verdictWord(r), approved: isApproved(r), note: r.verdict, marks: r.annotations?.length ?? 0,
    width: r.width, height: r.height, created_at: r.created_at, reviewed_at: r.reviewed_at,
    processed: r.status === 'processed',
    ...(r.status === 'processed' ? { processed_at: r.processed_at, processed_by: r.processed_by, resolution: r.resolution } : {}),
    ...(r.status !== 'processed' && r.resolution ? { previous_resolution: r.resolution } : {}),
  };
}

/** True totals per status for the whole desk (or one batch), independent of the page that was returned. */
async function totals(ctx: Ctx, batch?: string) {
  const head = () => {
    let q = ctx.db.from('reviews').select('id', { count: 'exact', head: true }).eq('user_id', ctx.userId);
    if (batch) q = q.eq('batch', batch);
    return q;
  };
  const n = async (q: ReturnType<typeof head>) => { const res = await q; if (res.error) throw new Error(res.error.message); return res.count ?? 0; };
  const [inbox, reviewed, archived, processed, approved] = await Promise.all([
    n(head().eq('status', 'inbox')), n(head().eq('status', 'reviewed')), n(head().eq('status', 'archived')),
    n(head().eq('status', 'processed')), n(head().eq('status', 'reviewed').is('verdict', null).eq('annotations', '[]')),
  ]);
  return { inbox, reviewed, unprocessed: reviewed, approved_unprocessed: approved, changes_requested_unprocessed: reviewed - approved, archived, processed, total: inbox + reviewed + archived + processed };
}

async function findReview(ctx: Ctx, id: string): Promise<Row> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new ToolError('"id" must be a review id (uuid). Use list_reviews.');
  const rows = check(await ctx.db.from('reviews').select(COLS).eq('user_id', ctx.userId).eq('id', id).limit(1)) as Row[];
  if (!rows.length) throw new ToolError(`No review with id ${id}. Use list_reviews.`);
  return rows[0];
}

export const REVIEW_TOOLS: Tool[] = [
  {
    name: 'add_review',
    title: 'Put an image on the review desk',
    description: 'Send Jacob an image to review (replaces dropping files in the Drive "Reviews" folder). It lands on top of his review stack. ' +
      'image: an https URL, a data: URL, or raw base64 of a PNG, JPEG or WebP (max 25 MB; the type is checked from the bytes). ' +
      'Put the question and the default outcome in the title or note-worthy batch, e.g. title "CLK-12 bridge railing: taller now? Default: ship". ' +
      'Read his answer later with get_review / list_reviews.',
    inputSchema: obj({
      title: S.str('What to look at, with the question and default (max 300 chars). Prefix with your issue ID, e.g. "CLK-12 ..."'),
      image: S.str('https URL, data: URL, or base64 bytes of a PNG/JPEG/WebP'),
      batch: S.str('Batch or project, e.g. "playtest-2026-12-08" or "Clockwork" (used to filter verdicts)'),
      source: S.str('Who sent it (default: your agent name)'),
    }, ['title', 'image']),
    annotations: { ...WRITE, openWorldHint: true },
    async run(ctx, args) {
      const title = str(args, 'title', { required: true, max: 300 })!;
      const batch = str(args, 'batch', { max: 200 }) ?? null;
      const source = str(args, 'source', { max: 300 }) ?? `agent:${ctx.agentName}`;
      const raw = args.image;
      if (typeof raw !== 'string' || !raw.trim()) throw new ToolError('"image" is required');
      const bytes = await loadImage(raw);
      if (bytes.length === 0) throw new ToolError('Image is empty');
      if (bytes.length > MAX_BYTES) throw new ToolError('Image is larger than 25 MB');
      const mime = sniff(bytes);
      if (!mime) throw new ToolError('Not a PNG, JPEG or WebP image (checked from the file bytes)');
      const dims = dimensions(bytes, mime);
      const path = `${ctx.userId}/${crypto.randomUUID()}.${EXT[mime]}`;
      const up = await ctx.db.storage.from(BUCKET).upload(path, bytes, { contentType: mime, upsert: false });
      if (up.error) throw new Error(`upload: ${up.error.message}`);
      const res = await ctx.db.from('reviews').insert({
        user_id: ctx.userId, title, batch, source, image_path: path, mime,
        width: dims && dims.width > 0 && dims.width <= 30000 ? dims.width : null,
        height: dims && dims.height > 0 && dims.height <= 30000 ? dims.height : null,
      }).select(COLS).single();
      if (res.error) { await ctx.db.storage.from(BUCKET).remove([path]); throw new Error(res.error.message); }
      return { ...summary(res.data as Row), bytes: bytes.length, mime };
    },
  },
  {
    name: 'list_reviews',
    title: 'List review-desk images',
    description: 'List images on the review desk with Jacob\'s verdicts. status: inbox (waiting), reviewed (no marks + no note = approved; otherwise changes requested), ' +
      'archived (set aside on purpose, NOT approval; usually covered by his comment on another image, so apply that comment here too), ' +
      'processed (an agent already acted on it; see resolution). unprocessed=true is YOUR TO-DO LIST: reviewed and not yet processed; ' +
      'act on each (get_review for marks + image links), then resolve_review it. counts are true totals per status (within batch if given), ' +
      'not just the returned page.',
    inputSchema: obj({
      status: S.enum(STATUSES, 'Only this status'),
      unprocessed: S.bool('Only reviewed items nobody has processed yet (the agent to-do list). Same as status=reviewed.'),
      batch: S.str('Only this batch (exact match)'),
      since: S.str('Only reviewed/created at or after this ISO time'),
      limit: { type: 'integer', minimum: 1, maximum: 200, description: 'Max rows (default 50)' },
    }),
    annotations: READ,
    async run(ctx, args) {
      let status = oneOf(args, 'status', STATUSES);
      const unprocessed = args.unprocessed === true || args.unprocessed === 'true';
      if (unprocessed) {
        if (status && status !== 'reviewed') throw new ToolError('unprocessed=true lists reviewed items; drop "status" or use status=reviewed');
        status = 'reviewed';
      }
      const batch = str(args, 'batch', { max: 200 });
      const since = str(args, 'since', { max: 40 });
      const limit = Math.min(200, Math.max(1, Number(args.limit ?? 50) || 50));
      let q = ctx.db.from('reviews').select(COLS).eq('user_id', ctx.userId);
      if (status) q = q.eq('status', status);
      if (batch) q = q.eq('batch', batch);
      if (since) {
        if (Number.isNaN(Date.parse(since))) throw new ToolError('"since" must be an ISO date/time');
        q = q.gte('updated_at', new Date(since).toISOString());
      }
      const rows = check(await q.order(unprocessed ? 'reviewed_at' : 'updated_at', { ascending: unprocessed }).limit(limit)) as Row[];
      return { count: rows.length, counts: await totals(ctx, batch), reviews: rows.map(summary) };
    },
  },
  {
    name: 'get_review',
    title: 'Read one review (verdict, marks, image links)',
    description: 'One review with Jacob\'s verdict: his overall note, every numbered mark in plain English (type, colour, where on the image ' +
      'in % of width/height, and his comment), the raw annotation JSON (coordinates normalised 0..1), and short-lived (10 min) signed URLs ' +
      'for the original and the annotated PNG (marks + numbered badges + a legend strip listing the comments). ' +
      'When you have made the changes (or confirmed an approval needs nothing), call resolve_review.',
    inputSchema: obj({ id: S.str('Review id') }, ['id']),
    annotations: READ,
    async run(ctx, args) {
      const r = await findReview(ctx, str(args, 'id', { required: true })!);
      const paths = [r.image_path, r.annotated_path].filter(Boolean) as string[];
      const signed = await ctx.db.storage.from(BUCKET).createSignedUrls(paths, 600);
      const url = (p: string | null) => (p ? signed.data?.find((s: { path: string | null }) => s.path === p)?.signedUrl ?? null : null);
      return {
        ...summary(r),
        marks_text: marksText(r),
        annotations: r.annotations,
        original_url: url(r.image_path),
        annotated_url: url(r.annotated_path),
        urls_expire_in_seconds: 600,
        how_to_read: 'Coordinates are fractions of the image (x by width, y by height; 0,0 = top-left). Mark numbers match the badges on annotated_url.',
        next_step: r.status === 'reviewed' ? 'After acting on this review, call resolve_review with what you changed.' : undefined,
      };
    },
  },
  {
    name: 'set_review_status',
    title: 'Archive, restack or undo a review',
    description: 'Move a review between inbox / reviewed / archived. Use archived for duplicates covered by one comment, inbox to put it back on Jacob\'s stack ' +
      '(e.g. a revised r2 should be a NEW add_review instead). Never use this to mark something approved on his behalf: only Jacob reviews. To remove finished cards use delete_review after archiving them.',
    inputSchema: obj({ id: S.str('Review id'), status: S.enum(['inbox', 'archived'], 'New status') }, ['id', 'status']),
    annotations: WRITE,
    async run(ctx, args) {
      const r = await findReview(ctx, str(args, 'id', { required: true })!);
      const status = oneOf(args, 'status', ['inbox', 'archived'] as const, true)!;
      const row = check(await ctx.db.from('reviews').update({ status }).eq('user_id', ctx.userId).eq('id', r.id).select(COLS).single()) as Row;
      return summary(row);
    },
  },
  {
    name: 'resolve_review',
    title: 'Mark a review processed (say what you changed)',
    description: 'Close the loop on one of Jacob\'s reviews after you made the changes his marks/note asked for. Moves it off the Reviewed pile ' +
      '(the unprocessed to-do list) into the Processed drawer on his desk, where he reads your resolution and can reopen it. ' +
      'resolution (required): what you changed, concretely, mark by mark where it helps (e.g. "1: railing raised to 1.1 m; 2: fog removed; commit abc123"). ' +
      'Approved items (no marks, no note) are resolved too: say what you shipped/kept, e.g. "Nothing to change: shipped the default". ' +
      'Only reviewed items can be resolved (not inbox or archived). Resolving again replaces the resolution text.',
    inputSchema: obj({
      id: S.str('Review id'),
      resolution: S.str('What you changed in response (or "Nothing to change: ..." for approvals). Max 20000 chars.'),
    }, ['id', 'resolution']),
    annotations: WRITE,
    async run(ctx, args) {
      const r = await findReview(ctx, str(args, 'id', { required: true })!);
      const resolution = str(args, 'resolution', { required: true, max: 20000 })!.trim();
      if (!resolution) throw new ToolError('"resolution" is required: say what you changed');
      if (r.status !== 'reviewed' && r.status !== 'processed') {
        throw new ToolError(`This review is ${r.status === 'inbox' ? 'still on Jacob\'s stack (not reviewed yet)' : 'archived (nothing asked; apply the comment from the related image and resolve that one)'}; only reviewed items can be resolved.`);
      }
      const row = check(await ctx.db.from('reviews')
        .update({ status: 'processed', resolution, processed_by: `agent:${ctx.agentName}` })
        .eq('user_id', ctx.userId).eq('id', r.id).in('status', ['reviewed', 'processed'])
        .select(COLS).single()) as Row;
      return { ...summary(row), was: r.status === 'processed' ? 'processed (resolution replaced)' : 'reviewed' };
    },
  },
  {
    name: 'delete_review',
    title: 'Delete a finished review (after archiving it elsewhere)',
    description: 'Permanently delete one review and its image files (original + annotated) from the desk. Only for status processed or archived, ' +
      'and only AFTER you saved the original, the annotated PNG and the verdict/resolution somewhere else (Jacob 2026-12-09: finished cards move to ' +
      'Google Drive .Archive, then leave Aries). Requires confirm=true. Inbox and reviewed (unprocessed) cards can never be deleted.',
    inputSchema: obj({
      id: S.str('Review id'),
      confirm: S.bool('Must be true: you archived the files and verdict elsewhere first'),
    }, ['id', 'confirm']),
    annotations: DESTRUCTIVE,
    async run(ctx, args) {
      const r = await findReview(ctx, str(args, 'id', { required: true })!);
      if (args.confirm !== true) throw new ToolError('Set confirm=true, and only after the files and verdict are archived elsewhere.');
      if (r.status !== 'processed' && r.status !== 'archived') {
        throw new ToolError(`This review is ${r.status}; only processed or archived reviews can be deleted.`);
      }
      const paths = [r.image_path, r.annotated_path].filter((p): p is string => !!p && p.startsWith(`${ctx.userId}/`));
      const rows = check(await ctx.db.from('reviews').delete().eq('user_id', ctx.userId).eq('id', r.id)
        .in('status', ['processed', 'archived']).select('id')) as unknown[];
      if (!rows.length) throw new ToolError(`Review ${r.id} changed status meanwhile; not deleted.`);
      let files_removed = 0;
      if (paths.length) {
        const rm = await ctx.db.storage.from(BUCKET).remove(paths);
        if (rm.error) return { deleted: r.id, title: r.title, files_removed: 0, warning: `row deleted, files left in storage: ${rm.error.message}` };
        files_removed = rm.data?.length ?? 0;
      }
      return { deleted: r.id, title: r.title, status_was: r.status, files_removed };
    },
  },
];
