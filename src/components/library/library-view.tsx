import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { formatDistanceToNow } from 'date-fns';
import { Archive, ArchiveRestore, Pencil, Pin, PinOff, Plus, Save, Search, Trash2, X } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import { NAV_EVENT, currentParam } from '@/lib/app-nav';
import { NoteLinksPanel } from './note-links-panel';
import {
  NOTE_KINDS, createNote, deleteNote, getNote, listTags, parseTags, saveNote, searchLibrary, subscribeToNotes,
  type LibraryHit, type LibraryNote, type NoteKind,
} from '@/lib/library';

// Basic Library: search + filters on the left, read/edit on the right. Styling comes later.
export function LibraryView() {
  const { toast } = useToast();
  const [query, setQuery] = useState('');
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
  const editingRef = useRef(false);
  editingRef.current = editing;

  const open = async (id: string) => {
    setEditing(false);
    try { setSelected(await getNote(id)); } catch { toast({ variant: 'destructive', title: 'Note not found' }); }
    const url = new URL(window.location.href);
    url.searchParams.set('note', id);
    window.history.replaceState(null, '', url);
  };

  // ?note=<id> opens that note (links from tasks / tree nodes navigate here).
  useEffect(() => {
    const fromUrl = () => { const id = currentParam('note'); if (id && id !== selectedId.current) open(id); };
    fromUrl();
    window.addEventListener(NAV_EVENT, fromUrl);
    return () => window.removeEventListener(NAV_EVENT, fromUrl);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const startEdit = (n: LibraryNote | null) => {
    setDraft(n ? { title: n.title, body: n.body, kind: n.kind, tags: n.tags.join(', ') } : { title: '', body: '', kind: 'note', tags: '' });
    if (!n) setSelected(null);
    setEditing(true);
  };

  const save = async () => {
    if (!draft.title.trim()) { toast({ variant: 'destructive', title: 'A note needs a title' }); return; }
    const fields = { title: draft.title.trim(), body: draft.body, kind: draft.kind, tags: parseTags(draft.tags) };
    try {
      if (!selected) {
        const n = await createNote(fields);
        setSelected(n);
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
    refresh();
  };

  const counts = useMemo(() => hits.length, [hits]);

  return (
    <div className="flex h-full gap-4 overflow-hidden px-4 pb-4 pt-16 md:px-6">
      {/* List */}
      <aside className="flex w-80 shrink-0 flex-col gap-2 overflow-hidden">
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-2 top-2.5 h-4 w-4 text-slate-500" />
            <Input aria-label="Search the Library" placeholder="Search the Library" value={query} onChange={(e) => setQuery(e.target.value)} className="pl-8" />
          </div>
          <Button size="icon" variant="outline" aria-label="New note" onClick={() => startEdit(null)}><Plus className="h-4 w-4" /></Button>
        </div>
        <div className="flex flex-wrap gap-1 text-xs">
          {[null, ...NOTE_KINDS].map((k) => (
            <button key={k ?? 'all'} type="button" onClick={() => setKind(k)}
              className={cn('rounded px-2 py-0.5', kind === k ? 'bg-slate-600 text-white' : 'bg-slate-800 text-slate-400 hover:text-white')}>
              {k ?? 'all'}
            </button>
          ))}
          <button type="button" onClick={() => setShowArchived(!showArchived)}
            className={cn('rounded px-2 py-0.5', showArchived ? 'bg-slate-600 text-white' : 'bg-slate-800 text-slate-400 hover:text-white')}>
            archived
          </button>
        </div>
        {tags.length > 0 && (
          <div className="flex max-h-20 flex-wrap gap-1 overflow-y-auto text-xs">
            {tags.map((t) => (
              <button key={t} type="button" onClick={() => setTag(tag === t ? null : t)}
                className={cn('rounded-full border px-2', tag === t ? 'border-sky-400 text-sky-300' : 'border-slate-700 text-slate-400 hover:text-white')}>
                #{t}
              </button>
            ))}
          </div>
        )}
        <div className="text-xs text-slate-500">{loading ? 'Loading…' : `${counts} note${counts === 1 ? '' : 's'}`}</div>
        <ul className="flex-1 space-y-1 overflow-y-auto pr-1">
          {hits.map((h) => (
            <li key={h.id}>
              <button type="button" onClick={() => open(h.id)}
                className={cn('w-full rounded border px-3 py-2 text-left', selected?.id === h.id ? 'border-sky-500 bg-slate-800' : 'border-slate-800 hover:bg-slate-800/60', h.archived && 'opacity-50')}>
                <div className="flex items-center gap-1 text-sm font-medium text-slate-100">
                  {h.pinned && <Pin className="h-3 w-3 shrink-0 text-amber-400" />}
                  <span className="truncate">{h.title}</span>
                </div>
                <div className="mt-0.5 flex gap-2 text-[11px] text-slate-500">
                  <span>{h.kind}</span>
                  <span>{formatDistanceToNow(new Date(h.updated_at), { addSuffix: true })}</span>
                  {h.tags.slice(0, 3).map((t) => <span key={t}>#{t}</span>)}
                </div>
                {query && h.snippet && <div className="mt-1 line-clamp-2 text-xs text-slate-400">{h.snippet.replace(/\*\*/g, '')}</div>}
              </button>
            </li>
          ))}
        </ul>
      </aside>

      {/* Reader / editor */}
      <section className="flex-1 overflow-y-auto rounded border border-slate-800 bg-slate-900/60 p-6">
        {editing ? (
          <div className="mx-auto flex max-w-3xl flex-col gap-3">
            <Input aria-label="Title" placeholder="Title" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} className="text-lg" />
            <div className="flex gap-2">
              <select aria-label="Kind" value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value as NoteKind })}
                className="rounded border border-slate-700 bg-slate-900 px-2 text-sm">
                {NOTE_KINDS.map((k) => <option key={k} value={k}>{k}</option>)}
              </select>
              <Input aria-label="Tags" placeholder="tags, comma, separated" value={draft.tags} onChange={(e) => setDraft({ ...draft, tags: e.target.value })} />
            </div>
            <Textarea aria-label="Body (markdown)" placeholder="Markdown…" value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} className="min-h-[50vh] font-mono text-sm" />
            <div className="flex gap-2">
              <Button onClick={save}><Save className="mr-1 h-4 w-4" />Save</Button>
              <Button variant="ghost" onClick={() => setEditing(false)}><X className="mr-1 h-4 w-4" />Cancel</Button>
            </div>
          </div>
        ) : selected ? (
          <article className="mx-auto max-w-3xl">
            <div className="mb-1 flex items-start justify-between gap-4">
              <h1 className="text-2xl font-semibold text-slate-100">{selected.title}</h1>
              <div className="flex shrink-0 gap-1">
                <Button size="icon" variant="ghost" aria-label="Edit" onClick={() => startEdit(selected)}><Pencil className="h-4 w-4" /></Button>
                <Button size="icon" variant="ghost" aria-label={selected.pinned ? 'Unpin' : 'Pin'} onClick={() => toggle({ pinned: !selected.pinned })}>
                  {selected.pinned ? <PinOff className="h-4 w-4" /> : <Pin className="h-4 w-4" />}
                </Button>
                <Button size="icon" variant="ghost" aria-label={selected.archived_at ? 'Unarchive' : 'Archive'} onClick={() => toggle({ archived_at: selected.archived_at ? null : new Date().toISOString() })}>
                  {selected.archived_at ? <ArchiveRestore className="h-4 w-4" /> : <Archive className="h-4 w-4" />}
                </Button>
                <Button size="icon" variant="ghost" aria-label="Delete" onClick={remove}><Trash2 className="h-4 w-4" /></Button>
              </div>
            </div>
            <div className="mb-6 flex flex-wrap gap-2 text-xs text-slate-500">
              <span>{selected.kind}</span>
              {selected.slug && <span>/{selected.slug}</span>}
              <span>v{selected.version}</span>
              <span>updated {formatDistanceToNow(new Date(selected.updated_at), { addSuffix: true })}{selected.updated_by ? ` by ${selected.updated_by}` : ''}</span>
              {selected.tags.map((t) => <span key={t} className="text-sky-400">#{t}</span>)}
              {selected.visibility === 'public' && <span className="text-emerald-400">public</span>}
              {selected.archived_at && <span className="text-amber-400">archived</span>}
            </div>
            <div className="library-markdown space-y-3 text-sm leading-relaxed text-slate-200">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{selected.body || '*Empty note.*'}</ReactMarkdown>
            </div>
            <NoteLinksPanel noteId={selected.id} />
          </article>
        ) : (
          <div className="flex h-full items-center justify-center text-sm text-slate-500">Pick a note, or + to write one.</div>
        )}
      </section>
    </div>
  );
}
