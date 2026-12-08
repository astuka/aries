# Public bridge: Aries ↔ public site

Aries is private. The public site (jacob-robinson.com) shows only what is OK to show. The bridge
connects them in two directions:

| Direction | How | When |
|---|---|---|
| Aries → site | Read-only JSON feed (`public-feed` edge function). The site pulls it **at build time** and prerenders the notes, so the site stays static and a rebuild publishes. | Site build |
| site → Aries | Agent tool `site_pages` reads the site's `sitemap.xml`, so agents know what is live before they write or publish. | On demand |

Why this shape: the site never holds Aries credentials or talks to the Aries database, Aries never
writes to the site, and the only thing crossing in either direction is data that is already meant to
be public. Nothing ships on a timer: a site rebuild is the publish step.

## Stealth by default

Nothing is exposed unless **both** gates are open:

1. The user has a feed row in `public_feeds` with `enabled = true` (feeds are created disabled).
2. The note is `visibility = 'public'`, not archived, and has a slug (notes are created private).

Jacob is in stealth mode: his account has no feed row and no public notes. Agents must not enable a
feed or publish a note unless he asks; the tools refuse without `confirm: true`.

## Feed contract (v1)

Base URL: `<SUPABASE_URL>/functions/v1/public-feed/<handle>` (keep the real URL in env vars, never in
this public repo). No login (`--no-verify-jwt`). GET/HEAD only.

- `GET /notes[?since=<ISO>&limit=<1..200>]` →
  `{ "version": 1, "notes": [Note...], "next_since": "<ISO>" | null }`, oldest change first.
  When `next_since` is set, call again with `?since=<next_since>` for the next page.
- `GET /notes/<slug>` → `{ "version": 1, "note": Note }` or 404.

`Note` has exactly these fields; nothing else ever leaves the database:

```json
{ "slug": "my-note", "title": "My note", "kind": "note|doc|reference|skill|log",
  "tags": ["a"], "updated_at": "2026-12-08T23:30:15.909+00:00", "body": "markdown" }
```

Never exposed: note ids, user ids, `context`, `source`, `pinned`, versions, revision history, note links
(todos, Star Map nodes, other notes, URLs), backlinks.

The body is published verbatim (markdown, may contain raw HTML). Consumers must sanitize when
rendering (the site uses `sanitize-html`). Check a body before publishing; `publish_note` without
`confirm` shows exactly what would go out.

Behaviour:

- **No existence oracle.** Unknown handle, disabled feed and wrong token all look like an enabled feed
  with nothing public: list → `200 {"notes": []}`, single note → 404.
- **Optional shared token.** If the feed has a token (`public_feed action=rotate_token`), callers must send
  `x-feed-token: <token>`; only its sha256 is stored. Token responses are `Cache-Control: private`.
- **Caching.** `ETag` on every 200; `If-None-Match` → 304. Public feeds:
  `Cache-Control: public, max-age=60, s-maxage=300, stale-while-revalidate=600`, so an unpublish can take
  up to ~5 minutes to leave caches (and the site keeps it until its next build).
- Errors: 400 bad `since`, 404 bad path, 405 non-GET, 500 + `Retry-After: 60` if the database fails.
- `since` is strictly-after on `updated_at`; notes unpublished since your last fetch do not show up as
  deletions, so consumers should do a **full fetch** (the site does, every build) rather than merge deltas.

## Database (migration `20261208100000_public_bridge.sql`)

- `public_feeds (user_id pk, handle unique, enabled default false, token_hash, site_url, ...)`, RLS own rows.
- `public_feed_notes(p_handle, p_token_hash, p_since, p_slug, p_limit)`: security definer, the only read
  path, executable by `service_role` only (not `anon`/`authenticated`), so the edge function is the single
  public door.
- Partial index `notes_public` for the feed query.

## Agent tools (`supabase/functions/agent/tools-bridge.ts`, `BRIDGE_TOOLS`)

Not wired yet: the integrator adds `...BRIDGE_TOOLS` to `EXTRA_TOOLS` in `tools-ext.ts` and deploys `agent`.

| Tool | What it does |
|---|---|
| `public_feed` | `status` (default), `configure` (handle, site_url; creates the feed disabled), `enable` (needs `confirm`), `disable`, `rotate_token` (returns the token once), `clear_token`. Reports the feed URL and how many notes are served. |
| `list_public_notes` | Public notes with exactly the fed fields, and why any is not served (archived, no slug, feed disabled). |
| `publish_note` | Preview without `confirm`; with `confirm: true` sets `visibility = 'public'` and gives the note a slug if it has none. |
| `unpublish_note` | Back to private (needs `confirm`). |
| `site_pages` | Fetches `<site_url>/sitemap.xml` (one level of sitemap index, same origin only, 10 s timeout, 3 MB cap): page URLs + lastmod, counts per section, optional path filter, and which public notes are in the sitemap at `/notes/<slug>`. |

## Site setup (jacob-robinson.com, branch `aries-bridge`)

- `src/lib/aries-feed.mjs`: fetch + validate + map feed notes into the site's post shape
  (`slug, title, body_markdown, kind, tags, updated_at`), unknown fields dropped.
- `src/lib/aries-feed-plugin.mjs`: Vite plugin serving `virtual:aries-notes`, fetched once per build.
- `src/pages/notes/[...slug].astro`: prerendered `/notes` and `/notes/<slug>`, `noindex`, unlinked, not in
  the sitemap. Zero notes → no pages (404).
- Env vars (Vercel or `.env`):
  - `ARIES_PUBLIC_FEED_URL` = `<SUPABASE_URL>/functions/v1/public-feed/<handle>/notes`. **Unset = feature off,
    build unchanged.**
  - `ARIES_PUBLIC_FEED_TOKEN` (optional) if the feed has a token.
  - `ARIES_PUBLIC_FEED_STRICT=1` (optional) to fail the build when the feed is down; default is to warn and
    build without notes.
- Publish flow: mark note public in Aries (and the feed enabled) → trigger a site build (e.g. a Vercel deploy
  hook) → notes appear. Unpublish → rebuild → gone.

## Going public later (Jacob's call)

1. `public_feed action=configure handle=<name> site_url=https://jacob-robinson.com`, then `action=enable confirm=true`.
2. Set `ARIES_PUBLIC_FEED_URL` on the site's Vercel project; deploy.
3. To make notes discoverable: link `/notes` from the site nav, drop `noindex`, add the notes to the
   sitemap (then `site_pages` reports them as live).
4. Optional: a Vercel deploy hook called by Aries after publish/unpublish, so publishing is one action.

## Testing

Tested on the test account only (`aries-agent-test@example.com`, handle `aries-test`): created a note with
the CLI, published it with `publish_note`, enabled the feed, checked list/slug/304/404/405/token cases on the
deployed function, built the site against it, then unpublished the note and disabled the feed.
