// The toolbox drawer that slides out of the table edge, and the numbered notes pad.
import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode, type RefObject } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { motion } from 'motion/react';
import { ArrowUpRight, Check, ChevronDown, ChevronUp, Circle, Hand, Maximize, Minus, MousePointer2, NotebookPen, PenLine, Pencil, Plus, Pointer, PointerOff, Redo2, Square, Trash2, Type, Undo2, X } from 'lucide-react';
import { useVisualViewport } from '@/views/library/touch';
import { COLORS, COLOR_NAMES, STROKES, legendLine, type ColorName, type Shape } from '@/lib/reviews';
import type { Tool } from './photo';

export const TOOLS: { id: Tool; label: string; key: string; icon: typeof Circle }[] = [
  { id: 'select', label: 'Select / move', key: 'V', icon: MousePointer2 },
  { id: 'hand', label: 'Pan (or hold Space / middle-drag)', key: 'H', icon: Hand },
  { id: 'circle', label: 'Circle', key: 'O', icon: Circle },
  { id: 'rect', label: 'Rectangle', key: 'R', icon: Square },
  { id: 'arrow', label: 'Arrow', key: 'A', icon: ArrowUpRight },
  { id: 'freehand', label: 'Freehand pen', key: 'P', icon: PenLine },
  { id: 'text', label: 'Text', key: 'T', icon: Type },
];

type Props = {
  open: boolean; setOpen: (v: boolean) => void;
  tool: Tool; setTool: (t: Tool) => void;
  color: ColorName; setColor: (c: ColorName) => void;
  stroke: number; setStroke: (s: number) => void;
  canUndo: boolean; canRedo: boolean; undo: () => void; redo: () => void;
  canDelete: boolean; onDelete: () => void;
  zoom: number; zoomIn: () => void; zoomOut: () => void; fit: () => void;
};

export function Toolbox(p: Props) {
  const btn = (active: boolean) => `tactile grid h-10 w-10 place-items-center rounded-md ${active ? 'bg-[hsl(var(--view-accent))] text-stone-950 shadow-inner' : 'bg-black/30 text-amber-50/90 hover:bg-black/45'}`;
  return (
    <motion.div
      className="absolute bottom-0 left-1/2 z-20 -translate-x-1/2"
      initial={false}
      animate={{ y: p.open ? 0 : 68 }}
      transition={{ type: 'spring', stiffness: 320, damping: 30 }}
      data-testid="toolbox"
    >
      <button onClick={() => p.setOpen(!p.open)} className="review-drawer mx-auto -mb-px flex items-center gap-1 rounded-t-lg border-b-0 px-4 py-1 text-xs text-amber-100/80" title="Toolbox (X)">
        {p.open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />} Toolbox <span className="review-key">X</span>
      </button>
      <div className="review-drawer flex items-center gap-3 rounded-t-xl px-4 pb-3 pt-3" onPointerDown={(e) => e.stopPropagation()}>
        <div className="flex gap-1">
          {TOOLS.map((t) => (
            <button key={t.id} className={btn(p.tool === t.id)} onClick={() => p.setTool(t.id)} title={`${t.label} (${t.key})`} aria-label={t.label} aria-pressed={p.tool === t.id} data-tool={t.id}>
              <t.icon className="h-5 w-5" />
            </button>
          ))}
        </div>
        <div className="h-8 w-px bg-black/40" />
        <div className="flex w-[92px] flex-wrap gap-[5px]">
          {COLOR_NAMES.map((c, i) => (
            <button key={c} onClick={() => p.setColor(c)} title={`${c} (${i + 1})`} aria-label={c} data-color={c}
              className={`block shrink-0 rounded-full border-2 p-0 transition-transform ${p.color === c ? 'scale-125 border-amber-50' : 'border-black/50 hover:scale-110'}`}
              style={{ background: COLORS[c], width: 18, height: 18, minWidth: 18 }} />
          ))}
        </div>
        <div className="h-8 w-px bg-black/40" />
        <div className="flex items-center gap-1" title="Stroke / text size ([ and ])">
          {STROKES.map((s) => (
            <button key={s} className={btn(p.stroke === s)} onClick={() => p.setStroke(s)} aria-label={`stroke ${s}`} aria-pressed={p.stroke === s} data-stroke={s}>
              <span className="rounded-full" style={{ width: 22, height: 2 + s * 2, background: COLORS[p.color] }} />
            </button>
          ))}
        </div>
        <div className="h-8 w-px bg-black/40" />
        <div className="flex gap-1">
          <button className={btn(false)} onClick={p.undo} disabled={!p.canUndo} title="Undo (Ctrl+Z)" aria-label="Undo"><Undo2 className={`h-5 w-5 ${p.canUndo ? '' : 'opacity-30'}`} /></button>
          <button className={btn(false)} onClick={p.redo} disabled={!p.canRedo} title="Redo (Ctrl+Shift+Z)" aria-label="Redo"><Redo2 className={`h-5 w-5 ${p.canRedo ? '' : 'opacity-30'}`} /></button>
          <button className={btn(false)} onClick={p.onDelete} disabled={!p.canDelete} title="Delete selected (Del)" aria-label="Delete"><Trash2 className={`h-5 w-5 ${p.canDelete ? '' : 'opacity-30'}`} /></button>
        </div>
        <div className="h-8 w-px bg-black/40" />
        <div className="flex items-center gap-1 text-amber-50/90">
          <button className={btn(false)} onClick={p.zoomOut} title="Zoom out (-)" aria-label="Zoom out"><Minus className="h-4 w-4" /></button>
          <span className="w-12 text-center text-xs tabular-nums">{p.zoom}%</span>
          <button className={btn(false)} onClick={p.zoomIn} title="Zoom in (+)" aria-label="Zoom in"><Plus className="h-4 w-4" /></button>
          <button className={btn(false)} onClick={p.fit} title="Fit (0)" aria-label="Fit"><Maximize className="h-4 w-4" /></button>
        </div>
      </div>
    </motion.div>
  );
}

