#!/usr/bin/env node
// Aries CLI: talk to your Aries instance from a terminal, a script or an agent.
// Zero dependencies (Node 20+).
//
//   aries login                       save endpoint + token
//   aries tools                       list available tools
//   aries overview                    = aries get_overview
//   aries tree [--format json]        = aries get_tree
//   aries <tool> [--key value ...]    call any tool, e.g.
//   aries add_node --type task --label "Book flights" --parent_id <id>
//   aries mcp                         stdio MCP bridge (for MCP clients without HTTP support)
//
// Config: ARIES_ENDPOINT and ARIES_TOKEN env vars win. Otherwise the endpoint
// comes from ~/.config/aries/config.json and the token from the OS keyring
// (secret-tool, service "aries-agent") or ~/.config/aries/token (mode 600).
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync, chmodSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

process.stdout.on('error', (e) => { if (e.code === 'EPIPE') process.exit(0); throw e; });

const CONFIG_DIR = join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'aries');
const CONFIG_FILE = join(CONFIG_DIR, 'config.json');
const TOKEN_FILE = join(CONFIG_DIR, 'token');
const KEYRING = ['service', 'aries-agent', 'username', 'default'];
const ALIASES = { overview: 'get_overview', tree: 'get_tree', inbox: 'list_inbox', todos: 'list_todos', activity: 'recent_activity' };

function readConfig() {
  try { return JSON.parse(readFileSync(CONFIG_FILE, 'utf8')); } catch { return {}; }
}

function keyringGet() {
  const lookup = () => {
    try {
      const r = spawnSync('secret-tool', ['lookup', ...KEYRING], { encoding: 'utf8', timeout: 5000 });
      return r.status === 0 ? r.stdout.trim() : '';
    } catch { return ''; }
  };
  let value = lookup();
  if (!value) {
    // KDE only starts its Secret Service on demand; poke it once and retry.
    try { spawnSync('busctl', ['--user', 'introspect', 'org.kde.secretservicecompat', '/'], { stdio: 'ignore', timeout: 5000 }); } catch {}
    value = lookup();
  }
  return value;
}

function endpoint() {
  const e = process.env.ARIES_ENDPOINT || readConfig().endpoint;
  if (!e) die('No endpoint configured. Run `aries login` or set ARIES_ENDPOINT.');
  return e.replace(/\/+$/, '').replace(/\/mcp$/, '');
}

function token() {
  const t = process.env.ARIES_TOKEN || keyringGet() || (existsSync(TOKEN_FILE) ? readFileSync(TOKEN_FILE, 'utf8').trim() : '');
  if (!t) die('No token configured. Create one in Aries (profile menu -> Agent access), then run `aries login`.');
  return t;
}

function die(msg, code = 1) {
  process.stderr.write(`aries: ${msg}\n`);
  process.exit(code);
}

