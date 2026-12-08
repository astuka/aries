import { useCallback, useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { formatDistanceToNow } from 'date-fns';
import { Archive, ArchiveRestore, BookOpen, Pencil, Pin, PinOff, Plus, Save, Trash2, X } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import { NoteLinksPanel } from './note-links-panel';
import { NoteRevisionsPanel } from './note-revisions-panel';
import {
  NOTE_KINDS, createNote, deleteNote, getNote, listTags, parseTags, saveNote, searchLibrary, subscribeToNotes,
  type LibraryHit, type LibraryNote, type NoteKind,
} from '@/lib/library';

type Props = {
  /** Open note (the parent keeps it in ?note=). */
  noteId: string | null;
  onOpenNote: (id: string | null) => void;
  /** Search text comes from the Library's always-visible search field. */
  query: string;
  /** "Read it as a book" from the desk. */
  onRead?: (note: LibraryNote) => void;
};

// Desk mode: the fast practical path. List + filters on the left, read/edit on the right, history and links below.
export function LibraryView({ noteId, onOpenNote, query, onRead }: Props) {
  const { toast } = useToast();
  const [kind, setKind] = useState<NoteKind | null>(null);
  const [tag, setTag] = useState<string | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [hits, setHits] = useState<LibraryHit[]>([]);
  const [tags, setTags] = useState<string[]>([]);
  const [selected, setSelected] = useState<LibraryNote | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({ title: '', body: '', kind: 'note' as NoteKind, tags: '' });
  const [loading, setLoading] = useState(true);
  const selectedId = useRef<string | null>(null);
  selectedId.current = selected?.id ?? null;
  const editingRef = useRef(false);
  editingRef.current = editing;

  const refresh = useCallback(async () => {
    try {
      const [h, t] = await Promise.all([searchLibrary(query, kind, tag, showArchived), listTags()]);
      setHits(h);
      setTags(t);
    } catch (e) {
      toast({ variant: 'destructive', title: 'Library', description: String(e) });
    } finally {
      setLoading(false);
    }
  }, [query, kind, tag, showArchived, toast]);

  useEffect(() => {
    const id = setTimeout(refresh, 200);
    return () => clearTimeout(id);
  }, [refresh]);

  // Live: agents write notes too. Refresh the list, and the open note unless it's being edited.
  useEffect(() => subscribeToNotes(() => {
    refresh();
    if (selectedId.current && !editingRef.current) getNote(selectedId.current).then(setSelected).catch(() => setSelected(null));
  }), [refresh]);

  // Follow the parent's open note.
  useEffect(() => {
    if (!noteId) { if (!editingRef.current) setSelected(null); return; }
    if (noteId === selectedId.current) return;
    setEditing(false);
    getNote(noteId).then(setSelected).catch(() => toast({ variant: 'destructive', title: 'Note not found' }));
  }, [noteId, toast]);

  const startEdit = useCallback((n: LibraryNote | null) => {
    setDraft(n ? { title: n.title, body: n.body, kind: n.kind, tags: n.tags.join(', ') } : { title: '', body: '', kind: 'note', tags: '' });
    if (!n) { setSelected(null); onOpenNote(null); }
    setEditing(true);
  }, [onOpenNote]);

  // E edits the open note (when not typing somewhere).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const a = document.activeElement as HTMLElement | null;
      if (a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT')) return;
      if ((e.key === 'e' || e.key === 'E') && !e.metaKey && !e.ctrlKey && !e.altKey && selected && !editing) { e.preventDefault(); startEdit(selected); }
      if (e.key === 'Escape' && editing) { e.preventDefault(); setEditing(false); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selected, editing, startEdit]);

  const save = async () => {
    if (!draft.title.trim()) { toast({ variant: 'destructive', title: 'A note needs a title' }); return; }
    const fields = { title: draft.title.trim(), body: draft.body, kind: draft.kind, tags: parseTags(draft.tags) };
    try {
      if (!selected) {
        const n = await createNote(fields);
        setSelected(n);
        onOpenNote(n.id);
      } else {
        const n = await saveNote(selected, fields);
        if (!n) {
          toast({ variant: 'destructive', title: 'Not saved', description: 'This note changed somewhere else (an agent?). Copy your text, reopen it and merge.' });
          return;
        }
        setSelected(n);
      }
      setEditing(false);
      refresh();
    } catch (e) {
      toast({ variant: 'destructive', title: 'Save failed', description: String(e) });
    }
  };

  const toggle = async (patch: Parameters<typeof saveNote>[1]) => {
    if (!selected) return;
    const n = await saveNote(selected, patch);
    if (n) { setSelected(n); refresh(); } else toast({ variant: 'destructive', title: 'Changed elsewhere; reopen the note' });
  };

  const remove = async () => {
    if (!selected || !window.confirm(`Delete "${selected.title}" and its history? Archive keeps it instead.`)) return;
    await deleteNote(selected.id);
    setSelected(null);
    onOpenNote(null);
    refresh();
  };

  const chip = (on: boolean) => cn('rounded px-2 py-0.5 transition-colors', on ? 'bg-view-accent text-[hsl(40_50%_94%)]' : 'bg-secondary text-muted-foreground hover:text-foreground');

  return (
    <div className="flex h-full gap-4 overflow-hidden px-4 pb-4 pt-3 md:px-6">
      {/* List */}
      <aside className="flex w-80 shrink-0 flex-col gap-2 overflow-hidden">
        <div className="flex items-center gap-2">
          <div className="flex flex-1 flex-wrap gap-1 text-xs">
            {[null, ...NOTE_KINDS].map((k) => (
              <button key={k ?? 'all'} type="button" onClick={() => setKind(k)} className={chip(kind === k)}>{k ?? 'all'}</button>
            ))}
            <button type="button" onClick={() => setShowArchived(!showArchived)} className={chip(showArchived)}>archived</button>
          </div>
          <Button size="icon" variant="outline" aria-label="New note" title="New note" onClick={() => startEdit(null)}><Plus className="h-4 w-4" /></Button>
        </div>
        {tags.length > 0 && (
          <div className="flex max-h-20 flex-wrap gap-1 overflow-y-auto text-xs">
            {tags.map((t) => (
              <button key={t} type="button" onClick={() => setTag(tag === t ? null : t)}
                className={cn('rounded-full border px-2', tag === t ? 'border-view-accent view-accent' : 'border-border text-muted-foreground hover:text-foreground')}>
                #{t}
              </button>
            ))}
          </div>
        )}
        <div className="text-xs text-muted-foreground">{loading ? 'Loading…' : `${hits.length}${hits.length === 100 ? '+' : ''} note${hits.length === 1 ? '' : 's'}`}</div>
        <ul className="flex-1 space-y-1 overflow-y-auto pr-1">
          {hits.map((h) => (
            <li key={h.id}>
              <button type="button" onClick={() => { setEditing(false); onOpenNote(h.id); }}
                className={cn('w-full rounded border px-3 py-2 text-left transition-colors', selected?.id === h.id ? 'border-view-accent bg-card' : 'border-transparent hover:bg-card/70', h.archived && 'opacity-50')}>
                <div className="flex items-center gap-1 text-sm font-medium text-foreground">
                  {h.pinned && <Pin className="h-3 w-3 shrink-0 text-primary" />}
                  <span className="truncate">{h.title}</span>
                </div>
                <div className="mt-0.5 flex gap-2 text-[11px] text-muted-foreground">
                  <span>{h.kind}</span>
                  <span>{formatDistanceToNow(new Date(h.updated_at), { addSuffix: true })}</span>
                  {h.tags.slice(0, 3).map((t) => <span key={t}>#{t}</span>)}
                </div>
                {query && h.snippet && <div className="mt-1 line-clamp-2 text-xs text-muted-foreground">{h.snippet.replace(/\*\*/g, '')}</div>}
              </button>
            </li>
          ))}
        </ul>
      </aside>

      {/* Reader / editor on a sheet of paper */}
      <section className="paper flex-1 overflow-y-auto rounded-md p-6 md:p-8">
        {editing ? (
          <div className="mx-auto flex max-w-3xl flex-col gap-3">
            <Input aria-label="Title" placeholder="Title" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} className="border-[hsl(var(--paper-edge))] bg-transparent font-display text-lg text-[hsl(var(--paper-ink))]" />
            <div className="flex gap-2">
              <select aria-label="Kind" value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value as NoteKind })}
                className="rounded border border-[hsl(var(--paper-edge))] bg-transparent px-2 text-sm">
                {NOTE_KINDS.map((k) => <option key={k} value={k}>{k}</option>)}
              </select>
              <Input aria-label="Tags" placeholder="tags, comma, separated" value={draft.tags} onChange={(e) => setDraft({ ...draft, tags: e.target.value })} className="border-[hsl(var(--paper-edge))] bg-transparent text-[hsl(var(--paper-ink))]" />
            </div>
            <Textarea aria-label="Body (markdown)" placeholder="Markdown…" value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })}
              onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(); } }}
              className="min-h-[50vh] border-[hsl(var(--paper-edge))] bg-[hsl(40_40%_93%)] font-mono text-sm text-[hsl(var(--paper-ink))]" />
            <div className="flex gap-2">
              <Button onClick={save} className="bg-view-accent text-[hsl(40_50%_94%)] hover:opacity-90"><Save className="mr-1 h-4 w-4" />Save</Button>
              <Button variant="ghost" onClick={() => setEditing(false)} className="text-[hsl(var(--paper-ink))]"><X className="mr-1 h-4 w-4" />Cancel</Button>
            </div>
          </div>
        ) : selected ? (
          <article className="mx-auto max-w-3xl">
            <div className="mb-1 flex items-start justify-between gap-4">
              <h1 className="font-display text-2xl text-[hsl(var(--paper-ink))]">{selected.title}</h1>
              <div className="flex shrink-0 gap-1 text-[hsl(var(--paper-ink))]">
                {onRead && <Button size="icon" variant="ghost" aria-label="Read as a book" title="Read as a book" onClick={() => onRead(selected)}><BookOpen className="h-4 w-4" /></Button>}
                <Button size="icon" variant="ghost" aria-label="Edit" title="Edit (E)" onClick={() => startEdit(selected)}><Pencil className="h-4 w-4" /></Button>
                <Button size="icon" variant="ghost" aria-label={selected.pinned ? 'Unpin' : 'Pin'} onClick={() => toggle({ pinned: !selected.pinned })}>
                  {selected.pinned ? <PinOff className="h-4 w-4" /> : <Pin className="h-4 w-4" />}
                </Button>
                <Button size="icon" variant="ghost" aria-label={selected.archived_at ? 'Unarchive' : 'Archive'} onClick={() => toggle({ archived_at: selected.archived_at ? null : new Date().toISOString() })}>
                  {selected.archived_at ? <ArchiveRestore className="h-4 w-4" /> : <Archive className="h-4 w-4" />}
                </Button>
                <Button size="icon" variant="ghost" aria-label="Delete" onClick={remove}><Trash2 className="h-4 w-4" /></Button>
              </div>
            </div>
            <div className="mb-6 flex flex-wrap gap-2 text-xs text-[hsl(var(--paper-ink)/0.65)]">
              <span>{selected.kind}</span>
              {selected.slug && <span>/{selected.slug}</span>}
              <span>v{selected.version}</span>
              <span>updated {formatDistanceToNow(new Date(selected.updated_at), { addSuffix: true })}{selected.updated_by ? ` by ${selected.updated_by}` : ''}</span>
              {selected.tags.map((t) => <span key={t} className="text-[hsl(352_44%_36%)]">#{t}</span>)}
              {selected.visibility === 'public' && <span className="text-emerald-700">public</span>}
              {selected.archived_at && <span className="text-amber-700">archived</span>}
            </div>
            <div className="book-prose is-flow">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{selected.body || '*Empty note.*'}</ReactMarkdown>
            </div>
            <NoteLinksPanel noteId={selected.id} />
            <NoteRevisionsPanel note={selected} onRestore={(r) => { setDraft({ title: r.title, body: r.body, kind: selected.kind, tags: r.tags.join(', ') }); setEditing(true); }} />
          </article>
        ) : (
          <div className="flex h-full items-center justify-center font-display text-sm text-[hsl(var(--paper-ink)/0.55)]">Pick a note, or + to write one.</div>
        )}
      </section>
    </div>
  );
}
