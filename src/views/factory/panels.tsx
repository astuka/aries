// HUD, Next round button, build tray, inspector and run sheet for the Factory view.
import { useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Heart, Factory as FactoryIcon, Plus, Trash2, X, Undo2, ListChecks, ToggleLeft, Check, Cog } from 'lucide-react';
import type { SkillNode, SkillNodeStatus } from '@/lib/types';
import { STATUS_STYLE } from '@/lib/node-status';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import type { MachineState } from './layout';

// ---------------------------------------------------------------- HUD
export function Hud(props: {
  health: number | null; round: number; left: number; done: number; damage: number; unpulled: number; parked: number; compact?: boolean;
}) {
  const { health, round, left, done, damage, unpulled, parked, compact } = props;
  const hpColor = health === null ? '' : health <= 10 ? 'text-red-400' : health <= 25 ? 'text-orange-300' : 'text-emerald-300';
  if (compact) {
    // phone: one slim strip, every number still visible
    return (
      <div className="pointer-events-auto flex w-full max-w-md items-stretch overflow-hidden rounded-xl border border-black/60 bg-[hsl(24_10%_9%/0.94)] shadow-[var(--shadow-drop)]" data-testid="factory-hud">
        <div className="flex shrink-0 flex-col items-center justify-center px-2.5 text-[hsl(24_30%_10%)]" style={{ background: 'hsl(var(--view-accent))' }} title={`Factory, round ${round}`}>
          <FactoryIcon className="h-4 w-4" />
          <div className="text-[10px] font-bold leading-none tabular-nums">R{round}</div>
        </div>
        <HudCell compact label="Health"><Heart className={cn('h-3.5 w-3.5 fill-current', hpColor)} /><span className={hpColor}>{health ?? '…'}</span></HudCell>
        <HudCell compact label="To do">{left}<span className="text-xs text-stone-500">/{left + done}</span></HudCell>
        <HudCell compact label="At reset">
          <span data-testid="factory-damage" className={damage > 0 ? 'text-red-300' : 'text-emerald-300'}>−{damage}</span>
        </HudCell>
        {unpulled > 0 ? <HudCell compact label="Levers"><span className="text-amber-300">{unpulled}</span></HudCell>
          : parked > 0 ? <HudCell compact label="Parked"><span className="text-stone-400">{parked}</span></HudCell> : null}
      </div>
    );
  }
  return (
    <div className="pointer-events-auto flex items-stretch overflow-hidden rounded-lg border border-black/60 bg-[hsl(24_10%_9%/0.92)] shadow-[var(--shadow-drop)]" data-testid="factory-hud">
      <div className="flex items-center gap-2 border-r border-black/50 px-3 text-[hsl(24_30%_10%)]" style={{ background: 'hsl(var(--view-accent))' }}>
        <FactoryIcon className="h-4 w-4" />
        <div className="leading-none">
          <div className="font-display text-[15px]">Factory</div>
          <div className="text-[10px] font-semibold uppercase tracking-wider opacity-80">Round {round}</div>
        </div>
      </div>
      <HudCell label="Health"><Heart className={cn('h-3.5 w-3.5 fill-current', hpColor)} /><span className={hpColor}>{health ?? '…'}</span></HudCell>
      <HudCell label="To do">{left}<span className="text-xs text-stone-500">/{left + done}</span></HudCell>
      <HudCell label="Next round" title="Health lost at Next round if nothing else gets done (every unfinished routine/task that isn't parked, with decay)">
        <span data-testid="factory-damage" className={damage > 0 ? 'text-red-300' : 'text-emerald-300'}>−{damage}</span>
      </HudCell>
      {unpulled > 0 && <HudCell label="Levers"><span className="text-amber-300">{unpulled} to pull</span></HudCell>}
      {parked > 0 && <HudCell label="Parked"><span className="text-stone-400">{parked}</span></HudCell>}
    </div>
  );
}

function HudCell({ label, children, title, compact }: { label: string; children: React.ReactNode; title?: string; compact?: boolean }) {
  return (
    <div className={cn('flex flex-col justify-center border-r border-black/40 last:border-r-0', compact ? 'min-w-0 flex-1 items-center px-1.5 py-1' : 'px-3 py-1.5')} title={title}>
      <div className="text-[9px] font-semibold uppercase tracking-[0.14em] text-stone-500">{label}</div>
      <div className="flex items-center gap-1 text-[15px] font-bold tabular-nums text-stone-100">{children}</div>
    </div>
  );
}

