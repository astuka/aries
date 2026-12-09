// Library view: a wooden bookcase you pull books from, a reading desk, books with turnable pages,
// and a fast "desk mode" (list + editor + history + links) for practical work.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { BookPlus, LayoutList, Library as LibraryIcon, Search, Tags, Shapes, X } from 'lucide-react';
import { LibraryView as DeskLibrary } from '@/components/library/library-view';
import { useToast } from '@/hooks/use-toast';
import { NAV_EVENT, currentParam } from '@/lib/app-nav';
import { NOTE_KINDS, createNote, searchLibrary, subscribeToNotes, type LibraryNote, type NoteKind } from '@/lib/library';
import { cn } from '@/lib/utils';
import { useCoarse } from './touch';
import { Bookcase, type GroupBy } from './bookcase';
import { Reader } from './reader';
import { bookLook } from './book-style';
import { CoverFace } from './book-art';
import { loadShelfNotes, pushRecent, recentIds, resolveNote, spineTitle, SHELF_LABEL } from './data';
import './library.css';

type Mode = 'shelf' | 'desk';
type Open = { note: LibraryNote; fromRect: DOMRect | null; edit: boolean; key: number };

function useStored<T extends string>(key: string, initial: T, allowed: readonly T[]): [T, (v: T) => void] {
  const [v, setV] = useState<T>(() => { const s = localStorage.getItem(key) as T | null; return s && allowed.includes(s) ? s : initial; });
  const set = useCallback((x: T) => { setV(x); try { localStorage.setItem(key, x); } catch { /* ignore */ } }, [key]);
  return [v, set];
}

function setNoteParam(id: string | null) {
  const url = new URL(window.location.href);
  if (id) url.searchParams.set('note', id); else url.searchParams.delete('note');
  window.history.replaceState(null, '', url);
}

const isTyping = () => {
  const a = document.activeElement as HTMLElement | null;
  return !!a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT' || a.isContentEditable);
};

