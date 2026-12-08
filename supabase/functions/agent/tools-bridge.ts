// Bridge tools: what Aries shows to the public site, and what the site has published.
// Aries -> site: notes with visibility='public' in an ENABLED public feed (edge function public-feed).
// Site -> Aries: site_pages reads the site's sitemap.xml so agents know what is live.
// Stealth default: feeds start disabled, notes start private, publishing needs confirm=true.
// Contract and setup: docs/bridge.md. Not wired yet: spread BRIDGE_TOOLS into EXTRA_TOOLS (tools-ext.ts).
import { type Ctx, type Tool, ToolError, S, obj, READ, WRITE, str, check, slugify } from './tools.ts';

const FEED_FIELDS = ['slug', 'title', 'kind', 'tags', 'updated_at', 'body'] as const;
const NOTE_COLS = 'id,slug,title,body,kind,tags,visibility,archived_at,updated_at,version';
const HANDLE = /^[a-z0-9][a-z0-9-]{1,39}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SITEMAP_MAX_BYTES = 3_000_000;

type NoteRow = {
  id: string; slug: string | null; title: string; body: string; kind: string; tags: string[];
  visibility: string; archived_at: string | null; updated_at: string; version: number;
};
type Feed = { handle: string; enabled: boolean; token_hash: string | null; site_url: string | null; updated_at: string };

function feedUrl(handle: string) {
  const base = (Deno.env.get('SUPABASE_URL') ?? '').replace(/\/$/, '');
  return base ? `${base}/functions/v1/public-feed/${handle}/notes` : null;
}

async function sha256Hex(text: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function getFeed(ctx: Ctx): Promise<Feed | null> {
  return check(await ctx.db.from('public_feeds').select('handle,enabled,token_hash,site_url,updated_at').eq('user_id', ctx.userId).maybeSingle()) as Feed | null;
}

async function findNote(ctx: Ctx, ref: string): Promise<NoteRow> {
  const isId = UUID.test(ref);
  const rows = check(await ctx.db.from('notes').select(NOTE_COLS).eq('user_id', ctx.userId)
    .eq(isId ? 'id' : 'slug', isId ? ref : ref.toLowerCase()).limit(1)) as NoteRow[];
  if (!rows.length) throw new ToolError(`No note "${ref}". Use search_library to find notes.`);
  return rows[0];
}

async function freeSlug(ctx: Ctx, base: string) {
  const rows = check(await ctx.db.from('notes').select('slug').eq('user_id', ctx.userId).like('slug', `${base}%`)) as { slug: string }[];
  const taken = new Set(rows.map((r) => r.slug));
  if (!taken.has(base)) return base;
  for (let i = 2; i < 1000; i++) if (!taken.has(`${base}-${i}`)) return `${base}-${i}`;
  throw new ToolError('Could not find a free slug');
}

/** Why a public note would still not be in the feed (null = it is served when the feed is enabled). */
function feedGap(n: NoteRow) {
  if (n.visibility !== 'public') return 'private';
  if (n.archived_at) return 'archived';
  if (!n.slug) return 'no slug';
  return null;
}

/** Exactly what the feed would send for this note. */
function feedShape(n: NoteRow, bodyPreview = false) {
  return {
    slug: n.slug, title: n.title, kind: n.kind, tags: n.tags ?? [], updated_at: n.updated_at,
    body: bodyPreview && n.body.length > 600 ? `${n.body.slice(0, 600)}… (${n.body.length} chars total)` : n.body,
  };
}

function confirmed(args: Record<string, unknown>) {
  return args.confirm === true;
}

// ---------- sitemap reading (site -> Aries) ----------

function siteOrigin(siteUrl: string) {
  const u = new URL(siteUrl);
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new ToolError('site_url must be http(s)');
  return u.origin;
}

async function fetchText(url: string) {
  const res = await fetch(url, { headers: { 'User-Agent': 'aries-bridge/1 (+site_pages)', Accept: 'application/xml,text/xml' }, signal: AbortSignal.timeout(10_000), redirect: 'follow' });
  if (!res.ok) throw new ToolError(`${url} answered HTTP ${res.status}`);
  const len = Number(res.headers.get('content-length') ?? 0);
  if (len > SITEMAP_MAX_BYTES) throw new ToolError(`${url} is too large (${len} bytes)`);
  const text = await res.text();
  if (text.length > SITEMAP_MAX_BYTES) throw new ToolError(`${url} is too large`);
  return text;
}

const decodeXml = (s: string) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&').trim();

function parseSitemap(xml: string) {
  const blocks = (tag: string) => [...xml.matchAll(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, 'gi'))].map((m) => m[1]);
  const field = (block: string, tag: string) => {
    const m = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, 'i').exec(block);
    return m ? decodeXml(m[1]) : null;
  };
  return {
    pages: blocks('url').map((b) => ({ url: field(b, 'loc'), lastmod: field(b, 'lastmod') })).filter((p) => p.url) as { url: string; lastmod: string | null }[],
    children: blocks('sitemap').map((b) => field(b, 'loc')).filter(Boolean) as string[],
  };
}

