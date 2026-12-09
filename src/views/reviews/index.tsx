// Reviews view: a drafting table. New prints wait in a stack to the east; take one, mark it up, then fling it
// north (reviewed; no marks + no note = approved) or west (archive: nothing to say / covered elsewhere).
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeft, ArrowRight, ArrowUp, ImagePlus, Layers, Loader2 } from 'lucide-react';
import {
  COLOR_NAMES, STROKES, downloadImage, listReviews, normalizeShapes, prepareUpload, saveReviewed, setReviewStatus, signedUrls,
  subscribeReviews, uploadReview, type ColorName, type Review, type Shape,
} from '@/lib/reviews';
import { useCoarse, useWidth } from '@/views/library/touch';
import { PhotoStage, type Dir, type StageApi, type Tool } from './photo';
import { FanOut, Pile, PileStrip, Stack } from './piles';
import { CommentSheet, NotesPad, Toolbox, TouchToolbar, TOOLS } from './toolbox';
import { flattenReview } from './flatten';
import './desk.css';

type Active = { review: Review; blob: Blob; url: string; W: number; H: number; enterFrom: Dir | 'none' };
type Hist = { past: Shape[][]; present: Shape[]; future: Shape[][] };
type Toast = { id: number; msg: string; undo?: () => void; error?: boolean };

const DRAFT = (id: string) => `aries.review.draft.${id}`;
const byNewest = (a: Review, b: Review) => (b.reviewed_at ?? b.updated_at).localeCompare(a.reviewed_at ?? a.updated_at);
const TEXT_SIZES: Record<number, number> = { 1: 0.035, 2: 0.05, 4: 0.075 };

