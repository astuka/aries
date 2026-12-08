// The toolbox drawer that slides out of the table edge, and the numbered notes pad.
import { useEffect, useRef } from 'react';
import { motion } from 'motion/react';
import { ArrowUpRight, ChevronDown, ChevronUp, Circle, Hand, Maximize, Minus, MousePointer2, PenLine, Plus, Redo2, Square, Trash2, Type, Undo2 } from 'lucide-react';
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
            <button key={t.id} className={btn(p.tool === t.id)} onClick={() => p.setTool(t.id)} title={`${t.label} (${t.key})`} aria-label={t.label} data-tool={t.id}>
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
            <button key={s} className={btn(p.stroke === s)} onClick={() => p.setStroke(s)} aria-label={`stroke ${s}`}>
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

/** Notepad: the overall note plus one numbered line per mark (numbers match the badges). */
export function NotesPad({ shapes, verdict, setVerdict, selectedId, setSelectedId, focusId, onComment, onCommentFocus, onCommentBlur, onDelete, collapsed, setCollapsed }: {
  shapes: Shape[]; verdict: string; setVerdict: (v: string) => void;
  selectedId: string | null; setSelectedId: (id: string | null) => void; focusId: string | null;
  onComment: (id: string, text: string) => void; onCommentFocus: () => void; onCommentBlur: () => void; onDelete: (id: string) => void;
  collapsed: boolean; setCollapsed: (v: boolean) => void;
}) {
  const refs = useRef<Record<string, HTMLTextAreaElement | null>>({});
  useEffect(() => { if (focusId) setTimeout(() => refs.current[focusId]?.focus(), 30); }, [focusId]);
  const empty = !shapes.length && !verdict.trim();
  if (collapsed) {
    return (
      <button onClick={() => setCollapsed(false)} className="review-notepad tactile absolute right-3 top-3 z-20 rounded-md px-3 py-2 text-sm font-display" title="Show notes">
        Notes · {shapes.length}
      </button>
    );
  }
  return (
    <div className="review-notepad absolute right-3 top-3 z-20 flex max-h-[calc(100%-110px)] w-[280px] flex-col rounded-md" style={{ rotate: '0.6deg' }} onPointerDown={(e) => e.stopPropagation()} data-testid="notes">
      <div className="flex items-center justify-between border-b border-[hsl(var(--paper-edge))] px-3 py-2">
        <span className="font-display text-base">Notes</span>
        <button onClick={() => setCollapsed(true)} className="text-xs opacity-60 hover:opacity-100">hide</button>
      </div>
      <div className="overflow-y-auto px-3 py-2">
        <label className="text-[11px] uppercase tracking-wider opacity-60">Overall note (optional)</label>
        <textarea value={verdict} onChange={(e) => setVerdict(e.target.value)} rows={2} placeholder="e.g. Good, but fix the marked bits"
          className="mb-2 mt-0.5 w-full resize-y rounded border border-[hsl(var(--paper-edge))] bg-white/50 px-2 py-1 text-sm outline-none focus:border-[hsl(var(--view-accent))]" data-testid="verdict" />
        {shapes.map((s, i) => (
          <div key={s.id} onClick={() => setSelectedId(s.id)}
            className={`mb-1.5 flex gap-2 rounded px-1 py-1 ${selectedId === s.id ? 'bg-[hsl(var(--view-accent)/0.18)] ring-1 ring-[hsl(var(--view-accent))]' : ''}`}>
            <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full border-2 border-white text-xs font-bold shadow"
              style={{ background: COLORS[s.color], color: s.color === 'yellow' || s.color === 'white' ? '#111' : '#fff', borderColor: s.color === 'white' ? '#111' : '#fff' }}>{i + 1}</span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between text-[11px] opacity-60">
                <span className="truncate">{legendLine({ ...s, n: i + 1, comment: '' }).replace(/^\d+\.\s/, '').replace(/:\s*$/, '')}</span>
                <button onClick={(e) => { e.stopPropagation(); onDelete(s.id); }} className="ml-1 shrink-0 opacity-50 hover:opacity-100" aria-label="Delete mark"><Trash2 className="h-3 w-3" /></button>
              </div>
              <textarea
                ref={(el) => { refs.current[s.id] = el; }}
                value={s.comment ?? ''}
                onChange={(e) => onComment(s.id, e.target.value)}
                onFocus={onCommentFocus} onBlur={onCommentBlur}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); (e.target as HTMLTextAreaElement).blur(); } }}
                rows={1} placeholder={s.type === 'text' ? 'Extra comment (optional)' : 'What about it?'}
                className="w-full resize-none bg-transparent text-sm leading-[28px] outline-none placeholder:italic placeholder:opacity-50"
                data-testid={`comment-${i + 1}`}
              />
            </div>
          </div>
        ))}
        {empty && <p className="py-2 text-sm italic opacity-60">No marks yet. Throw it north as-is and it counts as approved.</p>}
      </div>
    </div>
  );
}
