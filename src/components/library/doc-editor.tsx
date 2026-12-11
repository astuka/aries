// The Library's writing surface: a sheet of paper you type on, formatted as you go (headings, bold, italic, lists,
// quotes, links, scene breaks), like a Google Doc. Stored as markdown. Autosaves with compare-and-swap on the
// note version, so an agent's edit is never silently overwritten.
//
// layout 'overlay': a full-screen page over the book (portal; sized to the visible viewport so the iOS keyboard
// never covers it; Done/Save at the top). layout 'inline': inside the desk's paper sheet.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react';
import {
  Bold, Check, CheckSquare, ChevronDown, Code2, FileCode2, Heading1, Heading2, Heading3, Italic, Link2, List, ListOrdered,
  Loader2, Quote, Redo2, Save, SeparatorHorizontal, Strikethrough, Undo2, X, AlertTriangle, Pilcrow,
} from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import {
  MAX_NOTE_BODY, NOTE_KINDS, createNote, getNote, parseTags, saveNote, type LibraryNote, type NoteKind,
} from '@/lib/library';
import { useVisualViewport } from '@/views/library/touch';
import { countWords, libraryExtensions, roundTripsCleanly, tidyBlankLines } from './rich-markdown';
import { findInMarkdown, findSpot, spotFromText, type EditSpot } from './edit-spot';
import { anchorInEditor, anchorInTextarea, applyInEditor, applyInTextarea, type ViewAnchor } from './view-anchor';
import './doc-editor.css';

export type DocInit = { title?: string; body?: string; tags?: string[]; kind?: NoteKind };
type Status = 'saved' | 'dirty' | 'saving' | 'conflict' | 'error' | 'untitled';

type Props = {
  /** null = a new note (created on the first save, once it has a title). */
  note: LibraryNote | null;
  /** Start from different text (e.g. a restored revision); counts as an unsaved change. */
  init?: DocInit;
  /** Put the caret here (double-clicked text, or the page being read). */
  spot?: EditSpot | null;
  /** Where the screen was when writing started: this text goes back to the same height on screen.
   *  undefined = put `spot` near the top; null = start of the note. */
  anchor?: ViewAnchor | null;
  layout: 'overlay' | 'inline';
  onSaved: (n: LibraryNote) => void;
  /** Called after any pending save finished, with where the caret was and what was at the top of the screen
   *  (so the reader comes back showing the same text). */
  onClose: (latest: LibraryNote | null, caret?: EditSpot | null, view?: ViewAnchor | null) => void;
};

const AUTOSAVE_IDLE = 1200;
const AUTOSAVE_MAX = 8000;

export function DocEditor(props: Props) {
  const body = <DocEditorInner {...props} />;
  return props.layout === 'overlay' ? createPortal(body, document.body) : body;
}