export function LibraryView() {
  const { toast } = useToast();
  const [notes, setNotes] = useState<LibraryNote[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [mode, setMode] = useStored<Mode>('aries.library.mode', 'shelf', ['shelf', 'desk']);
  const [groupBy, setGroupBy] = useStored<GroupBy>('aries.library.group', 'kind', ['kind', 'tag']);
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<string[] | null>(null);
  const [open, setOpen] = useState<Open | null>(null);
  const [deskId, setDeskId] = useState<string | null>(null);
  const [overDesk, setOverDesk] = useState(false);
  const [recent, setRecent] = useState<string[]>(recentIds);
  const [blank, setBlank] = useState(false);
  const deskRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  // ---- data ----
  const reload = useCallback(() => loadShelfNotes().then((n) => { setNotes(n); setLoaded(true); }).catch((e) => toast({ variant: 'destructive', title: 'Library', description: String(e) })), [toast]);
  useEffect(() => { reload(); }, [reload]);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | null = null;
    // While the page editor is open it autosaves every few seconds: don't refetch the whole shelf (bodies included)
    // on each of our own saves; saved() already updates the open book, and the next change after it closes reloads.
    const later = () => { if (document.querySelector('[data-doc-editor]')) { t = setTimeout(later, 3000); return; } reload(); };
    return subscribeToNotes(() => { if (t) clearTimeout(t); t = setTimeout(later, 400); });
  }, [reload]);

  // ---- search (the existing ranked full-text search) ----
  useEffect(() => {
    const q = query.trim();
    if (!q) { setHits(null); return; }
    const t = setTimeout(() => {
      searchLibrary(q, null, null)
        .then((h) => setHits([...h].sort((a, b) => ((b as { rank?: number }).rank ?? 0) - ((a as { rank?: number }).rank ?? 0)).map((x) => x.id)))
        .catch(() => setHits([]));
    }, 180);
    return () => clearTimeout(t);
  }, [query]);
  const hitSet = useMemo(() => (hits ? new Set(hits) : null), [hits]);
  const byId = useMemo(() => new Map(notes.map((n) => [n.id, n])), [notes]);
  const topHit = hits?.find((id) => byId.has(id)) ?? null;

  // ---- open / close ----
  const openBook = useCallback((note: LibraryNote, fromRect: DOMRect | null, edit = false) => {
    setOpen({ note, fromRect, edit, key: Date.now() });
    setRecent(pushRecent(note.id));
    setNoteParam(note.id);
  }, []);
  const closed = useCallback(() => { setOpen(null); setNoteParam(null); }, []);
  const rectFor = (id: string) => document.querySelector<HTMLElement>(`[data-book-id="${CSS.escape(id)}"]`)?.getBoundingClientRect() ?? null;

  // ---- ?note=<id|slug> deep links (also when another view calls openNote while we're mounted) ----
  const latest = useRef({ notes, mode, open });
  latest.current = { notes, mode, open };
  useEffect(() => {
    if (!loaded) return;
    const follow = async () => {
      const ref = currentParam('note');
      if (!ref) return;
      const { notes: shelf, mode: m, open: o } = latest.current;
      if (o && (o.note.id === ref || o.note.slug === ref)) return;
      const n = await resolveNote(ref, shelf);
      if (!n) { toast({ variant: 'destructive', title: 'Note not found', description: ref }); setNoteParam(null); return; }
      if (m === 'desk') { setDeskId(n.id); setNoteParam(n.id); }
      else openBook(n, rectFor(n.id));
    };
    follow();
    window.addEventListener(NAV_EVENT, follow);
    return () => window.removeEventListener(NAV_EVENT, follow);
  }, [loaded, openBook, toast]);

  // ---- keyboard: / search, Enter top hit, Esc clears ----
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === '/' && !isTyping() && !e.metaKey && !e.ctrlKey) { e.preventDefault(); searchRef.current?.focus(); searchRef.current?.select(); }
      else if (e.key === 'n' && !isTyping() && !open && mode === 'shelf' && !e.metaKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); setBlank(true); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, mode]);

  const onSearchKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') { e.preventDefault(); if (query) setQuery(''); else searchRef.current?.blur(); }
    else if (e.key === 'Enter' && topHit) {
      e.preventDefault();
      const n = byId.get(topHit)!;
      searchRef.current?.blur();
      if (mode === 'desk') { setDeskId(n.id); setNoteParam(n.id); }
      else openBook(n, rectFor(n.id) ?? searchRef.current?.getBoundingClientRect() ?? null);
    }
  };

  const saved = useCallback((n: LibraryNote) => {
    setNotes((all) => (all.some((x) => x.id === n.id) ? all.map((x) => (x.id === n.id ? n : x)) : [...all, n]));
    setOpen((o) => (o && o.note.id === n.id ? { ...o, note: n } : o));
  }, []);

  const toDesk = (n: LibraryNote | null) => {
    setOpen(null);
    setMode('desk');
    setDeskId(n?.id ?? null);
    setNoteParam(n?.id ?? null);
  };
  const toShelf = () => { setMode('shelf'); setNoteParam(null); };

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const n of notes) c[n.kind] = (c[n.kind] ?? 0) + 1;
    return c;
  }, [notes]);

  return (
    <div data-view="library" className="lib-root workshop-surface relative flex h-full w-full flex-col overflow-hidden">
      {/* Top bar: always-visible search plus the mode switches */}
      <header className="z-30 flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-[hsl(24_30%_6%)] bg-[linear-gradient(180deg,hsl(26_34%_14%),hsl(24_30%_10%))] shadow-[0_6px_14px_-6px_hsl(0_0%_0%/0.8)] px-3 py-2 sm:h-14 sm:flex-nowrap sm:px-4 sm:py-0">
        <div className="mr-auto flex items-center gap-2 sm:mr-0">
          <LibraryIcon className="h-5 w-5 view-accent" />
          <h1 className="font-display text-lg tracking-[0.08em] text-[hsl(var(--brass))]">Library</h1>
          <span className="hidden text-xs text-muted-foreground lg:inline">
            {loaded ? NOTE_KINDS.filter((k) => counts[k]).map((k) => `${counts[k]} ${SHELF_LABEL[k].toLowerCase()}`).join(' · ') : 'Dusting the shelves…'}
          </span>
        </div>
        <div className="relative order-last w-full sm:order-none sm:mx-auto sm:max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[hsl(var(--paper-ink)/0.55)]" />
          <input
            ref={searchRef}
            aria-label="Search the Library"
            placeholder="Search the Library"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onSearchKey}
            enterKeyHint="search"
            type="search"
            className="lib-t16 h-10 w-full appearance-none rounded-full border border-[hsl(var(--paper-edge))] bg-[hsl(var(--paper))] pl-9 pr-28 text-sm sm:h-9 sm:pr-36 [&::-webkit-search-cancel-button]:hidden text-[hsl(var(--paper-ink))] shadow-[inset_0_1px_3px_hsl(0_0%_0%/0.25)] outline-none placeholder:text-[hsl(var(--paper-ink)/0.45)] focus:ring-2 focus:ring-[hsl(var(--brass)/0.7)]"
          />
          <div className="absolute right-3 top-1/2 flex -translate-y-1/2 items-center gap-1.5 text-[11px] text-[hsl(var(--paper-ink)/0.55)]">
            {hits ? <span className="pointer-events-none">{hits.length ? <>{hits.length} found{topHit && <span className="pointer-coarse:hidden"> · ⏎ opens</span>}</> : 'nothing'}</span> : <kbd className="pointer-events-none rounded border border-[hsl(var(--paper-ink)/0.3)] px-1 pointer-coarse:hidden">/</kbd>}
            {query && (
              <button type="button" aria-label="Clear search" onClick={() => { setQuery(''); searchRef.current?.focus(); }} className="rounded-full p-0.5 hover:bg-[hsl(var(--paper-ink)/0.1)] pointer-coarse:p-2">
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2">
          {mode === 'shelf' && (
            <>
              <Segmented value={groupBy} onChange={(v) => setGroupBy(v as GroupBy)} options={[{ v: 'kind', label: 'Kind', icon: <Shapes className="h-3.5 w-3.5" /> }, { v: 'tag', label: 'Tag', icon: <Tags className="h-3.5 w-3.5" /> }]} title="Shelve by" />
              <button type="button" onClick={() => setBlank(true)} title="New book (N)" aria-label="New book"
                className="tactile inline-flex h-8 items-center gap-1.5 rounded-md border border-[hsl(var(--brass)/0.6)] pointer-coarse:h-11 pointer-coarse:px-3 bg-[hsl(28_30%_16%)] px-2.5 text-sm text-[hsl(var(--brass))]">
                <BookPlus className="h-4 w-4" /><span className="hidden md:inline">New book</span>
              </button>
            </>
          )}
          <Segmented value={mode} onChange={(v) => (v === 'desk' ? toDesk(null) : toShelf())}
            options={[{ v: 'shelf', label: 'Shelf', icon: <LibraryIcon className="h-3.5 w-3.5" /> }, { v: 'desk', label: 'Desk', icon: <LayoutList className="h-3.5 w-3.5" /> }]} title="Mode" />
        </div>
      </header>

      {mode === 'desk' ? (
        <div className="min-h-0 flex-1">
          <DeskLibrary noteId={deskId} query={query}
            onOpenNote={(id) => { setDeskId(id); setNoteParam(id); }}
            onRead={(n) => { setMode('shelf'); requestAnimationFrame(() => openBook(n, null)); }} />
        </div>
      ) : (
        <>
          <div className="relative min-h-0 flex-1">
            <Bookcase notes={notes} groupBy={groupBy} hitIds={hitSet} firstHit={topHit} hiddenId={open?.note.id ?? null}
              deskRef={deskRef} onDeskHover={setOverDesk} onOpen={(n, r) => openBook(n, r)} />
            {!loaded && <div className="absolute inset-0 grid place-items-center font-display text-[hsl(var(--brass)/0.7)]">Dusting the shelves…</div>}
          </div>
          <ReadingDesk deskRef={deskRef} over={overDesk} recent={recent.map((id) => byId.get(id)).filter((n): n is LibraryNote => !!n)} onOpen={(n, r) => openBook(n, r)} />
        </>
      )}

      {open && (
        <Reader key={open.key} note={open.note} fromRect={open.fromRect} startEditing={open.edit}
          onSaved={saved} onDesk={(n) => toDesk(n)} onClosed={closed} />
      )}
      {blank && (
        <BlankBook onCancel={() => setBlank(false)} onCreated={(n, rect) => { setBlank(false); saved(n); openBook(n, rect, true); }} />
      )}
    </div>
  );
}

