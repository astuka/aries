import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { NOTE_KINDS, shortlistRank, type LibraryNote } from '@/lib/library';
import { cn } from '@/lib/utils';
import { bookLook, primaryTag, type BookLook } from './book-style';
import { CoverFace, SpineFace } from './book-art';
import { SHELF_LABEL } from './data';

export type GroupBy = 'kind' | 'tag';
type Item = { note: LibraryNote; look: BookLook; face: boolean; width: number };
type Row = { key: string; top: number; label: string | null; count: number; items: Item[]; empty?: boolean; fiction?: boolean };

const UPRIGHT = 22;
const PAD = 16;
const ZONE = 214;      // room for the tallest book plus the hover lift
const ROW_H = ZONE + 12 + 22 + 16;
const GAP = 1;

function sections(notes: LibraryNote[], groupBy: GroupBy): { key: string; label: string; notes: LibraryNote[] }[] {
  const order = (a: LibraryNote, b: LibraryNote) => (Number(b.pinned) - Number(a.pinned)) || a.title.localeCompare(b.title);
  // Fiction: Jacob's shortlist, in priority order (shortlist-<n> tag), always the top shelf.
  const fictionOrder = (a: LibraryNote, b: LibraryNote) => (shortlistRank(a) - shortlistRank(b)) || a.title.localeCompare(b.title);
  const fiction = notes.filter((n) => n.kind === 'fiction').sort(fictionOrder);
  if (groupBy === 'kind') {
    return NOTE_KINDS.map((k) => ({ key: k, label: SHELF_LABEL[k], notes: k === 'fiction' ? fiction : notes.filter((n) => n.kind === k).sort(order) }))
      .filter((s) => s.key !== 'fiction' || s.notes.length > 0);
  }
  const rest = notes.filter((n) => n.kind !== 'fiction');
  // Tag shelves: each book goes on the shelf of its most specific shared tag (fewest books, at least 4).
  // Umbrella tags that cover over 40% of the library would swallow everything, so they never make a shelf.
  const count = new Map<string, number>();
  for (const n of rest) for (const t of n.tags) count.set(t, (count.get(t) ?? 0) + 1);
  for (const [t, c] of count) if (c < 4 || c > rest.length * 0.4) count.delete(t);
  const shelf = new Map<string, LibraryNote[]>();
  for (const n of rest) {
    const shared = n.tags.filter((t) => count.has(t)).sort((a, b) => (count.get(a)! - count.get(b)!) || a.localeCompare(b));
    const t = shared[0] ?? '';
    (shelf.get(t) ?? shelf.set(t, []).get(t)!).push(n);
  }
  const tagged = [...shelf.entries()]
    .sort((a, b) => (a[0] === '' ? 1 : b[0] === '' ? -1 : b[1].length - a[1].length || a[0].localeCompare(b[0])))
    .map(([t, ns]) => ({ key: `tag:${t}`, label: t ? `#${t}` : 'Unsorted', notes: ns.sort(order) }));
  return fiction.length ? [{ key: 'fiction', label: SHELF_LABEL.fiction, notes: fiction }, ...tagged] : tagged;
}

function layout(notes: LibraryNote[], groupBy: GroupBy, width: number): Row[] {
  const inner = Math.max(200, width - 2 * UPRIGHT - 2 * PAD);
  const rows: Row[] = [];
  let top = 0;
  for (const s of sections(notes, groupBy)) {
    let items: Item[] = []; let used = 0; let first = true;
    const flush = (force = false) => {
      if (!items.length && !force) return;
      rows.push({ key: `${s.key}:${rows.length}`, top, label: first ? s.label : null, count: s.notes.length, items, empty: !s.notes.length, fiction: s.key === 'fiction' });
      top += ROW_H; items = []; used = 0; first = false;
    };
    for (const note of s.notes) {
      const look = bookLook(note);
      const face = note.pinned && note.kind !== 'fiction';
      const w = face ? look.coverW + 10 : look.w + GAP;
      if (used + w > inner && items.length) flush();
      items.push({ note, look, face, width: w }); used += w;
    }
    flush(!s.notes.length);
  }
  return rows;
}