// ---------------------------------------------------------------- Next round
export function NextRoundButton({ damage, left, levers, onReset, compact }: {
  damage: number; left: number; levers: number; onReset: (withDamage: boolean) => Promise<boolean>; compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const run = async (withDamage: boolean) => {
    setBusy(true);
    try { if (await onReset(withDamage)) setOpen(false); } finally { setBusy(false); }
  };
  return (
    <>
      <div className="pointer-events-auto flex flex-col items-center gap-1.5">
        <div className={cn('fx-guard', compact && 'is-compact')}>
          <button type="button" className={cn('fx-big-button flex flex-col items-center justify-center', compact && 'is-compact')} onClick={() => setOpen(true)} aria-label="Next round">
            <Undo2 className={compact ? 'h-4 w-4 -scale-x-100' : 'h-5 w-5 -scale-x-100'} />
            <span className={cn('font-display leading-none', compact ? 'text-[11px]' : 'text-[13px]')}>Next</span>
            <span className={cn('font-display leading-none', compact ? 'text-[11px]' : 'text-[13px]')}>round</span>
          </button>
        </div>
      </div>
      <Dialog open={open} onOpenChange={o => !busy && setOpen(o)}>
        <DialogContent className="grid-cols-1" data-view="factory">
          <DialogHeader>
            <DialogTitle className="font-display text-2xl">Start the next round?</DialogTitle>
            <DialogDescription asChild>
              <div className="space-y-2 text-sm">
                <p>
                  {left > 0 ? <>You have <b>{left}</b> unfinished machine{left === 1 ? '' : 's'} on the floor. </> : <>The floor is clear. </>}
                  {damage > 0 ? <>Ending the round now costs <b className="text-red-400">{damage} health</b> (decay included).</> : <>No health will be lost.</>}
                </p>
                <ul className="list-inside list-disc text-muted-foreground">
                  <li>Every routine resets; streaks continue for the ones you finished.</li>
                  {levers > 0 && <li>{levers === 1 ? 'The lever springs' : `All ${levers} levers spring`} back to unset.</li>}
                  <li>Machines parked by a lever take no damage and no decay.</li>
                  <li>A snapshot is kept so the round can be rolled back.</li>
                </ul>
              </div>
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex-col gap-2 sm:flex-row [&>button]:pointer-coarse:h-11">
            <Button variant="outline" onClick={() => setOpen(false)} disabled={busy}>Cancel</Button>
            <Button variant="secondary" onClick={() => run(false)} disabled={busy}><Heart className="mr-2 h-4 w-4" />No damage</Button>
            <Button variant="destructive" onClick={() => run(true)} disabled={busy}>{busy ? 'Resetting…' : 'Next round'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

// ---------------------------------------------------------------- Build tray
type PlacePoint = { clientX: number; clientY: number; pointerType?: string };
const SHEET = 'pointer-events-auto flex w-full flex-col overflow-hidden rounded-t-2xl border-t border-black/60 bg-[hsl(24_10%_9%/0.97)] shadow-[0_-14px_30px_-12px_hsl(0_0%_0%/0.9)]';
const SHEET_PAD = { paddingBottom: 'var(--app-bottom-inset, 0px)' } as const;

export function BuildTray({ unplaced, onStartPlace, onTapPlace, onCreateRoutine, onAutoLayout, onDone, compact, hidden, dropHot }: {
  unplaced: SkillNode[];
  /** a machine is being dragged over the tray: releasing sends it back off the floor */
  dropHot?: boolean;
  onStartPlace: (pt: PlacePoint, kind: 'routine' | 'lever', id: string | null, label: string) => void;
  onTapPlace: (kind: 'routine' | 'lever', id: string | null, label: string) => void;
  onCreateRoutine: (label: string) => void;
  onAutoLayout: () => void;
  onDone: () => void;
  compact?: boolean;
  hidden?: boolean;
}) {
  const [draft, setDraft] = useState('');
  const part = (kind: 'routine' | 'lever', id: string | null, label: string) => ({
    onPick: (pt: PlacePoint) => onStartPlace(pt, kind, id, label),
    onTap: () => onTapPlace(kind, id, label),
  });
  return (
    <motion.aside
      data-tray
      initial={compact ? false : { x: -24, opacity: 0 }}
      animate={compact ? { y: hidden ? '85%' : 0, opacity: hidden ? 0.25 : 1 } : { x: 0, opacity: 1 }}
      exit={compact ? undefined : { x: -24, opacity: 0 }}
      transition={{ type: 'spring', stiffness: 420, damping: 38 }}
      className={cn(
        compact ? SHEET : 'pointer-events-auto flex max-h-full w-64 flex-col overflow-hidden rounded-lg border border-black/60 bg-[hsl(24_10%_9%/0.95)] shadow-[var(--shadow-drop)]',
        'relative',
        hidden && 'pointer-events-none',
        dropHot && 'ring-2 ring-[hsl(var(--view-accent))]',
      )}
      style={compact ? SHEET_PAD : undefined}
      data-testid="factory-tray"
      data-drop-hot={dropHot ? 'true' : undefined}
    >
      {dropHot && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-[hsl(24_10%_9%/0.85)] px-6 text-center font-display text-lg view-accent">
          Drop to send it back off the floor
        </div>
      )}
      {compact && <Grabber />}
      <div className={cn('flex items-start gap-2 border-b border-black/50 px-3', compact ? 'pb-2' : 'py-2')}>
        <div className="min-w-0 flex-1">
          <div className="font-display text-lg view-accent">Parts</div>
          <div className="text-xs text-stone-400">
            {compact
              ? 'Tap a part to drop it mid-floor, or hold and drag it into place.'
              : 'Drag onto the floor (or tap a part). Drag a machine to move it, drag its dot to lay a belt, click or tap a belt to remove it.'}
          </div>
        </div>
        {compact && (
          <Button size="sm" onClick={onDone} className="h-11 shrink-0 gap-1.5 bg-[hsl(var(--view-accent))] px-4 text-[hsl(24_30%_10%)] hover:bg-[hsl(var(--view-accent)/0.9)]">
            <Check className="h-4 w-4" />Done
          </Button>
        )}
      </div>
      <div className={cn('space-y-2 border-b border-black/50 p-3', compact && 'flex gap-2 space-y-0')}>
        <TrayPart {...part('lever', null, 'Lever')} icon={<ToggleLeft className="h-4 w-4" />} accent compact={compact}>
          Lever <span className="text-xs text-stone-400">{compact ? '' : '(choose a path)'}</span>
        </TrayPart>
        <form
          className={cn('flex gap-1.5', compact && 'min-w-0 flex-1')}
          onSubmit={e => { e.preventDefault(); if (draft.trim()) { onCreateRoutine(draft.trim()); setDraft(''); } }}
        >
          <Input value={draft} onChange={e => setDraft(e.target.value)} placeholder="New routine…" className={cn('text-sm', compact ? 'h-11 text-base' : 'h-8 pointer-coarse:h-11')} aria-label="New routine name" />
          <Button size="icon" className={cn('shrink-0', compact ? 'h-11 w-11' : 'h-8 w-8 pointer-coarse:h-11 pointer-coarse:w-11')} type="submit" aria-label="Add routine"><Plus className="h-4 w-4" /></Button>
        </form>
      </div>
      <div className="flex items-center justify-between px-3 pt-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-stone-500">
        <span>Routines off the floor ({unplaced.length})</span>
      </div>
      <div className="px-3 pt-1 text-[11px] leading-snug text-stone-500">Every routine in your tree that isn't a machine yet (new routines show up here too). Drag or tap one onto the floor; drag a machine back here, or select it and use Send back, to take it off.</div>
      <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto overscroll-contain p-3 pt-2">
        {unplaced.length === 0 && <div className="text-xs text-stone-500">Every routine is on the floor.</div>}
        {unplaced.map(n => (
          <TrayPart key={n.id} {...part('routine', n.id, n.label)} icon={<Cog className="h-4 w-4" />} compact={compact} offFloorId={n.id}>
            <span className="min-w-0 flex-1 truncate">{n.label}</span>
            {n.status && (
              <span className="shrink-0 rounded px-1 text-[10px] font-semibold" style={{ color: STATUS_STYLE[n.status]?.color, background: 'hsl(0 0% 0% / 0.35)' }}>
                {STATUS_STYLE[n.status]?.label ?? n.status}
              </span>
            )}
          </TrayPart>
        ))}
      </div>
      <div className="border-t border-black/50 p-2">
        <Button variant="ghost" size="sm" className="w-full text-xs text-stone-400 pointer-coarse:h-11" onClick={onAutoLayout}>Re-tidy the floor in tree order</Button>
      </div>
    </motion.aside>
  );
}

function Grabber() {
  return <div aria-hidden className="mx-auto mb-1 mt-2 h-[5px] w-10 shrink-0 rounded-full bg-stone-600" />;
}

/** A draggable tray part. Mouse: drag at once. Touch/pen: a quick tap places it mid-floor; press and
 *  hold (~220 ms) picks it up to drag; moving before that scrolls the list instead. */
function TrayPart({ children, icon, onPick, onTap, accent, compact, offFloorId }: {
  children: React.ReactNode; icon: React.ReactNode; onPick: (pt: PlacePoint) => void; onTap: () => void; accent?: boolean; compact?: boolean; offFloorId?: string;
}) {
  const pending = useRef<{ x: number; y: number; timer: number; picked: boolean; id: number } | null>(null);
  const [armed, setArmed] = useState(false);
  const clear = () => { if (pending.current) window.clearTimeout(pending.current.timer); pending.current = null; setArmed(false); };
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse') { if (e.button === 0) { e.preventDefault(); onPick(e); } return; }
    const pt = { clientX: e.clientX, clientY: e.clientY, pointerType: e.pointerType };
    const timer = window.setTimeout(() => {
      if (!pending.current) return;
      pending.current.picked = true;
      setArmed(true);
      navigator.vibrate?.(8);
      onPick(pt);
    }, 220);
    pending.current = { x: e.clientX, y: e.clientY, timer, picked: false, id: e.pointerId };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const p = pending.current;
    if (!p || p.picked || p.id !== e.pointerId) return;
    if (Math.abs(e.clientX - p.x) + Math.abs(e.clientY - p.y) > 8) clear(); // it's a scroll
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const p = pending.current;
    if (!p || p.id !== e.pointerId) return;
    const tap = !p.picked;
    clear();
    if (tap) onTap();
  };
  return (
    <div
      role="button"
      tabIndex={0}
      data-off-floor={offFloorId}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={clear}
      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onTap(); } }}
      onContextMenu={e => e.preventDefault()}
      className={cn(
        'tactile no-callout flex cursor-grab select-none items-center gap-2 rounded-md border px-2.5 text-sm active:cursor-grabbing',
        'touch-pan-y pointer-fine:touch-none',
        compact ? 'min-h-[46px] py-2' : 'py-1.5 pointer-coarse:min-h-11',
        armed && 'scale-[1.03] shadow-[var(--shadow-drop)]',
        accent ? 'border-[hsl(var(--view-accent)/0.6)] bg-[hsl(var(--view-accent)/0.15)] text-stone-100' : 'border-black/50 bg-[hsl(30_6%_18%)] text-stone-200',
        accent && compact && 'shrink-0',
      )}
    >
      <span className={accent ? 'view-accent' : 'text-stone-400'}>{icon}</span>
      {children}
    </div>
  );
}

