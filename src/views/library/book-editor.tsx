import { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Save, X } from 'lucide-react';
import { NOTE_KINDS, parseTags, saveNote, type LibraryNote, type NoteKind } from '@/lib/library';
import { useToast } from '@/hooks/use-toast';

/** Writing in the book: markdown on the left page, the typeset result on the right. Ctrl/Cmd+S saves, Esc cancels. */
export function BookEditor({ note, single, pageW, onCancel, onSaved }: {
  note: LibraryNote; single: boolean; pageW: number; onCancel: () => void; onSaved: (n: LibraryNote) => void;
}) {
  const { toast } = useToast();
  const [draft, setDraft] = useState({ title: note.title, body: note.body, kind: note.kind as NoteKind, tags: note.tags.join(', ') });
  const [saving, setSaving] = useState(false);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const dirty = draft.title !== note.title || draft.body !== note.body || draft.kind !== note.kind || draft.tags !== note.tags.join(', ');

  useEffect(() => { const t = setTimeout(() => bodyRef.current?.focus(), 60); return () => clearTimeout(t); }, []);

  const save = async () => {
    if (!draft.title.trim()) { toast({ variant: 'destructive', title: 'A book needs a title' }); return; }
    if (!dirty) { onCancel(); return; }
    setSaving(true);
    try {
      const n = await saveNote(note, { title: draft.title.trim(), body: draft.body, kind: draft.kind, tags: parseTags(draft.tags) });
      if (!n) { toast({ variant: 'destructive', title: 'Not saved', description: 'This note changed somewhere else (an agent?). Copy your text, reopen it and merge.' }); return; }
      onSaved(n);
    } catch (e) {
      toast({ variant: 'destructive', title: 'Save failed', description: String(e) });
    } finally { setSaving(false); }
  };
  const cancel = () => { if (!dirty || window.confirm('Discard your changes?')) onCancel(); };

  const onKey = (e: React.KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancel(); }
  };

  const field = 'w-full bg-transparent outline-none placeholder:text-[hsl(var(--paper-ink)/0.35)]';
  return (
    <div className="absolute inset-0" onKeyDown={onKey}>
      <div className="lib-page is-left flex flex-col gap-2 px-8 pb-6 pt-7" style={{ left: 0, width: pageW }}>
        <input aria-label="Title" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} placeholder="Title"
          className={`${field} font-display text-2xl leading-tight`} />
        <div className="flex items-center gap-2 border-b border-[hsl(var(--paper-ink)/0.2)] pb-2 text-[13px]">
          <select aria-label="Kind" value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value as NoteKind })}
            className="rounded border border-[hsl(var(--paper-ink)/0.25)] bg-transparent px-1 py-0.5">
            {NOTE_KINDS.map((k) => <option key={k} value={k}>{k}</option>)}
          </select>
          <input aria-label="Tags" value={draft.tags} onChange={(e) => setDraft({ ...draft, tags: e.target.value })} placeholder="tags, comma, separated" className={`${field} italic`} />
        </div>
        <textarea ref={bodyRef} aria-label="Body (markdown)" value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })}
          placeholder="Write in markdown…" spellCheck
          className={`${field} min-h-0 flex-1 resize-none font-mono text-[13px] leading-relaxed`}
          style={{ backgroundImage: 'repeating-linear-gradient(180deg, transparent 0 21px, hsl(210 40% 60% / 0.18) 21px 22px)', backgroundAttachment: 'local', lineHeight: '22px' }} />
        <div className="flex items-center gap-2 text-[13px]">
          <button type="button" onClick={save} disabled={saving} className="tactile inline-flex items-center gap-1 rounded bg-[hsl(352_44%_34%)] px-3 py-1 text-[hsl(40_50%_92%)] disabled:opacity-50">
            <Save className="h-3.5 w-3.5" />{saving ? 'Saving…' : 'Save'}
          </button>
          <button type="button" onClick={cancel} className="inline-flex items-center gap-1 rounded px-2 py-1 hover:bg-[hsl(var(--paper-ink)/0.08)]"><X className="h-3.5 w-3.5" />Cancel</button>
          <span className="ml-auto opacity-50">Ctrl+S save · Esc cancel</span>
        </div>
      </div>
      {!single && (
        <div className="lib-page is-right overflow-y-auto px-10 pb-8 pt-10" style={{ left: pageW, width: pageW }}>
          <div className="book-prose">
            <div className="blk"><div className="blk-title">{draft.title || 'Untitled'}</div><div className="blk-rule" /></div>
            <div className="blk is-flow"><ReactMarkdown remarkPlugins={[remarkGfm]}>{draft.body || '*Nothing written yet.*'}</ReactMarkdown></div>
          </div>
        </div>
      )}
    </div>
  );
}
