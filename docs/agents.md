# Connecting agents to Aries

Aries has a small agent API so AI agents (Claude, Codex, Hermes, anything that speaks MCP) and scripts can read and edit your tree, inbox and todos.

```
  agent ──MCP──┐
               ├──> Supabase edge function `agent` ──> Postgres (your rows only)
  aries CLI ───┘        checks a personal access token
```

- **Tokens.** In the app, open the profile menu (bottom left) and choose **Agent access**. Create one token per agent. The token is shown once; only its SHA-256 hash is stored. Revoke a token there and it stops working immediately.
- **Scope.** A token acts as you, on your data only. Agents can read everything, add/edit/complete/archive nodes and todos, manage the inbox, Library, reviews and skills, and read the activity log. Agent completions pay out no health or gold. Prefer archive (undoable) over delete.
- **Live updates.** The app subscribes to changes, so whatever an agent adds shows up without a reload. Agent writes to the tree use compare-and-swap, so they never silently overwrite a save the app made at the same moment.

## Endpoint

`https://<project-ref>.supabase.co/functions/v1/agent`

| Path | Use |
|---|---|
| `POST /mcp` | MCP over Streamable HTTP (stateless, JSON responses) |
| `GET /tools` | List tools |
| `POST /tools/<name>` | Call a tool with a JSON body |
| `GET /whoami` | Check a token |

All requests need `Authorization: Bearer aries_...`.

## MCP clients

Remote MCP (any client that supports HTTP servers with headers):

```json
{
  "mcpServers": {
    "aries": {
      "url": "https://<project-ref>.supabase.co/functions/v1/agent/mcp",
      "headers": { "Authorization": "Bearer aries_..." }
    }
  }
}
```

### OAuth (claude.ai custom connectors and other MCP clients)

The endpoint also accepts OAuth access tokens from Supabase Auth's OAuth 2.1 server, so clients that
implement the MCP authorization spec need only the URL:

- Unauthenticated calls get `401` with `WWW-Authenticate: Bearer resource_metadata="…/agent/.well-known/oauth-protected-resource"`.
- That metadata names `https://<project-ref>.supabase.co/auth/v1` as the authorization server, which supports
  dynamic client registration and PKCE (S256).
- The user signs in to Aries and approves the client on `/oauth/consent` (Site URL + authorization path).
  The page warns when the redirect isn't a known Claude address.
- Only tokens issued to an OAuth client (`client_id` claim) are accepted; ordinary app sessions are not agent credentials.

Setup (self-hosters): Authentication > OAuth Server: enable, authorization path `/oauth/consent`, allow dynamic
registration. The project must sign JWTs with an asymmetric key (ES256/RS256). Your static host must serve the app
on `/oauth/consent` (see `vercel.json` rewrites; the Vite `base` is absolute for this reason).

In claude.ai: Settings > Connectors > Add custom connector, paste the MCP URL, choose OAuth with automatic
registration, then approve on the consent screen.

Clients that only run local (stdio) servers can use the CLI as a bridge, which also keeps the token out of the client's config:

```json
{ "mcpServers": { "aries": { "command": "node", "args": ["/path/to/aries/cli/aries.mjs", "mcp"] } } }
```

## CLI

Zero dependencies, Node 20+.

```bash
node cli/aries.mjs login                 # endpoint + token; token goes to the OS keyring
node cli/aries.mjs overview              # health, gold, pending nodes, inbox/todo counts
node cli/aries.mjs tree                  # the tree as an outline
node cli/aries.mjs tools                 # every tool and its flags
node cli/aries.mjs add_node --type task --label "Book flights" --parent_id <id>
node cli/aries.mjs add_inbox_item --name "Try a climbing gym" --node_category routine
```

`ARIES_ENDPOINT` and `ARIES_TOKEN` override the saved config. Exit codes: 0 ok, 2 tool/request error, 3 bad token.

## Tools

| Tool | What it does |
|---|---|
| `get_overview` | Health, gold, reset count, node counts, pending tasks/routines, highlighted nodes, inbox and todo counts |
| `get_tree` | The tree as an outline (default) or JSON with `parent_id`s |
| `add_node` | Add a goal/skill/task/routine/habit under a parent; positioned automatically |
| `update_node` | Rename, retype, set the URL or Star Map status, highlight for today |
| `complete_node` / `uncomplete_node` | Check a node off / undo (no gold or health effects from agents) |
| `archive_node` / `list_archived_nodes` / `restore_node` | Remove a node + its edges into an archive table, and bring it back |
| `delete_node` | Delete a node and its edges (prefer archive_node) |
| `connect_nodes` / `disconnect_nodes` | Edit edges |
| `list_inbox` / `add_inbox_item` / `delete_inbox_item` | The inbox of not-yet-placed ideas |
| `list_todos` / `add_todo` / `update_todo` / `delete_todo` | The planner (todos have context, due date/time, recurrence) |
| `complete_todo` / `uncomplete_todo` | Mark done (recurring todos move to the next date) / undo |
| `archive_todo` / `unarchive_todo` | Hide from the app but keep in the database / restore |
| `search_todos` | Ranked full-text search over todos |
| `search_library` / `get_note` / `add_note` / `update_note` / `note_history` / `link_note` / `list_tags` | The Library (notes with revisions and links) |
| `recent_activity` | Latest activity log entries |

## Deploying the function (self-hosters)

```bash
npx supabase db push --remote
npx supabase functions deploy agent --no-verify-jwt --use-api
```

`--no-verify-jwt` is needed because agents authenticate with Aries tokens or OAuth tokens that the function verifies
itself, and the OAuth discovery document must be reachable without a token.
