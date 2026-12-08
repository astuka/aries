// Aries agent API: one tool registry served two ways.
//   POST /agent/mcp            MCP (Streamable HTTP, stateless JSON responses)
//   GET  /agent/tools          list tools (REST, used by the CLI)
//   POST /agent/tools/<name>   call a tool with a JSON body (REST)
// Auth: `Authorization: Bearer aries_...` personal access token created in the
// app (Settings -> Agent access). Only token hashes are stored.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { TOOLS, type Ctx, ToolError } from './tools.ts';
// View-specific tool modules (each exports a Tool[]; they import helpers from tools.ts, so they load after it).
import { EXTRA_TOOLS } from './tools-ext.ts';
for (const t of EXTRA_TOOLS) if (!TOOLS.some((x) => x.name === t.name)) TOOLS.push(t);

const SERVER_INFO = { name: 'aries', version: '0.4.0' };
const PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

const admin: SupabaseClient = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  { auth: { persistSession: false, autoRefreshToken: false } },
);

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!.replace(/\/$/, '');
const ISSUER = `${SUPABASE_URL}/auth/v1`;
// Public URLs as callers see them (SUPABASE_URL is the project's public URL on hosted Supabase).
const FUNCTION_URL = `${SUPABASE_URL}/functions/v1/agent`;
const RESOURCE_METADATA_URL = `${FUNCTION_URL}/.well-known/oauth-protected-resource`;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type, mcp-protocol-version, mcp-session-id',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Expose-Headers': 'www-authenticate',
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
}

async function sha256Hex(text: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

const clientNames = new Map<string, string>();
async function oauthClientName(clientId: string) {
  if (clientNames.has(clientId)) return clientNames.get(clientId)!;
  let name = `oauth client ${clientId.slice(0, 8)}`;
  try {
    // deno-lint-ignore no-explicit-any
    const { data } = await (admin.auth.admin as any).oauth.getClient(clientId);
    if (data?.client_name) name = `${data.client_name} (oauth)`;
  } catch { /* name stays generic */ }
  clientNames.set(clientId, name);
  return name;
}

async function authenticate(req: Request): Promise<Ctx | null> {
  const header = req.headers.get('authorization') ?? '';
  const token = header.replace(/^Bearer\s+/i, '').trim();
  if (/^aries_[A-Za-z0-9]{32,64}$/.test(token)) {
    const { data } = await admin
      .from('agent_tokens')
      .select('id, user_id, name, revoked_at')
      .eq('token_hash', await sha256Hex(token))
      .maybeSingle();
    if (!data || data.revoked_at) return null;
    // Best effort; never block the request on this.
    admin.from('agent_tokens').update({ last_used_at: new Date().toISOString() }).eq('id', data.id).then(() => {});
    return { db: admin, userId: data.user_id, agentName: data.name };
  }
  // OAuth access token from Supabase Auth's OAuth server. Only tokens issued to an OAuth client
  // (client_id claim) are accepted here; ordinary app session tokens are not agent credentials.
  if (/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)) {
    try {
      // getClaims verifies the signature against the project's JWKS (asymmetric keys) and checks exp.
      const { data, error } = await admin.auth.getClaims(token);
      if (error || !data?.claims) return null;
      const payload = data.claims as Record<string, unknown>;
      const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
      if (payload.iss !== ISSUER || !aud.includes('authenticated')) return null;
      const clientId = typeof payload.client_id === 'string' ? payload.client_id : null;
      if (!clientId || typeof payload.sub !== 'string' || payload.role !== 'authenticated') return null;
      return { db: admin, userId: payload.sub, agentName: await oauthClientName(clientId) };
    } catch {
      return null;
    }
  }
  return null;
}

function unauthorized() {
  return new Response(JSON.stringify({ error: 'Missing, invalid or revoked token. Create one in Aries: Settings -> Agent access, or connect with OAuth.' }), {
    status: 401,
    headers: {
      ...CORS, 'Content-Type': 'application/json',
      'WWW-Authenticate': `Bearer error="invalid_token", resource_metadata="${RESOURCE_METADATA_URL}"`,
    },
  });
}

async function callTool(ctx: Ctx, name: string, args: Record<string, unknown>) {
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool) throw new ToolError(`Unknown tool: ${name}`);
  return await tool.run(ctx, args ?? {});
}

