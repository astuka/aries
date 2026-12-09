import { useEffect, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { formatDistanceToNow } from 'date-fns';
import { History, RotateCcw } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import type { LibraryNote } from '@/lib/library';
import { cn } from '@/lib/utils';

export type NoteRevision = { id: number; version: number; title: string; body: string; tags: string[]; edited_by: string | null; edited_at: string };

/** Earlier versions (note_revisions, written by the notes trigger on every title/body/tags edit). */
export function NoteRevisionsPanel({ note, onRestore, defaultOpen = false }: { note: LibraryNote; onRestore: (r: NoteRevision) => void; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const [revs, setRevs] = useState<NoteRevision[] | null>(null);
  const [shown, setShown] = useState<number | null>(null);

  useEffect(() => { setRevs(null); setShown(null); }, [note.id, note.version]);
  useEffect(() => {
    if (!open || revs) return;
    supabase.from('note_revisions').select('id,version,title,body,tags,edited_by,edited_at').eq('note_id', note.id).order('version', { ascending: false }).limit(50)
      .then(({ data, error }) => setRevs(error ? [] : (data as NoteRevision[])));
  }, [open, revs, note.id]);

  const view = revs?.find((r) => r.id === shown);
  return (
    <div className="mt-6 border-t border-[hsl(var(--paper-edge))] pt-4 text-sm">
      <button type="button" onClick={() => setOpen(!open)} className="flex min-h-8 items-center gap-1.5 font-display text-xs uppercase pointer-coarse:min-h-11 tracking-[0.15em] text-[hsl(var(--paper-ink)/0.6)] hover:text-[hsl(var(--paper-ink))]">
        <History className="h-3.5 w-3.5" /> History {note.version > 1 ? `(${note.version - 1} earlier)` : ''}
      </button>
      {open && (
        <div className="mt-2">
          {!revs && <p className="text-xs text-[hsl(var(--paper-ink)/0.5)]">Loading…</p>}
          {revs?.length === 0 && <p className="text-xs text-[hsl(var(--paper-ink)/0.5)]">No earlier versions.</p>}
          <ul className="space-y-0.5">
            {revs?.map((r) => (
              <li key={r.id}>
                <button type="button" onClick={() => setShown(shown === r.id ? null : r.id)}
                  className={cn('flex w-full gap-2 rounded px-2 py-1 text-left text-xs pointer-coarse:py-3 hover:bg-[hsl(var(--paper-ink)/0.06)]', shown === r.id && 'bg-[hsl(var(--paper-ink)/0.08)]')}>
                  <span className="font-mono">v{r.version}</span>
                  <span className="min-w-0 flex-1 truncate">{r.title}</span>
                  <span className="ml-auto max-w-[60%] shrink-0 truncate opacity-60">{formatDistanceToNow(new Date(r.edited_at), { addSuffix: true })}{r.edited_by ? ` · ${r.edited_by}` : ''}</span>
                </button>
              </li>
            ))}
          </ul>
          {view && (
            <div className="mt-2 rounded border border-dashed border-[hsl(var(--paper-edge))] p-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="font-display">v{view.version}: {view.title}</span>
                <button type="button" onClick={() => onRestore(view)} className="inline-flex items-center gap-1 text-xs text-[hsl(352_44%_34%)] hover:underline pointer-coarse:min-h-11 pointer-coarse:px-2">
                  <RotateCcw className="h-3 w-3" /> Restore into editor
                </button>
              </div>
              <div className="book-prose is-flow max-h-72 overflow-y-auto text-[14px]"><ReactMarkdown remarkPlugins={[remarkGfm]}>{view.body || '*Empty.*'}</ReactMarkdown></div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