// ---------------------------------------------------------------- Inspector
export function Inspector({ node, outgoing, labelOf, onRename, onClose, onUnplace, onArchive, onSetStatus, onDeleteLever, onSetOutputs, onRemoveBelt, compact }: {
  compact?: boolean;
  node: SkillNode;
  outgoing: Array<{ to: string; port: string | null }>;
  labelOf: (id: string) => string;
  onRename: (label: string) => void;
  onClose: () => void;
  onUnplace: () => void;
  onArchive: () => void;
  onSetStatus: (status: SkillNodeStatus | null) => void;
  onDeleteLever: () => void;
  onSetOutputs: (outs: Array<{ id: string; label: string }>) => void;
  onRemoveBelt: (to: string, port: string | null) => void;
}) {
  const lever = node.factoryKind === 'lever';
  const outs = node.leverOutputs ?? [];
  return (
    <motion.aside
      data-tray
      key={node.id}
      initial={compact ? false : { x: 24, opacity: 0 }}
      animate={{ x: 0, opacity: 1 }}
      exit={compact ? undefined : { x: 24, opacity: 0 }}
      className={compact
        ? cn(SHEET, 'min-h-0 space-y-3 overflow-y-auto overscroll-contain px-4 pb-3')
        : 'pointer-events-auto max-h-full w-72 space-y-3 overflow-y-auto rounded-lg border border-black/60 bg-[hsl(24_10%_9%/0.95)] p-3 shadow-[var(--shadow-drop)]'}
      style={compact ? { paddingBottom: 'calc(12px + var(--app-bottom-inset, 0px))' } : undefined}
      data-testid="factory-inspector"
    >
      {compact && <Grabber />}
      <div className="flex items-center justify-between">
        <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-stone-500">{lever ? 'Lever' : 'Routine machine'}</div>
        <button type="button" onClick={onClose} className="-mr-2 flex h-9 w-9 items-center justify-center text-stone-500 hover:text-stone-200 pointer-coarse:h-11 pointer-coarse:w-11" aria-label="Close inspector"><X className="h-4 w-4" /></button>
      </div>
      <BlurInput key={`l-${node.id}`} value={node.label} onCommit={onRename} aria-label="Label" />
      {!lever && <StatusSwitch status={node.status ?? null} onSetStatus={onSetStatus} />}
      {lever && (
        <div className="space-y-1.5">
          <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-stone-500">Outputs (one is chosen per round)</div>
          {outs.map(o => (
            <div key={o.id} className="flex gap-1.5">
              <BlurInput value={o.label} onCommit={v => onSetOutputs(outs.map(x => (x.id === o.id ? { ...x, label: v } : x)))} aria-label="Output label" />
              <Button
                variant="ghost" size="icon" className="h-8 w-8 shrink-0 pointer-coarse:h-11 pointer-coarse:w-11" disabled={outs.length <= 2}
                onClick={() => onSetOutputs(outs.filter(x => x.id !== o.id))} aria-label={`Remove output ${o.label}`}
              ><X className="h-4 w-4" /></Button>
            </div>
          ))}
          {outs.length < 4 && (
            <Button
              variant="outline" size="sm" className="w-full pointer-coarse:h-11"
              onClick={() => onSetOutputs([...outs, { id: crypto.randomUUID().slice(0, 8), label: `Path ${String.fromCharCode(65 + outs.length)}` }])}
            ><Plus className="mr-1 h-3.5 w-3.5" />Add output</Button>
          )}
        </div>
      )}
      <div className="space-y-1">
        <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-stone-500">Belts out</div>
        {outgoing.length === 0 && <div className="text-xs text-stone-500">None. Drag from the orange dot to another machine.</div>}
        {outgoing.map(b => (
          <div key={`${b.port}-${b.to}`} className="flex items-center gap-1.5 text-sm text-stone-300">
            {b.port && <span className="rounded bg-[hsl(var(--view-accent)/0.2)] px-1 text-[11px] view-accent">{outs.find(o => o.id === b.port)?.label ?? '?'}</span>}
            <span className="min-w-0 flex-1 truncate">→ {labelOf(b.to)}</span>
            <button type="button" className="flex h-7 w-7 items-center justify-center text-stone-500 hover:text-red-400 pointer-coarse:h-11 pointer-coarse:w-11" onClick={() => onRemoveBelt(b.to, b.port)} aria-label={`Remove belt to ${labelOf(b.to)}`}><X className="h-3.5 w-3.5" /></button>
          </div>
        ))}
      </div>
      {lever ? (
        <Button variant="destructive" size="sm" className="w-full pointer-coarse:h-11" onClick={onDeleteLever}><Trash2 className="mr-1 h-3.5 w-3.5" />Delete lever</Button>
      ) : (
        <div className="space-y-1 border-t border-black/50 pt-3">
          <Button
            variant="outline" size="sm" data-testid="factory-send-back"
            className="w-full gap-1.5 border-stone-600 bg-white/5 text-stone-100 hover:bg-white/10 pointer-coarse:h-11"
            onClick={onUnplace}
          ><Undo2 className="h-3.5 w-3.5" />Send back to Routines off the floor</Button>
          <div className="text-[11px] leading-snug text-stone-500">Keeps its status and streak. You can also drag the machine onto the Parts list.</div>
          <Button
            variant="ghost" size="sm" data-testid="factory-archive"
            className="mt-2 w-full gap-1.5 text-red-400 hover:bg-red-500/10 hover:text-red-300 pointer-coarse:h-11"
            onClick={onArchive}
          ><Trash2 className="h-3.5 w-3.5" />Archive routine</Button>
        </div>
      )}
    </motion.aside>
  );
}

