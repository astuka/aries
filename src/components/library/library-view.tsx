import { useCallback, useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { formatDistanceToNow } from 'date-fns';
import { Archive, ArchiveRestore, BookOpen, ChevronLeft, Pencil, Pin, PinOff, Plus, Save, Trash2, X } from 'lucide-react';
import { useMedia } from '@/views/library/touch';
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
  // Phones: list and note stack (one at a time); the note's links and history become tabs.
  const phone = useMedia('(max-width: 767px)');
  const [pane, setPane] = useState<'note' | 'links' | 'history'>('note');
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

  useEffect(() => { setPane('note'); }, [selected?.id]);
  const showDetail = editing || !!selected;
  const back = () => { setEditing(false); setSelected(null); onOpenNote(null); };
  const iconBtn = 'pointer-coarse:h-11 pointer-coarse:w-11';
  const field16 = 'pointer-coarse:text-base!';

  const chip = (on: boolean) => cn('rounded px-2 py-0.5 transition-colors pointer-coarse:px-3 pointer-coarse:py-1.5', on ? 'bg-view-accent text-[hsl(40_50%_94%)]' : 'bg-secondary text-muted-foreground hover:text-foreground');

  return (
    <div className="flex h-full gap-4 overflow-hidden px-3 pt-3 md:px-6" style={{ paddingBottom: 'calc(12px + var(--paper-bottom, 0px))' }}>
      {/* List */}
      <aside className={cn('flex-col gap-2 overflow-hidden', phone ? (showDetail ? 'hidden' : 'flex w-full') : 'flex w-80 shrink-0')}>
        <div className="flex items-center gap-2">
          <div className="flex flex-1 flex-wrap gap-1 text-xs">
            {[null, ...NOTE_KINDS].map((k) => (
              <button key={k ?? 'all'} type="button" onClick={() => setKind(k)} className={chip(kind === k)}>{k ?? 'all'}</button>
            ))}
            <button type="button" onClick={() => setShowArchived(!showArchived)} className={chip(showArchived)}>archived</button>
          </div>
          <Button size="icon" variant="outline" aria-label="New note" title="New note" className={iconBtn} onClick={() => startEdit(null)}><Plus className="h-4 w-4" /></Button>
        </div>
        {tags.length > 0 && (
          <div className="flex max-h-20 flex-wrap gap-1 overflow-y-auto text-xs">
            {tags.map((t) => (
              <button key={t} type="button" onClick={() => setTag(tag === t ? null : t)}
                className={cn('rounded-full border px-2 pointer-coarse:px-3 pointer-coarse:py-1', tag === t ? 'border-view-accent view-accent' : 'border-border text-muted-foreground hover:text-foreground')}>
                #{t}
              </button>
            ))}
          </div>
        )}
        <div className="text-xs text-muted-foreground">{loading ? 'Loading…' : `${hits.length}${hits.length === 100 ? '+' : ''} note${hits.length === 1 ? '' : 's'}`}</div>
        <ul className="flex-1 space-y-1 overflow-y-auto overscroll-contain pr-1">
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
      <section className={cn('paper min-w-0 flex-1 flex-col overflow-hidden rounded-md', phone && !showDetail ? 'hidden' : 'flex')}>
        {phone && showDetail && (
          <div className="flex shrink-0 items-center gap-1 border-b border-[hsl(var(--paper-edge))] px-2 py-1.5 text-[hsl(var(--paper-ink))]">
            <Button variant="ghost" onClick={back} className="h-11 px-2 text-[hsl(var(--paper-ink))]"><ChevronLeft className="mr-0.5 h-5 w-5" />Notes</Button>
            {selected && !editing && (
              <div role="tablist" aria-label="Note sections" className="ml-auto flex rounded-md border border-[hsl(var(--paper-edge))] p-0.5 text-sm">
                {(['note', 'links', 'history'] as const).map((k) => (
                  <button key={k} type="button" role="tab" aria-selected={pane === k} onClick={() => setPane(k)}
                    className={cn('h-10 rounded px-3 capitalize', pane === k ? 'bg-view-accent text-[hsl(40_50%_94%)]' : 'text-[hsl(var(--paper-ink)/0.7)]')}>{k}</button>
                ))}
              </div>
            )}
          </div>
        )}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6 md:p-8">
        {editing ? (
          <div className="mx-auto flex max-w-3xl flex-col gap-3">
            <Input aria-label="Title" placeholder="Title" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} className={cn('border-[hsl(var(--paper-edge))] bg-transparent font-display text-lg text-[hsl(var(--paper-ink))]', field16)} />
            <div className="flex gap-2">
              <select aria-label="Kind" value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value as NoteKind })}
                className={cn('rounded border border-[hsl(var(--paper-edge))] bg-transparent px-2 text-sm', field16)}>
                {NOTE_KINDS.map((k) => <option key={k} value={k}>{k}</option>)}
              </select>
              <Input aria-label="Tags" placeholder="tags, comma, separated" autoCapitalize="none" value={draft.tags} onChange={(e) => setDraft({ ...draft, tags: e.target.value })} className={cn('border-[hsl(var(--paper-edge))] bg-transparent text-[hsl(var(--paper-ink))]', field16)} />
            </div>
            <Textarea aria-label="Body (markdown)" placeholder="Markdown…" value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })}
              onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(); } }}
              className={cn('min-h-[50vh] border-[hsl(var(--paper-edge))] bg-[hsl(40_40%_93%)] font-mono text-sm text-[hsl(var(--paper-ink))]', field16, phone && 'min-h-[40dvh]')} />
            {/* On touch the buttons sit on top (sticky), so the on-screen keyboard can't hide them. */}
            <div className="flex gap-2 pointer-coarse:sticky pointer-coarse:top-0 pointer-coarse:z-10 pointer-coarse:order-first pointer-coarse:-mx-1 pointer-coarse:bg-[hsl(var(--paper))] pointer-coarse:px-1 pointer-coarse:py-1">
              <Button onClick={save} className="bg-view-accent text-[hsl(40_50%_94%)] hover:opacity-90 pointer-coarse:h-11"><Save className="mr-1 h-4 w-4" />Save</Button>
              <Button variant="ghost" onClick={() => setEditing(false)} className="text-[hsl(var(--paper-ink))] pointer-coarse:h-11"><X className="mr-1 h-4 w-4" />Cancel</Button>
            </div>
          </div>
        ) : selected ? (
          <article className="mx-auto max-w-3xl">
            <div className="mb-1 flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
              <h1 className="min-w-0 break-words font-display text-2xl text-[hsl(var(--paper-ink))]">{selected.title}</h1>
              <div className="flex shrink-0 gap-1 text-[hsl(var(--paper-ink))]">
                {onRead && <Button size="icon" variant="ghost" className={iconBtn} aria-label="Read as a book" title="Read as a book" onClick={() => onRead(selected)}><BookOpen className="h-4 w-4" /></Button>}
                <Button size="icon" variant="ghost" className={iconBtn} aria-label="Edit" title="Edit (E)" onClick={() => startEdit(selected)}><Pencil className="h-4 w-4" /></Button>
                <Button size="icon" variant="ghost" className={iconBtn} aria-label={selected.pinned ? 'Unpin' : 'Pin'} onClick={() => toggle({ pinned: !selected.pinned })}>
                  {selected.pinned ? <PinOff className="h-4 w-4" /> : <Pin className="h-4 w-4" />}
                </Button>
                <Button size="icon" variant="ghost" className={iconBtn} aria-label={selected.archived_at ? 'Unarchive' : 'Archive'} onClick={() => toggle({ archived_at: selected.archived_at ? null : new Date().toISOString() })}>
                  {selected.archived_at ? <ArchiveRestore className="h-4 w-4" /> : <Archive className="h-4 w-4" />}
                </Button>
                <Button size="icon" variant="ghost" className={iconBtn} aria-label="Delete" onClick={remove}><Trash2 className="h-4 w-4" /></Button>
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
            {(!phone || pane === 'note') && (
              <div className="book-prose is-flow">
                <ReactMarkdown remarkPlugins={[remarkGfm]}>{selected.body || '*Empty note.*'}</ReactMarkdown>
              </div>
            )}
            {(!phone || pane === 'links') && <NoteLinksPanel noteId={selected.id} />}
            {(!phone || pane === 'history') && (
              <NoteRevisionsPanel key={phone ? 'tab' : 'inline'} note={selected} defaultOpen={phone}
                onRestore={(r) => { setDraft({ title: r.title, body: r.body, kind: selected.kind, tags: r.tags.join(', ') }); setEditing(true); }} />
            )}
          </article>
        ) : (
          <div className="flex h-full items-center justify-center font-display text-sm text-[hsl(var(--paper-ink)/0.55)]">Pick a note, or + to write one.</div>
        )}
        </div>
      </section>
    </div>
  );
}
