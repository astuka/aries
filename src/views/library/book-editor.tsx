import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Eye, PencilLine, Save, X } from 'lucide-react';
import { NOTE_KINDS, parseTags, saveNote, type LibraryNote, type NoteKind } from '@/lib/library';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import { useMedia, useVisualViewport } from './touch';

type EditorProps = { note: LibraryNote; onCancel: () => void; onSaved: (n: LibraryNote) => void };

function useDraft({ note, onCancel, onSaved }: EditorProps) {
  const { toast } = useToast();
  const [draft, setDraft] = useState({ title: note.title, body: note.body, kind: note.kind as NoteKind, tags: note.tags.join(', ') });
  const [saving, setSaving] = useState(false);
  const dirty = draft.title !== note.title || draft.body !== note.body || draft.kind !== note.kind || draft.tags !== note.tags.join(', ');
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
  return { draft, setDraft, saving, save, cancel, onKey };
}

const field = 'w-full bg-transparent outline-none placeholder:text-[hsl(var(--paper-ink)/0.35)]';
const ruled = (h: number) => ({ backgroundImage: `repeating-linear-gradient(180deg, transparent 0 ${h - 1}px, hsl(210 40% 60% / 0.18) ${h - 1}px ${h}px)`, backgroundAttachment: 'local', lineHeight: `${h}px` }) as const;

/**
 * Writing in the book. Desktop: markdown on the left page, the typeset result on the right; Ctrl/Cmd+S saves, Esc
 * cancels. Phones / iPads (`sheet`): a paper sheet sized to the visible viewport (so the iOS keyboard never covers
 * it) with Save/Cancel at the TOP; Write/Preview as tabs when narrow, side by side when wide.
 */
export function BookEditor({ note, single, pageW, sheet, onCancel, onSaved }: EditorProps & { single: boolean; pageW: number; sheet?: boolean }) {
  if (sheet) return createPortal(<SheetEditor note={note} onCancel={onCancel} onSaved={onSaved} />, document.body);
  return <InBookEditor note={note} single={single} pageW={pageW} onCancel={onCancel} onSaved={onSaved} />;
}

function InBookEditor({ note, single, pageW, onCancel, onSaved }: EditorProps & { single: boolean; pageW: number }) {
  const { draft, setDraft, saving, save, cancel, onKey } = useDraft({ note, onCancel, onSaved });
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { const t = setTimeout(() => bodyRef.current?.focus(), 60); return () => clearTimeout(t); }, []);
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
          className={`${field} min-h-0 flex-1 resize-none font-mono text-[13px] leading-relaxed`} style={ruled(22)} />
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
          <Preview title={draft.title} body={draft.body} />
        </div>
      )}
    </div>
  );
}

function Preview({ title, body }: { title: string; body: string }) {
  return (
    <div className="book-prose">
      <div className="blk"><div className="blk-title">{title || 'Untitled'}</div><div className="blk-rule" /></div>
      <div className="blk is-flow"><ReactMarkdown remarkPlugins={[remarkGfm]}>{body || '*Nothing written yet.*'}</ReactMarkdown></div>
    </div>
  );
}

function SheetEditor({ note, onCancel, onSaved }: EditorProps) {
  const { draft, setDraft, saving, save, cancel, onKey } = useDraft({ note, onCancel, onSaved });
  const vv = useVisualViewport();
  const wide = useMedia('(min-width: 760px)');
  const [tab, setTab] = useState<'write' | 'preview'>('write');
  const btn = 'tactile inline-flex h-11 items-center gap-1.5 rounded-full px-4 text-sm';
  const showWrite = wide || tab === 'write';
  const showPreview = wide || tab === 'preview';
  return (
    <div data-view="library" className="lib-root fixed inset-x-0 z-[80] flex flex-col" style={{ top: vv.top, height: vv.height }} onKeyDown={onKey}
      role="dialog" aria-label={`Editing ${note.title}`}>
      <div className="lib-reader-bg absolute inset-0" />
      {/* Toolbar on top: stays visible above the on-screen keyboard. */}
      <div className="relative flex shrink-0 items-center gap-2 px-3 pb-2" style={{ paddingTop: 'max(8px, env(safe-area-inset-top))' }}>
        <button type="button" onClick={cancel} className={cn(btn, 'border border-[hsl(var(--brass)/0.45)] bg-[hsl(28_30%_12%/0.85)] text-[hsl(var(--brass))]')}><X className="h-4 w-4" />Cancel</button>
        {!wide && (
          <div role="tablist" aria-label="Editor view" className="mx-auto flex h-11 rounded-full border border-[hsl(var(--brass)/0.45)] bg-[hsl(26_30%_9%)] p-1">
            {([['write', 'Write', PencilLine], ['preview', 'Preview', Eye]] as const).map(([id, label, Icon]) => (
              <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
                className={cn('inline-flex items-center gap-1.5 rounded-full px-3 text-sm', tab === id ? 'bg-[hsl(var(--brass))] text-[hsl(30_30%_10%)]' : 'text-[hsl(var(--brass)/0.85)]')}>
                <Icon className="h-4 w-4" />{label}
              </button>
            ))}
          </div>
        )}
        <button type="button" onClick={save} disabled={saving} className={cn(btn, 'ml-auto bg-[hsl(352_44%_34%)] font-semibold text-[hsl(40_50%_92%)] disabled:opacity-50')}>
          <Save className="h-4 w-4" />{saving ? 'Saving…' : 'Save'}
        </button>
      </div>
      <div className="relative mx-auto flex min-h-0 w-full max-w-5xl flex-1 gap-3 px-2" style={{ paddingBottom: vv.keyboard > 0 ? 6 : 'max(8px, env(safe-area-inset-bottom))' }}>
        {showWrite && (
          <div className="lib-sheet-paper flex min-w-0 flex-1 flex-col gap-2 rounded-[4px] px-4 pb-3 pt-3">
            <input aria-label="Title" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} placeholder="Title" enterKeyHint="next"
              className={`${field} font-display text-2xl leading-tight`} />
            <div className="flex items-center gap-2 border-b border-[hsl(var(--paper-ink)/0.2)] pb-2">
              <select aria-label="Kind" value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value as NoteKind })}
                className="lib-t16 h-10 rounded border border-[hsl(var(--paper-ink)/0.25)] bg-transparent px-2">
                {NOTE_KINDS.map((k) => <option key={k} value={k}>{k}</option>)}
              </select>
              <input aria-label="Tags" value={draft.tags} onChange={(e) => setDraft({ ...draft, tags: e.target.value })} placeholder="tags, comma, separated"
                autoCapitalize="none" className={`${field} lib-t16 h-10 italic`} />
            </div>
            <textarea aria-label="Body (markdown)" value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })}
              placeholder="Write in markdown…" spellCheck
              className={`${field} lib-t16 min-h-0 flex-1 resize-none overscroll-contain font-mono text-[16px]`} style={ruled(24)} />
          </div>
        )}
        {showPreview && (
          <div className="lib-sheet-paper min-w-0 flex-1 overflow-y-auto overscroll-contain rounded-[4px] px-5 pb-6 pt-5">
            <Preview title={draft.title} body={draft.body} />
          </div>
        )}
      </div>
    </div>
  );
}