function Segmented({ value, onChange, options, title }: { value: string; onChange: (v: string) => void; options: { v: string; label: string; icon: React.ReactNode }[]; title: string }) {
  return (
    <div role="radiogroup" aria-label={title} title={title} className="flex h-8 overflow-hidden rounded-md pointer-coarse:h-11 border border-[hsl(var(--brass)/0.45)] bg-[hsl(26_30%_9%)] p-0.5">
      {options.map((o) => (
        <button key={o.v} type="button" role="radio" aria-checked={value === o.v} onClick={() => onChange(o.v)}
          className={cn('inline-flex items-center justify-center gap-1 rounded-[4px] px-2 text-xs transition-colors pointer-coarse:min-w-10', value === o.v ? 'bg-[hsl(var(--brass))] text-[hsl(30_30%_10%)]' : 'text-[hsl(var(--brass)/0.8)] hover:text-[hsl(var(--brass))]')}>
          {o.icon}<span className="hidden sm:inline">{o.label}</span>
        </button>
      ))}
    </div>
  );
}

/** The desk under the bookcase: drop a book on the blotter to read it; recently read books lie on the side. */
function ReadingDesk({ deskRef, over, recent, onOpen }: { deskRef: React.RefObject<HTMLDivElement | null>; over: boolean; recent: LibraryNote[]; onOpen: (n: LibraryNote, r: DOMRect) => void }) {
  const coarse = useCoarse();
  return (
    <div ref={deskRef} className={cn('lib-desk relative z-10 flex shrink-0 items-center gap-6 px-3 sm:px-6', over && 'is-target')}
      style={{ height: `calc(${coarse ? 84 : 104}px + var(--paper-bottom))`, paddingBottom: 'var(--paper-bottom)' }}>
      <div className="relative hidden h-[76px] w-[240px] shrink-0 md:block" aria-label="Recently read">
        {recent.slice(0, 5).map((n, i) => {
          const look = bookLook(n);
          const h = Math.max(13, Math.round(look.w * 0.55));
          return (
            <button key={n.id} type="button" title={`Recently read: ${n.title}`} aria-label={`Open ${n.title}`}
              onClick={(e) => onOpen(n, e.currentTarget.getBoundingClientRect())}
              className="tactile absolute left-0 flex items-center overflow-hidden rounded-[2px] px-2 text-left font-display text-[10px] tracking-wide"
              style={{
                bottom: recent.slice(0, i).reduce((s, x) => s + Math.max(13, Math.round(bookLook(x).w * 0.55)), 0),
                width: Math.round(look.h * 1.05) - (i % 2) * 14, height: h, marginLeft: (i * 7) % 18,
                background: `linear-gradient(180deg, ${look.dark}, ${look.light} 35%, ${look.base} 65%, ${look.dark})`, color: look.foil,
                boxShadow: '0 2px 3px hsl(0 0% 0% / 0.5)', transform: `rotate(${((i * 37) % 5) - 2}deg)`,
              }}>
              <span className="truncate">{spineTitle(n)}</span>
            </button>
          );
        }).reverse()}
        {recent.length === 0 && <div className="absolute bottom-2 font-display text-xs italic text-[hsl(36_40%_70%/0.5)]">Books you read pile up here.</div>}
      </div>
      <div className={cn('lib-desk-blotter mx-auto flex w-full max-w-lg items-center justify-center rounded-md px-3 text-center font-display text-sm tracking-wide transition-colors', coarse ? 'h-[62px]' : 'h-[70px]', over ? 'text-[hsl(var(--brass))]' : 'text-[hsl(40_30%_80%/0.55)]')}>
        {over ? 'Let go to open it' : coarse ? 'Tap a book to read · hold one to lift it here' : 'Drag a book here, or click one, to read'}
      </div>
      <div className="hidden w-[240px] shrink-0 text-right text-[11px] leading-5 text-[hsl(38_30%_80%/0.6)] lg:block">
        <kbd className="font-mono">/</kbd> search · <kbd className="font-mono">⏎</kbd> open top hit<br />
        <kbd className="font-mono">← →</kbd> turn · double-click or <kbd className="font-mono">E</kbd> write · <kbd className="font-mono">Esc</kbd> close · <kbd className="font-mono">N</kbd> new
      </div>
    </div>
  );
}