/** Grow a wrapped textarea to fit its text (no inner scrollbar, up to `max` px). */
function useAutoGrow(el: RefObject<HTMLTextAreaElement | null>, on: boolean, value: string, max = Infinity) {
  useLayoutEffect(() => {
    const t = el.current;
    if (!t) return;
    if (!on) { t.style.height = ''; return; }
    t.style.height = 'auto';
    t.style.height = `${Math.min(max, t.scrollHeight)}px`;
  }, [el, on, value, max]);
}

/** Character offset of a click inside a plain-text element (so editing starts where you clicked), or null. */
function caretFromClick(e: MouseEvent, el: Element | null): number | null {
  if (!el) return null;
  const doc = document as Document & { caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null };
  let node: Node | null = null, offset = 0;
  if (doc.caretPositionFromPoint) { const p = doc.caretPositionFromPoint(e.clientX, e.clientY); if (p) { node = p.offsetNode; offset = p.offset; } }
  else if (document.caretRangeFromPoint) { const r = document.caretRangeFromPoint(e.clientX, e.clientY); if (r) { node = r.startContainer; offset = r.startOffset; } }
  if (!node || !el.contains(node)) return null;
  // Text before the clicked node + offset within it (the note is one text node, but be safe).
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let n = 0;
  for (let t = walker.nextNode(); t; t = walker.nextNode()) {
    if (t === node) return n + offset;
    n += t.textContent?.length ?? 0;
  }
  return null;
}

/** One note on the pad (a mark's comment, or the overall note). Same code for both so they behave the same.
 *  A new (empty) note is written as a one-line field. Editing a note that already has text shows the whole text,
 *  wrapped, with the caret where you clicked (Jacob: no scrolling sideways through a long note to find the spot).
 *  Enter / Esc commits and it turns back into the whole text. */
