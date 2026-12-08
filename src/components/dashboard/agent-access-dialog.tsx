import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Copy, KeyRound, Trash2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';

type TokenRow = {
  id: string;
  name: string;
  token_prefix: string;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
};

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

function generateToken() {
  // 40 chars from a 62-symbol alphabet ~ 238 bits. Rejection sampling avoids modulo bias.
  const out: string[] = [];
  while (out.length < 40) {
    for (const b of crypto.getRandomValues(new Uint8Array(64))) {
      if (b < 248 && out.length < 40) out.push(ALPHABET[b % 62]);
    }
  }
  return `aries_${out.join('')}`;
}

async function sha256Hex(text: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export function agentEndpoint() {
  return `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/agent`;
}

function when(iso: string | null) {
  return iso ? new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : 'never';
}

export function AgentAccessDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { toast } = useToast();
  const [tokens, setTokens] = useState<TokenRow[]>([]);
  const [name, setName] = useState('');
  const [fresh, setFresh] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from('agent_tokens')
      .select('id, name, token_prefix, created_at, last_used_at, revoked_at')
      .order('created_at', { ascending: false });
    if (error) toast({ title: 'Could not load tokens', description: error.message, variant: 'destructive' });
    else setTokens(data as TokenRow[]);
  }, [toast]);

  useEffect(() => {
    if (open) load();
    else setFresh(null);
  }, [open, load]);

  async function create(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    const token = generateToken();
    const { error } = await supabase.from('agent_tokens').insert({
      name: name.trim().slice(0, 80),
      token_hash: await sha256Hex(token),
      token_prefix: token.slice(0, 12),
    });
    setBusy(false);
    if (error) {
      toast({ title: 'Could not create token', description: error.message, variant: 'destructive' });
      return;
    }
    setFresh(token);
    setName('');
    load();
  }

  async function revoke(id: string) {
    const { error } = await supabase.from('agent_tokens').update({ revoked_at: new Date().toISOString() }).eq('id', id);
    if (error) toast({ title: 'Could not revoke', description: error.message, variant: 'destructive' });
    load();
  }

  async function copy(text: string) {
    await navigator.clipboard.writeText(text);
    toast({ title: 'Copied' });
  }

  const active = tokens.filter((t) => !t.revoked_at);
  const revoked = tokens.filter((t) => t.revoked_at);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><KeyRound className="h-5 w-5" /> Agent access</DialogTitle>
          <DialogDescription>
            Tokens let AI agents and scripts read and edit your tree, inbox and todos through the Aries CLI or MCP.
            Anyone holding a token can act as you, so give each agent its own and revoke the ones you stop using.
          </DialogDescription>
        </DialogHeader>

        {fresh ? (
          <div className="space-y-2 rounded-md border border-primary/50 bg-primary/5 p-3">
            <p className="text-sm font-medium">Copy this token now. It won’t be shown again.</p>
            <div className="flex gap-2">
              <code className="min-w-0 flex-1 break-all rounded bg-muted px-2 py-1.5 text-xs">{fresh}</code>
              <Button size="sm" variant="outline" onClick={() => copy(fresh)}><Copy className="h-4 w-4" /></Button>
            </div>
          </div>
        ) : (
          <form onSubmit={create} className="flex items-end gap-2">
            <div className="flex-1 space-y-1.5">
              <Label htmlFor="token-name">New token for</Label>
              <Input id="token-name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="e.g. Hermes on odin" />
            </div>
            <Button type="submit" disabled={busy || !name.trim()}>Create</Button>
          </form>
        )}

        <div className="space-y-1.5">
          <Label>Endpoint</Label>
          <div className="flex gap-2">
            <code className="min-w-0 flex-1 break-all rounded bg-muted px-2 py-1.5 text-xs">{agentEndpoint()}/mcp</code>
            <Button size="sm" variant="outline" onClick={() => copy(`${agentEndpoint()}/mcp`)}><Copy className="h-4 w-4" /></Button>
          </div>
        </div>

        <div className="space-y-2">
          <Label>Active tokens</Label>
          {active.length === 0 && <p className="text-sm text-muted-foreground">None yet.</p>}
          <ul className="divide-y rounded-md border">
            {active.map((t) => (
              <li key={t.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{t.name}</p>
                  <p className="text-xs text-muted-foreground">
                    <code>{t.token_prefix}…</code> · created {when(t.created_at)} · last used {when(t.last_used_at)}
                  </p>
                </div>
                <Button size="sm" variant="ghost" onClick={() => revoke(t.id)} aria-label={`Revoke ${t.name}`}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              </li>
            ))}
          </ul>
          {revoked.length > 0 && (
            <p className="text-xs text-muted-foreground">{revoked.length} revoked token{revoked.length === 1 ? '' : 's'} hidden.</p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