/** A blank book on the desk: title it, pick a kind, Enter makes it real and opens it for writing. */
function BlankBook({ onCancel, onCreated }: { onCancel: () => void; onCreated: (n: LibraryNote, rect: DOMRect) => void }) {
  const { toast } = useToast();
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<NoteKind>('note');
  const [busy, setBusy] = useState(false);
  const bookRef = useRef<HTMLDivElement>(null);
  const look = bookLook({ id: `blank-${kind}`, tags: [], kind, body: '', version: 1 });
  const submit = async () => {
    if (!title.trim() || busy) return;
    setBusy(true);
    try {
      const n = await createNote({ title: title.trim(), body: '', kind, tags: [] });
      onCreated(n, bookRef.current!.getBoundingClientRect());
    } catch (e) {
      toast({ variant: 'destructive', title: 'Could not make the book', description: String(e) });
      setBusy(false);
    }
  };
  return (
    <div className="absolute inset-0 z-40 grid place-items-center overflow-y-auto pointer-coarse:place-items-start pointer-coarse:justify-center pointer-coarse:pt-4">
      <motion.div className="lib-reader-bg absolute inset-0" initial={{ opacity: 0 }} animate={{ opacity: 1 }} onClick={onCancel} />
      <motion.div ref={bookRef} initial={{ y: 80, rotate: -6, opacity: 0, scale: 0.8 }} animate={{ y: 0, rotate: 0, opacity: 1, scale: 1 }} transition={{ type: 'spring', stiffness: 220, damping: 22 }}
        className="relative" style={{ width: 'min(340px, calc(100vw - 32px))', aspectRatio: '340 / 470' }}>
        <div className="absolute inset-0"><CoverFace note={{ title: title || ' ', kind, tags: [] }} look={look} big /></div>
        <div className="absolute bottom-[4%] left-[20%] right-[8%] rounded bg-[hsl(var(--paper)/0.95)] p-3 shadow-lg">
          <input autoFocus aria-label="Book title" placeholder="Title this book…" value={title} onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') submit(); if (e.key === 'Escape') onCancel(); }}
            enterKeyHint="done"
            className="lib-t16 w-full border-b border-[hsl(var(--paper-ink)/0.3)] bg-transparent pb-1 font-display text-lg text-[hsl(var(--paper-ink))] outline-none placeholder:text-[hsl(var(--paper-ink)/0.4)]" />
          <div className="mt-2 flex flex-wrap gap-1">
            {NOTE_KINDS.map((k) => (
              <button key={k} type="button" onClick={() => setKind(k)}
                className={cn('rounded px-1.5 py-0.5 text-[11px] pointer-coarse:px-2.5 pointer-coarse:py-2 pointer-coarse:text-[13px]', kind === k ? 'bg-[hsl(352_44%_34%)] text-[hsl(40_50%_92%)]' : 'text-[hsl(var(--paper-ink)/0.7)] hover:bg-[hsl(var(--paper-ink)/0.08)]')}>{k}</button>
            ))}
          </div>
          <div className="mt-2 flex items-center gap-2 text-[11px] text-[hsl(var(--paper-ink)/0.55)]">
            <span className="flex-1 pointer-coarse:hidden">{busy ? 'Binding…' : '⏎ bind it and start writing · Esc put it back'}</span>
            <button type="button" onClick={onCancel} className="hidden rounded px-3 py-2 text-[13px] pointer-coarse:inline-block">Put back</button>
            <button type="button" onClick={submit} disabled={!title.trim() || busy}
              className="hidden flex-1 rounded bg-[hsl(352_44%_34%)] px-3 py-2 text-[13px] text-[hsl(40_50%_92%)] disabled:opacity-40 pointer-coarse:inline-block">{busy ? 'Binding…' : 'Bind it'}</button>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
