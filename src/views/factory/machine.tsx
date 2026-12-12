import { memo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Cog, Flame } from 'lucide-react';
import { STATUS_STYLE } from '@/lib/node-status';
import { cn } from '@/lib/utils';
import { MACHINE_H, MACHINE_W, machineLeft, machineTop, type FloorItem, type MachineState } from './layout';

export type PointerTarget = { id: string; part: 'body' } | { id: string; part: 'port'; port: string | null } | { id: string; part: 'output'; port: string };

type CommonProps = {
  item: FloorItem;
  state: MachineState;
  build: boolean;
  selected: boolean;
  drag: { dx: number; dy: number } | null;
  onPointerDown: (e: React.PointerEvent, target: PointerTarget) => void;
};

const LAMP: Record<MachineState, string | undefined> = {
  done: 'green',
  ready: 'amber',
  waiting: undefined,
  'parked-lever': undefined,
  'parked-status': undefined,
};

function frameStyle(item: FloorItem, drag: CommonProps['drag']): React.CSSProperties {
  return {
    left: machineLeft(item.col),
    top: machineTop(item.row),
    width: MACHINE_W,
    height: MACHINE_H,
    transform: drag ? `translate(${drag.dx}px, ${drag.dy}px) rotate(1.5deg) scale(1.04)` : undefined,
    transition: drag ? 'none' : 'left 220ms cubic-bezier(.3,1.4,.5,1), top 220ms cubic-bezier(.3,1.4,.5,1)',
  };
}