type Props = {
  notes: LibraryNote[];
  groupBy: GroupBy;
  hitIds: Set<string> | null;
  firstHit: string | null;
  hiddenId: string | null;
  deskRef: RefObject<HTMLElement | null>;
  onDeskHover: (over: boolean) => void;
  onOpen: (note: LibraryNote, rect: DOMRect) => void;
};

type DragState = {
  note: LibraryNote; look: BookLook; rect: DOMRect; startX: number; startY: number; gx: number; gy: number;
  started: boolean; lastX: number; tilt: number; over: boolean; el: HTMLElement;
  pointerId: number; touch: boolean; hold: number; x: number; y: number;
};

export function Bookcase({ notes, groupBy, hitIds, firstHit, hiddenId, deskRef, onDeskHover, onOpen }: Props) {
  const scroller = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 1000, h: 800 });
  const [scrollTop, setScrollTop] = useState(0);
  useLayoutEffect(() => {
    const el = scroller.current; if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el); setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);
  const rows = useMemo(() => layout(notes, groupBy, size.w), [notes, groupBy, size.w]);
  const total = rows.length ? rows[rows.length - 1].top + ROW_H : 0;

  const raf = useRef(0);
  const onScroll = () => {
    cancelAnimationFrame(raf.current);
    raf.current = requestAnimationFrame(() => setScrollTop(scroller.current?.scrollTop ?? 0));
  };
  const visible = rows.filter((r) => r.top + ROW_H > scrollTop - ROW_H && r.top < scrollTop + size.h + ROW_H);

  // Bring the best search hit into view.
  useEffect(() => {
    if (!firstHit || !scroller.current) return;
    const row = rows.find((r) => r.items.some((i) => i.note.id === firstHit));
    if (!row) return;
    const el = scroller.current;
    if (row.top < el.scrollTop || row.top + ROW_H > el.scrollTop + el.clientHeight) el.scrollTo({ top: Math.max(0, row.top - 24), behavior: 'smooth' });
  }, [firstHit, rows]);

  // ---------- drag a book off the shelf ----------
  const drag = useRef<DragState | null>(null);
  const overlay = useRef<HTMLDivElement>(null);
  const spineFace = useRef<HTMLDivElement>(null);
  const coverFace = useRef<HTMLDivElement>(null);
  const suppressClick = useRef(false);
  const [dragging, setDragging] = useState<{ note: LibraryNote; look: BookLook; rect: DOMRect } | null>(null);

  const place = useCallback((x: number, y: number) => {
    const d = drag.current; const o = overlay.current; if (!d || !o) return;
    const dist = Math.hypot(x - d.startX, y - d.startY);
    const t = Math.min(1, dist / 170);
    const w = d.rect.width + (d.look.coverW - d.rect.width) * t;
    d.tilt = d.tilt * 0.8 + Math.max(-10, Math.min(10, (x - d.lastX) * 0.6)) * 0.2;
    d.lastX = x;
    const left = x - d.gx * (w / d.rect.width);
    const top = y - d.gy;
    o.style.width = `${w}px`;
    o.style.transform = `translate(${left}px, ${top - 14 * t}px) rotate(${d.tilt + 3 * t}deg) scale(${1 + 0.06 * t})`;
    if (spineFace.current) spineFace.current.style.opacity = String(1 - t);
    if (coverFace.current) coverFace.current.style.opacity = String(t);
    const desk = deskRef.current?.getBoundingClientRect();
    const over = !!desk && x >= desk.left && x <= desk.right && y >= desk.top - 30 && y <= desk.bottom;
    if (over !== d.over) { d.over = over; onDeskHover(over); }
  }, [deskRef, onDeskHover]);

  // Mouse: a 6px drag lifts the book. Finger/pen: the shelf must keep scrolling, so a book only comes off the
  // shelf after a long-press (~320ms held still) or a deliberate sideways drag; a vertical move is a scroll.
  const clearHold = () => { const d = drag.current; if (d?.hold) { clearTimeout(d.hold); d.hold = 0; } };
  const lift = useCallback((x: number, y: number) => {
    const d = drag.current; if (!d || d.started) return;
    clearHold();
    d.started = true; suppressClick.current = true;
    d.el.classList.remove('is-pressing');
    setDragging({ note: d.note, look: d.look, rect: d.rect });
    requestAnimationFrame(() => place(x, y));
  }, [place]);

  useEffect(() => {
    const move = (e: PointerEvent) => {
      const d = drag.current; if (!d || e.pointerId !== d.pointerId) return;
      d.x = e.clientX; d.y = e.clientY;
      if (!d.started) {
        const dx = e.clientX - d.startX, dy = e.clientY - d.startY;
        if (!d.touch) { if (Math.hypot(dx, dy) >= 6) lift(e.clientX, e.clientY); return; }
        if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.4) { lift(e.clientX, e.clientY); return; }
        if (Math.abs(dy) > 9) { clearHold(); d.el.classList.remove('is-pressing'); drag.current = null; } // it's a scroll
        return;
      }
      place(e.clientX, e.clientY);
    };
    const up = (e: PointerEvent) => {
      const d = drag.current; if (!d || e.pointerId !== d.pointerId) return;
      clearHold(); d.el.classList.remove('is-pressing');
      drag.current = null;
      if (!d.started) return;
      onDeskHover(false);
      const o = overlay.current;
      if (d.over && o && e.type !== 'pointercancel') {
        const r = o.getBoundingClientRect();
        setDragging(null);
        onOpen(d.note, r);
        return;
      }
      // Not on the desk: slide back into the slot.
      if (o) {
        o.style.transition = 'transform 280ms cubic-bezier(.2,.8,.2,1), width 280ms ease';
        o.style.width = `${d.rect.width}px`;
        o.style.transform = `translate(${d.rect.left}px, ${d.rect.top}px) rotate(0deg) scale(1)`;
        if (spineFace.current) { spineFace.current.style.transition = 'opacity 280ms'; spineFace.current.style.opacity = '1'; }
        if (coverFace.current) { coverFace.current.style.transition = 'opacity 280ms'; coverFace.current.style.opacity = '0'; }
      }
      setTimeout(() => setDragging(null), 290);
    };
    // Once a book is in hand, stop the finger from also scrolling the shelf (iOS honours preventDefault here).
    const noScroll = (e: TouchEvent) => { if (drag.current?.started && e.cancelable) e.preventDefault(); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    window.addEventListener('touchmove', noScroll, { passive: false });
    return () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
      window.removeEventListener('touchmove', noScroll);
    };
  }, [place, lift, onOpen, onDeskHover]);

  const startDrag = useCallback((e: React.PointerEvent<HTMLElement>, note: LibraryNote, look: BookLook) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (drag.current) return; // a second finger
    const el = e.currentTarget;
    const rect = el.getBoundingClientRect();
    const touch = e.pointerType !== 'mouse';
    const d: DragState = { note, look, rect, startX: e.clientX, startY: e.clientY, x: e.clientX, y: e.clientY, gx: e.clientX - rect.left, gy: e.clientY - rect.top, started: false, lastX: e.clientX, tilt: 0, over: false, el, pointerId: e.pointerId, touch, hold: 0 };
    drag.current = d;
    if (touch) {
      suppressClick.current = false;
      el.classList.add('is-pressing');
      d.hold = window.setTimeout(() => { if (drag.current === d && !d.started) lift(d.x, d.y); }, 320);
    }
  }, [lift]);

  const click = useCallback((e: React.MouseEvent<HTMLElement>, note: LibraryNote) => {
    if (suppressClick.current) { suppressClick.current = false; return; }
    onOpen(note, e.currentTarget.getBoundingClientRect());
  }, [onOpen]);

  const dimming = !!hitIds;
  return (
    <div ref={scroller} onScroll={onScroll} className="lib-case-back relative h-full w-full overflow-y-auto overflow-x-hidden overscroll-contain" aria-label="Bookcase">
      <div className="relative" style={{ height: Math.max(total + 24, size.h) }}>
        <div className="lib-upright absolute bottom-0 left-0 top-0" style={{ width: UPRIGHT }} />
        <div className="lib-upright absolute bottom-0 right-0 top-0" style={{ width: UPRIGHT }} />
        {visible.map((row) => (
          <ShelfRow key={row.key} row={row} hitIds={hitIds} dimming={dimming} hiddenId={hiddenId} draggingId={dragging?.note.id ?? null} onPointerDown={startDrag} onClick={click} />
        ))}
      </div>
      {dragging && (
        <div ref={overlay} className="lib-drag" style={{ height: dragging.rect.height, width: dragging.rect.width, transform: `translate(${dragging.rect.left}px, ${dragging.rect.top}px)` }}>
          <div ref={coverFace} className="absolute inset-0" style={{ opacity: 0 }}><CoverFace note={dragging.note} look={dragging.look} /></div>
          <div ref={spineFace} className="absolute inset-0"><SpineFace note={dragging.note} look={dragging.look} /></div>
        </div>
      )}
    </div>
  );
}

