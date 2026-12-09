// The stack of new prints (east), the reviewed tray (north), the archive pile (west), and the fanned-out browser.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useWidth } from '@/views/library/touch';
import { AnimatePresence, motion } from 'motion/react';
import { Archive, ArrowLeft, ArrowRight, ArrowUp, CheckCheck, ClipboardCheck, ImagePlus, Layers, RotateCcw, Search, Undo2, X } from 'lucide-react';
import { isApproved, signedUrls, type Review } from '@/lib/reviews';
import { formatDistanceToNow } from 'date-fns';

export function hashTilt(id: string, range = 7) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
  return ((h % 1000) / 1000) * range;
}
const thumbPath = (r: Review) => ((r.status === 'reviewed' || r.status === 'processed') && r.annotated_path) || r.image_path;

export function Card({ r, urls, w, className = '', style, eager = false }: { r: Review; urls: Record<string, string>; w: number; className?: string; style?: React.CSSProperties; eager?: boolean }) {
  const url = urls[thumbPath(r)];
  const ratio = r.width && r.height ? Math.min(1.4, Math.max(0.55, r.height / r.width)) : 0.66;
  return (
    <div className={`review-card ${className}`} style={{ width: w, ...style }}>
      <div style={{ height: (w - 12) * ratio }}>{url ? <img src={url} alt="" draggable={false} loading={eager ? 'eager' : 'lazy'} decoding={eager ? 'sync' : 'async'} /> : <div className="review-card-blank" />}</div>
    </div>
  );
}

export function Stamp({ r }: { r: Review }) {
  if (r.status === 'archived') return <span className="review-stamp text-[10px] text-stone-600">ARCHIVED</span>;
  if (r.status === 'processed') return <span className="review-stamp text-[10px] text-emerald-800">PROCESSED</span>;
  if (r.status !== 'reviewed') return <span className="review-stamp text-[10px] text-sky-800">INBOX</span>;
  if (isApproved(r)) return <span className="review-stamp text-[10px] text-emerald-700">APPROVED</span>;
  const n = r.annotations.length;
  return <span className="review-stamp text-[10px] text-red-700">{n ? `${n} MARK${n > 1 ? 'S' : ''}` : 'NOTE'}</span>;
}

/** East: the face-down-ish stack of prints waiting for review. Click or drag the top one onto the mat. */
export function Stack({ items, urls, onGrab, onBrowse, onPick, dropActive, busy }: {
  items: Review[]; urls: Record<string, string>; onGrab: (r: Review) => void; onBrowse: () => void; onPick: () => void; dropActive: boolean; busy: string | null;
}) {
  const shown = items.slice(0, 6).reverse(); // bottom..top
  const top = items[0];
  return (
    <div className="flex h-full flex-col items-center justify-center gap-4 px-3">
      <div className="text-center">
        <div className="font-display text-sm tracking-widest text-amber-100/80">THE STACK</div>
        <div className="text-xs text-amber-100/50">{items.length ? `${items.length} to review` : 'nothing waiting'}</div>
      </div>
      <div
        className={`relative grid place-items-center rounded-xl transition-colors ${dropActive ? 'bg-[hsl(var(--view-accent)/0.25)] outline-2 outline-dashed outline-[hsl(var(--view-accent))]' : ''}`}
        style={{ width: 170, height: 190 }}
      >
        {!items.length && (
          <button onClick={onPick} className="tactile flex h-40 w-36 flex-col items-center justify-center gap-2 rounded-md border-2 border-dashed border-amber-100/25 text-xs text-amber-100/60">
            <ImagePlus className="h-6 w-6" />
            Drop, paste or pick images
          </button>
        )}
        {shown.map((r, i) => {
          const isTop = r.id === top?.id;
          const depth = shown.length - 1 - i;
          const card = <Card r={r} urls={urls} w={140} eager />;
          if (!isTop) {
            return (
              <div key={r.id} className="pointer-events-none absolute" style={{ transform: `translate(${depth * 2}px, ${depth * 3}px) rotate(${hashTilt(r.id) - 3.5}deg)` }}>
                {card}
              </div>
            );
          }
          return (
            <motion.button
              key={r.id}
              data-testid="stack-top"
              title={`${r.title}: click or drag onto the table (→)`}
              className="absolute cursor-grab active:cursor-grabbing"
              style={{ rotate: hashTilt(r.id) - 3.5 }}
              drag
              dragSnapToOrigin
              dragElastic={0.6}
              whileHover={{ y: -6, scale: 1.03 }}
              whileDrag={{ scale: 1.1, rotate: -4, zIndex: 50 }}
              onDragEnd={(_, info) => { if (info.offset.x < -60) onGrab(r); }}
              onTap={() => onGrab(r)}
              initial={false}
            >
              {card}
            </motion.button>
          );
        })}
        {items.length > 0 && (
          <span className="absolute -right-1 -top-1 z-10 grid h-7 min-w-7 place-items-center rounded-full bg-[hsl(var(--brass))] px-1.5 text-sm font-bold text-stone-900 shadow">{items.length}</span>
        )}
      </div>
      {busy && <div className="max-w-[170px] text-center text-xs text-amber-100/70">{busy}</div>}
      <div className="flex gap-2">
        <button onClick={onPick} className="tactile flex items-center gap-1 rounded-md bg-black/30 px-2 py-1 text-xs text-amber-100/80" title="Add images (or drop / paste them anywhere)"><ImagePlus className="h-3.5 w-3.5" /> Add</button>
        <button onClick={onBrowse} disabled={!items.length} className="tactile flex items-center gap-1 rounded-md bg-black/30 px-2 py-1 text-xs text-amber-100/80 disabled:opacity-40" title="Fan out the stack"><Layers className="h-3.5 w-3.5" /> Fan out</button>
      </div>
    </div>
  );
}

