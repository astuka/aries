# Connecting agents to Aries

Aries has a small agent API so AI agents (Claude, Codex, Hermes, anything that speaks MCP) and scripts can read and edit your tree, inbox and todos.

```
  agent ──MCP──┐
               ├──> Supabase edge function `agent` ──> Postgres (your rows only)
  aries CLI ───┘        checks a personal access token
```

- **Tokens.** In the app, open the profile menu (bottom left) and choose **Agent access**. Create one token per agent. The token is shown once; only its SHA-256 hash is stored. Revoke a token there and it stops working immediately.
- **Scope.** A token acts as you, on your data only. Agents can read everything, add/edit/delete nodes and edges, manage the inbox and todos, and read the activity log. They cannot check nodes off or complete todos: those pay out health and gold, so they stay with you in the app.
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
| `update_node` | Rename, retype, set the URL, highlight for today |
| `delete_node` | Delete a node and its edges |
| `connect_nodes` / `disconnect_nodes` | Edit edges |
| `list_inbox` / `add_inbox_item` / `delete_inbox_item` | The inbox of not-yet-placed ideas |
| `list_todos` / `add_todo` / `update_todo` / `delete_todo` | The planner |
| `recent_activity` | Latest activity log entries |

## Deploying the function (self-hosters)

```bash
npx supabase db push --remote
npx supabase functions deploy agent --no-verify-jwt --use-api
```

`--no-verify-jwt` is needed because agents authenticate with Aries tokens, not Supabase JWTs; the function checks the token itself.
