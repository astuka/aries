// Aries public feed: the read-only bridge from Aries to a public site (jacob-robinson.com).
//   GET /public-feed/<handle>/notes[?since=<ISO>&limit=<1..200>]   public notes, oldest change first
//   GET /public-feed/<handle>/notes/<slug>                          one public note
// No login. A note appears only when its owner has an ENABLED feed row (public_feeds) AND the note is
// visibility='public', not archived, and has a slug. Optional per-feed shared token: header `x-feed-token`.
// Unknown handle, disabled feed and wrong token look exactly like an enabled feed with nothing public
// (empty list; single notes 404), so the feed never confirms that a handle, user or note exists.
// Contract: docs/bridge.md.
import { createClient } from 'npm:@supabase/supabase-js@2';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const FEED_VERSION = 1;
const HANDLE = /^[a-z0-9][a-z0-9-]{1,39}$/;
const SLUG = /^[a-z0-9][a-z0-9-]{0,99}$/;
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'x-feed-token, if-none-match',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Expose-Headers': 'etag',
};
const BASE_HEADERS = { ...CORS, 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex' };

type Note = { slug: string; title: string; body: string; kind: string; tags: string[]; updated_at: string };

async function sha256Hex(text: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

function error(status: number, message: string, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify({ error: message }), {
    status, headers: { ...BASE_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...extra },
  });
}

async function respond(req: Request, body: unknown, privateFeed: boolean) {
  const text = JSON.stringify(body);
  const etag = `"${(await sha256Hex(text)).slice(0, 32)}"`;
  const headers = {
    ...BASE_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    ETag: etag,
    // Token-protected feeds must not be stored by shared caches.
    'Cache-Control': privateFeed ? 'private, no-cache' : 'public, max-age=60, s-maxage=300, stale-while-revalidate=600',
    Vary: 'x-feed-token',
  };
  const inm = req.headers.get('if-none-match');
  if (inm && inm.split(',').map((s) => s.trim().replace(/^W\//, '')).includes(etag)) {
    return new Response(null, { status: 304, headers });
  }
  return new Response(req.method === 'HEAD' ? null : text, { status: 200, headers });
}

// Only these fields ever leave Aries.
const out = (n: Note) => ({ slug: n.slug, title: n.title, kind: n.kind, tags: n.tags ?? [], updated_at: n.updated_at, body: n.body });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (req.method !== 'GET' && req.method !== 'HEAD') return error(405, 'GET only', { Allow: 'GET, HEAD, OPTIONS' });

  const url = new URL(req.url);
  const parts = url.pathname.split('/').filter(Boolean);
  const at = parts.indexOf('public-feed');
  const [handle, resource, slug, ...rest] = at >= 0 ? parts.slice(at + 1) : parts;
  if (!handle) return error(404, 'Not found');
  if (!HANDLE.test(handle) || resource !== 'notes' || rest.length || (slug !== undefined && !SLUG.test(slug))) {
    return error(404, 'Not found');
  }

  const token = req.headers.get('x-feed-token');
  const tokenHash = token ? await sha256Hex(token.trim()) : null;

  let since: string | null = null;
  const sinceParam = url.searchParams.get('since');
  if (sinceParam) {
    const t = Date.parse(sinceParam);
    if (!Number.isFinite(t)) return error(400, '"since" must be an ISO timestamp');
    since = new Date(t).toISOString();
  }
  const limitParam = url.searchParams.get('limit');
  const limit = limitParam ? Math.min(Math.max(parseInt(limitParam, 10) || 100, 1), 200) : 100;

  const { data, error: dbError } = await db.rpc('public_feed_notes', {
    p_handle: handle, p_token_hash: tokenHash, p_since: since, p_slug: slug ?? null, p_limit: slug ? 1 : limit,
  });
  if (dbError) {
    console.error('public_feed_notes failed', dbError.message);
    return error(500, 'Feed unavailable', { 'Retry-After': '60' });
  }
  const rows = (data ?? []) as Note[];

  if (slug) {
    if (!rows.length) return error(404, 'Not found');
    return respond(req, { version: FEED_VERSION, note: out(rows[0]) }, Boolean(token));
  }
  // A disabled/unknown feed and an enabled feed with nothing public look the same: an empty list.
  const last = rows.at(-1);
  return respond(req, {
    version: FEED_VERSION,
    notes: rows.map(out),
    // Pass as ?since= to fetch the next page (only set when the page was full).
    next_since: rows.length === limit && last ? last.updated_at : null,
  }, Boolean(token));
});