/** Group inspector for multi-selected machines/levers in Factory Build mode. */
export function MultiInspector({ nodes, onSelectOne, onClose, onSetStatusAll, onUnplaceAll, onArchiveAll, compact }: {
  compact?: boolean;
  nodes: SkillNode[];
  onSelectOne: (id: string) => void;
  onClose: () => void;
  onSetStatusAll: (status: SkillNodeStatus | null) => void;
  onUnplaceAll: () => void;
  onArchiveAll: () => void;
}) {
  const routines = nodes.filter(n => n.factoryKind !== 'lever');
  const levers = nodes.filter(n => n.factoryKind === 'lever');
  const count = nodes.length;
  const heading = routines.length === count
    ? `${count} machines selected`
    : levers.length === count
      ? `${count} levers selected`
      : `${count} items selected`;
  const allActive = routines.length > 0 && routines.every(n => !n.status);
  const allDraft = routines.length > 0 && routines.every(n => n.status === 'draft');
  const seg = (on: boolean) => cn(
    'flex-1 rounded-[5px] px-2 py-1 text-sm font-semibold transition-colors pointer-coarse:min-h-10',
    on ? 'bg-[hsl(var(--view-accent))] text-[hsl(24_30%_10%)]' : 'text-stone-400 hover:text-stone-200',
  );

  return (
    <motion.aside
      data-tray
      key="factory-multi-inspector"
      initial={compact ? false : { x: 24, opacity: 0 }}
      animate={{ x: 0, opacity: 1 }}
      exit={compact ? undefined : { x: 24, opacity: 0 }}
      className={compact
        ? cn(SHEET, 'min-h-0 space-y-3 overflow-y-auto overscroll-contain px-4 pb-3')
        : 'pointer-events-auto max-h-full w-72 space-y-3 overflow-y-auto rounded-lg border border-black/60 bg-[hsl(24_10%_9%/0.95)] p-3 shadow-[var(--shadow-drop)]'}
      style={compact ? { paddingBottom: 'calc(12px + var(--app-bottom-inset, 0px))' } : undefined}
      data-testid="factory-multi-inspector"
    >
      {compact && <Grabber />}
      <div className="flex items-center justify-between">
        <div>
          <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-stone-500">Group selection</div>
          <div className="font-display text-base text-stone-100">{heading}</div>
        </div>
        <button type="button" onClick={onClose} className="-mr-2 flex h-9 w-9 items-center justify-center text-stone-500 hover:text-stone-200 pointer-coarse:h-11 pointer-coarse:w-11" aria-label="Clear selection"><X className="h-4 w-4" /></button>
      </div>
      <div className="flex max-h-24 flex-wrap gap-1 overflow-y-auto">
        {nodes.map(n => (
          <button
            key={n.id}
            type="button"
            onClick={() => onSelectOne(n.id)}
            title="Click to inspect just this item"
            className="max-w-[140px] truncate rounded border border-stone-700 bg-black/35 px-2 py-0.5 text-[11px] text-stone-200 hover:border-stone-500"
          >
            {n.label}
          </button>
        ))}
      </div>
      {routines.length > 0 && (
        <div className="space-y-1.5">
          <div className="flex items-baseline justify-between">
            <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-stone-500">Status ({routines.length} routine{routines.length === 1 ? '' : 's'})</div>
            {!allActive && !allDraft && <span className="text-[10px] italic text-stone-500">Mixed</span>}
          </div>
          <div className="flex gap-1 rounded-md border border-black/60 bg-black/30 p-1">
            <button type="button" data-testid="factory-group-status-draft" onClick={() => onSetStatusAll('draft')} className={seg(allDraft)}>Draft</button>
            <button type="button" data-testid="factory-group-status-active" onClick={() => onSetStatusAll(null)} className={seg(allActive)}>Active</button>
          </div>
          <div className="text-[11px] leading-snug text-stone-500">
            Sets every selected routine to Draft (parked) or Active (counts at Next round).
          </div>
        </div>
      )}
      <div className="space-y-1.5 border-t border-black/50 pt-3">
        {routines.length > 0 && (
          <Button
            variant="outline" size="sm" data-testid="factory-group-send-back"
            className="w-full gap-1.5 border-stone-600 bg-white/5 text-stone-100 hover:bg-white/10 pointer-coarse:h-11"
            onClick={onUnplaceAll}
          ><Undo2 className="h-3.5 w-3.5" />Send {routines.length} back off the floor</Button>
        )}
        <Button
          variant="ghost" size="sm" data-testid="factory-group-archive"
          className="w-full gap-1.5 text-red-400 hover:bg-red-500/10 hover:text-red-300 pointer-coarse:h-11"
          onClick={onArchiveAll}
        ><Trash2 className="h-3.5 w-3.5" />{levers.length > 0 ? `Delete / archive ${count} items` : `Archive ${routines.length} routines`}</Button>
      </div>
    </motion.aside>
  );
}