async function request(path, { method = 'GET', body } = {}) {
  const res = await fetch(`${endpoint()}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token()}`, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data;
  try { data = text ? JSON.parse(text) : {}; } catch { data = { error: text }; }
  if (!res.ok) die(data.error || `HTTP ${res.status}`, res.status === 401 ? 3 : 2);
  return data;
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) die(`Unexpected argument "${a}". Use --key value.`);
    const [k, inline] = a.slice(2).split(/=(.*)/s);
    const raw = inline !== undefined ? inline : (argv[i + 1] === undefined || argv[i + 1].startsWith('--') ? 'true' : argv[++i]);
    if (raw === 'true' || raw === 'false') args[k] = raw === 'true';
    else if (/^-?\d+$/.test(raw) && (k === 'limit' || k === 'expected_version')) args[k] = Number(raw);
    else if (/^[\[{]/.test(raw)) { try { args[k] = JSON.parse(raw); } catch { args[k] = raw; } } // e.g. --links '[{"type":"todo","id":"..."}]'
    else args[k] = raw;
  }
  return args;
}

function print(result) {
  process.stdout.write(typeof result === 'string' ? `${result}\n` : `${JSON.stringify(result, null, 2)}\n`);
}

async function login() {
  const rl = createInterface({ input: process.stdin, output: process.stderr });
  const ask = (q) => new Promise((r) => rl.question(q, r));
  const current = readConfig().endpoint;
  const ep = (await ask(`Endpoint${current ? ` [${current}]` : ''}: `)).trim() || current;
  if (!ep) die('An endpoint is required (shown in Aries -> Agent access).');
  process.stderr.write('Token (input hidden): ');
  rl.close();
  const t = await readHidden();
  if (!/^aries_[A-Za-z0-9]{32,64}$/.test(t)) die('That does not look like an Aries token (aries_...).');
  mkdirSync(CONFIG_DIR, { recursive: true, mode: 0o700 });
  writeFileSync(CONFIG_FILE, JSON.stringify({ endpoint: ep.replace(/\/+$/, '').replace(/\/mcp$/, '') }, null, 2) + '\n');
  let stored = 'keyring';
  try {
    execFileSync('secret-tool', ['store', '--label=Aries agent token', ...KEYRING], { input: t, stdio: ['pipe', 'ignore', 'ignore'] });
  } catch {
    writeFileSync(TOKEN_FILE, t + '\n', { mode: 0o600 });
    chmodSync(TOKEN_FILE, 0o600);
    stored = TOKEN_FILE;
  }
  process.env.ARIES_TOKEN = t;
  const who = await request('/whoami');
  process.stderr.write(`Signed in as agent "${who.agent}". Token stored in ${stored}.\n`);
}

function readHidden() {
  return new Promise((resolve) => {
    const stdin = process.stdin;
    if (!stdin.isTTY) {
      let buf = '';
      stdin.on('data', (d) => { buf += d; });
      stdin.on('end', () => resolve(buf.trim()));
      return;
    }
    let buf = '';
    stdin.setRawMode(true);
    stdin.resume();
    stdin.on('data', function onData(ch) {
      const s = ch.toString('utf8');
      if (s === '\r' || s === '\n' || s === '\u0004') {
        stdin.setRawMode(false); stdin.pause(); stdin.off('data', onData);
        process.stderr.write('\n');
        resolve(buf.trim());
      } else if (s === '\u0003') process.exit(130);
      else if (s === '\u007f') buf = buf.slice(0, -1);
      else buf += s;
    });
  });
}

// Bridges newline-delimited JSON-RPC on stdio to the HTTP MCP endpoint.
async function mcpBridge() {
  const ep = endpoint(), tk = token();
  const rl = createInterface({ input: process.stdin });
  for await (const line of rl) {
    if (!line.trim()) continue;
    let msg;
    try { msg = JSON.parse(line); } catch { continue; }
    try {
      const res = await fetch(`${ep}/mcp`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${tk}`, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
        body: JSON.stringify(msg),
      });
      if (res.status === 202) continue;
      const text = await res.text();
      if (!res.ok && msg.id !== undefined) {
        process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, error: { code: -32000, message: `HTTP ${res.status}: ${text.slice(0, 200)}` } }) + '\n');
      } else if (text) process.stdout.write(text.trim() + '\n');
    } catch (e) {
      if (msg.id !== undefined) {
        process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, error: { code: -32000, message: String(e?.message || e) } }) + '\n');
      }
    }
  }
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  if (!cmd || cmd === 'help' || cmd === '--help' || cmd === '-h') {
    process.stdout.write(readFileSync(new URL(import.meta.url), 'utf8').split('\n').slice(1, 17).map((l) => l.replace(/^\/\/ ?/, '')).join('\n') + '\n');
    return;
  }
  if (cmd === 'login') return login();
  if (cmd === 'mcp') return mcpBridge();
  if (cmd === 'whoami') return print(await request('/whoami'));
  if (cmd === 'tools') {
    const { tools } = await request('/tools');
    for (const t of tools) {
      const props = Object.entries(t.inputSchema?.properties ?? {})
        .map(([k]) => (t.inputSchema.required?.includes(k) ? `--${k}` : `[--${k}]`)).join(' ');
      process.stdout.write(`${t.name} ${props}\n    ${t.description}\n`);
    }
    return;
  }
  const tool = ALIASES[cmd] || cmd;
  const { result } = await request(`/tools/${tool}`, { method: 'POST', body: parseArgs(rest) });
  print(result);
}

main().catch((e) => die(e?.message || String(e)));