/** North tray (reviewed) or west pile (archive). */
export function Pile({ kind, items, urls, onOpen, flash }: { kind: 'north' | 'west'; items: Review[]; urls: Record<string, string>; onOpen: () => void; flash: number }) {
  const shown = items.slice(0, 5).reverse();
  const north = kind === 'north';
  const approved = north ? items.filter(isApproved).length : 0;
  return (
    <button
      data-testid={`pile-${kind}`}
      onClick={onOpen}
      className={`review-tray tactile relative flex items-center rounded-xl ${north ? 'h-[92px] w-[380px] justify-start gap-4 px-4' : 'h-[300px] w-[128px] flex-col justify-start gap-2 py-3'}`}
      title={north ? 'Reviewed: click to fan out (reopen / undo)' : 'Archive: click to fan out (reopen / undo)'}
    >
      <motion.div key={flash} initial={{ scale: flash ? 1.15 : 1 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 300, damping: 15 }}
        className={`relative ${north ? 'h-[70px] w-[110px]' : 'mt-1 h-[100px] w-[100px]'}`}>
        {shown.map((r, i) => (
          <div key={r.id} className="absolute left-1/2 top-1/2" style={{ transform: `translate(-50%, -50%) translate(${i * 1.5}px, ${-i * 1.5}px) rotate(${hashTilt(r.id, 16) - 8}deg)` }}>
            <Card r={r} urls={urls} w={north ? 84 : 84} />
          </div>
        ))}
        {!items.length && <div className="absolute inset-1 rounded border border-dashed border-amber-100/20" />}
      </motion.div>
      <div className={`text-left ${north ? '' : 'mt-auto text-center'}`}>
        <div className="font-display flex items-center gap-1 text-sm tracking-widest text-amber-100/85">
          {north ? <CheckCheck className="h-4 w-4 view-accent" /> : <Archive className="h-4 w-4 text-amber-100/60" />}
          {north ? 'REVIEWED' : 'ARCHIVE'}
        </div>
        <div className="text-xs text-amber-100/50">{items.length} {north ? `· ${approved} approved` : 'set aside'}</div>
        <div className="mt-0.5 text-[10px] text-amber-100/40">{north ? 'fling up · ↑' : 'fling left · ←'}</div>
      </div>
    </button>
  );
}