export function ReviewsView() {
  const [reviews, setReviews] = useState<Review[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [active, setActive] = useState<Active | null>(null);
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [hist, setHist] = useState<Hist>({ past: [], present: [], future: [] });
  const [verdict, setVerdict] = useState('');
  const [tool, setTool] = useState<Tool>('circle');
  const [color, setColor] = useState<ColorName>('red');
  const [stroke, setStroke] = useState<number>(2);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [toolboxOpen, setToolboxOpen] = useState(true);
  const [notesCollapsed, setNotesCollapsed] = useState(false);
  const [zoom, setZoom] = useState(100);
  const [fan, setFan] = useState<null | 'north' | 'west' | 'east'>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [dropActive, setDropActive] = useState(false);
  const [flash, setFlash] = useState({ north: 0, west: 0 });
  const [flying, setFlying] = useState(false);
  const throwing = useRef(false);
  const stageApi = useRef<StageApi | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const commentBefore = useRef<Shape[] | null>(null);
  const activeRef = useRef(active); activeRef.current = active;

  // ---------- layout: desktop drawer, phone (bottom bar + sheets), iPad (side bar) ----------
  const rootRef = useRef<HTMLDivElement>(null);
  const insetProbe = useRef<HTMLDivElement>(null);
  const rootW = useWidth(rootRef, 1400);
  const coarse = useCoarse();
  const compact = rootW < 1000;                     // phones + iPad portrait: piles become a strip above the mat
  const toolMode: 'drawer' | 'bottom' | 'side' = !coarse ? 'drawer' : rootW < 700 ? 'bottom' : 'side';
  const touchUI = coarse;
  const [insetPx, setInsetPx] = useState(0);         // tab bar + home indicator (px), for the portal sheets
  useLayoutEffect(() => { setInsetPx(insetProbe.current?.offsetHeight ?? 0); }, [rootW]);
  const TOOLBAR_H = 112;
  const sheetBottom = insetPx + (toolMode === 'bottom' ? TOOLBAR_H + 16 : 12);

  // Finger vs Apple Pencil: until a pen shows up one finger draws; once one has, fingers pan (unless changed).
  const [pencil, setPencil] = useState(() => localStorage.getItem('aries.review.pencil') === '1');
  const [fingerPref, setFingerPref] = useState<string | null>(() => localStorage.getItem('aries.review.fingerDraws'));
  const fingerDraws = fingerPref !== null ? fingerPref === '1' : !pencil;
  const setFingerDraws = (v: boolean) => { setFingerPref(v ? '1' : '0'); try { localStorage.setItem('aries.review.fingerDraws', v ? '1' : '0'); } catch { /* ignore */ } };
  const pencilRef = useRef(pencil);
  const fingerPrefRef = useRef(fingerPref); fingerPrefRef.current = fingerPref;
  const onPen = useCallback(() => {
    if (pencilRef.current) return;
    pencilRef.current = true; setPencil(true);
    try { localStorage.setItem('aries.review.pencil', '1'); } catch { /* ignore */ }
    if (fingerPrefRef.current === null) showToast('Apple Pencil found: the Pencil draws, one finger pans. Switch with the finger button in the toolbox.');
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [notesOpen, setNotesOpen] = useState(false);

  const shapes = hist.present;

  function showToast(msg: string, undo?: () => void, error = false) {
    const id = Date.now();
    setToast({ id, msg, undo, error });
    setTimeout(() => setToast((t) => (t?.id === id ? null : t)), undo ? 7000 : 4500);
  }

  // ---------- data ----------
  const reload = useCallback(async () => {
    try { setReviews(await listReviews()); }
    catch (e) { showToast(String((e as Error).message), undefined, true); }
    finally { setLoaded(true); }
  }, []);
  useEffect(() => {
    reload();
    let t: ReturnType<typeof setTimeout> | undefined;
    const off = subscribeReviews(() => { clearTimeout(t); t = setTimeout(reload, 400); });
    return () => { off(); clearTimeout(t); };
  }, [reload]);

  const activeId = active?.review.id;
  const inbox = useMemo(() => reviews.filter((r) => r.status === 'inbox' && r.id !== activeId), [reviews, activeId]);
  const north = useMemo(() => reviews.filter((r) => r.status === 'reviewed' && r.id !== activeId).sort(byNewest), [reviews, activeId]);
  const west = useMemo(() => reviews.filter((r) => r.status === 'archived' && r.id !== activeId).sort(byNewest), [reviews, activeId]);

  // Signed thumbnails for what's visible on the piles.
  useEffect(() => {
    const vis = [...inbox.slice(0, 6), ...north.slice(0, 5), ...west.slice(0, 5)];
    const need = vis.map((r) => (r.status === 'reviewed' && r.annotated_path) || r.image_path).filter((p) => !urls[p]);
    if (need.length) signedUrls(need).then((u) => setUrls((o) => ({ ...o, ...u }))).catch(() => {});
  }, [inbox, north, west]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- history ----------
  const live = useCallback((next: Shape[]) => setHist((h) => ({ ...h, present: next })), []);
  const commit = useCallback((next: Shape[], before?: Shape[]) => setHist((h) => ({ past: [...h.past, before ?? h.present].slice(-200), present: next, future: [] })), []);
  const undo = useCallback(() => setHist((h) => (h.past.length ? { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future] } : h)), []);
  const redo = useCallback(() => setHist((h) => (h.future.length ? { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) } : h)), []);
  const deleteShape = useCallback((id: string | null) => {
    if (!id) return;
    setHist((h) => ({ past: [...h.past, h.present], present: h.present.filter((s) => s.id !== id), future: [] }));
    setSelectedId(null);
  }, []);

  // Keep a local draft so nothing is lost if the tab closes mid-review.
  useEffect(() => {
    if (!active) return;
    const id = active.review.id;
    if (!shapes.length && !verdict.trim()) localStorage.removeItem(DRAFT(id));
    else localStorage.setItem(DRAFT(id), JSON.stringify({ shapes, verdict }));
  }, [shapes, verdict, active]);

  // ---------- taking prints ----------
  const loadingRef = useRef<string | null>(null);
  const grab = useCallback(async (r: Review, from: Dir | 'none' = 'east') => {
    if (throwing.current || loadingRef.current) return;
    loadingRef.current = r.id; setLoadingId(r.id);
    try {
      const blob = await downloadImage(r.image_path);
      let W = r.width ?? 0, H = r.height ?? 0;
      if (!W || !H) { const bmp = await createImageBitmap(blob); W = bmp.width; H = bmp.height; bmp.close(); }
      let draft: { shapes: Shape[]; verdict: string } | null = null;
      try { draft = JSON.parse(localStorage.getItem(DRAFT(r.id)) ?? 'null'); } catch { /* ignore */ }
      let row = r;
      if (r.status !== 'inbox') {
        row = await setReviewStatus(r.id, 'inbox'); // back on the table: agents must not read a stale verdict
        setReviews((list) => list.map((x) => (x.id === r.id ? row : x)));
      }
      const prev = activeRef.current;
      if (prev) URL.revokeObjectURL(prev.url);
      setHist({ past: [], present: draft?.shapes ?? (Array.isArray(r.annotations) ? r.annotations : []), future: [] });
      setVerdict(draft?.verdict ?? r.verdict ?? '');
      setSelectedId(null); setFocusId(null);
      setActive({ review: row, blob, url: URL.createObjectURL(blob), W, H, enterFrom: from });
    } catch (e) {
      showToast(`Couldn't open "${r.title}": ${(e as Error).message}`, undefined, true);
    } finally { loadingRef.current = null; setLoadingId(null); }
  }, []);

  const grabNext = useCallback(() => { if (inbox[0]) grab(inbox[0], 'east'); }, [inbox, grab]);

  const throwAway = useCallback(async (dir: Dir) => {
    const a = activeRef.current;
    if (!a || throwing.current) return;
    throwing.current = true;
    setSelectedId(null);
    const r = a.review;
    const marks = shapes, note = verdict;
    try {
      if (dir === 'east') {
        setFlying(true);
        await stageApi.current?.throwAway('east');
        setFlying(false);
        URL.revokeObjectURL(a.url); setActive(null);
        return;
      }
      if (dir === 'west') {
        setFlying(true);
        await stageApi.current?.throwAway('west');
        setFlying(false);
        URL.revokeObjectURL(a.url); setActive(null);
        setReviews((list) => list.map((x) => (x.id === r.id ? { ...x, status: 'archived', reviewed_at: new Date().toISOString() } : x)));
        setFlash((f) => ({ ...f, west: f.west + 1 }));
        try {
          const row = await setReviewStatus(r.id, 'archived');
          setReviews((list) => list.map((x) => (x.id === r.id ? row : x)));
          localStorage.removeItem(DRAFT(r.id));
          showToast(`Archived "${r.title}"`, () => grab(row, 'west'));
        } catch (e) {
          setReviews((list) => list.map((x) => (x.id === r.id ? r : x)));
          showToast(`Archive failed: ${(e as Error).message}. It's back on the stack.`, undefined, true);
        }
        return;
      }
      // North: flatten (only when there's something to say), animate, save.
      const hasMarks = marks.length > 0 || note.trim().length > 0;
      const flat = hasMarks ? flattenReview(a.blob, marks, { title: r.title, verdict: note }) : Promise.resolve(null);
      setFlying(true);
        await stageApi.current?.throwAway('north');
        setFlying(false);
      URL.revokeObjectURL(a.url); setActive(null);
      const optimistic: Review = { ...r, status: 'reviewed', verdict: note.trim() || null, annotations: normalizeShapes(marks), reviewed_at: new Date().toISOString() };
      setReviews((list) => list.map((x) => (x.id === r.id ? optimistic : x)));
      setFlash((f) => ({ ...f, north: f.north + 1 }));
      try {
        const row = await saveReviewed(r, marks, note, await flat);
        setReviews((list) => list.map((x) => (x.id === r.id ? row : x)));
        localStorage.removeItem(DRAFT(r.id));
        showToast(hasMarks ? `Reviewed "${r.title}" · ${marks.length} mark${marks.length === 1 ? '' : 's'}` : `Approved "${r.title}"`, () => grab(row, 'north'));
      } catch (e) {
        setReviews((list) => list.map((x) => (x.id === r.id ? r : x)));
        showToast(`Saving failed: ${(e as Error).message}. Your marks are kept; it's back on the stack.`, undefined, true);
      }
    } finally {
      throwing.current = false;
      setFlying(false);
    }
  }, [shapes, verdict, grab]);

  const setStatusFromFan = async (r: Review, status: 'inbox' | 'archived') => {
    try { const row = await setReviewStatus(r.id, status); setReviews((l) => l.map((x) => (x.id === r.id ? row : x))); }
    catch (e) { showToast((e as Error).message, undefined, true); }
  };

  // ---------- uploads (drop, paste, picker) ----------
  const addFiles = useCallback(async (files: File[]) => {
    const imgs = files.filter((f) => f.size > 0);
    if (!imgs.length) return;
    const errors: string[] = [];
    let ok = 0;
    const notes: string[] = [];
    for (let i = 0; i < imgs.length; i++) {
      setBusy(`Adding ${i + 1}/${imgs.length}…`);
      try {
        const { file, note } = await prepareUpload(imgs[i]); // iPhone HEIC -> JPEG when needed
        await uploadReview(file); ok++;
        if (note) notes.push(note);
      }
      catch (e) { errors.push(`${imgs[i].name || 'pasted image'}: ${(e as Error).message}`); }
    }
    setBusy(null);
    await reload();
    if (errors.length) showToast(`${ok} added. Skipped ${errors.join('; ')}`, undefined, true);
    else showToast(`${ok} print${ok === 1 ? '' : 's'} added to the stack${notes.length ? ` (${notes[0]})` : ''}`);
  }, [reload]);

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'));
      if (files.length) { e.preventDefault(); addFiles(files); }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [addFiles]);

  // Colour / stroke clicks also restyle the selected mark.
  const pickColor = (c: ColorName) => {
    setColor(c);
    if (selectedId && tool === 'select') commit(shapes.map((s) => (s.id === selectedId ? { ...s, color: c } : s)));
  };
  const pickStroke = (w: number) => {
    setStroke(w);
    if (selectedId && tool === 'select') commit(shapes.map((s) => (s.id === selectedId ? { ...s, stroke: w, ...(s.type === 'text' ? { size: TEXT_SIZES[w] } : {}) } : s)));
  };

  // ---------- keyboard ----------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest?.('input, textarea, select, [contenteditable=true]')) return;
      if (fan) return;
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key;
      if (mod && k.toLowerCase() === 'z') {
        e.preventDefault();
        if (!activeRef.current && toast?.undo) { toast.undo(); setToast(null); return; }
        if (e.shiftKey) redo(); else undo();
        return;
      }
      if (mod && k.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
      if (mod || e.altKey) return;
      if (!activeRef.current) {
        if (k === 'ArrowRight' || k === 'Enter') { e.preventDefault(); grabNext(); }
        return;
      }
      if (k === 'ArrowUp') { e.preventDefault(); throwAway('north'); return; }
      if (k === 'ArrowLeft') { e.preventDefault(); throwAway('west'); return; }
      if (k === 'ArrowRight') { e.preventDefault(); throwAway('east'); return; }
      if (k === 'Delete' || k === 'Backspace') { e.preventDefault(); deleteShape(selectedId); return; }
      if (k === 'Escape') { setSelectedId(null); return; }
      if (k === '+' || k === '=') { stageApi.current?.zoomBy(1.25); return; }
      if (k === '-' || k === '_') { stageApi.current?.zoomBy(0.8); return; }
      if (k === '0') { stageApi.current?.fit(); return; }
      if (k === '[' || k === ']') {
        const i = STROKES.indexOf(stroke as typeof STROKES[number]);
        pickStroke(STROKES[Math.min(STROKES.length - 1, Math.max(0, i + (k === ']' ? 1 : -1)))]);
        return;
      }
      if (/^[1-8]$/.test(k)) { pickColor(COLOR_NAMES[Number(k) - 1]); return; }
      if (k.toLowerCase() === 'x') { setToolboxOpen((v) => !v); return; }
      const t = TOOLS.find((x) => x.key.toLowerCase() === k.toLowerCase());
      if (t) setTool(t.id);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }); // re-bound every render: reads current state directly

  const hasSay = shapes.length > 0 || verdict.trim().length > 0;
  const selIndex = shapes.findIndex((s) => s.id === selectedId);
  const insets = toolMode === 'drawer'
    ? { top: 48, left: 56, right: notesCollapsed || compact ? 56 : 300, bottom: toolboxOpen ? 96 : 40 }
    : toolMode === 'bottom'
      ? { top: 60, left: 10, right: 10, bottom: TOOLBAR_H + 18 }
      : { top: 64, left: 124, right: !compact && !notesCollapsed ? 300 : 16, bottom: 16 };
  const browseStack = () => setFan('east');

  return (
    <div
      ref={rootRef}
      data-view="reviews"
      className="review-desk relative h-full w-full select-none overflow-hidden text-amber-50"
      style={{ paddingBottom: 'var(--paper-bottom)' }}
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDropActive(true); } }}
      onDragLeave={(e) => { if (!e.relatedTarget || !(e.currentTarget as Node).contains(e.relatedTarget as Node)) setDropActive(false); }}
      onDrop={(e) => { if (e.dataTransfer.files.length) { e.preventDefault(); setDropActive(false); addFiles([...e.dataTransfer.files]); } }}
    >
      <div ref={insetProbe} aria-hidden className="pointer-events-none invisible absolute left-0 top-0 w-px" style={{ height: 'var(--paper-bottom)' }} />
      <div className="grid h-full w-full" style={compact
        ? { gridTemplateColumns: 'minmax(0,1fr)', gridTemplateRows: 'auto minmax(0,1fr)' }
        : { gridTemplateColumns: '150px minmax(0,1fr) 200px', gridTemplateRows: '112px minmax(0,1fr)' }}>
        {compact ? (
          <PileStrip north={north} west={west} inbox={inbox} urls={urls} big={rootW >= 600} busy={busy}
            onBrowse={(k) => setFan(k)} onGrab={grabNext} onPick={() => fileInput.current?.click()} />
        ) : (
          <>
            <div className="flex flex-col justify-center pl-5">
              <div className="font-display text-lg leading-tight tracking-widest view-accent">REVIEW<br />DESK</div>
              <div className="mt-1 text-[10px] leading-snug text-amber-100/40 pointer-coarse:hidden">↑ reviewed · ← archive<br />→ take next · X tools</div>
              <div className="mt-1 hidden text-[10px] leading-snug text-amber-100/40 pointer-coarse:block">fling the border:<br />↑ reviewed · ← archive</div>
            </div>
            <div className="flex items-end justify-center pb-2">
              <Pile kind="north" items={north} urls={urls} onOpen={() => setFan('north')} flash={flash.north} />
            </div>
            <div />
            <div className="flex items-center justify-center">
              <Pile kind="west" items={west} urls={urls} onOpen={() => setFan('west')} flash={flash.west} />
            </div>
          </>
        )}

        <div className={`review-mat relative ${compact ? 'm-2' : 'mb-3'} ${flying ? 'z-30 overflow-visible' : 'overflow-hidden'}`}>
          {active ? (
            <>
              <PhotoStage
                key={active.review.id}
                review={active.review} imageUrl={active.url} W={active.W} H={active.H}
                shapes={shapes} live={live} commit={commit}
                tool={tool} color={color} stroke={stroke}
                selectedId={selectedId} setSelectedId={setSelectedId}
                onCreated={(id) => { if (!touchUI && !compact) setFocusId(id); }}
                onFling={throwAway}
                onZoom={setZoom}
                enterFrom={active.enterFrom}
                apiRef={stageApi}
                flying={flying}
                insets={insets}
                fingerDraws={fingerDraws}
                onPen={onPen}
                touchUI={touchUI}
              />
              <NotesPad
                sheetBottom={compact ? sheetBottom : undefined}
                opener={!touchUI}
                top={touchUI ? 64 : 12}
                shapes={shapes} verdict={verdict} setVerdict={setVerdict}
                selectedId={selectedId} setSelectedId={setSelectedId} focusId={focusId}
                onComment={(id, text) => live(shapes.map((s) => (s.id === id ? { ...s, comment: text } : s)))}
                onCommentFocus={() => { commentBefore.current = shapes; }}
                onCommentBlur={() => { if (commentBefore.current && commentBefore.current !== shapes) commit(shapes, commentBefore.current); commentBefore.current = null; setFocusId(null); }}
                onDelete={(id) => deleteShape(id)}
                collapsed={compact ? !notesOpen : notesCollapsed} setCollapsed={compact ? (v) => setNotesOpen(!v) : setNotesCollapsed}
              />
              {toolMode === 'drawer' ? (
                <Toolbox
                  open={toolboxOpen} setOpen={setToolboxOpen}
                  tool={tool} setTool={setTool} color={color} setColor={pickColor} stroke={stroke} setStroke={pickStroke}
                  canUndo={hist.past.length > 0} canRedo={hist.future.length > 0} undo={undo} redo={redo}
                  canDelete={!!selectedId} onDelete={() => deleteShape(selectedId)}
                  zoom={zoom} zoomIn={() => stageApi.current?.zoomBy(1.25)} zoomOut={() => stageApi.current?.zoomBy(0.8)} fit={() => stageApi.current?.fit()}
                />
              ) : (
                <div className={toolMode === 'bottom'
                  ? 'pointer-events-none absolute inset-x-2 bottom-2 z-20 flex justify-center'
                  : 'pointer-events-none absolute bottom-2 left-2 top-[60px] z-20 flex items-center'}>
                  <TouchToolbar orientation={toolMode}
                    open={toolboxOpen} setOpen={setToolboxOpen}
                    tool={tool} setTool={setTool} color={color} setColor={pickColor} stroke={stroke} setStroke={pickStroke}
                    canUndo={hist.past.length > 0} canRedo={hist.future.length > 0} undo={undo} redo={redo}
                    canDelete={!!selectedId} onDelete={() => deleteShape(selectedId)}
                    zoom={zoom} zoomIn={() => stageApi.current?.zoomBy(1.25)} zoomOut={() => stageApi.current?.zoomBy(0.8)} fit={() => stageApi.current?.fit()}
                    fingerDraws={fingerDraws} setFingerDraws={setFingerDraws} pencil={pencil}
                    notesCount={shapes.length} onNotes={compact ? () => { setSelectedId(null); setNotesOpen((v) => !v); } : undefined}
                  />
                </div>
              )}
              {touchUI && selIndex >= 0 && !notesOpen && !flying && (
                <CommentSheet key={selectedId} shape={shapes[selIndex]} index={selIndex} bottom={sheetBottom}
                  onComment={(text) => live(shapes.map((s) => (s.id === selectedId ? { ...s, comment: text } : s)))}
                  onFocus={() => { commentBefore.current = shapes; }}
                  onBlur={() => { if (commentBefore.current && commentBefore.current !== shapes) commit(shapes, commentBefore.current); commentBefore.current = null; }}
                  onDelete={() => deleteShape(selectedId)} onClose={() => setSelectedId(null)} />
              )}
              {touchUI ? (
                <div className="pointer-events-none absolute inset-x-2 top-2 z-20 flex items-start justify-between gap-2">
                  <button onClick={() => throwAway('west')} data-testid="throw-west"
                    className="tactile pointer-events-auto flex h-11 items-center gap-1.5 rounded-full bg-black/55 px-3.5 text-sm text-amber-100/90 shadow-lg"
                    title="Archive: nothing to say / covered elsewhere"><ArrowLeft className="h-4 w-4" />Archive</button>
                  <button onClick={() => throwAway('north')} data-testid="throw-north"
                    className="tactile pointer-events-auto flex h-11 items-center gap-1.5 rounded-full bg-[hsl(var(--view-accent))] px-4 text-[15px] font-semibold text-stone-950 shadow-lg">
                    <ArrowUp className="h-4 w-4" />{hasSay ? 'Reviewed' : 'Approve'}
                  </button>
                  <button onClick={() => throwAway('east')} aria-label="Back to the stack" data-testid="throw-east"
                    className="tactile pointer-events-auto flex h-11 items-center gap-1.5 rounded-full bg-black/55 px-3.5 text-sm text-amber-100/90 shadow-lg"
                    title="Put it back on the stack">{rootW >= 480 && 'Stack'}<ArrowRight className="h-4 w-4" /></button>
                </div>
              ) : <>
              <button onClick={() => throwAway('north')} data-testid="throw-north"
                className="tactile absolute left-1/2 top-2 z-20 flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-[hsl(var(--view-accent))] px-3 py-1 text-sm font-semibold text-stone-950 shadow-lg"
                title={hasSay ? 'Reviewed: send north with your marks (↑)' : 'Approve: send north with no marks (↑)'}>
                <ArrowUp className="h-4 w-4" /> {hasSay ? 'Reviewed' : 'Approve'}
              </button>
              <button onClick={() => throwAway('west')} data-testid="throw-west"
                className="tactile absolute left-2 top-1/2 z-20 flex -translate-y-1/2 flex-col items-center gap-1 rounded-full bg-black/45 px-2 py-3 text-xs text-amber-100/85 shadow-lg"
                title="Archive: nothing to say / covered elsewhere (←)">
                <ArrowLeft className="h-4 w-4" /> <span style={{ writingMode: 'vertical-rl', transform: 'rotate(180deg)' }}>Archive</span>
              </button>
              <button onClick={() => throwAway('east')}
                className="tactile absolute bottom-24 right-2 z-10 rounded-full bg-black/35 p-2 text-amber-100/70 shadow"
                title="Put it back on the stack (→)" aria-label="Back to the stack">
                <ArrowRight className="h-4 w-4" />
              </button>
              </>}
            </>
          ) : (
            <div className="absolute inset-0 grid place-items-center">
              <div className="text-center">
                {!loaded || loadingId ? (
                  <Loader2 className="mx-auto h-8 w-8 animate-spin text-amber-100/50" />
                ) : inbox.length ? (
                  <div className="flex flex-col items-center gap-3 px-4">
                    <button onClick={grabNext} className="tactile rounded-xl border border-dashed border-amber-100/25 px-8 py-6 text-amber-100/70">
                      <div className="font-display text-2xl tracking-widest">The table is clear</div>
                      <div className="mt-1 text-sm">{touchUI ? 'Tap to take the next print from the stack' : <>Take the next print from the stack <span className="review-key">→</span></>}</div>
                    </button>
                    {compact && (
                      <button onClick={browseStack} className="tactile flex h-11 items-center gap-1.5 rounded-full bg-black/35 px-4 text-sm text-amber-100/80"><Layers className="h-4 w-4" />Browse the stack ({inbox.length})</button>
                    )}
                  </div>
                ) : (
                  <div className="mx-4 rounded-xl border border-dashed border-amber-100/20 px-8 py-6 text-amber-100/60">
                    <div className="font-display text-2xl tracking-widest">All caught up</div>
                    <div className="mt-1 text-sm">{touchUI ? 'Add photos from your library or camera, or let the agents send some.' : 'Drop or paste images here, or let the agents send some.'}</div>
                    {touchUI && (
                      <button onClick={() => fileInput.current?.click()} className="tactile mx-auto mt-3 flex h-11 items-center gap-1.5 rounded-full bg-[hsl(var(--view-accent))] px-4 text-sm font-semibold text-stone-950"><ImagePlus className="h-4 w-4" />Add photos</button>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
          {active && loadingId && <div className="absolute inset-0 z-30 grid place-items-center bg-black/20"><Loader2 className="h-8 w-8 animate-spin text-amber-100/70" /></div>}
        </div>

        {!compact && <div>
          <Stack items={inbox} urls={urls} onGrab={(r) => grab(r, 'east')} onBrowse={() => setFan('east')} onPick={() => fileInput.current?.click()} dropActive={dropActive} busy={busy} />
        </div>}
      </div>

      {/* image/*: on iPhone/iPad this offers Photo Library, Take Photo and Files. HEIC that slips through is converted. */}
      <input ref={fileInput} type="file" accept="image/*" multiple className="hidden" data-testid="file-input"
        onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ''; addFiles(f); }} />

      <AnimatePresence>
        {fan && (
          <FanOut
            key={fan}
            title={fan === 'north' ? 'Reviewed' : fan === 'west' ? 'Archive' : 'The stack'}
            items={fan === 'north' ? north : fan === 'west' ? west : inbox}
            onClose={() => setFan(null)}
            onReopen={(r) => { setFan(null); grab(r, fan === 'east' ? 'east' : fan); }}
            onToStack={fan !== 'east' ? (r) => setStatusFromFan(r, 'inbox') : undefined}
            onArchive={fan === 'east' ? (r) => setStatusFromFan(r, 'archived') : undefined}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {toast && (
          <motion.div key={toast.id} initial={{ y: 30, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 30, opacity: 0 }}
            className={`paper absolute left-1/2 z-50 flex w-max max-w-[calc(100%-24px)] -translate-x-1/2 items-center gap-3 rounded-md px-4 py-2 text-sm ${toast.error ? 'ring-2 ring-red-700' : ''}`}
            style={{ bottom: `calc(${toolMode === 'bottom' && active ? TOOLBAR_H + 24 : 20}px + var(--paper-bottom))` }}
            role="status" data-testid="toast">
            <span className="max-w-[560px]">{toast.msg}</span>
            {toast.undo && (
              <button onClick={() => { toast.undo!(); setToast(null); }} className="font-semibold underline decoration-dotted pointer-coarse:-my-2 pointer-coarse:px-2 pointer-coarse:py-3">Undo</button>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
