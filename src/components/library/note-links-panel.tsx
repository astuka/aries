import { useEffect, useMemo, useState } from 'react';
import { CheckSquare, ExternalLink, FileText, GitBranch, Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useNoteLinks } from '@/hooks/use-note-links';
import { useTodos } from '@/hooks/use-todos';
import { useSkillTree } from '@/hooks/use-skill-tree';
import { useToast } from '@/hooks/use-toast';
import { addLink, removeLink, searchLibrary, type LibraryHit, type LinkTarget } from '@/lib/library';
import { noteLink, viewLink } from '@/lib/app-nav';

const ICON = { todo: CheckSquare, node: GitBranch, note: FileText, url: ExternalLink } as const;

// "Linked" (what this note is about) + "Linked from" (notes pointing here), with a basic add form.
export function NoteLinksPanel({ noteId }: { noteId: string }) {
  const { links, reload } = useNoteLinks();
  const { todos } = useTodos();
  const { nodes } = useSkillTree();
  const { toast } = useToast();
  const [adding, setAdding] = useState(false);
  const [type, setType] = useState<LinkTarget>('todo');
  const [target, setTarget] = useState('');
  const [notes, setNotes] = useState<LibraryHit[]>([]);

  useEffect(() => { if (adding && type === 'note') searchLibrary('', null, null).then(setNotes).catch(() => setNotes([])); }, [adding, type]);

  const outgoing = links.filter((l) => l.note_id === noteId);
  const incoming = links.filter((l) => l.target_type === 'note' && l.target_id === noteId && l.note);

  const label = (t: LinkTarget, id: string) => {
    if (t === 'todo') return todos.find((x) => x.id === id)?.title ?? '(deleted todo)';
    if (t === 'node') return nodes[id]?.label ?? '(deleted node)';
    if (t === 'note') return links.find((l) => l.note_id === id)?.note?.title ?? notes.find((n) => n.id === id)?.title ?? 'note';
    return id;
  };
  // Real links: plain click navigates in-app, middle/Ctrl+click or "Open in new tab" opens a browser tab.
  const linkTo = (t: LinkTarget, id: string) => {
    if (t === 'todo') return viewLink('tasks', { todo: id });
    if (t === 'node') return viewLink('tree', { node: id });
    if (t === 'note') return noteLink(id);
    return { href: id, target: '_blank', rel: 'noopener noreferrer' };
  };

  const options = useMemo(() => {
    if (type === 'todo') return todos.filter((t) => !t.completed).map((t) => ({ id: t.id, label: t.title }));
    if (type === 'node') return Object.values(nodes).map((n) => ({ id: n.id, label: n.label })).sort((a, b) => a.label.localeCompare(b.label));
    if (type === 'note') return notes.filter((n) => n.id !== noteId).map((n) => ({ id: n.id, label: n.title }));
    return [];
  }, [type, todos, nodes, notes, noteId]);

  const submit = async () => {
    let id = target.trim();
    if (!id) return;
    if (type === 'url') {
      try { const u = new URL(id); if (!['http:', 'https:'].includes(u.protocol)) throw new Error(); id = u.toString(); }
      catch { toast({ variant: 'destructive', title: 'Not a web address' }); return; }
    }
    try { await addLink(noteId, type, id); reload(); setTarget(''); setAdding(false); }
    catch (e) { toast({ variant: 'destructive', title: 'Link failed', description: String(e) }); }
  };

  return (
    <div className="mt-8 border-t border-[hsl(var(--paper-edge))] pt-4 text-sm">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-xs font-semibold uppercase tracking-[0.15em] font-display text-[hsl(var(--paper-ink)/0.6)]">Linked</h2>
        <Button size="sm" variant="ghost" className="pointer-coarse:h-11" onClick={() => setAdding(!adding)}><Plus className="mr-1 h-3 w-3" />Link</Button>
      </div>
      {adding && (
        <div className="mb-3 flex flex-wrap gap-2 sm:flex-nowrap">
          <select aria-label="Link type" value={type} onChange={(e) => { setType(e.target.value as LinkTarget); setTarget(''); }}
            className="h-9 rounded border border-[hsl(var(--paper-edge))] bg-transparent px-2 text-sm pointer-coarse:h-11 pointer-coarse:text-base">
            <option value="todo">Task</option><option value="node">Tree node</option><option value="note">Note</option><option value="url">URL</option>
          </select>
          {type === 'url' ? (
            <Input aria-label="URL" placeholder="https://…" type="url" autoCapitalize="none" className="min-w-0 flex-1 pointer-coarse:h-11 pointer-coarse:text-base!" value={target} onChange={(e) => setTarget(e.target.value)} />
          ) : (
            <select aria-label="Link target" value={target} onChange={(e) => setTarget(e.target.value)}
              className="h-9 min-w-0 flex-1 rounded border border-[hsl(var(--paper-edge))] bg-transparent px-2 text-sm pointer-coarse:h-11 pointer-coarse:text-base">
              <option value="">Choose…</option>
              {options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
            </select>
          )}
          <Button size="sm" className="pointer-coarse:h-11" onClick={submit}>Add</Button>
        </div>
      )}
      {outgoing.length === 0 && !adding && <p className="text-xs text-[hsl(var(--paper-ink)/0.5)]">Nothing linked yet.</p>}
      <ul className="space-y-1">
        {outgoing.map((l) => {
          const Icon = ICON[l.target_type];
          return (
            <li key={l.id} className="group flex min-h-8 items-center gap-2 pointer-coarse:min-h-11">
              <Icon className="h-3.5 w-3.5 shrink-0 text-[hsl(var(--paper-ink)/0.5)]" />
              <a {...linkTo(l.target_type, l.target_id)} className="truncate text-left text-[hsl(352_44%_34%)] hover:underline">
                {label(l.target_type, l.target_id)}
              </a>
              <button type="button" aria-label="Remove link" onClick={async () => { await removeLink(l.id); reload(); }}
                className="ml-auto p-1 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:p-2.5 [@media(hover:none)]:opacity-100"><X className="h-3.5 w-3.5 text-[hsl(var(--paper-ink)/0.5)] hover:text-red-700" /></button>
            </li>
          );
        })}
      </ul>
      {incoming.length > 0 && (
        <>
          <h2 className="mb-2 mt-4 text-xs font-semibold uppercase tracking-[0.15em] font-display text-[hsl(var(--paper-ink)/0.6)]">Linked from</h2>
          <ul className="space-y-1">
            {incoming.map((l) => (
              <li key={l.id} className="flex min-h-8 items-center gap-2 pointer-coarse:min-h-11">
                <FileText className="h-3.5 w-3.5 shrink-0 text-[hsl(var(--paper-ink)/0.5)]" />
                <a {...noteLink(l.note_id)} className="truncate text-left text-[hsl(352_44%_34%)] hover:underline">{l.note!.title}</a>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