/** Top-right drawer: reviews an agent has acted on (resolve_review), with what it changed. */
export function ProcessedTray({ items, urls, onOpen }: { items: Review[]; urls: Record<string, string>; onOpen: () => void }) {
  const shown = items.slice(0, 3).reverse();
  return (
    <button data-testid="pile-processed" onClick={onOpen}
      className="review-tray tactile flex h-[64px] w-[176px] items-center gap-2 rounded-xl px-2.5"
      title="Processed by agents: read what they changed, reopen if it isn't done">
      <span className="relative h-[46px] w-[52px] shrink-0">
        {shown.map((r, i) => (
          <span key={r.id} className="absolute left-1/2 top-1/2" style={{ transform: `translate(-50%, -50%) translate(${i * 1.5}px, ${-i * 1.5}px) rotate(${hashTilt(r.id, 14) - 7}deg)` }}>
            <Card r={r} urls={urls} w={44} className="!p-[2px] !pb-[6px]" />
          </span>
        ))}
        {!items.length && <span className="absolute inset-1 rounded border border-dashed border-amber-100/20" />}
      </span>
      <span className="min-w-0 text-left leading-tight">
        <span className="font-display flex items-center gap-1 text-[12px] tracking-widest text-amber-100/80"><ClipboardCheck className="h-3.5 w-3.5" />PROCESSED</span>
        <span className="block text-[11px] text-amber-100/50">{items.length} done by agents</span>
      </span>
    </button>
  );
}