function toolList() {
  return TOOLS.map(({ name, title, description, inputSchema, annotations }) => ({
    name, title, description, inputSchema, annotations,
  }));
}

type RpcMessage = { jsonrpc: '2.0'; id?: string | number | null; method?: string; params?: Record<string, unknown> };

async function handleRpc(ctx: Ctx, msg: RpcMessage) {
  const reply = (result: unknown) => ({ jsonrpc: '2.0', id: msg.id ?? null, result });
  const fail = (code: number, message: string) => ({ jsonrpc: '2.0', id: msg.id ?? null, error: { code, message } });
  switch (msg.method) {
    case 'initialize': {
      const requested = String(msg.params?.protocolVersion ?? '');
      return reply({
        protocolVersion: PROTOCOL_VERSIONS.includes(requested) ? requested : PROTOCOL_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
        instructions:
          'Aries is a gamified productivity app: a skill tree of nodes (goal at the center, skills as branches, ' +
          'tasks/routines/habits as leaves), plus a todo planner and an inbox. Start with get_overview or get_tree. ' +
          'Prefer add_inbox_item for ideas the user has not committed to; add nodes directly when asked. ' +
          'The Library holds his private notes, docs, references, agent skills and logs: call search_library before ' +
          'asking him something or writing a procedure from scratch, and save durable facts with add_note (tagged). ' +
          'Use search_todos to find a todo by meaning.',
      });
    }
    case 'ping':
      return reply({});
    case 'tools/list':
      return reply({ tools: toolList() });
    case 'tools/call': {
      const name = String(msg.params?.name ?? '');
      const args = (msg.params?.arguments ?? {}) as Record<string, unknown>;
      try {
        const result = await callTool(ctx, name, args);
        return reply({
          content: [{ type: 'text', text: typeof result === 'string' ? result : JSON.stringify(result, null, 2) }],
          ...(typeof result === 'object' && result !== null && !Array.isArray(result) ? { structuredContent: result } : {}),
        });
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        if (e instanceof ToolError) return reply({ content: [{ type: 'text', text: message }], isError: true });
        console.error(e);
        return reply({ content: [{ type: 'text', text: `Internal error: ${message}` }], isError: true });
      }
    }
    default:
      return msg.id === undefined ? null : fail(-32601, `Method not found: ${msg.method}`);
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const url = new URL(req.url);
  const path = url.pathname.replace(/^.*\/agent/, '') || '/';

  // OAuth discovery (RFC 9728), public. Also answer the path-suffixed form some clients try.
  if (req.method === 'GET' && /^\/\.well-known\/oauth-protected-resource(\/mcp)?$/.test(path)) {
    return json({
      resource: `${FUNCTION_URL}/mcp`,
      authorization_servers: [ISSUER],
      bearer_methods_supported: ['header'],
      scopes_supported: ['openid', 'email', 'profile'],
      resource_name: 'Aries',
    });
  }

  const ctx = await authenticate(req);
  if (!ctx) return unauthorized();

  try {
    if (path === '/mcp') {
      if (req.method === 'GET') return new Response(null, { status: 405, headers: { ...CORS, Allow: 'POST' } });
      if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
      const body = await req.json();
      if (Array.isArray(body)) {
        const replies = (await Promise.all(body.map((m) => handleRpc(ctx, m)))).filter(Boolean);
        return replies.length ? json(replies) : new Response(null, { status: 202, headers: CORS });
      }
      const reply = await handleRpc(ctx, body);
      return reply ? json(reply) : new Response(null, { status: 202, headers: CORS });
    }

    if (path === '/tools' && req.method === 'GET') return json({ tools: toolList() });

    const match = path.match(/^\/tools\/([a-z_]+)$/);
    if (match && req.method === 'POST') {
      const args = req.headers.get('content-length') === '0' ? {} : await req.json().catch(() => ({}));
      try {
        return json({ result: await callTool(ctx, match[1], args) });
      } catch (e) {
        if (e instanceof ToolError) return json({ error: e.message }, 400);
        throw e;
      }
    }

    if (path === '/' || path === '/whoami') return json({ ok: true, agent: ctx.agentName, server: SERVER_INFO });
    return json({ error: 'Not found' }, 404);
  } catch (e) {
    console.error(e);
    return json({ error: 'Internal error' }, 500);
  }
});