/** All pages of the site's sitemap (follows one level of sitemap index, same origin only). */
async function sitePages(siteUrl: string) {
  const origin = siteOrigin(siteUrl);
  const root = parseSitemap(await fetchText(`${origin}/sitemap.xml`));
  const pages = [...root.pages];
  for (const child of root.children.slice(0, 20)) {
    if (new URL(child).origin !== origin) continue; // never follow a sitemap to another host
    pages.push(...parseSitemap(await fetchText(child)).pages);
  }
  const seen = new Set<string>();
  return pages.filter((p) => new URL(p.url).origin === origin && !seen.has(p.url) && seen.add(p.url));
}

// ---------- tools ----------

export const BRIDGE_TOOLS: Tool[] = [
  {
    name: 'public_feed',
    title: 'Public feed settings',
    description: 'The bridge from Aries to Jacob\'s public website. action=status (default) shows whether his public feed exists/is enabled, its URL, the site it feeds and how many notes are public. configure sets handle and/or site_url. enable/disable turns the whole feed on or off (enable needs confirm=true; Jacob is in stealth mode, so never enable unless he asked). rotate_token creates a shared secret the site must send as x-feed-token (returned ONCE; store it in the site\'s ARIES_PUBLIC_FEED_TOKEN env var, never in chat logs or repos); clear_token removes it.',
    inputSchema: obj({
      action: S.enum(['status', 'configure', 'enable', 'disable', 'rotate_token', 'clear_token'], 'What to do (default status)'),
      handle: S.str('Feed handle, the URL segment (a-z, 0-9, dashes; 2-40 chars). Needed the first time.'),
      site_url: S.str('The public site this feed feeds, e.g. https://example.com (used by site_pages)'),
      confirm: S.bool('Required (true) for enable'),
    }),
    annotations: WRITE,
    async run(ctx, args) {
      const action = str(args, 'action') ?? 'status';
      let feed = await getFeed(ctx);
      const now = new Date().toISOString();
      if (action === 'configure' || (feed === null && action !== 'status')) {
        const handle = str(args, 'handle', { max: 40 })?.toLowerCase() ?? feed?.handle;
        if (!handle) throw new ToolError('Set a handle first: public_feed action=configure handle=<name>.');
        if (!HANDLE.test(handle)) throw new ToolError('handle: 2-40 characters, a-z 0-9 and dashes, starting with a letter or digit');
        const siteArg = str(args, 'site_url', { max: 300 });
        if (siteArg) siteOrigin(siteArg);
        const row = { user_id: ctx.userId, handle, site_url: siteArg ? siteArg.replace(/\/$/, '') : feed?.site_url ?? null, updated_at: now };
        const res = await ctx.db.from('public_feeds').upsert(row, { onConflict: 'user_id' }).select('handle,enabled,token_hash,site_url,updated_at').single();
        if (res.error?.code === '23505') throw new ToolError(`Handle "${handle}" is taken.`);
        feed = check(res) as Feed;
      }
      if (action === 'enable') {
        if (!confirmed(args)) throw new ToolError('Enabling makes every public note readable by anyone with the feed URL. Pass confirm=true only if Jacob asked for it.');
        check(await ctx.db.from('public_feeds').update({ enabled: true, updated_at: now }).eq('user_id', ctx.userId));
      } else if (action === 'disable') {
        check(await ctx.db.from('public_feeds').update({ enabled: false, updated_at: now }).eq('user_id', ctx.userId));
      }
      let token: string | undefined;
      if (action === 'rotate_token') {
        const bytes = crypto.getRandomValues(new Uint8Array(24));
        token = `ariesfeed_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
        check(await ctx.db.from('public_feeds').update({ token_hash: await sha256Hex(token), updated_at: now }).eq('user_id', ctx.userId));
      } else if (action === 'clear_token') {
        check(await ctx.db.from('public_feeds').update({ token_hash: null, updated_at: now }).eq('user_id', ctx.userId));
      }
      feed = await getFeed(ctx);
      const { count } = await ctx.db.from('notes').select('id', { count: 'exact', head: true }).eq('user_id', ctx.userId)
        .eq('visibility', 'public').is('archived_at', null).not('slug', 'is', null);
      return {
        feed: feed ? {
          handle: feed.handle, enabled: feed.enabled, token_required: Boolean(feed.token_hash),
          site_url: feed.site_url, url: feedUrl(feed.handle),
        } : null,
        public_notes_served: feed?.enabled ? count ?? 0 : 0,
        public_notes_marked: count ?? 0,
        fields_exposed: FEED_FIELDS,
        ...(token ? { token, token_note: 'Shown once. Put it in the site\'s ARIES_PUBLIC_FEED_TOKEN env var; do not paste it anywhere else.' } : {}),
        ...(feed ? {} : { hint: 'No feed yet: nothing is exposed. Create one with action=configure handle=<name> (it starts disabled).' }),
      };
    },
  },
  {
    name: 'list_public_notes',
    title: 'List public notes',
    description: 'Notes Jacob has marked public (visibility=public), i.e. what his public site may show, with exactly the fields the public feed sends and why any of them is not served (archived, no slug, feed disabled). Everything else in the Library is private.',
    inputSchema: obj({ include_bodies: S.bool('Include full bodies (default: first 600 characters)') }),
    annotations: READ,
    async run(ctx, args) {
      const feed = await getFeed(ctx);
      const rows = check(await ctx.db.from('notes').select(NOTE_COLS).eq('user_id', ctx.userId).eq('visibility', 'public')
        .order('updated_at', { ascending: false }).limit(500)) as NoteRow[];
      return {
        feed_enabled: Boolean(feed?.enabled),
        count: rows.length,
        notes: rows.map((n) => {
          const gap = feedGap(n) ?? (feed?.enabled ? null : 'feed disabled');
          return { ...feedShape(n, args.include_bodies !== true), served: !gap, ...(gap ? { not_served_because: gap } : {}) };
        }),
      };
    },
  },
  {
    name: 'publish_note',
    title: 'Publish a note to the public site',
    description: 'Mark one Library note public so the public feed (and so Jacob\'s website, on its next build) can show it. Without confirm=true it only previews exactly what would be exposed (slug, title, kind, tags, updated_at, body; never ids, links, sources or history). Gives the note a slug if it has none. Jacob is in stealth mode: only publish what he explicitly asked to publish.',
    inputSchema: obj({ note: S.str('Note id or slug'), confirm: S.bool('true = really publish; otherwise preview only') }, ['note']),
    annotations: WRITE,
    async run(ctx, args) {
      const n = await findNote(ctx, str(args, 'note', { required: true })!);
      const feed = await getFeed(ctx);
      const slug = n.slug ?? await freeSlug(ctx, slugify(n.title));
      if (!confirmed(args)) {
        return {
          preview: true,
          would_expose: feedShape({ ...n, slug }, true),
          already_public: n.visibility === 'public',
          feed_enabled: Boolean(feed?.enabled),
          next: 'Call again with confirm=true to publish. Body is published verbatim: check it holds nothing private (names, todo/node references, links to private pages).',
        };
      }
      if (n.archived_at) throw new ToolError('That note is archived; unarchive it first (update_note archived=false).');
      const patch: Record<string, unknown> = { visibility: 'public', updated_by: `agent:${ctx.agentName}` };
      if (!n.slug) patch.slug = slug;
      const rows = check(await ctx.db.from('notes').update(patch).eq('user_id', ctx.userId).eq('id', n.id).eq('version', n.version).select(NOTE_COLS)) as NoteRow[];
      if (!rows.length) throw new ToolError('The note changed while publishing. Re-read it and try again.');
      return {
        published: feedShape(rows[0], true),
        served_now: Boolean(feed?.enabled),
        ...(feed?.enabled ? { feed_url: `${feedUrl(feed.handle)}/${rows[0].slug}` } : { note: 'Marked public, but the feed is disabled (or not set up), so nothing is exposed yet.' }),
        site: 'The website picks it up on its next build.',
      };
    },
  },
  {
    name: 'unpublish_note',
    title: 'Unpublish a note',
    description: 'Make a public note private again: it disappears from the public feed immediately (feed responses may be cached up to ~5 minutes) and from the website on its next build. Requires confirm=true.',
    inputSchema: obj({ note: S.str('Note id or slug'), confirm: S.bool('true = really unpublish') }, ['note']),
    annotations: WRITE,
    async run(ctx, args) {
      const n = await findNote(ctx, str(args, 'note', { required: true })!);
      if (n.visibility !== 'public') return { unchanged: true, slug: n.slug, visibility: n.visibility };
      if (!confirmed(args)) return { preview: true, would_unpublish: { slug: n.slug, title: n.title }, next: 'Call again with confirm=true.' };
      check(await ctx.db.from('notes').update({ visibility: 'private', updated_by: `agent:${ctx.agentName}` }).eq('user_id', ctx.userId).eq('id', n.id));
      return { unpublished: { slug: n.slug, title: n.title }, visibility: 'private', site: 'Removed from the website on its next build.' };
    },
  },
  {
    name: 'site_pages',
    title: 'Pages live on the public site',
    description: 'What is published on Jacob\'s public website right now, read from its sitemap.xml (the site set in public_feed site_url). Use it to know what is already public before writing or publishing, or to find the public URL of something. Optional filter (substring of the URL path) and limit. Also reports which public Aries notes are listed in the sitemap at /notes/<slug> (while the site keeps its notes route hidden, none are).',
    inputSchema: obj({
      filter: S.str('Only URLs whose path contains this text, e.g. /reviews/ or /notes/'),
      limit: { type: 'integer', description: 'Max pages to return (default 200, max 2000)' },
    }),
    annotations: { readOnlyHint: true, openWorldHint: true },
    async run(ctx, args) {
      const feed = await getFeed(ctx);
      const siteUrl = feed?.site_url ?? Deno.env.get('ARIES_PUBLIC_SITE_URL') ?? null;
      if (!siteUrl) throw new ToolError('No site configured. Set it with public_feed action=configure site_url=https://...');
      const all = await sitePages(siteUrl);
      const filter = str(args, 'filter', { max: 200 });
      const limit = Math.min(Math.max(Number(args.limit) || 200, 1), 2000);
      const matching = filter ? all.filter((p) => new URL(p.url).pathname.includes(filter)) : all;
      const sections: Record<string, number> = {};
      for (const p of all) {
        const top = new URL(p.url).pathname.split('/').filter(Boolean)[0] ?? '';
        sections[`/${top}`] = (sections[`/${top}`] ?? 0) + 1;
      }
      const pub = check(await ctx.db.from('notes').select('slug').eq('user_id', ctx.userId).eq('visibility', 'public').not('slug', 'is', null)) as { slug: string }[];
      const paths = new Set(all.map((p) => new URL(p.url).pathname.replace(/\/$/, '')));
      return {
        site: new URL(siteUrl).origin,
        total: all.length,
        sections,
        pages: matching.slice(0, limit),
        ...(matching.length > limit ? { truncated: matching.length - limit } : {}),
        public_notes_in_sitemap: pub.filter((n) => paths.has(`/notes/${n.slug}`)).map((n) => n.slug),
        public_notes_not_in_sitemap: pub.filter((n) => !paths.has(`/notes/${n.slug}`)).map((n) => n.slug),
      };
    },
  },
];