/** Fanned-out browser for a pile (or the stack): reopen, put back, open the marked-up PNG. */
export function FanOut({ kind, title, subtitle, items, onClose, onReopen, onToStack, onArchive, onUnprocess, switchTo }: {
  kind?: 'north' | 'west' | 'east' | 'processed';
  title: string; subtitle?: string; items: Review[]; onClose: () => void; onReopen: (r: Review) => void; onToStack?: (r: Review) => void; onArchive?: (r: Review) => void;
  /** Processed drawer: "not done", back onto the Reviewed pile (the agents' to-do list). */
  onUnprocess?: (r: Review) => void;
  /** Header link to the sibling drawer (Reviewed <-> Processed). */
  switchTo?: { label: string; go: () => void };
}) {
  const [q, setQ] = useState('');
  const [urls, setUrls] = useState<Record<string, string>>({});
  const grid = useRef<HTMLDivElement>(null);
  const gw = useWidth(grid, 1000);
  // Phones: two prints per row; wider: 200px prints.
  const cardW = gw < 560 ? Math.floor((gw - 16) / 2) : 200;
  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? items.filter((r) => [r.title, r.batch, r.source, r.verdict, r.resolution].some((v) => v?.toLowerCase().includes(s))) : items;
  }, [items, q]);
  useEffect(() => {
    const need = filtered.slice(0, 120).flatMap((r) => [r.image_path, r.annotated_path ?? '']).filter((p) => p && !urls[p]);
    if (need.length) signedUrls(need).then((u) => setUrls((o) => ({ ...o, ...u }))).catch(() => {});
  }, [filtered]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);

  return (
    <motion.div className="absolute inset-0 z-40 flex flex-col bg-black/75 backdrop-blur-[2px] pointer-coarse:backdrop-blur-none" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      style={{ paddingBottom: 'var(--paper-bottom, 0px)' }}
      onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 pt-3 sm:px-6 sm:pt-5">
        <h2 className="font-display text-xl tracking-widest text-amber-100">{title}</h2>
        <span className="text-sm text-amber-100/50">{items.length}{subtitle && <span className="hidden sm:inline"> · {subtitle}</span>}</span>
        {switchTo && (
          <button onClick={switchTo.go} data-testid="fan-switch"
            className="tactile order-1 flex h-9 items-center gap-1 rounded-full bg-black/40 px-3 text-xs text-amber-100/85 pointer-coarse:h-11">
            {kind === 'north' ? <ClipboardCheck className="h-3.5 w-3.5" /> : <CheckCheck className="h-3.5 w-3.5" />}{switchTo.label}
          </button>
        )}
        <button onClick={onClose} className="tactile order-2 ml-auto grid h-11 w-11 place-items-center rounded-full bg-black/40 text-amber-100 sm:order-3" aria-label="Close"><X className="h-5 w-5" /></button>
        <label className="order-3 flex w-full items-center gap-2 rounded-md bg-black/40 px-2 py-1 text-sm text-amber-100/80 sm:order-2 sm:ml-6 sm:w-auto">
          <Search className="h-4 w-4 shrink-0" />
          {/* No autofocus on touch: it would throw the keyboard over the prints. */}
          <input autoFocus={!matchMedia('(pointer: coarse)').matches} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter by title, batch, note…" type="search" enterKeyHint="search"
            className="h-9 min-w-0 flex-1 bg-transparent outline-none placeholder:text-amber-100/30 sm:w-64 sm:flex-none pointer-coarse:text-[16px]" />
        </label>
      </div>
      <div className="flex-1 overflow-auto overscroll-contain px-3 py-4 sm:px-6 sm:py-6" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
        <div ref={grid} className="flex flex-wrap content-start gap-x-4 gap-y-6 sm:gap-x-6 sm:gap-y-8">
          <AnimatePresence>
            {filtered.map((r, i) => (
              <motion.div key={r.id} className="group relative" style={{ width: cardW }}
                initial={{ opacity: 0, y: -40, rotate: hashTilt(r.id, 30) - 15, scale: 0.6 }}
                animate={{ opacity: 1, y: 0, rotate: hashTilt(r.id, 6) - 3, scale: 1 }}
                exit={{ opacity: 0, scale: 0.6 }}
                transition={{ delay: Math.min(i, 24) * 0.025, type: 'spring', stiffness: 220, damping: 20 }}
                whileHover={matchMedia('(hover: hover)').matches ? { rotate: 0, y: -6, scale: 1.04, zIndex: 5 } : undefined}>
                <button onClick={() => onReopen(r)} className="block" title="Put it back on the table">
                  <Card r={r} urls={urls} w={cardW} />
                </button>
                <div className="absolute right-2 top-2"><Stamp r={r} /></div>
                <div className="mt-2 truncate text-sm text-amber-50" title={r.title}>{r.title}</div>
                <div className="truncate text-xs text-amber-100/50">
                  {[r.batch, r.source].filter(Boolean).join(' · ') || ' '} · {formatDistanceToNow(new Date(r.reviewed_at ?? r.created_at), { addSuffix: true })}
                </div>
                {r.verdict && <div className="mt-1 line-clamp-2 text-xs italic text-amber-100/70">“{r.verdict}”</div>}
                {r.status === 'processed' && r.resolution && (
                  <div className="paper mt-2 rounded px-2 py-1.5 text-xs leading-snug text-[hsl(var(--paper-ink))]" data-testid="resolution">
                    <div className="mb-0.5 text-[10px] uppercase tracking-wider opacity-60">
                      {(r.processed_by ?? 'agent').replace(/^agent:/, '')}{r.processed_at ? ` · ${formatDistanceToNow(new Date(r.processed_at), { addSuffix: true })}` : ''}
                    </div>
                    <div className="max-h-40 overflow-y-auto whitespace-pre-wrap break-words">{r.resolution}</div>
                  </div>
                )}
                {r.status === 'reviewed' && r.resolution && (
                  <div className="mt-1 line-clamp-3 text-[11px] text-amber-100/55" title={r.resolution}>Reopened. Earlier fix: {r.resolution}</div>
                )}
                <div className="mt-2 flex flex-wrap gap-1.5 opacity-80 group-hover:opacity-100 [@media(hover:none)]:opacity-100 [&>*]:pointer-coarse:min-h-10 [&>*]:pointer-coarse:px-3">
                  {onUnprocess
                    ? <button onClick={() => onUnprocess(r)} data-testid="unprocess" title="Not done: back on the Reviewed pile for an agent" className="tactile flex items-center gap-1 rounded bg-[hsl(var(--view-accent)/0.35)] px-2 py-0.5 text-xs text-amber-50"><RotateCcw className="h-3 w-3" /> Not done, reopen</button>
                    : <button onClick={() => onReopen(r)} className="tactile flex items-center gap-1 rounded bg-[hsl(var(--view-accent)/0.35)] px-2 py-0.5 text-xs text-amber-50"><RotateCcw className="h-3 w-3" /> Reopen</button>}
                  {onUnprocess && <button onClick={() => onReopen(r)} title="Put it on the table to mark it up again" className="tactile flex items-center gap-1 rounded bg-black/40 px-2 py-0.5 text-xs text-amber-50">Re-review</button>}
                  {onToStack && <button onClick={() => onToStack(r)} className="tactile flex items-center gap-1 rounded bg-black/40 px-2 py-0.5 text-xs text-amber-50"><Undo2 className="h-3 w-3" /> To stack</button>}
                  {onArchive && <button onClick={() => onArchive(r)} className="tactile flex items-center gap-1 rounded bg-black/40 px-2 py-0.5 text-xs text-amber-50"><Archive className="h-3 w-3" /> Archive</button>}
                  {r.annotated_path && urls[r.annotated_path] && <a href={urls[r.annotated_path]} target="_blank" rel="noreferrer" className="tactile rounded bg-black/40 px-2 py-0.5 text-xs text-amber-50">Marked PNG</a>}
                </div>
              </motion.div>
            ))}
          </AnimatePresence>
          {!filtered.length && <div className="text-amber-100/50">Nothing here.</div>}
        </div>
      </div>
    </motion.div>
  );
}