/** Draft = parked (no reset damage, no decay, not counted). Active = clears the status, so the machine counts at Next round. */
function StatusSwitch({ status, onSetStatus }: { status: SkillNodeStatus | null; onSetStatus: (s: SkillNodeStatus | null) => void }) {
  const active = !status;
  const other = status && status !== 'draft' ? STATUS_STYLE[status]?.label ?? status : null;
  const seg = (on: boolean) => cn(
    'flex-1 rounded-[5px] px-2 py-1 text-sm font-semibold transition-colors pointer-coarse:min-h-10',
    on ? 'bg-[hsl(var(--view-accent))] text-[hsl(24_30%_10%)]' : 'text-stone-400 hover:text-stone-200',
  );
  return (
    <div className="space-y-1.5">
      <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-stone-500">Status</div>
      <div
        role="switch" aria-checked={active} aria-label="Active (off = draft)" data-testid="factory-status-toggle" tabIndex={0}
        onClick={() => onSetStatus(active ? 'draft' : null)}
        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSetStatus(active ? 'draft' : null); } }}
        className="flex cursor-pointer gap-1 rounded-md border border-black/60 bg-black/30 p-1"
      >
        <span className={seg(status === 'draft')}>Draft</span>
        <span className={seg(active)}>Active</span>
      </div>
      <div className="text-[11px] leading-snug text-stone-500">
        {other ? <>Status is <b className="text-stone-300">{other}</b> (parked). </> : null}
        {active ? 'Counts at Next round: unfinished costs health.' : 'Parked: no reset damage, no decay.'}
      </div>
    </div>
  );
}