export const Machine = memo(function Machine({
  item, state, build, selected, drag, onPointerDown, damage, leverHint,
}: CommonProps & { damage: number; leverHint?: string }) {
  const n = item.node;
  const status = n.status ? STATUS_STYLE[n.status] : null;
  return (
    <div
      data-machine={item.id}
      data-state={state}
      data-selected={selected ? 'true' : undefined}
      className={cn('fx-machine', selected && 'is-selected', drag && 'is-dragging')}
      style={frameStyle(item, drag)}
      onPointerDown={e => onPointerDown(e, { id: item.id, part: 'body' })}
      title={n.label}
      role="button"
      aria-pressed={state === 'done'}
      aria-label={`${n.label}${state === 'done' ? ' (done)' : ''}`}
    >
      <motion.div
        className="absolute inset-0"
        whileTap={build ? undefined : { scale: 0.94, y: 3 }}
        transition={{ type: 'spring', stiffness: 700, damping: 22 }}
      >
        <div className="fx-stripe" />
        <div className="fx-plate"><span>{n.label}</span></div>
        <div className="absolute inset-x-[10px] bottom-[6px] flex h-[14px] items-center gap-1.5">
          <Cog className="fx-gear h-3.5 w-3.5 shrink-0" />
          {state === 'parked-lever' && (
            <span className="fx-chip bg-black/50 text-amber-200" title={leverHint}>parked{leverHint ? ` · ${leverHint}` : ''}</span>
          )}
          {state === 'parked-status' && status && (
            <span className="fx-chip bg-black/50" style={{ color: status.color }}>{status.label}</span>
          )}
          {damage > 0 && (state === 'ready' || state === 'waiting') && (
            <span className="fx-chip bg-red-950/80 text-red-300" title="Health lost at Next round if not done (includes decay)">−{damage}</span>
          )}
          {(n.streak ?? 0) > 1 && state !== 'parked-status' && (
            <span className="fx-chip flex items-center gap-0.5 bg-black/40 text-orange-200"><Flame className="h-2.5 w-2.5" />{n.streak}</span>
          )}
          <span className="ml-auto fx-lamp shrink-0" data-on={LAMP[state]} />
        </div>
        {(state === 'parked-status' || state === 'parked-lever') && <div className="fx-hazard" style={{ height: 3 }} />}
        <AnimatePresence>
          {state === 'done' && (
            <motion.div
              key="stamp"
              className="fx-stamp"
              initial={{ scale: 2.2, opacity: 0, rotate: -18 }}
              animate={{ scale: 1, opacity: 1, rotate: -8 }}
              exit={{ opacity: 0, scale: 0.8 }}
              transition={{ type: 'spring', stiffness: 500, damping: 18 }}
            >
              DONE
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
      <div className="fx-port-in" />
      <div className="fx-port-out" />
      {build && (
        <div
          className="fx-port-handle"
          style={{ right: -10, top: MACHINE_H / 2 - 9 }}
          title="Drag to another machine to lay a belt"
          onPointerDown={e => { e.stopPropagation(); onPointerDown(e, { id: item.id, part: 'port', port: null }); }}
        />
      )}
    </div>
  );
});

const PIVOT = { x: 26, y: 62 };
const PLATE_X = 62;

export const Lever = memo(function Lever({ item, state, build, selected, drag, onPointerDown }: CommonProps) {
  const n = item.node;
  const outs = n.leverOutputs ?? [];
  const choice = n.leverChoice ?? null;
  const plateH = (MACHINE_H - 16) / Math.max(1, outs.length);
  const plateY = (i: number) => 8 + i * plateH;
  const chosenIdx = outs.findIndex(o => o.id === choice);
  // The arm points at the chosen output plate; straight up when the lever is unset.
  const angle = chosenIdx >= 0
    ? (Math.atan2(plateY(chosenIdx) + plateH / 2 - PIVOT.y, PLATE_X + 6 - PIVOT.x) * 180) / Math.PI
    : -90;
  return (
    <div
      data-machine={item.id}
      data-state={state}
      data-lever="1"
      data-selected={selected ? 'true' : undefined}
      className={cn('fx-machine', selected && 'is-selected', drag && 'is-dragging')}
      style={frameStyle(item, drag)}
      onPointerDown={e => onPointerDown(e, { id: item.id, part: 'body' })}
      title={`${n.label}: ${choice ? outs.find(o => o.id === choice)?.label : 'not pulled yet'}`}
      role="group"
      aria-label={`Lever ${n.label}`}
    >
      <div className="fx-hazard" style={{ inset: '0 auto 0 0', width: 7, height: 'auto', borderRadius: '10px 0 0 10px' }} />
      <div
        className="absolute -top-[22px] left-0 max-w-[200px] truncate font-display text-[13px] tracking-wide"
        style={{ color: 'hsl(var(--view-accent))', textShadow: '0 1px 2px #000' }}
      >
        {n.label}
      </div>
      {/* arm: a rod on a pivot that swings to point at the chosen output (straight up = unset) */}
      <div
        className="pointer-events-none absolute rounded-[5px]"
        style={{ left: PIVOT.x - 13, top: PIVOT.y - 6, width: 26, height: 30, background: 'hsl(30 8% 9%)', border: '1px solid hsl(30 8% 30%)' }}
      />
      <motion.div
        className="pointer-events-none absolute"
        style={{ left: PIVOT.x, top: PIVOT.y - 3, width: 50, height: 6, transformOrigin: '0px 3px' }}
        initial={false}
        animate={{ rotate: angle }}
        transition={{ type: 'spring', stiffness: 260, damping: 12, mass: 0.9 }}
      >
        <div className="absolute inset-y-0 left-0 right-[8px] rounded-full" style={{ background: 'linear-gradient(180deg, hsl(40 10% 82%), hsl(40 6% 48%))' }} />
        <div
          className="absolute rounded-full"
          style={{
            right: -6, top: -6, width: 18, height: 18,
            border: '2px solid hsl(30 10% 8%)',
            background: choice
              ? 'radial-gradient(circle at 35% 30%, hsl(8 95% 72%), hsl(4 75% 45%))'
              : 'radial-gradient(circle at 35% 30%, hsl(45 100% 78%), hsl(34 95% 48%))',
          }}
        />
      </motion.div>
      <div
        className="pointer-events-none absolute rounded-full"
        style={{ left: PIVOT.x - 5, top: PIVOT.y - 5, width: 10, height: 10, background: 'hsl(40 15% 60%)', border: '1px solid hsl(30 10% 8%)' }}
      />
      {/* outputs */}
      {outs.map((o, i) => {
        const on = o.id === choice;
        const off = choice !== null && !on;
        return (
          <button
            key={o.id}
            type="button"
            data-lever-output={o.id}
            className={cn(
              'absolute flex items-center gap-1.5 rounded-[4px] px-1.5 text-left text-[13px] font-semibold leading-tight transition',
              on ? 'bg-[hsl(var(--paper))] text-[hsl(var(--paper-ink))] shadow-[0_0_0_2px_hsl(140_60%_45%)]'
                : off ? 'bg-black/30 text-stone-500 line-through decoration-stone-600'
                : 'bg-[hsl(var(--paper)/0.85)] text-[hsl(var(--paper-ink))] hover:bg-[hsl(var(--paper))]',
            )}
            style={{ left: PLATE_X, right: 12, top: plateY(i) + 2, height: plateH - 4 }}
            onPointerDown={e => { e.stopPropagation(); onPointerDown(e, { id: item.id, part: 'output', port: o.id }); }}
            title={build ? 'Drag from the dot to lay a belt' : on ? 'Click to un-pull' : `Pull: ${o.label}`}
          >
            <span className="fx-lamp shrink-0" style={{ width: 8, height: 8 }} data-on={on ? 'green' : undefined} />
            <span className="truncate">{o.label}</span>
          </button>
        );
      })}
      {outs.map((o, i) => (
        <div key={`p-${o.id}`}>
          <div className="fx-port-out" style={{ top: plateY(i) + plateH / 2, height: 12, marginTop: -6 }} />
          {build && (
            <div
              className="fx-port-handle"
              style={{ right: -10, top: plateY(i) + plateH / 2 - 9 }}
              title={`Drag to lay a belt from "${o.label}"`}
              onPointerDown={e => { e.stopPropagation(); onPointerDown(e, { id: item.id, part: 'port', port: o.id }); }}
            />
          )}
        </div>
      ))}
      <div className="fx-port-in" />
      {state === 'ready' && !build && (
        <div className="pointer-events-none absolute -bottom-[18px] left-0 text-[10px] font-semibold uppercase tracking-wider text-amber-300/90">pull me</div>
      )}
    </div>
  );
});
