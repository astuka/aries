// Dice: a D6 and a D20 you can pick up and throw. A tiny physics loop (velocity, friction, a vertical
// bounce, wall bounces) drives position; the face flickers while it tumbles and settles on a random value.
import { useCallback, useEffect, useRef, useState } from 'react';

export type DieKind = 'd6' | 'd20';
export const DIE_SIZE: Record<DieKind, number> = { d6: 54, d20: 62 };
export const DIE_SIDES: Record<DieKind, number> = { d6: 6, d20: 20 };

export type DieState = {
  kind: DieKind;
  x: number; y: number; // center on the felt
  z: number; // height above the felt (for shadow/scale)
  vx: number; vy: number; vz: number; // px/s
  angle: number;
  value: number;
  rolling: boolean;
  shown: number; // face shown (flickers while rolling)
  rollId: number; // increments per settled roll (for result chips)
};

type Bounds = { w: number; h: number };
const randFace = (k: DieKind) => 1 + Math.floor(Math.random() * DIE_SIDES[k]);

export function makeDie(kind: DieKind, x: number, y: number, value?: number): DieState {
  const v = value ?? randFace(kind);
  return { kind, x, y, z: 0, vx: 0, vy: 0, vz: 0, angle: kind === 'd6' ? -8 : 6, value: v, shown: v, rolling: false, rollId: 0 };
}

/** Owns the dice and their physics loop. onSettle(kind, value, x, y) fires when a throw comes to rest. */
export function useDice(initial: DieState[], bounds: React.MutableRefObject<Bounds>, onSettle: (d: DieState) => void, reduced: boolean) {
  const [dice, setDice] = useState<DieState[]>(initial);
  const ref = useRef(dice);
  ref.current = dice;
  const raf = useRef<number | null>(null);
  const last = useRef(0);
  const settleRef = useRef(onSettle);
  settleRef.current = onSettle;

  const step = useCallback((t: number) => {
    const dt = Math.min(0.033, (t - (last.current || t)) / 1000);
    last.current = t;
    const { w, h } = bounds.current;
    const settled: DieState[] = [];
    const next = ref.current.map((d) => {
      if (!d.rolling) return d;
      const r = DIE_SIZE[d.kind] / 2;
      let { x, y, z, vx, vy, vz, angle } = d;
      x += vx * dt; y += vy * dt; z += vz * dt;
      vz -= 2200 * dt;
      if (z <= 0) {
        z = 0;
        // Bounce only off a real impact; small hops would otherwise micro-bounce forever.
        vz = vz < -260 ? -vz * 0.42 : 0;
      }
      const drag = z > 0 ? 1.1 : 3.6; // felt grabs the die when it's down
      const f = Math.exp(-drag * dt);
      vx *= f; vy *= f;
      if (x < r) { x = r; vx = Math.abs(vx) * 0.6; }
      if (x > w - r) { x = w - r; vx = -Math.abs(vx) * 0.6; }
      if (y < r) { y = r; vy = Math.abs(vy) * 0.6; }
      if (y > h - r) { y = h - r; vy = -Math.abs(vy) * 0.6; }
      const speed = Math.hypot(vx, vy);
      angle += (speed * dt * 0.9 + (z > 0 ? 240 * dt : 0)) * (vx >= 0 ? 1 : -1);
      const shown = speed > 40 || z > 0 ? (Math.random() < 0.35 ? randFace(d.kind) : d.shown) : d.value;
      if (speed < 22 && z === 0 && vz === 0) {
        const done = { ...d, x, y, z: 0, vx: 0, vy: 0, vz: 0, angle, rolling: false, shown: d.value, rollId: d.rollId + 1 };
        settled.push(done);
        return done;
      }
      return { ...d, x, y, z, vx, vy, vz, angle, shown };
    });
    ref.current = next;
    setDice(next);
    settled.forEach((d) => settleRef.current(d));
    if (next.some((d) => d.rolling)) raf.current = requestAnimationFrame(step);
    else { raf.current = null; last.current = 0; }
  }, [bounds]);

  const kick = useCallback(() => {
    if (raf.current == null) { last.current = 0; raf.current = requestAnimationFrame(step); }
  }, [step]);

  useEffect(() => () => { if (raf.current != null) cancelAnimationFrame(raf.current); }, []);

  /** Throw a die with a velocity (px/s). Its final value is decided now (fair), revealed on landing. */
  const throwDie = useCallback((kind: DieKind, vx: number, vy: number, from?: { x: number; y: number }) => {
    const value = randFace(kind);
    if (reduced) {
      const next = ref.current.map((d) => d.kind === kind
        ? { ...d, ...(from ?? {}), value, shown: value, rolling: false, rollId: d.rollId + 1 } : d);
      ref.current = next; setDice(next);
      const d = next.find((n) => n.kind === kind)!;
      settleRef.current(d);
      return;
    }
    const sp = Math.hypot(vx, vy);
    const k = sp > 2400 ? 2400 / sp : 1;
    const next = ref.current.map((d) => d.kind === kind
      ? { ...d, ...(from ?? {}), vx: vx * k, vy: vy * k, vz: 520 + Math.random() * 260, z: 1, value, rolling: true } : d);
    ref.current = next;
    setDice(next);
    kick();
  }, [kick, reduced]);

  /** Roll in place: a short random toss. */
  const roll = useCallback((kind: DieKind) => {
    const a = Math.random() * Math.PI * 2;
    const s = 500 + Math.random() * 700;
    throwDie(kind, Math.cos(a) * s, Math.sin(a) * s);
  }, [throwDie]);

  /** Move a die directly (while it's held). */
  const place = useCallback((kind: DieKind, x: number, y: number, z = 0) => {
    const next = ref.current.map((d) => (d.kind === kind ? { ...d, x, y, z, rolling: false } : d));
    ref.current = next;
    setDice(next);
  }, []);

  return { dice, throwDie, roll, place };
}

