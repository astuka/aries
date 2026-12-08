// HUD, Next round button, build tray, inspector and run sheet for the Factory view.
import { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Heart, Factory as FactoryIcon, Plus, Trash2, X, Undo2, ListChecks, ToggleLeft, Check, Cog } from 'lucide-react';
import type { SkillNode } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import type { MachineState } from './layout';

// ---------------------------------------------------------------- HUD
export function Hud(props: {
  health: number | null; round: number; left: number; done: number; damage: number; unpulled: number; parked: number;
}) {
  const { health, round, left, done, damage, unpulled, parked } = props;
  const hpColor = health === null ? '' : health <= 10 ? 'text-red-400' : health <= 25 ? 'text-orange-300' : 'text-emerald-300';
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

function HudCell({ label, children, title }: { label: string; children: React.ReactNode; title?: string }) {
  return (
    <div className="flex flex-col justify-center border-r border-black/40 px-3 py-1.5 last:border-r-0" title={title}>
      <div className="text-[9px] font-semibold uppercase tracking-[0.14em] text-stone-500">{label}</div>
      <div className="flex items-center gap-1 text-[15px] font-bold tabular-nums text-stone-100">{children}</div>
    </div>
  );
}

// ---------------------------------------------------------------- Next round
export function NextRoundButton({ damage, left, levers, onReset }: {
  damage: number; left: number; levers: number; onReset: (withDamage: boolean) => Promise<boolean>;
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
        <div className="fx-guard">
          <button type="button" className="fx-big-button flex flex-col items-center justify-center" onClick={() => setOpen(true)} aria-label="Next round">
            <Undo2 className="h-5 w-5 -scale-x-100" />
            <span className="font-display text-[13px] leading-none">Next</span>
            <span className="font-display text-[13px] leading-none">round</span>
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
          <DialogFooter className="flex-col gap-2 sm:flex-row">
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
export function BuildTray({ unplaced, onStartPlace, onCreateRoutine, onAutoLayout }: {
  unplaced: SkillNode[];
  onStartPlace: (e: React.PointerEvent, kind: 'routine' | 'lever', id: string | null, label: string) => void;
  onCreateRoutine: (label: string) => void;
  onAutoLayout: () => void;
}) {
  const [draft, setDraft] = useState('');
  return (
    <motion.aside
      data-tray
      initial={{ x: -24, opacity: 0 }}
      animate={{ x: 0, opacity: 1 }}
      exit={{ x: -24, opacity: 0 }}
      className="pointer-events-auto flex max-h-full w-64 flex-col overflow-hidden rounded-lg border border-black/60 bg-[hsl(24_10%_9%/0.95)] shadow-[var(--shadow-drop)]"
    >
      <div className="border-b border-black/50 px-3 py-2">
        <div className="font-display text-lg view-accent">Parts</div>
        <div className="text-xs text-stone-400">Drag onto the floor. Drag a machine to move it, drag its dot to lay a belt, click a belt to remove it.</div>
      </div>
      <div className="space-y-2 border-b border-black/50 p-3">
        <TrayPart onPointerDown={e => onStartPlace(e, 'lever', null, 'Lever')} icon={<ToggleLeft className="h-4 w-4" />} accent>
          Lever <span className="text-xs text-stone-400">(choose a path)</span>
        </TrayPart>
        <form
          className="flex gap-1.5"
          onSubmit={e => { e.preventDefault(); if (draft.trim()) { onCreateRoutine(draft.trim()); setDraft(''); } }}
        >
          <Input value={draft} onChange={e => setDraft(e.target.value)} placeholder="New routine…" className="h-8 text-sm" aria-label="New routine name" />
          <Button size="icon" className="h-8 w-8 shrink-0" type="submit" aria-label="Add routine"><Plus className="h-4 w-4" /></Button>
        </form>
      </div>
      <div className="flex items-center justify-between px-3 pt-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-stone-500">
        <span>Unplaced routines ({unplaced.length})</span>
      </div>
      <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-3 pt-2">
        {unplaced.length === 0 && <div className="text-xs text-stone-500">Every routine is on the floor.</div>}
        {unplaced.map(n => (
          <TrayPart key={n.id} onPointerDown={e => onStartPlace(e, 'routine', n.id, n.label)} icon={<Cog className="h-4 w-4" />}>
            <span className="truncate">{n.label}</span>
          </TrayPart>
        ))}
      </div>
      <div className="border-t border-black/50 p-2">
        <Button variant="ghost" size="sm" className="w-full text-xs text-stone-400" onClick={onAutoLayout}>Re-tidy every routine in tree order</Button>
      </div>
    </motion.aside>
  );
}

function TrayPart({ children, icon, onPointerDown, accent }: { children: React.ReactNode; icon: React.ReactNode; onPointerDown: (e: React.PointerEvent) => void; accent?: boolean }) {
  return (
    <div
      onPointerDown={onPointerDown}
      className={cn(
        'tactile flex cursor-grab touch-none select-none items-center gap-2 rounded-md border px-2.5 py-1.5 text-sm active:cursor-grabbing',
        accent ? 'border-[hsl(var(--view-accent)/0.6)] bg-[hsl(var(--view-accent)/0.15)] text-stone-100' : 'border-black/50 bg-[hsl(30_6%_18%)] text-stone-200',
      )}
    >
      <span className={accent ? 'view-accent' : 'text-stone-400'}>{icon}</span>
      {children}
    </div>
  );
}

// ---------------------------------------------------------------- Inspector
export function Inspector({ node, outgoing, labelOf, onRename, onClose, onUnplace, onDeleteLever, onSetOutputs, onRemoveBelt }: {
  node: SkillNode;
  outgoing: Array<{ to: string; port: string | null }>;
  labelOf: (id: string) => string;
  onRename: (label: string) => void;
  onClose: () => void;
  onUnplace: () => void;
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
      initial={{ x: 24, opacity: 0 }}
      animate={{ x: 0, opacity: 1 }}
      exit={{ x: 24, opacity: 0 }}
      className="pointer-events-auto w-72 space-y-3 rounded-lg border border-black/60 bg-[hsl(24_10%_9%/0.95)] p-3 shadow-[var(--shadow-drop)]"
    >
      <div className="flex items-center justify-between">
        <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-stone-500">{lever ? 'Lever' : 'Routine machine'}</div>
        <button type="button" onClick={onClose} className="text-stone-500 hover:text-stone-200" aria-label="Close inspector"><X className="h-4 w-4" /></button>
      </div>
      <BlurInput key={`l-${node.id}`} value={node.label} onCommit={onRename} aria-label="Label" />
      {lever && (
        <div className="space-y-1.5">
          <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-stone-500">Outputs (one is chosen per round)</div>
          {outs.map(o => (
            <div key={o.id} className="flex gap-1.5">
              <BlurInput value={o.label} onCommit={v => onSetOutputs(outs.map(x => (x.id === o.id ? { ...x, label: v } : x)))} aria-label="Output label" />
              <Button
                variant="ghost" size="icon" className="h-8 w-8 shrink-0" disabled={outs.length <= 2}
                onClick={() => onSetOutputs(outs.filter(x => x.id !== o.id))} aria-label={`Remove output ${o.label}`}
              ><X className="h-4 w-4" /></Button>
            </div>
          ))}
          {outs.length < 4 && (
            <Button
              variant="outline" size="sm" className="w-full"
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
            <button type="button" className="text-stone-500 hover:text-red-400" onClick={() => onRemoveBelt(b.to, b.port)} aria-label={`Remove belt to ${labelOf(b.to)}`}><X className="h-3.5 w-3.5" /></button>
          </div>
        ))}
      </div>
      {lever ? (
        <Button variant="destructive" size="sm" className="w-full" onClick={onDeleteLever}><Trash2 className="mr-1 h-3.5 w-3.5" />Delete lever</Button>
      ) : (
        <Button variant="outline" size="sm" className="w-full" onClick={onUnplace}>Take off the floor (keeps the routine)</Button>
      )}
    </motion.aside>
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
      className="h-8 text-sm"
    />
  );
}

// ---------------------------------------------------------------- Run sheet (fast list path)
export type SheetRow = { node: SkillNode; state: MachineState; damage: number };

export function RunSheet({ rows, onToggle, onPull, onClose }: {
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
      initial={{ x: 24, opacity: 0 }}
      animate={{ x: 0, opacity: 1 }}
      exit={{ x: 24, opacity: 0 }}
      className="pointer-events-auto flex max-h-full w-80 flex-col overflow-hidden rounded-lg border border-black/60 bg-[hsl(24_10%_9%/0.95)] shadow-[var(--shadow-drop)]"
    >
      <div className="flex items-center justify-between border-b border-black/50 px-3 py-2">
        <div className="flex items-center gap-2 font-display text-lg view-accent"><ListChecks className="h-4 w-4" />Run sheet</div>
        <button type="button" onClick={onClose} className="text-stone-500 hover:text-stone-200" aria-label="Close run sheet"><X className="h-4 w-4" /></button>
      </div>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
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
                      className={cn('rounded border px-2 py-0.5 text-xs', node.leverChoice === o.id ? 'border-emerald-500 bg-emerald-500/20 text-emerald-200' : 'border-stone-700 text-stone-300 hover:border-[hsl(var(--view-accent))]')}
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
      className={cn('flex w-full items-center gap-2 rounded px-1.5 py-1 text-left text-sm hover:bg-white/5', parked && 'opacity-50')}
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
