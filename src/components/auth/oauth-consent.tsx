import { useEffect, useState } from 'react';
import { ShieldAlert, ShieldCheck } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Button } from '@/components/ui/button';

type Details = {
  authorization_id: string;
  redirect_uri: string;
  scope: string;
  client: { id?: string; client_id?: string; name?: string; client_name?: string; uri?: string; logo_uri?: string };
  user: { id: string; email: string };
};

// Hosts we expect for Claude's connectors (web/desktop/mobile go through claude.ai; claude.com is its newer domain).
const KNOWN_CLAUDE_HOSTS = ['claude.ai', 'claude.com'];

/**
 * OAuth 2.1 consent screen (Supabase Auth OAuth server redirects here with ?authorization_id=...).
 * Approving lets that app act in Aries as you through the agent API (same powers as an agent token).
 */
export function OAuthConsent() {
  const id = new URLSearchParams(window.location.search).get('authorization_id');
  const [details, setDetails] = useState<Details | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!id) { setError('Missing authorization_id.'); return; }
    supabase.auth.oauth.getAuthorizationDetails(id).then(({ data, error }) => {
      if (error) { setError(error.message); return; }
      if (data && 'redirect_url' in data) { window.location.href = data.redirect_url; return; } // already approved
      setDetails(data as unknown as Details);
    });
  }, [id]);

  const decide = async (approve: boolean) => {
    if (!id) return;
    setBusy(true);
    const fn = approve ? supabase.auth.oauth.approveAuthorization : supabase.auth.oauth.denyAuthorization;
    const { data, error } = await fn.call(supabase.auth.oauth, id, { skipBrowserRedirect: true });
    if (error) { setError(error.message); setBusy(false); return; }
    window.location.href = data.redirect_url;
  };

  const redirectHost = (() => { try { return new URL(details?.redirect_uri ?? '').host; } catch { return ''; } })();
  const looksLikeClaude = KNOWN_CLAUDE_HOSTS.some((h) => redirectHost === h || redirectHost.endsWith(`.${h}`));
  // CLI agents (Claude Code, Antigravity CLI, custom harnesses) receive the code on a loopback port of this computer.
  const hostOnly = redirectHost.replace(/:\d+$/, '');
  const isLoopback = ['localhost', '127.0.0.1', '[::1]'].includes(hostOnly);
  const clientName = details?.client.name ?? details?.client.client_name ?? 'An app';

  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-6">
      <div className="w-full max-w-md space-y-5 rounded-lg border bg-card p-6">
        <h1 className="font-headline text-2xl font-bold">Connect to Aries</h1>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {!details && !error && <p className="text-sm text-muted-foreground">Loading…</p>}
        {details && (
          <>
            <p className="text-sm">
              <span className="font-semibold">{clientName}</span> wants to use Aries as{' '}
              <span className="font-semibold">{details.user.email}</span>.
            </p>
            <div className={looksLikeClaude ? 'flex gap-2 rounded border border-emerald-700 bg-emerald-950/40 p-3 text-sm' : isLoopback ? 'flex gap-2 rounded border border-amber-600 bg-amber-950/40 p-3 text-sm' : 'flex gap-2 rounded border border-red-700 bg-red-950/40 p-3 text-sm'}>
              {looksLikeClaude ? <ShieldCheck className="h-5 w-5 shrink-0 text-emerald-400" /> : <ShieldAlert className={isLoopback ? 'h-5 w-5 shrink-0 text-amber-400' : 'h-5 w-5 shrink-0 text-red-400'} />}
              <div>
                <div>Sends you back to <code className="break-all">{details.redirect_uri}</code></div>
                {isLoopback && <div className="mt-1 font-semibold">An app on this computer (e.g. Claude Code or another CLI agent). Allow only if you just started the sign-in from it.</div>}
                {!looksLikeClaude && !isLoopback && <div className="mt-1 font-semibold">This is not a Claude address. Deny unless you set this app up yourself.</div>}
              </div>
            </div>
            <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
              <li>Read and change your tree, tasks, inbox and Library (create, edit, complete, archive).</li>
              <li>It cannot see your password. You can revoke it any time.</li>
              {details.scope && <li>Scopes: {details.scope}</li>}
            </ul>
            <div className="flex gap-2">
              <Button className="flex-1" disabled={busy} onClick={() => decide(true)}>Allow</Button>
              <Button className="flex-1" variant="outline" disabled={busy} onClick={() => decide(false)}>Deny</Button>
            </div>
          </>
        )}
      </div>
    </main>
  );
}
