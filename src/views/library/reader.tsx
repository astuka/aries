import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { animate, motion, useMotionValue, useReducedMotion, useTransform } from 'motion/react';
import { ChevronLeft, ChevronRight, LayoutList, Pencil, Pin, PinOff, Rewind, X } from 'lucide-react';
import type { LibraryNote } from '@/lib/library';
import { saveNote } from '@/lib/library';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import { bookLook } from './book-style';
import { CoverFace } from './book-art';
import { PAD, PageSheet, usePagination, type PageModel } from './pages';
import { BookEditor } from './book-editor';
import { savePage, savedPage } from './data';
import { useCoarse } from './touch';

type Phase = 'in' | 'opening' | 'open' | 'closing' | 'out';

type Props = {
  note: LibraryNote;
  fromRect: DOMRect | null;
  startEditing: boolean;
  onSaved: (n: LibraryNote) => void;
  onDesk: (n: LibraryNote) => void;
  onClosed: () => void;
};

const isTyping = () => {
  const a = document.activeElement as HTMLElement | null;
  return !!a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT' || a.isContentEditable);
};

export function Reader({ note, fromRect, startEditing, onSaved, onDesk, onClosed }: Props) {
  const { toast } = useToast();
  const reduce = useReducedMotion();
  const root = useRef<HTMLDivElement>(null);
  const bookRef = useRef<HTMLDivElement>(null);
  const insetProbe = useRef<HTMLDivElement>(null);
  const coarse = useCoarse();
  const [box, setBox] = useState<{ w: number; h: number; left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const el = root.current; if (!el) return;
    // The book is laid out above the phone tab bar / home indicator (--paper-bottom).
    const read = () => { const r = el.getBoundingClientRect(); const ib = insetProbe.current?.offsetHeight ?? 0; setBox({ w: r.width, h: r.height - ib, left: r.left, top: r.top }); };
    read();
    const ro = new ResizeObserver(read); ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // ---- geometry ----
  const W = box?.w ?? 1200; const H = box?.h ?? 800;
  // Two-page spread when each page can be at least ~330px wide (iPad landscape, desktop); else one page
  // (phones, iPad portrait), turned by swiping.
  const avH = H - (coarse ? 136 : 150);
  const single = Math.min((W - 120) / 2, 560, avH * 0.74) < 330;
  const avW = W - (single ? 24 : 120);
  let pw = Math.min(single ? avW : avW / 2, 560, avH * 0.74);
  const ph = Math.round(Math.min(avH, 780, pw * 1.42));
  pw = Math.round(Math.min(pw, ph * 0.78));
  const bookW = single ? pw : pw * 2;
  const closedX = single ? 0 : -pw / 2;
  const look = bookLook(note);

  const { pages, measurer } = usePagination(note, pw - 2 * PAD.x, ph - PAD.top - PAD.bottom);
  const N = pages?.length ?? 2;
  const views = single ? N : Math.ceil(N / 2);
  const [v, setV] = useState(() => { const p = savedPage(note.id); return single ? p : Math.floor(p / 2); });
  useEffect(() => { if (pages && v > views - 1) setV(Math.max(0, views - 1)); }, [pages, v, views]);
  const firstPage = single ? v : v * 2;
  useEffect(() => { if (pages) savePage(note.id, firstPage); }, [note.id, firstPage, pages]);
  const pageAt = useCallback((i: number): PageModel | undefined => {
    if (!pages || i < 0) return undefined;
    return pages[i] ?? { kind: 'blank', last: i === N && N % 2 === 1 };
  }, [pages, N]);

  // ---- open / close choreography ----
  const [phase, setPhase] = useState<Phase>('in');
  const [editing, setEditing] = useState(startEditing);
  const dur = (s: number) => (reduce ? 0 : s);

  const initial = useMemo(() => {
    if (!fromRect || !box) return { x: closedX, y: 60, scale: 0.7, rotateY: 0, opacity: 0 };
    const cx = box.left + box.w / 2; const cy = box.top + box.h / 2;
    const spine = fromRect.width < fromRect.height * 0.45;
    return {
      x: fromRect.left + fromRect.width / 2 - cx + closedX, y: fromRect.top + fromRect.height / 2 - cy,
      scale: fromRect.height / ph, rotateY: spine ? 78 : 0, opacity: 1,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [box === null]);
  const [outTarget, setOutTarget] = useState<Record<string, number> | null>(null);

  const close = useCallback(() => {
    if (phase !== 'open') return;
    setEditing(false);
    setPhase('closing');
  }, [phase]);

  const afterBook = () => {
    if (phase === 'in') setPhase('opening');
    else if (phase === 'out') onClosed();
  };
  const afterCover = () => {
    if (phase === 'opening') setPhase('open');
    else if (phase === 'closing') {
      // Fly back to the book's slot (if it's on screen), else drop out of view.
      const slot = document.querySelector<HTMLElement>(`[data-book-id="${CSS.escape(note.id)}"]`);
      const r = slot?.getBoundingClientRect();
      if (r && box && r.bottom > 0 && r.top < window.innerHeight && r.width > 0) {
        const cx = box.left + box.w / 2; const cy = box.top + box.h / 2;
        setOutTarget({ x: r.left + r.width / 2 - cx + closedX, y: r.top + r.height / 2 - cy, scale: r.height / ph, rotateY: r.width < r.height * 0.45 ? 78 : 0, opacity: 1 });
      } else setOutTarget({ x: closedX, y: H, scale: 0.6, rotateY: 0, opacity: 0 });
      setPhase('out');
    }
  };

  const bookTarget =
    phase === 'in' ? { x: closedX, y: 0, scale: 1, rotateY: 0, opacity: 1 }
      : phase === 'opening' || phase === 'open' ? { x: 0, y: 0, scale: 1, rotateY: 0, opacity: 1 }
        : phase === 'closing' ? { x: closedX, y: 0, scale: 1, rotateY: 0, opacity: 1 }
          : outTarget ?? { x: closedX, y: 0, scale: 1, rotateY: 0, opacity: 1 };
  const bookTransition =
    phase === 'in' ? { duration: dur(0.55), ease: [0.2, 0.8, 0.25, 1] as const }
      : phase === 'out' ? { duration: dur(0.5), ease: [0.5, 0, 0.3, 1] as const }
        : { duration: dur(0.7), ease: [0.45, 0.05, 0.25, 1] as const };

  // ---- page turning ----
  const angle = useMotionValue(0);
  const leafTransform = useTransform(angle, (a) => `rotateY(${a}deg)`);
  const frontShade = useTransform(angle, [0, -90], [0, 0.4]);
  const backShade = useTransform(angle, [-90, -180], [0.4, 0]);
  const sheen = useTransform(angle, [0, -180], ['-60%', '160%']);
  const castRight = useTransform(angle, [0, -60, -120], [0, 0.35, 0]);
  const castLeft = useTransform(angle, [-60, -120, -180], [0, 0.35, 0]);
  const [flip, setFlip] = useState<{ dir: 1 | -1 } | null>(null);
  const flipping = useRef(false);

  const canTurn = (dir: 1 | -1) => phase === 'open' && !editing && !!pages && (dir > 0 ? v < views - 1 : v > 0);
  const turn = useCallback((dir: 1 | -1, interactive = false) => {
    if (flipping.current || !canTurn(dir)) return false;
    flipping.current = true;
    angle.set(dir > 0 ? 0 : -180);
    setFlip({ dir });
    if (!interactive) {
      animate(angle, dir > 0 ? -180 : 0, { duration: dur(0.62), ease: [0.35, 0.1, 0.3, 1] }).then(() => finishTurn(dir));
    }
    return true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, editing, pages, v, views, reduce]);
  const finishTurn = (dir: 1 | -1) => { setV((x) => x + dir); setFlip(null); angle.set(0); flipping.current = false; };
  const cancelTurn = (dir: 1 | -1) => {
    animate(angle, dir > 0 ? 0 : -180, { duration: dur(0.3), ease: 'easeOut' }).then(() => { setFlip(null); angle.set(0); flipping.current = false; });
  };

  // Drag a page corner.
  const cornerDown = (e: React.PointerEvent, dir: 1 | -1) => {
    e.preventDefault(); e.stopPropagation();
    if (!turn(dir, true)) return;
    const startX = e.clientX;
    const rect = bookRef.current!.getBoundingClientRect();
    const spineX = single ? rect.left : rect.left + rect.width / 2;
    const span = single ? rect.width : rect.width / 2;
    const move = (ev: PointerEvent) => {
      const raw = (ev.clientX - spineX) / span;
      const xr = Math.max(-1, Math.min(1, single ? raw * 2 - 1 : raw));
      angle.set(-Math.acos(xr) * 180 / Math.PI);
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
      const a = angle.get();
      const clicked = Math.abs(ev.clientX - startX) < 5;
      const done = clicked || (dir > 0 ? a < -60 : a > -120);
      if (done) animate(angle, dir > 0 ? -180 : 0, { duration: dur(0.35), ease: 'easeOut' }).then(() => finishTurn(dir));
      else cancelTurn(dir);
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };

  // ---- finger / pen swipes: the leaf follows the finger, release past halfway (or flick) to finish ----
  const swipe = useRef<{ id: number; x: number; y: number; dir: 0 | 1 | -1; samples: [number, number][] } | null>(null);
  const swallowClick = useRef(0); // time of the last swipe: the click that follows it is not a tap-to-turn
  const live = useRef({ turn, finishTurn, cancelTurn, single });
  live.current = { turn, finishTurn, cancelTurn, single };
  const pagesDown = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' || editing || phase !== 'open' || flipping.current || swipe.current) return;
    if ((e.target as HTMLElement).closest('a,button,input,textarea,select,.lib-corner')) return;
    swipe.current = { id: e.pointerId, x: e.clientX, y: e.clientY, dir: 0, samples: [[performance.now(), e.clientX]] };
  };
  useEffect(() => {
    const move = (e: PointerEvent) => {
      const s = swipe.current; if (!s || e.pointerId !== s.id) return;
      const dx = e.clientX - s.x, dy = e.clientY - s.y;
      if (!s.dir) {
        if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) { swipe.current = null; return; } // scrolling a long page
        if (Math.abs(dx) < 10 || Math.abs(dx) < Math.abs(dy) * 1.2) return;
        const dir = dx < 0 ? 1 : -1;
        swallowClick.current = performance.now();
        if (!live.current.turn(dir, true)) { swipe.current = null; return; }
        s.dir = dir;
      }
      s.samples.push([performance.now(), e.clientX]);
      if (s.samples.length > 10) s.samples.shift();
      const r = bookRef.current?.getBoundingClientRect();
      const span = r ? (live.current.single ? r.width : r.width / 2) : 400;
      const xr = Math.max(-1, Math.min(1, (s.dir > 0 ? 1 : -1) + (2 * dx) / span));
      angle.set(-Math.acos(xr) * 180 / Math.PI);
    };
    const up = (e: PointerEvent) => {
      const s = swipe.current; if (!s || e.pointerId !== s.id) return;
      swipe.current = null;
      if (!s.dir) return;
      swallowClick.current = performance.now();
      const dir = s.dir as 1 | -1;
      if (e.type === 'pointercancel') { live.current.cancelTurn(dir); return; }
      const now = performance.now();
      const old = s.samples.find((q) => now - q[0] < 120) ?? s.samples[0];
      const vx = (e.clientX - old[1]) / Math.max(1, now - old[0]); // px/ms
      const a = angle.get();
      const flick = dir > 0 ? vx < -0.35 : vx > 0.35;
      const back = dir > 0 ? vx > 0.35 : vx < -0.35;
      const done = !back && (flick || (dir > 0 ? a < -90 : a > -90));
      if (done) animate(angle, dir > 0 ? -180 : 0, { duration: reduce ? 0 : 0.28, ease: 'easeOut' }).then(() => live.current.finishTurn(dir));
      else live.current.cancelTurn(dir);
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); };
  }, [angle, reduce]);

  const pageClick = (e: React.MouseEvent, dir: 1 | -1) => {
    if (performance.now() - swallowClick.current < 350) return;
    if (window.getSelection()?.toString()) return;
    if ((e.target as HTMLElement).closest('a,button,input,textarea,select')) return;
    turn(dir);
  };

  // ---- keyboard ----
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (phase !== 'open') return;
      if (editing) return; // the editor handles its own keys
      if (isTyping()) return;
      if (e.key === 'ArrowRight' || e.key === 'PageDown' || (e.key === ' ' && !e.shiftKey)) { e.preventDefault(); turn(1); }
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp' || (e.key === ' ' && e.shiftKey)) { e.preventDefault(); turn(-1); }
      else if (e.key === 'Home') { e.preventDefault(); setV(0); }
      else if (e.key === 'End') { e.preventDefault(); setV(Math.max(0, views - 1)); }
      else if (e.key === 'Escape') { e.preventDefault(); close(); }
      else if ((e.key === 'e' || e.key === 'E') && !e.metaKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); setEditing(true); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, editing, turn, close, views]);

  const togglePin = async () => {
    try {
      const n = await saveNote(note, { pinned: !note.pinned });
      if (!n) { toast({ variant: 'destructive', title: 'Changed elsewhere', description: 'Close and reopen the book.' }); return; }
      onSaved(n);
      toast({ title: n.pinned ? 'Pinned: shown face-out on the shelf' : 'Unpinned' });
    } catch (e) { toast({ variant: 'destructive', title: 'Pin failed', description: String(e) }); }
  };

  // ---- what's on each side right now ----
  const L = (i: number) => pageAt(i); // shorthand
  let leftStatic: PageModel | undefined; let rightStatic: PageModel | undefined; let leafFront: PageModel | undefined; let leafBack: PageModel | undefined;
  if (single) {
    rightStatic = flip ? (flip.dir > 0 ? L(v + 1) : L(v)) : L(v);
    leafFront = flip ? (flip.dir > 0 ? L(v) : L(v - 1)) : undefined;
  } else {
    const a = v * 2;
    leftStatic = flip ? (flip.dir > 0 ? L(a) : L(a - 2)) : L(a);
    rightStatic = flip ? (flip.dir > 0 ? L(a + 3) : L(a + 1)) : L(a + 1);
    leafFront = flip ? (flip.dir > 0 ? L(a + 1) : L(a - 1)) : undefined;
    leafBack = flip ? (flip.dir > 0 ? L(a + 2) : L(a)) : undefined;
  }
  const showPages = phase !== 'in' && phase !== 'out';
  const showLeft = !single && phase === 'open';
  const progress = views > 1 ? v / (views - 1) : 0;
  const stackL = single ? 0 : Math.round(2 + 9 * progress);
  const stackR = Math.round(2 + 9 * (1 - progress));
  const contentPages = Math.max(0, N - 1);
  const pageLabel = !pages ? 'Setting type…'
    : single ? (firstPage === 0 ? 'Endpaper' : `Page ${firstPage} of ${contentPages}`)
      : firstPage === 0 ? `Page 1 of ${contentPages}` : `Pages ${firstPage}–${Math.min(firstPage + 1, contentPages)} of ${contentPages}`;

  const coverVisible = phase === 'in' || phase === 'opening' || phase === 'closing' || phase === 'out';
  const coverAngle = phase === 'opening' ? -180 : 0;
  const pageW = pw;

  return (
    <div ref={root} className="absolute inset-0 z-40 select-none overflow-hidden" role="dialog" aria-label={`Reading ${note.title}`}>
      <div ref={insetProbe} aria-hidden className="pointer-events-none invisible absolute left-0 top-0 w-px" style={{ height: 'var(--paper-bottom)' }} />
      {measurer}
      <motion.div className="lib-reader-bg absolute inset-0" initial={{ opacity: 0 }} animate={{ opacity: phase === 'out' ? 0 : 1 }} transition={{ duration: dur(0.4) }} onClick={close} />

      {/* Tools */}
      {phase === 'open' && (
        <motion.div initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} className="absolute right-3 top-3 z-10 flex gap-1.5 sm:right-4 sm:top-4">
          <ToolButton label="Edit (E)" onClick={() => setEditing(true)} active={editing}><Pencil className="h-4 w-4" /></ToolButton>
          <ToolButton label={note.pinned ? 'Unpin (stand it spine-out)' : 'Pin (show face-out)'} onClick={togglePin}>{note.pinned ? <PinOff className="h-4 w-4" /> : <Pin className="h-4 w-4" />}</ToolButton>
          <ToolButton label="Open at the desk (list, history, links)" onClick={() => onDesk(note)}><LayoutList className="h-4 w-4" /></ToolButton>
          <ToolButton label="Close (Esc)" onClick={close}><X className="h-4 w-4" /></ToolButton>
        </motion.div>
      )}

      {box && <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-center" style={{ perspective: 2600, bottom: 'var(--paper-bottom)', paddingTop: coarse ? 20 : 0 }}>
        <motion.div
          ref={bookRef}
          className="pointer-events-auto relative"
          style={{ width: bookW, height: ph, transformStyle: 'preserve-3d', originX: single ? 0.5 : 0.75 }}
          initial={initial}
          animate={bookTarget}
          transition={bookTransition}
          onAnimationComplete={afterBook}
        >
          {/* Boards (hard covers) and page-block edges */}
          {showLeft && <div className="lib-board absolute" style={{ left: -10 - stackL, top: -9, width: pageW + 10 + stackL, bottom: -9, background: look.cover }} />}
          <div className="lib-board absolute" style={{ left: single ? -6 : pageW, top: -9, width: pageW + 10 + stackR + (single ? 6 : 0), bottom: -9, background: look.cover }} />
          {showLeft && stackL > 0 && <div className="lib-stack" style={{ left: -stackL, width: stackL }} />}
          <div className="lib-stack" style={{ left: (single ? 0 : pageW) + pageW, width: stackR }} />

          {showPages && (
            editing && phase === 'open' ? (
              <div className="absolute inset-0">
                <BookEditor note={note} single={single} pageW={pageW} sheet={single || coarse} onCancel={() => setEditing(false)} onSaved={(n) => { onSaved(n); setEditing(false); }} />
              </div>
            ) : (
              <div className="lib-pages absolute inset-0" onPointerDown={pagesDown}>
                {showLeft && (
                  <div className="absolute top-0 h-full" style={{ left: 0, width: pageW }} onClick={(e) => pageClick(e, -1)}>
                    <PageSheet model={leftStatic} side="left" note={note} look={look} pageCount={contentPages} />
                    {flip && <motion.div className="pointer-events-none absolute inset-0" style={{ opacity: castLeft, background: 'linear-gradient(270deg, hsl(0 0% 0% / 0.55), transparent 60%)' }} />}
                    {phase === 'open' && v > 0 && !flip && <div className="lib-corner is-left" onPointerDown={(e) => cornerDown(e, -1)} title="Drag or click to turn back" />}
                  </div>
                )}
                <div className="absolute top-0 h-full" style={{ left: single ? 0 : pageW, width: pageW }} onClick={(e) => pageClick(e, single && e.clientX - e.currentTarget.getBoundingClientRect().left < pageW / 3 ? -1 : 1)}>
                  <PageSheet model={rightStatic} side="right" note={note} look={look} pageCount={contentPages} />
                  {flip && <motion.div className="pointer-events-none absolute inset-0" style={{ opacity: castRight, background: 'linear-gradient(90deg, hsl(0 0% 0% / 0.55), transparent 55%)' }} />}
                  {phase === 'open' && v < views - 1 && !flip && <div className="lib-corner is-right" onPointerDown={(e) => cornerDown(e, 1)} title="Drag or click to turn the page" />}
                  {phase === 'open' && <div className="lib-ribbon" style={{ right: 12, width: 12, height: ph + 30 }} />}
                </div>
                {flip && (
                  <motion.div className="lib-leaf z-10" style={{ left: single ? 0 : pageW, width: pageW, transform: leafTransform }}>
                    <div className="lib-leaf-face">
                      <PageSheet model={leafFront} side="right" note={note} look={look} pageCount={contentPages} />
                      <motion.div className="pointer-events-none absolute inset-0" style={{ opacity: frontShade, background: 'linear-gradient(90deg, hsl(0 0% 0% / 0.5), transparent 70%)' }} />
                      <motion.div className="pointer-events-none absolute inset-y-0 w-1/3" style={{ left: sheen, background: 'linear-gradient(90deg, transparent, hsl(40 60% 98% / 0.35), transparent)' }} />
                    </div>
                    <div className="lib-leaf-face is-back">
                      <PageSheet model={single ? { kind: 'blank', last: false } : leafBack} side="left" note={note} look={look} pageCount={contentPages} />
                      <motion.div className="pointer-events-none absolute inset-0" style={{ opacity: backShade, background: 'linear-gradient(270deg, hsl(0 0% 0% / 0.5), transparent 70%)' }} />
                    </div>
                  </motion.div>
                )}
              </div>
            )
          )}

          {/* Front cover: closed while flying, swings open on the spine */}
          {coverVisible && (
            <motion.div
              className="lib-leaf z-20"
              style={{ left: single ? 0 : pageW, width: pageW + 10, top: -9, height: ph + 18 }}
              initial={{ rotateY: phase === 'closing' ? -180 : 0 }}
              animate={{ rotateY: coverAngle }}
              transition={{ duration: dur(0.7), ease: [0.45, 0.05, 0.25, 1] }}
              onAnimationComplete={afterCover}
            >
              <div className="lib-leaf-face" style={{ borderRadius: 4 }}>
                <CoverFace note={note} look={look} big />
                <div className="lib-ribbon" style={{ right: 44, top: 'auto', bottom: -24, height: 32 }} />
              </div>
              <div className="lib-leaf-face is-back" style={{ background: look.cover, borderRadius: 4 }}>
                <div className="absolute" style={{ inset: '9px 0 9px 10px' }}>
                  <PageSheet model={{ kind: 'endpaper' }} side="left" note={note} look={look} pageCount={contentPages} />
                </div>
              </div>
            </motion.div>
          )}
        </motion.div>
      </div>}

      {/* Page controls */}
      {phase === 'open' && !editing && (
        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="absolute inset-x-0 z-10 flex items-center justify-center gap-3 text-sm text-[hsl(var(--paper)/0.85)]" style={{ bottom: `calc(${coarse ? 10 : 20}px + var(--paper-bottom))` }}>
          <ToolButton label="Previous page (←)" onClick={() => turn(-1)} disabled={v === 0}><ChevronLeft className="h-4 w-4" /></ToolButton>
          <span className="min-w-[9rem] text-center font-display tracking-wide sm:min-w-[11rem]">{pageLabel}</span>
          <ToolButton label="Next page (→)" onClick={() => turn(1)} disabled={v >= views - 1}><ChevronRight className="h-4 w-4" /></ToolButton>
          {v > 0 && <ToolButton label="Back to the start (Home)" onClick={() => setV(0)}><Rewind className="h-4 w-4" /></ToolButton>}
        </motion.div>
      )}
    </div>
  );
}

function ToolButton({ label, onClick, children, disabled, active }: { label: string; onClick: () => void; children: React.ReactNode; disabled?: boolean; active?: boolean }) {
  return (
    <button type="button" aria-label={label} title={label} disabled={disabled} onClick={(e) => { e.stopPropagation(); onClick(); }}
      className={cn('tactile grid h-9 w-9 place-items-center rounded-full pointer-coarse:h-11 pointer-coarse:w-11 border border-[hsl(var(--brass)/0.5)] bg-[hsl(28_30%_12%/0.85)] text-[hsl(var(--brass))] disabled:opacity-30', active && 'bg-[hsl(var(--brass))] text-[hsl(30_30%_10%)]')}>
      {children}
    </button>
  );
}