function NoteField({ writing, wrapped, value, onChange, onFocus, onBlur, onFinish, inputRef, placeholder, emptyText, testId, textTestId }: {
  writing: boolean; wrapped: boolean; value: string; onChange: (v: string) => void;
  onFocus?: () => void; onBlur: () => void; onFinish: () => void;
  inputRef: (el: HTMLTextAreaElement | null) => void;
  placeholder: string; emptyText: string; testId: string; textTestId: string;
}) {
  const own = useRef<HTMLTextAreaElement | null>(null);
  useAutoGrow(own, writing && wrapped, value);
  if (writing) {
    return (
      <textarea
        ref={(el) => { own.current = el; inputRef(el); }}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onFocus={onFocus}
        onBlur={onBlur}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); onFinish(); }
          else if (e.key === 'Escape') { e.preventDefault(); onFinish(); }
        }}
        rows={1} wrap={wrapped ? 'soft' : 'off'} enterKeyHint="done"
        placeholder={placeholder}
        className={`block w-full resize-none overflow-hidden bg-transparent text-sm leading-[28px] outline-none placeholder:italic placeholder:opacity-50 pointer-coarse:text-[16px] ${wrapped ? 'whitespace-pre-wrap break-words' : 'whitespace-pre'}`}
        data-wrapped={wrapped ? 'true' : 'false'}
        data-testid={testId}
      />
    );
  }
  return value.trim()
    ? <p className="whitespace-pre-wrap break-words text-sm leading-[28px]" data-note-text data-testid={textTestId}>{value}</p>
    : <p className="text-sm italic leading-[28px] opacity-45">{emptyText}</p>;
}

const VERDICT_ID = '__verdict';