/** Phones / iPad portrait: the three piles as a compact strip above the mat (tap to browse / take the next print). */
export function PileStrip({ north, west, inbox, urls, onBrowse, onGrab, onPick, busy, big }: {
  north: Review[]; west: Review[]; inbox: Review[]; urls: Record<string, string>;
  onBrowse: (k: 'north' | 'west' | 'east') => void; onGrab: () => void; onPick: () => void; busy: string | null; big: boolean;
}) {
  const thumbs = (items: Review[]) => !big ? null : (
    <span className="relative inline-block shrink-0" style={{ width: big ? 52 : 38, height: big ? 44 : 34 }}>
      {items.slice(0, 3).reverse().map((r, i) => (
        <span key={r.id} className="absolute left-1/2 top-1/2" style={{ transform: `translate(-50%, -50%) translate(${i * 1.5}px, ${-i * 1.5}px) rotate(${hashTilt(r.id, 14) - 7}deg)` }}>
          <Card r={r} urls={urls} w={big ? 46 : 34} className="!p-[2px] !pb-[6px]" eager />
        </span>
      ))}
      {!items.length && <span className="absolute inset-1 rounded border border-dashed border-amber-100/25" />}
    </span>
  );
  const chip = `review-tray tactile flex min-h-11 min-w-0 items-center rounded-xl py-1 text-left ${big ? 'gap-2 px-2' : 'justify-center px-1.5'}`;
  const label = `font-display flex items-center gap-1 text-amber-100/85 ${big ? 'text-[12px] tracking-widest' : 'text-[13px] tracking-wide'}`;
  const approved = north.filter(isApproved).length;
  return (
    <div className="flex items-stretch gap-2 px-2 pt-2" data-testid="pile-strip">
      <button data-testid="pile-west" onClick={() => onBrowse('west')} className={`${chip} flex-1`} title="Archive: browse, reopen, undo">
        {thumbs(west)}
        <span className="min-w-0 leading-tight">
          <span className={label}><ArrowLeft className="h-3 w-3" />{big ? 'ARCHIVE' : 'Archive'}</span>
          <span className="block truncate text-[11px] text-amber-100/50">{west.length}{big ? ' set aside' : ''}</span>
        </span>
      </button>
      <button data-testid="pile-north" onClick={() => onBrowse('north')} className={`${chip} flex-[1.2]`} title="Reviewed: browse, reopen, undo">
        {thumbs(north)}
        <span className="min-w-0 leading-tight">
          <span className={label}><ArrowUp className="h-3 w-3 view-accent" />{big ? 'REVIEWED' : 'Reviewed'}</span>
          <span className="block truncate text-[11px] text-amber-100/50">{north.length}{big ? ` · ${approved} approved` : ''}</span>
        </span>
      </button>
      <div className="flex flex-1 items-stretch gap-1">
        <button data-testid="stack-top" onClick={inbox.length ? onGrab : onPick} className={`${chip} min-w-0 flex-1`} title={inbox.length ? 'Take the next print' : 'Add images'}>
          {thumbs(inbox)}
          <span className="min-w-0 leading-tight">
            <span className={label}>{big ? 'STACK' : 'Stack'}<ArrowRight className="h-3 w-3" /></span>
            <span className="block truncate text-[11px] text-amber-100/50">{busy ?? (inbox.length ? (big ? `${inbox.length} to review` : `${inbox.length} waiting`) : 'empty')}</span>
          </span>
        </button>
        <div className="flex gap-1">
          <button onClick={onPick} className="tactile grid min-h-11 w-11 place-items-center rounded-lg bg-black/35 text-amber-100/85" aria-label="Add images (photo library / camera)" title="Add images"><ImagePlus className="h-4 w-4" /></button>
          {big && <button onClick={() => onBrowse('east')} disabled={!inbox.length} className="tactile grid min-h-11 w-11 place-items-center rounded-lg bg-black/35 text-amber-100/85 disabled:opacity-40" aria-label="Fan out the stack"><Layers className="h-4 w-4" /></button>}
        </div>
      </div>
    </div>
  );
}