const D6_PIPS: Record<number, [number, number][]> = {
  1: [[50, 50]],
  2: [[28, 28], [72, 72]],
  3: [[26, 26], [50, 50], [74, 74]],
  4: [[28, 28], [72, 28], [28, 72], [72, 72]],
  5: [[26, 26], [74, 26], [50, 50], [26, 74], [74, 74]],
  6: [[28, 24], [72, 24], [28, 50], [72, 50], [28, 76], [72, 76]],
};

export function DieGlyph({ kind, value }: { kind: DieKind; value: number }) {
  if (kind === 'd6') {
    return (
      <svg viewBox="0 0 100 100" className="h-full w-full" aria-hidden>
        <rect x="4" y="4" width="92" height="92" rx="20" className="deck-d6-body" />
        <rect x="10" y="9" width="80" height="34" rx="14" className="deck-die-gloss" />
        {(D6_PIPS[value] ?? D6_PIPS[1]).map(([cx, cy], i) => <circle key={i} cx={cx} cy={cy} r="8.5" className="deck-d6-pip" />)}
      </svg>
    );
  }
  // D20 seen face-on: hexagon silhouette, a centre triangle facet with the number, surrounding facets.
  return (
    <svg viewBox="0 0 100 100" className="h-full w-full" aria-hidden>
      <polygon points="50,2 92,26 92,74 50,98 8,74 8,26" className="deck-d20-body" />
      <polygon points="50,22 78,70 22,70" className="deck-d20-face" />
      <g className="deck-d20-edge">
        <polyline points="50,2 50,22" /><polyline points="92,26 78,70" /><polyline points="8,26 22,70" />
        <polyline points="50,22 92,26" /><polyline points="50,22 8,26" /><polyline points="22,70 50,98 78,70" />
        <polyline points="22,70 8,74" /><polyline points="78,70 92,74" />
      </g>
      <text x="50" y="59" textAnchor="middle" className="deck-d20-num" fontSize={value >= 10 ? 21 : 24}>{value}</text>
    </svg>
  );
}