function DocEditorInner({ note, init, spot, anchor, layout, onSaved, onClose }: Props) {
  const { toast } = useToast();
  const startBody = init?.body ?? note?.body ?? '';
  const [title, setTitle] = useState(init?.title ?? note?.title ?? '');
  const [kind, setKind] = useState<NoteKind>(init?.kind ?? note?.kind ?? 'note');
  const [tagsText, setTagsText] = useState((init?.tags ?? note?.tags ?? []).join(', '));
  // Notes the page editor can't keep exactly (raw HTML, front matter, footnotes...) open as markdown text.
  const [guard] = useState(() => roundTripsCleanly(startBody));
  const [mode, setMode] = useState<'page' | 'markdown'>(guard.ok ? 'page' : 'markdown');
  const [mdText, setMdText] = useState(startBody);
  const [status, setStatus] = useState<Status>(init ? 'dirty' : 'saved');
  const [errorText, setErrorText] = useState('');
  const [theirs, setTheirs] = useState<LibraryNote | null>(null);
  const [words, setWords] = useState(() => countWords(startBody));
  const base = useRef<LibraryNote | null>(note);
  const savedBody = useRef<string>(note?.body ?? '');
  const scroller = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const mdRef = useRef<HTMLTextAreaElement>(null);
  const vv = useVisualViewport();
  const overlay = layout === 'overlay';
  const fiction = kind === 'fiction';

  const timers = useRef<{ idle: number; max: number; words: number }>({ idle: 0, max: 0, words: 0 });
  const saving = useRef<Promise<void> | null>(null);
  const scheduleRef = useRef<() => void>(() => {});

  const editor = useEditor({
    extensions: libraryExtensions({ editor: true, placeholder: fiction ? 'Once upon a time…' : 'Start writing…' }),
    content: guard.ok ? tidyBlankLines(startBody) : '',
    contentType: 'markdown',
    immediatelyRender: true,
    shouldRerenderOnTransaction: false,
    editorProps: {
      attributes: {
        class: cn('doc-prose', fiction && 'is-novel'),
        spellcheck: 'true',
        'aria-label': 'Note text',
        autocapitalize: 'sentences',
      },
    },
    onUpdate: () => {
      scheduleRef.current();
      window.clearTimeout(timers.current.words);
      timers.current.words = window.setTimeout(() => { if (editorRef.current) setWords(editorRef.current.storage.characterCount.words()); }, 350);
    },
  });
  const editorRef = useRef<Editor | null>(editor);
  editorRef.current = editor;
  // Baseline for "changed?": the editor's own markdown of the untouched note (it may differ from the stored text in
  // escapes/blank lines only), so opening and closing a note never writes a new version.
  const baselined = useRef(false);
  if (!baselined.current && editor && note && !init) {
    baselined.current = true;
    if (guard.ok) savedBody.current = editor.getMarkdown();
  }

  const currentBody = useCallback(() => (mode === 'page' && editorRef.current ? editorRef.current.getMarkdown() : mdText), [mode, mdText]);
  const latest = useRef({ title, kind, tagsText, currentBody });
  latest.current = { title, kind, tagsText, currentBody };

  // ---- saving ----
  const doSave = useCallback(async (force?: LibraryNote): Promise<void> => {
    const { title: t, kind: k, tagsText: tg, currentBody: cb } = latest.current;
    const b = base.current;
    const bodyNow = cb();
    const tags = parseTags(tg);
    if (!t.trim()) { setStatus('untitled'); return; }
    if (bodyNow.length > MAX_NOTE_BODY) { setStatus('error'); setErrorText(`Too long to save: ${bodyNow.length.toLocaleString()} of ${MAX_NOTE_BODY.toLocaleString()} characters. Split it into two books.`); return; }
    const target = force ?? b;
    if (target && !force && t.trim() === target.title && k === target.kind && tags.join(',') === target.tags.join(',') && bodyNow === savedBody.current) {
      setStatus('saved'); return;
    }
    setStatus('saving');
    try {
      let n: LibraryNote | null;
      if (!target) n = await createNote({ title: t.trim(), body: bodyNow, kind: k, tags });
      else n = await saveNote(target, { title: t.trim(), body: bodyNow, kind: k, tags });
      if (!n) {
        // Someone (an agent, another tab) saved a newer version first: stop and ask.
        const fresh = b ? await getNote(b.id).catch(() => null) : null;
        setTheirs(fresh);
        setStatus('conflict');
        return;
      }
      base.current = n; savedBody.current = bodyNow; setTheirs(null);
      onSaved(n);
      // Typed more while the request was in flight? Then it's still dirty.
      const again = latest.current;
      const stillSame = again.currentBody() === bodyNow && again.title.trim() === n.title && again.kind === n.kind && parseTags(again.tagsText).join(',') === n.tags.join(',');
      setStatus(stillSame ? 'saved' : 'dirty');
      if (!stillSame) scheduleRef.current();
    } catch (e) {
      setStatus('error');
      const msg = String(e instanceof Error ? e.message : e);
      setErrorText(/403|Forbidden|<html/i.test(msg) ? 'The server firewall refused this text (it sometimes blocks code samples). Your text is still here; try again, or remove the code sample.' : msg);
    }
  }, [onSaved]);

  const save = useCallback(async (force?: LibraryNote) => {
    window.clearTimeout(timers.current.idle); window.clearTimeout(timers.current.max);
    timers.current.idle = 0; timers.current.max = 0;
    while (saving.current) await saving.current;
    const p = doSave(force).finally(() => { saving.current = null; });
    saving.current = p;
    await p;
  }, [doSave]);

  const statusRef = useRef(status); statusRef.current = status;
  const schedule = useCallback(() => {
    if (statusRef.current === 'conflict') return;
    setStatus((s) => (s === 'saving' ? s : 'dirty'));
    window.clearTimeout(timers.current.idle);
    timers.current.idle = window.setTimeout(() => { save(); }, AUTOSAVE_IDLE);
    if (!timers.current.max) timers.current.max = window.setTimeout(() => { timers.current.max = 0; save(); }, AUTOSAVE_MAX);
  }, [save]);
  scheduleRef.current = schedule;
  useEffect(() => () => { window.clearTimeout(timers.current.idle); window.clearTimeout(timers.current.max); window.clearTimeout(timers.current.words); }, []);

  // Leaving the page with unsaved text: let the browser warn.
  useEffect(() => {
    const onBefore = (e: BeforeUnloadEvent) => { if (statusRef.current !== 'saved') { e.preventDefault(); } };
    window.addEventListener('beforeunload', onBefore);
    return () => window.removeEventListener('beforeunload', onBefore);
  }, []);

  // Where the caret is now, as text around it (the reader turns to that page after Done).
  const modeRef = useRef(mode); modeRef.current = mode;
  const caretSpot = (): EditSpot | null => {
    try {
      if (modeRef.current === 'markdown') {
        const ta = mdRef.current; if (!ta) return null;
        return spotFromText(ta.value, ta.selectionStart ?? 0);
      }
      const ed = editorRef.current; if (!ed) return null;
      const { doc } = ed.state; const from = ed.state.selection.from;
      const text = doc.textBetween(0, doc.content.size, ' ', ' ');
      return spotFromText(text, doc.textBetween(0, from, ' ', ' ').length);
    } catch { return null; }
  };
  // What's at the top of the screen now (the reader shows the same text after Done).
  const scrollEl = (): HTMLElement | null => {
    if (layout === 'overlay') return scroller.current;
    const el = modeRef.current === 'page' ? editorRef.current?.view.dom : mdRef.current;
    return (el?.closest('[data-doc-scroll]') as HTMLElement | null) ?? null;
  };
  // The place we were opened at (or switched to) and the scroll offsets that show it: if you never scroll,
  // Done hands back that exact place, so the reader returns to exactly the page you came from.
  const placed = useRef<{ anchor: ViewAnchor | null; sc: number; ta: number; mode: 'page' | 'markdown' } | null>(null);
  const notePlaced = (a: ViewAnchor | null) => {
    placed.current = { anchor: a, sc: scrollEl()?.scrollTop ?? 0, ta: mdRef.current?.scrollTop ?? 0, mode: modeRef.current };
  };
  const viewAnchor = (): ViewAnchor | null => {
    const p = placed.current;
    if (p && p.mode === modeRef.current && Math.abs((scrollEl()?.scrollTop ?? 0) - p.sc) < 2 && Math.abs((mdRef.current?.scrollTop ?? 0) - p.ta) < 2) return p.anchor;
    try {
      const sc = scrollEl();
      if (modeRef.current === 'markdown') return mdRef.current ? anchorInTextarea(mdRef.current, sc) : null;
      const ed = editorRef.current;
      return ed && sc ? anchorInEditor(ed, sc) : null;
    } catch { return null; }
  };

  const close = useCallback(async () => {
    await save();
    const s = statusRef.current;
    if (s === 'conflict' || s === 'error') {
      if (!window.confirm(s === 'conflict' ? 'This note changed elsewhere and your edits are not saved. Close anyway and lose them?' : 'Your last changes could not be saved. Close anyway and lose them?')) return;
    } else if (s === 'untitled' && (latest.current.currentBody().trim() || base.current)) {
      if (!window.confirm('A book needs a title to be saved. Close without saving?')) { titleRef.current?.focus(); return; }
    }
    onClose(base.current, caretSpot(), viewAnchor());
  }, [save, onClose]); // eslint-disable-line react-hooks/exhaustive-deps

  const keepMine = async () => { if (theirs) await save(theirs); };
  const loadTheirs = () => {
    if (!theirs) return;
    base.current = theirs; savedBody.current = theirs.body;
    setTitle(theirs.title); setKind(theirs.kind); setTagsText(theirs.tags.join(', '));
    const g = roundTripsCleanly(theirs.body);
    if (mode === 'page' && g.ok) editorRef.current?.commands.setContent(tidyBlankLines(theirs.body), { contentType: 'markdown', emitUpdate: false });
    else { setMdText(theirs.body); setMode('markdown'); }
    setWords(countWords(theirs.body));
    setTheirs(null); setStatus('saved');
  };

  // ---- page <-> markdown mode ----
  // Switching keeps the same text at the top of the screen.
  const keepPlace = useRef<ViewAnchor | null | undefined>(undefined);
  const toMarkdown = () => {
    if (mode === 'markdown') return;
    keepPlace.current = viewAnchor();
    setMdText(editorRef.current?.getMarkdown() ?? mdText);
    setMode('markdown');
  };
  const toPage = () => {
    if (mode === 'page') return;
    const g = roundTripsCleanly(mdText);
    if (!g.ok && !window.confirm('Some of this markdown (raw HTML, front matter, footnotes or images) has no place on the page and would be changed. Switch anyway?')) return;
    keepPlace.current = viewAnchor();
    editorRef.current?.commands.setContent(tidyBlankLines(mdText), { contentType: 'markdown', emitUpdate: false });
    setMode('page');
    // "Switch anyway" accepted a change to the stored text: save it, or the note keeps reopening as markdown.
    if (!g.ok) scheduleRef.current();
  };
  useLayoutEffect(() => {
    const a = keepPlace.current;
    if (a === undefined) return;
    keepPlace.current = undefined;
    const sc = scrollEl();
    if (mode === 'markdown') {
      const ta = mdRef.current; if (!ta) return;
      ta.focus({ preventScroll: true });
      applyInTextarea(ta, sc, a);
    } else {
      const ed = editorRef.current; if (!ed || !sc) return;
      ed.commands.focus(undefined, { scrollIntoView: false });
      applyInEditor(ed, sc, a);
    }
    notePlaced(a);
  }, [mode]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- put the caret where the reader double-clicked (inside the opening gesture, so iOS shows the keyboard) ----
  // The screen doesn't move: the text that was at the top (or the double-clicked line) stays where it was.
  useLayoutEffect(() => {
    const ed = editorRef.current;
    const place: ViewAnchor | null = anchor !== undefined ? anchor : spot ? { spot, y: null } : null;
    const sc = scrollEl();
    if (mode !== 'page' || !ed) {
      if (!title.trim()) { titleRef.current?.focus(); return; }
      const ta = mdRef.current; if (!ta) return;
      const at = spot ? findInMarkdown(ta.value, spot) : null;
      ta.focus({ preventScroll: true });
      if (at != null) ta.setSelectionRange(at, at);
      const apply = () => { applyInTextarea(ta, sc, place); notePlaced(place); };
      apply(); requestAnimationFrame(apply);
      return;
    }
    if (!note && !title.trim()) { titleRef.current?.focus(); return; }
    const pos = spot ? findSpot(ed.state.doc, spot) : null;
    if (pos != null) ed.commands.setTextSelection(pos); else ed.commands.setTextSelection(1);
    ed.commands.focus(undefined, { scrollIntoView: false });
    if (!sc) return;
    // Once now (no flash of the wrong place), once after the next layout (fonts, images) to correct it.
    const apply = () => { try { applyInEditor(ed, sc, place); } catch { /* not laid out */ } notePlaced(place); };
    apply(); requestAnimationFrame(apply);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The on-screen keyboard (iPhone/iPad) came up over the caret: lift just that line above it.
  const hadKeyboard = useRef(false);
  useEffect(() => {
    const up = vv.keyboard > 0;
    if (up && !hadKeyboard.current) {
      const sc = scrollEl(); const ed = editorRef.current;
      if (sc && ed && modeRef.current === 'page') {
        try {
          const c = ed.view.coordsAtPos(ed.state.selection.from);
          const bottom = sc.getBoundingClientRect().bottom;
          if (c.bottom > bottom - 16) sc.scrollTop += c.bottom - bottom + 48;
        } catch { /* not laid out */ }
      }
    }
    hadKeyboard.current = up;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vv.keyboard]);

  // ---- keys: Ctrl/Cmd+S saves, Esc closes (saving first), Ctrl/Cmd+K link ----
  const [linkOpen, setLinkOpen] = useState(false);
  // A window listener, not onKeyDown on the sheet: after a banner button disappears focus falls back to <body>.
  const keyState = useRef({ save, close, mode, linkOpen });
  keyState.current = { save, close, mode, linkOpen };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = keyState.current;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 's') { e.preventDefault(); k.save(); }
      else if (mod && e.key.toLowerCase() === 'k' && k.mode === 'page') { e.preventDefault(); setLinkOpen(true); }
      else if (e.key === 'Escape' && !e.defaultPrevented) {
        e.preventDefault();
        if (k.linkOpen) setLinkOpen(false); else k.close();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const meta = (
    <div className="doc-meta">
      <input ref={titleRef} aria-label="Title" value={title} placeholder={fiction ? 'Title of the story' : 'Title'} enterKeyHint="next"
        onChange={(e) => { setTitle(e.target.value); schedule(); }}
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return;
          e.preventDefault();
          // Synchronous focus (the focus command waits a frame; fast typists would keep typing into the title).
          const ed = editorRef.current;
          if (mode === 'page' && ed) { ed.commands.setTextSelection(1); ed.view.focus(); } else mdRef.current?.focus();
        }}
        className="doc-title" />
      <div className="doc-meta-row">
        <label className="doc-chip">
          <span className="sr-only">Kind</span>
          <select aria-label="Kind" value={kind} onChange={(e) => { setKind(e.target.value as NoteKind); schedule(); }} className="lib-t16">
            {NOTE_KINDS.map((k) => <option key={k} value={k}>{k}</option>)}
          </select>
          <ChevronDown className="pointer-events-none h-3 w-3 opacity-60" />
        </label>
        <input aria-label="Tags" value={tagsText} placeholder="tags, comma, separated" autoCapitalize="none" autoCorrect="off"
          onChange={(e) => { setTagsText(e.target.value); schedule(); }} className="doc-tags lib-t16" />
      </div>
    </div>
  );

  const banner = status === 'conflict' ? (
    <div className="doc-banner is-conflict" role="alert">
      <AlertTriangle className="h-4 w-4 shrink-0" />
      <span className="min-w-0 flex-1">Changed elsewhere{theirs ? ` (v${theirs.version}${theirs.updated_by ? ` by ${theirs.updated_by}` : ''})` : ''} while you were writing. Autosave paused.</span>
      <button type="button" onClick={keepMine} disabled={!theirs}>Keep mine</button>
      <button type="button" onClick={loadTheirs} disabled={!theirs}>Load theirs</button>
    </div>
  ) : status === 'error' ? (
    <div className="doc-banner is-error" role="alert">
      <AlertTriangle className="h-4 w-4 shrink-0" /><span className="min-w-0 flex-1">{errorText || 'Not saved.'}</span>
      <button type="button" onClick={() => save()}>Retry</button>
    </div>
  ) : !guard.ok && mode === 'markdown' && !init ? (
    <div className="doc-banner is-info">
      <FileCode2 className="h-4 w-4 shrink-0" />
      <span className="min-w-0 flex-1">This note uses markdown the page can't show exactly (HTML, front matter, footnotes or images), so it opened as markdown to keep every character.</span>
    </div>
  ) : null;

  const page = mode === 'page'
    ? <EditorContent editor={editor} className="doc-content" />
    : (
      <textarea ref={mdRef} aria-label="Markdown" value={mdText} spellCheck
        onChange={(e) => { setMdText(e.target.value); setWords(countWords(e.target.value)); schedule(); }}
        className="doc-markdown lib-t16" placeholder="Write in markdown…" />
    );

  const statusChip = <SaveStatus status={status} words={words} />;

  if (!overlay) {
    return (
      <div className="doc-inline" data-doc-editor>
        <div className="doc-inline-bar">
          <Toolbar editor={editor} mode={mode} onMarkdown={toMarkdown} onPage={toPage} linkOpen={linkOpen} setLinkOpen={setLinkOpen} compact />
          <div className="ml-auto flex items-center gap-2">
            {statusChip}
            <button type="button" className="doc-done" onClick={close}><Check className="h-4 w-4" />Done</button>
          </div>
        </div>
        {banner}
        <div className={cn('doc-inline-page', fiction && 'is-novel')}>
          {meta}
          {page}
        </div>
      </div>
    );
  }

  return (
    <div data-view="library" data-doc-editor className="lib-root doc-overlay" role="dialog" aria-label={`Writing ${title || 'a new book'}`}
      style={{ top: vv.top, height: vv.height }}>
      <div className="doc-topbar" style={{ paddingTop: 'max(8px, env(safe-area-inset-top))' }}>
        <button type="button" className="doc-done" onClick={close} title="Done (Esc) — saves first"><Check className="h-4 w-4" />Done</button>
        <div className="doc-topbar-title font-display">{title || 'Untitled'}</div>
        {statusChip}
        <button type="button" className="doc-save" onClick={() => save()} disabled={status === 'saving'} title="Save now (Ctrl/Cmd+S)">
          {status === 'saving' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}<span className="hidden sm:inline">Save</span>
        </button>
      </div>
      <div className="doc-toolbar-wrap">
        <Toolbar editor={editor} mode={mode} onMarkdown={toMarkdown} onPage={toPage} linkOpen={linkOpen} setLinkOpen={setLinkOpen} />
      </div>
      {banner}
      <div ref={scroller} className="doc-scroll" data-doc-scroll style={{ paddingBottom: vv.keyboard > 0 ? 24 : 'max(32px, env(safe-area-inset-bottom))' }}>
        <div className={cn('doc-page', fiction && 'is-novel')}>
          {meta}
          {page}
        </div>
      </div>
    </div>
  );
}

function SaveStatus({ status, words }: { status: Status; words: number }) {
  const label = status === 'saved' ? 'Saved' : status === 'saving' ? 'Saving…' : status === 'dirty' ? 'Editing' : status === 'conflict' ? 'Not saved: changed elsewhere' : status === 'untitled' ? 'Needs a title' : 'Not saved';
  return (
    <span className={cn('doc-status', `is-${status}`)} aria-live="polite">
      <span className="doc-status-dot" />{label}<span className="opacity-60"> · {words.toLocaleString()} words</span>
    </span>
  );
}

// ---------------- toolbar ----------------
type ToolbarProps = {
  editor: Editor | null; mode: 'page' | 'markdown'; onMarkdown: () => void; onPage: () => void;
  linkOpen: boolean; setLinkOpen: (v: boolean) => void; compact?: boolean;
};

function Toolbar({ editor, mode, onMarkdown, onPage, linkOpen, setLinkOpen, compact }: ToolbarProps) {
  const st = useEditorState({
    editor,
    selector: ({ editor: e }) => (e ? {
      bold: e.isActive('bold'), italic: e.isActive('italic'), strike: e.isActive('strike'), code: e.isActive('code'),
      h1: e.isActive('heading', { level: 1 }), h2: e.isActive('heading', { level: 2 }), h3: e.isActive('heading', { level: 3 }),
      bullet: e.isActive('bulletList'), ordered: e.isActive('orderedList'), task: e.isActive('taskList'), quote: e.isActive('blockquote'),
      link: e.isActive('link'), href: (e.getAttributes('link').href as string | undefined) ?? '',
      undo: e.can().undo(), redo: e.can().redo(),
    } : null),
  });
  const page = mode === 'page' && !!editor && !!st;
  const run = (f: (c: ReturnType<Editor['chain']>) => ReturnType<Editor['chain']>) => () => { if (editor) f(editor.chain().focus()).run(); };
  const style = !st ? 'p' : st.h1 ? 'h1' : st.h2 ? 'h2' : st.h3 ? 'h3' : 'p';
  const setStyle = (v: string) => {
    if (!editor) return;
    const c = editor.chain().focus();
    if (v === 'p') c.setParagraph().run(); else c.setHeading({ level: Number(v.slice(1)) as 1 | 2 | 3 }).run();
  };
  // Buttons keep the editor's selection (pointerdown preventDefault): iOS would otherwise blur it and drop the keyboard.
  return (
    <div className={cn('doc-toolbar', compact && 'is-compact')} role="toolbar" aria-label="Formatting">
      {page && st ? (
        <>
          <TB label="Undo (Ctrl+Z)" onClick={run((c) => c.undo())} disabled={!st.undo}><Undo2 /></TB>
          <TB label="Redo (Ctrl+Shift+Z)" onClick={run((c) => c.redo())} disabled={!st.redo}><Redo2 /></TB>
          <Sep />
          <label className="doc-style" title="Paragraph style">
            <span className="sr-only">Paragraph style</span>
            <select value={style} onChange={(e) => setStyle(e.target.value)} className="lib-t16" aria-label="Paragraph style">
              <option value="p">Normal text</option>
              <option value="h1">Chapter (H1)</option>
              <option value="h2">Heading 2</option>
              <option value="h3">Heading 3</option>
            </select>
            <ChevronDown className="pointer-events-none h-3 w-3 opacity-60" />
          </label>
          <span className="doc-tb-quick">
            <TB label="Heading 1 (Ctrl+Alt+1)" onClick={run((c) => c.toggleHeading({ level: 1 }))} active={st.h1}><Heading1 /></TB>
            <TB label="Heading 2 (Ctrl+Alt+2)" onClick={run((c) => c.toggleHeading({ level: 2 }))} active={st.h2}><Heading2 /></TB>
            <TB label="Heading 3 (Ctrl+Alt+3)" onClick={run((c) => c.toggleHeading({ level: 3 }))} active={st.h3}><Heading3 /></TB>
          </span>
          <Sep />
          <TB label="Bold (Ctrl+B)" onClick={run((c) => c.toggleBold())} active={st.bold}><Bold /></TB>
          <TB label="Italic (Ctrl+I)" onClick={run((c) => c.toggleItalic())} active={st.italic}><Italic /></TB>
          <TB label="Strikethrough (Ctrl+Shift+S)" onClick={run((c) => c.toggleStrike())} active={st.strike}><Strikethrough /></TB>
          <TB label="Link (Ctrl+K)" onClick={() => setLinkOpen(!linkOpen)} active={st.link || linkOpen}><Link2 /></TB>
          <Sep />
          <TB label="Bulleted list" onClick={run((c) => c.toggleBulletList())} active={st.bullet}><List /></TB>
          <TB label="Numbered list" onClick={run((c) => c.toggleOrderedList())} active={st.ordered}><ListOrdered /></TB>
          <TB label="Checklist" onClick={run((c) => c.toggleTaskList())} active={st.task}><CheckSquare /></TB>
          <TB label="Quote" onClick={run((c) => c.toggleBlockquote())} active={st.quote}><Quote /></TB>
          <TB label="Inline code" onClick={run((c) => c.toggleCode())} active={st.code} className="doc-tb-extra"><Code2 /></TB>
          <TB label="Scene break" onClick={run((c) => c.setHorizontalRule())}><SeparatorHorizontal /></TB>
          <Sep />
          <TB label="Edit as markdown" onClick={onMarkdown}><FileCode2 /></TB>
          {linkOpen && editor && <LinkBox editor={editor} href={st.href} onDone={() => setLinkOpen(false)} />}
        </>
      ) : (
        <>
          <span className="doc-tb-note">Markdown</span>
          <TB label="Back to the page (formatted)" onClick={onPage}><Pilcrow /></TB>
        </>
      )}
    </div>
  );
}

function TB({ label, onClick, active, disabled, children, className }: { label: string; onClick: () => void; active?: boolean; disabled?: boolean; children: React.ReactNode; className?: string }) {
  return (
    <button type="button" aria-label={label} title={label} aria-pressed={active} disabled={disabled}
      onPointerDown={(e) => e.preventDefault()} onClick={onClick}
      className={cn('doc-tb', active && 'is-active', className)}>
      {children}
    </button>
  );
}
const Sep = () => <span className="doc-tb-sep" aria-hidden />;

function LinkBox({ editor, href, onDone }: { editor: Editor; href: string; onDone: () => void }) {
  const [url, setUrl] = useState(href);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { ref.current?.focus(); ref.current?.select(); }, []);
  const apply = () => {
    const u = url.trim();
    const c = editor.chain().focus().extendMarkRange('link');
    if (!u) c.unsetLink().run();
    else {
      const safe = /^(https?:|mailto:|\/|#)/i.test(u) ? u : /^[\w.-]+\.[a-z]{2,}/i.test(u) ? `https://${u}` : u;
      if (/^\s*(javascript|data|vbscript):/i.test(safe)) { onDone(); return; }
      if (editor.state.selection.empty && !editor.isActive('link')) {
        editor.chain().focus().insertContent({ type: 'text', text: u, marks: [{ type: 'link', attrs: { href: safe } }] }).run();
      } else c.setLink({ href: safe }).run();
    }
    onDone();
  };
  return (
    <div className="doc-linkbox" onMouseDown={(e) => e.stopPropagation()}>
      <input ref={ref} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Paste or type a link" type="url" inputMode="url" autoCapitalize="none"
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); apply(); } if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onDone(); } }}
        className="lib-t16" aria-label="Link address" />
      <button type="button" onClick={apply}>Apply</button>
      {href && <button type="button" onClick={() => { editor.chain().focus().extendMarkRange('link').unsetLink().run(); onDone(); }}><X className="h-3.5 w-3.5" /></button>}
    </div>
  );
}