function BlurInput({ value, onCommit, ...rest }: { value: string; onCommit: (v: string) => void } & Omit<React.ComponentProps<typeof Input>, 'value' | 'onChange'>) {
  const [v, setV] = useState(value);
  const commit = () => { const t = v.trim(); if (t && t !== value) onCommit(t); else setV(value); };
  return (
    <Input
      {...rest}
      value={v}
      onChange={e => setV(e.target.value)}
      onBlur={commit}
      onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { setV(value); (e.target as HTMLInputElement).blur(); } }}
      className="h-8 text-sm pointer-coarse:h-11"
    />
  );
}

// ---------------------------------------------------------------- Run sheet (fast list path)
export type SheetRow = { node: SkillNode; state: MachineState; damage: number };

export function RunSheet({ rows, onToggle, onPull, onClose, compact }: {
  compact?: boolean;
  rows: SheetRow[];
  onToggle: (id: string) => void;
  onPull: (id: string, port: string | null) => void;
  onClose: () => void;
}) {
  const levers = rows.filter(r => r.node.factoryKind === 'lever');
  const todo = rows.filter(r => r.node.factoryKind !== 'lever' && (r.state === 'ready' || r.state === 'waiting'));
  const done = rows.filter(r => r.state === 'done' && r.node.factoryKind !== 'lever');
  const parked = rows.filter(r => r.state === 'parked-lever' || r.state === 'parked-status');
  return (
    <motion.aside
      data-tray
      initial={compact ? false : { x: 24, opacity: 0 }}
      animate={{ x: 0, opacity: 1 }}
      exit={compact ? undefined : { x: 24, opacity: 0 }}
      className={compact ? SHEET : 'pointer-events-auto flex max-h-full w-80 flex-col overflow-hidden rounded-lg border border-black/60 bg-[hsl(24_10%_9%/0.95)] shadow-[var(--shadow-drop)]'}
      style={compact ? SHEET_PAD : undefined}
      data-testid="factory-run-sheet"
    >
      {compact && <Grabber />}
      <div className={cn('flex items-center justify-between border-b border-black/50 px-3', compact ? 'pb-1' : 'py-2')}>
        <div className="flex items-center gap-2 font-display text-lg view-accent"><ListChecks className="h-4 w-4" />Run sheet</div>
        <button type="button" onClick={onClose} className="-mr-2 flex h-9 w-9 items-center justify-center text-stone-500 hover:text-stone-200 pointer-coarse:h-11 pointer-coarse:w-11" aria-label="Close run sheet"><X className="h-4 w-4" /></button>
      </div>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-3">
        {levers.length > 0 && (
          <Section title="Levers">
            {levers.map(({ node }) => (
              <div key={node.id} className="space-y-1">
                <div className="text-sm text-stone-200">{node.label}</div>
                <div className="flex flex-wrap gap-1">
                  {(node.leverOutputs ?? []).map(o => (
                    <button
                      key={o.id} type="button"
                      onClick={() => onPull(node.id, node.leverChoice === o.id ? null : o.id)}
                      className={cn('rounded border px-2 py-0.5 text-xs pointer-coarse:min-h-10 pointer-coarse:px-3 pointer-coarse:text-sm', node.leverChoice === o.id ? 'border-emerald-500 bg-emerald-500/20 text-emerald-200' : 'border-stone-700 text-stone-300 hover:border-[hsl(var(--view-accent))]')}
                    >{o.label}</button>
                  ))}
                </div>
              </div>
            ))}
          </Section>
        )}
        <Section title={`To do (${todo.length})`}>
          {todo.length === 0 && <div className="text-xs text-stone-500">Nothing left on your path.</div>}
          {todo.map(r => <SheetItem key={r.node.id} row={r} onToggle={onToggle} />)}
        </Section>
        {done.length > 0 && <Section title={`Done (${done.length})`}>{done.map(r => <SheetItem key={r.node.id} row={r} onToggle={onToggle} />)}</Section>}
        {parked.length > 0 && <Section title={`Parked (${parked.length})`}>{parked.map(r => <SheetItem key={r.node.id} row={r} onToggle={onToggle} />)}</Section>}
      </div>
    </motion.aside>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-stone-500">{title}</div>
      {children}
    </div>
  );
}

function SheetItem({ row, onToggle }: { row: SheetRow; onToggle: (id: string) => void }) {
  const done = row.state === 'done';
  const parked = row.state.startsWith('parked');
  return (
    <button
      type="button"
      onClick={() => onToggle(row.node.id)}
      className={cn('flex w-full items-center gap-2 rounded px-1.5 py-1 text-left text-sm hover:bg-white/5 pointer-coarse:min-h-11 pointer-coarse:text-[15px]', parked && 'opacity-50')}
    >
      <span className={cn('flex h-4 w-4 shrink-0 items-center justify-center rounded-sm border', done ? 'border-emerald-500 bg-emerald-500/30' : 'border-stone-600')}>
        <AnimatePresence>{done && <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }}><Check className="h-3 w-3 text-emerald-300" /></motion.span>}</AnimatePresence>
      </span>
      <span className={cn('min-w-0 flex-1 truncate', done && 'text-stone-500 line-through')}>{row.node.label}</span>
      {row.state === 'ready' && <span className="fx-lamp" data-on="amber" style={{ width: 7, height: 7 }} />}
      {row.damage > 0 && !done && <span className="text-xs tabular-nums text-red-300">−{row.damage}</span>}
    </button>
  );
}