/** Notepad: the overall note plus one numbered line per mark (numbers match the badges). */
export function NotesPad({ shapes, verdict, setVerdict, selectedId, setSelectedId, focusId, onComment, onCommentFocus, onCommentBlur, onDelete, collapsed, setCollapsed, sheetBottom, top = 12, opener = true }: {
  shapes: Shape[]; verdict: string; setVerdict: (v: string) => void;
  selectedId: string | null; setSelectedId: (id: string | null) => void; focusId: string | null;
  onComment: (id: string, text: string) => void; onCommentFocus: () => void; onCommentBlur: () => void; onDelete: (id: string) => void;
  collapsed: boolean; setCollapsed: (v: boolean) => void;
  /** Phones / iPad portrait: show the pad as a bottom sheet (this far above the bottom) instead of on the mat. */
  sheetBottom?: number;
  top?: number;
  /** Show the small "Notes · N" opener on the mat while collapsed (touch layouts have a toolbar button instead). */
  opener?: boolean;
}) {
  const refs = useRef<Record<string, HTMLTextAreaElement | null>>({});
  // The row being written. Every other row shows its whole comment, wrapped. Enter commits.
  const [editingId, setEditingId] = useState<string | null>(null);
  // Editing a note that already had text: keep it wrapped (see NoteField). Decided when editing starts.
  const [wrapped, setWrapped] = useState(false);
  const textOf = (id: string) => (id === VERDICT_ID ? verdict : shapes.find((x) => x.id === id)?.comment ?? '');
  const edit = (id: string, caret?: number | null) => {
    if (id !== VERDICT_ID) setSelectedId(id);
    flushSync(() => { setWrapped(!!textOf(id).trim()); setEditingId(id); }); // render the field, then focus inside the same tap (iOS keyboard)
    const el = refs.current[id];
    if (el) {
      const at = caret == null ? el.value.length : Math.min(caret, el.value.length);
      el.focus(); el.setSelectionRange(at, at);
    }
  };
  /** Click on a note's text: edit it with the caret at the clicked character. */
  const editAt = (id: string, e: MouseEvent<HTMLElement>) => edit(id, caretFromClick(e, e.currentTarget.querySelector('[data-note-text]')));
  useEffect(() => { if (focusId) setTimeout(() => edit(focusId), 30); }, [focusId]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Enter / Done: keep the text, drop the "active" look (row highlight + dashed box on the mark). */
  const finish = (id: string) => {
    refs.current[id]?.blur();
    setEditingId((e) => (e === id ? null : e));
    if (id !== VERDICT_ID) setSelectedId(null);
  };
  const empty = !shapes.length && !verdict.trim();
  if (sheetBottom !== undefined && !(collapsed && opener)) {
    if (collapsed) return null;
    return (
      <Sheet label="Notes" bottom={sheetBottom} wide maxFrac={0.62}>
        <div className="flex shrink-0 items-center justify-between border-b border-[hsl(var(--paper-edge))] px-3 py-1">
          <span className="font-display text-base">Notes · {shapes.length}</span>
          <button onClick={() => setCollapsed(true)} className="grid h-11 w-11 place-items-center rounded-full opacity-70" aria-label="Close notes"><ChevronDown className="h-5 w-5" /></button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-2" data-testid="notes">
          {padBody()}
        </div>
      </Sheet>
    );
  }
  if (collapsed) {
    return (
      <button onClick={() => setCollapsed(false)} className="review-notepad tactile absolute right-3 z-20 rounded-md px-3 py-2 text-sm font-display pointer-coarse:min-h-11" style={{ top }} title="Show notes">
        Notes · {shapes.length}
      </button>
    );
  }
  return (
    <div className="review-notepad absolute right-3 z-20 flex max-h-[calc(100%-110px)] w-[280px] flex-col rounded-md" style={{ rotate: '0.6deg', top }} onPointerDown={(e) => e.stopPropagation()} data-testid="notes">
      <div className="flex items-center justify-between border-b border-[hsl(var(--paper-edge))] px-3 py-2">
        <span className="font-display text-base">Notes</span>
        <button onClick={() => setCollapsed(true)} className="text-xs opacity-60 hover:opacity-100 pointer-coarse:-my-2 pointer-coarse:px-3 pointer-coarse:py-3">hide</button>
      </div>
      <div className="overflow-y-auto overscroll-contain px-3 py-2">
        {padBody()}
      </div>
    </div>
  );

  function padBody() {
    return (
      <>
        {(() => {
          const writing = editingId === VERDICT_ID;
          return (
            <div onClick={(e) => { if (!writing) editAt(VERDICT_ID, e); }} data-testid="verdict-row" data-state={writing ? 'editing' : 'done'}
              className={`mb-2 cursor-text rounded px-1 py-1 ${writing ? 'bg-[hsl(var(--view-accent)/0.18)] ring-1 ring-[hsl(var(--view-accent))]' : ''}`}>
              <div className="flex items-center justify-between gap-1">
                <span className="text-[11px] uppercase tracking-wider opacity-60">Overall note (optional)</span>
                {!writing && (
                  <button onClick={(e) => { e.stopPropagation(); edit(VERDICT_ID); }} className="text-[11px] opacity-50 hover:opacity-100 pointer-coarse:-my-2 pointer-coarse:p-3" aria-label="Edit overall note" title="Edit overall note" data-testid="edit-verdict">
                    <Pencil className="h-3 w-3 pointer-coarse:h-4 pointer-coarse:w-4" />
                  </button>
                )}
                {writing && (
                  <button onMouseDown={(e) => e.preventDefault()} onClick={(e) => { e.stopPropagation(); finish(VERDICT_ID); }} className="text-[11px] opacity-70 hover:opacity-100 pointer-coarse:-my-2 pointer-coarse:p-3" aria-label="Done" title="Done (Enter)">
                    <Check className="h-3.5 w-3.5 pointer-coarse:h-4 pointer-coarse:w-4" />
                  </button>
                )}
              </div>
              <NoteField
                writing={writing} wrapped={wrapped} value={verdict} onChange={setVerdict}
                onBlur={() => setEditingId((e) => (e === VERDICT_ID ? null : e))}
                onFinish={() => finish(VERDICT_ID)}
                inputRef={(el) => { refs.current[VERDICT_ID] = el; }}
                placeholder="e.g. Good, but fix the marked bits · Enter to finish"
                emptyText="No overall note · tap to add"
                testId="verdict" textTestId="verdict-text"
              />
            </div>
          );
        })()}
        {shapes.map((s, i) => {
          const writing = editingId === s.id;
          const active = writing || selectedId === s.id;
          const comment = s.comment ?? '';
          return (
            <div key={s.id} onClick={(e) => { if (!writing) editAt(s.id, e); }} data-testid={`note-${i + 1}`} data-state={writing ? 'editing' : 'done'}
              className={`group/note mb-1.5 flex cursor-text gap-2 rounded px-1 py-1 ${active ? 'bg-[hsl(var(--view-accent)/0.18)] ring-1 ring-[hsl(var(--view-accent))]' : ''}`}>
              <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full border-2 border-white text-xs font-bold shadow"
                style={{ background: COLORS[s.color], color: s.color === 'yellow' || s.color === 'white' ? '#111' : '#fff', borderColor: s.color === 'white' ? '#111' : '#fff' }}>{i + 1}</span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-1 text-[11px] opacity-60">
                  <span className="truncate">{legendLine({ ...s, n: i + 1, comment: '' }).replace(/^\d+\.\s/, '').replace(/:\s*$/, '')}</span>
                  <span className="flex shrink-0 items-center">
                    {!writing && (
                      <button onClick={(e) => { e.stopPropagation(); edit(s.id); }} className="opacity-50 hover:opacity-100 pointer-coarse:-my-2 pointer-coarse:p-3" aria-label="Edit comment" title="Edit comment" data-testid={`edit-${i + 1}`}>
                        <Pencil className="h-3 w-3 pointer-coarse:h-4 pointer-coarse:w-4" />
                      </button>
                    )}
                    {writing && (
                      <button onMouseDown={(e) => e.preventDefault()} onClick={(e) => { e.stopPropagation(); finish(s.id); }} className="opacity-70 hover:opacity-100 pointer-coarse:-my-2 pointer-coarse:p-3" aria-label="Done" title="Done (Enter)">
                        <Check className="h-3.5 w-3.5 pointer-coarse:h-4 pointer-coarse:w-4" />
                      </button>
                    )}
                    <button onClick={(e) => { e.stopPropagation(); onDelete(s.id); }} className="ml-1 opacity-50 hover:opacity-100 pointer-coarse:-my-2 pointer-coarse:p-3" aria-label="Delete mark"><Trash2 className="h-3 w-3 pointer-coarse:h-4 pointer-coarse:w-4" /></button>
                  </span>
                </div>
                <NoteField
                  writing={writing} wrapped={wrapped} value={comment} onChange={(v) => onComment(s.id, v)}
                  onFocus={onCommentFocus}
                  onBlur={() => { onCommentBlur(); setEditingId((e) => (e === s.id ? null : e)); }}
                  onFinish={() => finish(s.id)}
                  inputRef={(el) => { refs.current[s.id] = el; }}
                  placeholder={s.type === 'text' ? 'Extra comment (optional)' : 'What about it? Enter to finish'}
                  emptyText={s.type === 'text' ? 'No extra comment' : 'No comment · tap to add'}
                  testId={`comment-${i + 1}`} textTestId={`comment-text-${i + 1}`}
                />
              </div>
            </div>
          );
        })}
        {empty && <p className="py-2 text-sm italic opacity-60">No marks yet. Throw it north as-is and it counts as approved.</p>}
      </>
    );
  }
}


// ---------------------------------------------------------------------------------------------------------------
// Touch (iPhone / iPad): a compact floating toolbar and bottom sheets.

type TouchProps = Props & {
  orientation: 'bottom' | 'side';
  fingerDraws: boolean; setFingerDraws: (v: boolean) => void; pencil: boolean;
  notesCount?: number; onNotes?: () => void;
};

const tbtn = (active: boolean) => `tactile grid h-11 w-11 shrink-0 place-items-center rounded-lg ${active ? 'bg-[hsl(var(--view-accent))] text-stone-950 shadow-inner' : 'bg-black/30 text-amber-50/90 active:bg-black/50'}`;

function Swatches({ color, setColor, cols }: { color: ColorName; setColor: (c: ColorName) => void; cols: number }) {
  return (
    <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${cols}, 44px)` }}>
      {COLOR_NAMES.map((c) => (
        <button key={c} onClick={() => setColor(c)} aria-label={c} aria-pressed={color === c} data-color={c}
          className="tactile grid h-11 w-11 place-items-center rounded-full">
          <span className={`block h-8 w-8 rounded-full border-2 ${color === c ? 'border-amber-50 ring-2 ring-[hsl(var(--view-accent))]' : 'border-black/50'}`} style={{ background: COLORS[c] }} />
        </button>
      ))}
    </div>
  );
}

function Strokes({ stroke, setStroke, color }: { stroke: number; setStroke: (s: number) => void; color: ColorName }) {
  return (
    <>
      {STROKES.map((w) => (
        <button key={w} className={tbtn(stroke === w)} onClick={() => setStroke(w)} aria-label={`stroke ${w}`} aria-pressed={stroke === w} data-stroke={w}>
          <span className="rounded-full" style={{ width: 22, height: 2 + w * 2, background: COLORS[color] }} />
        </button>
      ))}
    </>
  );
}

/** Zoom out / % / zoom in on tablets, as on desktop: pinching is awkward with an iPad keyboard (a trackpad pinch
 *  zooms the whole page). Its own pill in the mat corner: the side toolbar is already taller than a landscape iPad. */
export function ZoomPill({ zoom, zoomIn, zoomOut }: { zoom: number; zoomIn: () => void; zoomOut: () => void }) {
  return (
    <div className="review-drawer pointer-events-auto flex items-center gap-1 rounded-xl p-1.5" data-testid="zoom-pill"
      onPointerDown={(e) => e.stopPropagation()}>
      <button className={tbtn(false)} onClick={zoomOut} aria-label="Zoom out" title="Zoom out (-)" data-testid="zoom-out"><Minus className="h-5 w-5" /></button>
      <span className="w-11 text-center text-xs tabular-nums text-amber-50/85" data-testid="zoom-pct">{zoom}%</span>
      <button className={tbtn(false)} onClick={zoomIn} aria-label="Zoom in" title="Zoom in (+)" data-testid="zoom-in"><Plus className="h-5 w-5" /></button>
    </div>
  );
}

export function TouchToolbar(p: TouchProps) {
  const [palette, setPalette] = useState(false);
  const finger = (
    <button className={tbtn(p.fingerDraws)} onClick={() => p.setFingerDraws(!p.fingerDraws)} data-testid="finger-draws"
      aria-pressed={p.fingerDraws} aria-label={p.fingerDraws ? 'Finger draws (tap: finger pans)' : 'Finger pans (tap: finger draws)'}
      title={p.fingerDraws ? 'One finger draws. Tap so one finger pans (Pencil still draws).' : 'One finger pans; draw with the Pencil. Tap so one finger draws too.'}>
      {p.fingerDraws ? <Pointer className="h-5 w-5" /> : <PointerOff className="h-5 w-5" />}
    </button>
  );
  const tools = TOOLS.map((t) => (
    <button key={t.id} className={tbtn(p.tool === t.id)} onClick={() => p.setTool(t.id)} aria-label={t.label} aria-pressed={p.tool === t.id} data-tool={t.id}>
      <t.icon className="h-5 w-5" />
    </button>
  ));
  const history = (
    <>
      <button className={tbtn(false)} onClick={p.undo} disabled={!p.canUndo} aria-label="Undo"><Undo2 className={`h-5 w-5 ${p.canUndo ? '' : 'opacity-30'}`} /></button>
      <button className={tbtn(false)} onClick={p.redo} disabled={!p.canRedo} aria-label="Redo"><Redo2 className={`h-5 w-5 ${p.canRedo ? '' : 'opacity-30'}`} /></button>
      <button className={tbtn(false)} onClick={p.onDelete} disabled={!p.canDelete} aria-label="Delete"><Trash2 className={`h-5 w-5 ${p.canDelete ? '' : 'opacity-30'}`} /></button>
      <button className={tbtn(false)} onClick={p.fit} aria-label="Fit"><Maximize className="h-5 w-5" /></button>
    </>
  );
  const notes = p.onNotes && (
    <button className={`${tbtn(false)} relative`} onClick={p.onNotes} aria-label="Notes" data-testid="notes-button">
      <NotebookPen className="h-5 w-5" />
      {!!p.notesCount && <span className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-[hsl(var(--brass))] px-1 text-[11px] font-bold text-stone-900">{p.notesCount}</span>}
    </button>
  );

  if (p.orientation === 'side') {
    return (
      <div className="review-drawer pointer-events-auto grid max-h-full grid-cols-2 gap-1 overflow-y-auto overscroll-contain rounded-xl p-1.5" data-testid="toolbox"
        onPointerDown={(e) => e.stopPropagation()}>
        {tools}
        <div className="col-span-2 my-0.5 h-px bg-black/40" />
        <div className="col-span-2"><Swatches color={p.color} setColor={p.setColor} cols={2} /></div>
        <div className="col-span-2 my-0.5 h-px bg-black/40" />
        <Strokes stroke={p.stroke} setStroke={p.setStroke} color={p.color} />
        {finger}
        <div className="col-span-2 my-0.5 h-px bg-black/40" />
        {history}
        {notes}
      </div>
    );
  }
  return (
    <div className="pointer-events-auto relative" data-testid="toolbox" onPointerDown={(e) => e.stopPropagation()}>
      {palette && (
        <motion.div initial={{ y: 12, opacity: 0 }} animate={{ y: 0, opacity: 1 }} className="review-drawer absolute bottom-full left-0 right-0 mb-2 flex flex-col items-center gap-2 rounded-xl p-2">
          <Swatches color={p.color} setColor={(c) => { p.setColor(c); setPalette(false); }} cols={4} />
          <div className="flex gap-1"><Strokes stroke={p.stroke} setStroke={p.setStroke} color={p.color} /></div>
        </motion.div>
      )}
      <div className="review-drawer flex flex-col gap-1 rounded-xl p-1.5">
        <div className="flex justify-between gap-1">{tools}</div>
        <div className="flex justify-between gap-1">
          <button className={tbtn(palette)} onClick={() => setPalette(!palette)} aria-label="Colour and stroke" aria-expanded={palette} data-testid="palette">
            <span className="block h-7 w-7 rounded-full border-2 border-amber-50" style={{ background: COLORS[p.color] }} />
          </button>
          {history}
          {finger}
          {notes}
        </div>
      </div>
    </div>
  );
}

/** A sheet anchored to the bottom of the visible viewport: above the tab bar, or above the iOS keyboard when open. */
export function Sheet({ children, bottom = 0, label, wide = false, maxFrac = 1 }: { children: ReactNode; bottom?: number; label: string; wide?: boolean; maxFrac?: number }) {
  const vv = useVisualViewport();
  const room = (vv.keyboard > 40 ? vv.height : vv.height - bottom) - 16;
  return createPortal(
    <div data-view="reviews" className="pointer-events-none fixed inset-x-0 z-[70] flex justify-center px-2"
      style={{ bottom: vv.keyboard > 40 ? vv.keyboard + 6 : bottom }}>
      <motion.div initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ type: 'spring', stiffness: 380, damping: 32 }}
        role="dialog" aria-label={label}
        className={`review-notepad pointer-events-auto flex w-full flex-col ${wide ? 'max-w-xl' : 'max-w-lg'} overflow-hidden rounded-xl shadow-2xl`}
        style={{ maxHeight: Math.max(160, Math.min(room, vv.height * maxFrac)) }}
        onPointerDown={(e) => e.stopPropagation()}>
        {children}
      </motion.div>
    </div>,
    document.body,
  );
}

/** Text written ON the photo, typed in a sheet (16px, so iOS doesn't zoom); a live preview shows on the print. */
export function TextSheet({ inputRef, value, color, isNew, onChange, onDone, onCancel }: {
  inputRef: RefObject<HTMLTextAreaElement | null>; value: string; color: ColorName; isNew: boolean;
  onChange: (v: string) => void; onDone: () => void; onCancel: () => void;
}) {
  return (
    <Sheet label="Text on the photo" bottom={12}>
      <div className="flex items-center gap-2 px-3 pt-2 text-sm">
        <span className="h-4 w-4 rounded-full border border-black/40" style={{ background: COLORS[color] }} />
        <span className="font-display">{isNew ? 'Write on the photo' : 'Edit the text'}</span>
        <button onClick={onCancel} className="ml-auto grid h-11 w-11 place-items-center rounded-full opacity-70" aria-label="Cancel text"><X className="h-5 w-5" /></button>
      </div>
      <div className="flex items-end gap-2 px-3 pb-3">
        <textarea ref={inputRef} value={value} onChange={(e) => onChange(e.target.value)} rows={2} placeholder="Type…" enterKeyHint="done"
          onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); onDone(); } if (e.key === 'Escape') onCancel(); }}
          className="min-h-11 flex-1 resize-none rounded-md border border-[hsl(var(--paper-edge))] bg-white/60 px-2 py-2 text-[16px] leading-snug outline-none focus:border-[hsl(var(--view-accent))]"
          data-testid="text-sheet-input" />
        <button onClick={onDone} className="tactile inline-flex h-11 items-center gap-1 rounded-full bg-[hsl(var(--view-accent))] px-4 font-semibold text-stone-950"><Check className="h-4 w-4" />Done</button>
      </div>
    </Sheet>
  );
}

/** After drawing (or selecting) a mark on touch: its comment, in a bottom sheet. Not auto-focused (no keyboard pop per stroke). */
export function CommentSheet({ shape, index, bottom, onComment, onFocus, onBlur, onDelete, onClose }: {
  shape: Shape; index: number; bottom: number;
  onComment: (text: string) => void; onFocus: () => void; onBlur: () => void; onDelete: () => void; onClose: () => void;
}) {
  const ta = useRef<HTMLTextAreaElement>(null);
  // A mark that already has a comment: show the whole comment wrapped, not one long sideways-scrolling line.
  const [wrapped] = useState(() => !!shape.comment?.trim());
  useAutoGrow(ta, wrapped, shape.comment ?? '', 160);
  /** Done = Enter: keep the comment, close the sheet, deselect the mark (no more active styling). */
  const done = () => { ta.current?.blur(); onClose(); };
  return (
    <Sheet label={`Comment on mark ${index + 1}`} bottom={bottom}>
      <div className="flex items-center gap-2 px-3 pt-1.5">
        <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full border-2 text-xs font-bold shadow"
          style={{ background: COLORS[shape.color], color: shape.color === 'yellow' || shape.color === 'white' ? '#111' : '#fff', borderColor: shape.color === 'white' ? '#111' : '#fff' }}>{index + 1}</span>
        <span className="min-w-0 flex-1 truncate text-xs opacity-70">{legendLine({ ...shape, n: index + 1, comment: '' }).replace(/^\d+\.\s/, '').replace(/:\s*$/, '')}</span>
        <button onClick={onDelete} className="grid h-11 w-11 place-items-center rounded-full opacity-70" aria-label="Delete mark"><Trash2 className="h-5 w-5" /></button>
        <button onClick={onClose} className="grid h-11 w-11 place-items-center rounded-full opacity-70" aria-label="Close comment"><ChevronDown className="h-5 w-5" /></button>
      </div>
      <div className="flex items-center gap-2 px-3 pb-3">
        <textarea ref={ta} value={shape.comment ?? ''} onChange={(e) => onComment(e.target.value)} onFocus={onFocus} onBlur={onBlur} rows={1} wrap={wrapped ? 'soft' : 'off'}
          placeholder={shape.type === 'text' ? 'Extra comment (optional)' : 'What about it? (optional)'} enterKeyHint="done"
          onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); done(); } }}
          className={`min-w-0 flex-1 resize-none rounded-md ${wrapped ? 'min-h-11 overflow-y-auto whitespace-pre-wrap break-words' : 'h-11 overflow-hidden whitespace-pre'} border border-[hsl(var(--paper-edge))] bg-white/60 px-2 py-2 text-[16px] leading-snug outline-none focus:border-[hsl(var(--view-accent))]`}
          data-testid="comment-sheet" />
        <button onMouseDown={(e) => e.preventDefault()} onClick={done} data-testid="comment-done"
          className="tactile inline-flex h-11 shrink-0 items-center gap-1 rounded-full bg-[hsl(var(--view-accent))] px-4 font-semibold text-stone-950"><Check className="h-4 w-4" />Done</button>
      </div>
    </Sheet>
  );
}