const ShelfRow = memo(function ShelfRow({ row, hitIds, dimming, hiddenId, draggingId, onPointerDown, onClick }: {
  row: Row; hitIds: Set<string> | null; dimming: boolean; hiddenId: string | null; draggingId: string | null;
  onPointerDown: (e: React.PointerEvent<HTMLElement>, note: LibraryNote, look: BookLook) => void;
  onClick: (e: React.MouseEvent<HTMLElement>, note: LibraryNote) => void;
}) {
  return (
    <div className={cn('absolute', row.fiction && 'lib-row-fiction')} style={{ top: row.top, left: UPRIGHT, right: UPRIGHT, height: ROW_H }}>
      <div className="flex items-end" style={{ height: ZONE, marginTop: 16, paddingLeft: PAD, paddingRight: PAD, gap: GAP }}>
        {row.empty && <div className="mb-6 ml-4 font-display text-sm italic text-[hsl(36_30%_60%/0.6)]">An empty shelf.</div>}
        {row.items.map(({ note, look, face }) => {
          const hit = hitIds?.has(note.id);
          const gone = note.id === hiddenId || note.id === draggingId;
          const label = `${note.title} (${note.kind})`;
          return (
            <button
              key={note.id}
              type="button"
              data-book-id={note.id}
              aria-label={label}
              title={label}
              onPointerDown={(e) => onPointerDown(e, note, look)}
              onClick={(e) => onClick(e, note)}
              onContextMenu={(e) => e.preventDefault()}
              className={cn('lib-book', hit && 'is-hit', dimming && !hit && 'is-dim', gone && 'is-gone')}
              style={{ width: face ? look.coverW : look.w, height: face ? look.h - 4 : look.h, marginLeft: face ? 4 : 0, marginRight: face ? 6 : 0 }}
            >
              {face ? <CoverFace note={note} look={look} /> : <SpineFace note={note} look={look} />}
            </button>
          );
        })}
      </div>
      <div className="lib-plank-top" />
      <div className="lib-plank-front relative">
        {row.label && (
          <span className={cn('lib-plate absolute left-6 top-[3px] rounded-[2px] px-3 font-display text-[11px] leading-4 tracking-[0.12em]', row.fiction && 'is-fiction')}>
            {row.label} <span className="opacity-60">· {row.count}</span>
          </span>
        )}
      </div>
    </div>
  );
});
