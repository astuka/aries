// Dice: a real D6 cube and a D20 icosahedron. Each is a rigid body (position, velocity, orientation
// quaternion, angular velocity) simulated against the felt and the table edges with vertex contacts,
// impulses, friction and restitution. A flick throws it; it tumbles, bounces off the rails and rolls to
// a stop. The result is whichever face ends up on top (read from the final orientation, never rolled
// separately). Rendered as CSS 3D polyhedra (one div per face) under a camera above the table centre;
// the sim loop writes transforms straight to the DOM so React only re-renders when a die settles.
import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from 'react';

import { GEO, add, mul, dot, len, norm, qmul, qnorm, qaxis, rot, qmatrix, qbetween, topFace, restingQ, restTick, step, uniformQ, collideDice, LIGHT, type DieKind, type Body, type V } from './dice-physics';

export type { DieKind };
export type DieRest = { kind: DieKind; x: number; y: number; value: number };
export const DIE_SIZE: Record<DieKind, number> = { d6: 46, d20: 72 }; // footprint (px)

// ---------- component ----------
export type DiceHandle = {
  roll: (kind: DieKind) => void;
  rollAll: () => void;
  /** Throw a die so it lands near (x, y) on the table. */
  throwAt: (kind: DieKind, x: number, y: number) => void;
  place: (kind: DieKind, x: number, y: number) => void;
  rest: () => DieRest[];
};

export const Dice = forwardRef<DiceHandle, {
  initial: DieRest[];
  /** Table size; `top` keeps dice below the top bar (a rail there). */
  size: { w: number; h: number; top?: number };
  reduced: boolean;
  onSettle: (d: DieRest) => void;
  onThrow?: (kind: DieKind) => void;
}>(function Dice({ initial, size, reduced, onSettle, onThrow }, ref) {
  const bounds = useRef(size);
  bounds.current = size;
  const settleRef = useRef(onSettle);
  settleRef.current = onSettle;
  const [shown, setShown] = useState<Record<DieKind, number>>(() => Object.fromEntries(initial.map((d) => [d.kind, d.value])) as Record<DieKind, number>);
  const [rolling, setRolling] = useState<Record<string, boolean>>({});

  const bodies = useMemo<Body[]>(() => initial.map((d) => {
    const geo = GEO[d.kind];
    const f = geo.faces.find((x) => x.value === d.value) ?? geo.faces[0];
    return { kind: d.kind, geo, p: [d.x, d.y, f.inradius], v: [0, 0, 0], q: restingQ(geo, f.value), w: [0, 0, 0], awake: false, held: false, still: 0, t: 0 };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), []);
  const els = useRef<Record<string, { body: HTMLDivElement | null; shadow: HTMLDivElement | null; faces: (HTMLDivElement | null)[] }>>({});
  const raf = useRef<number | null>(null);
  const last = useRef(0);

  const paint = useCallback((b: Body) => {
    const e = els.current[b.kind];
    if (!e?.body) return;
    e.body.style.transform = `translate3d(${b.p[0].toFixed(2)}px, ${b.p[1].toFixed(2)}px, ${b.p[2].toFixed(2)}px) matrix3d(${qmatrix(b.q).map((n) => n.toFixed(5)).join(',')})`;
    b.geo.faces.forEach((f, i) => {
      const el = e.faces[i];
      if (!el) return;
      const nw = rot(b.q, f.normal);
      el.style.setProperty('--shade', Math.max(0, Math.min(0.62, 0.5 - dot(nw, LIGHT) * 0.5)).toFixed(3));
    });
    if (e.shadow) {
      const lift = Math.max(0, b.p[2] - topFace(b).inradius);
      const s = 1 + lift / 160;
      e.shadow.style.transform = `translate(${(b.p[0] + 6 + lift * 0.35).toFixed(1)}px, ${(b.p[1] + 9 + lift * 0.5).toFixed(1)}px) translate(-50%, -50%) scale(${s.toFixed(3)})`;
      e.shadow.style.opacity = String(Math.max(0.18, 0.62 - lift / 260));
    }
  }, []);

  const settle = useCallback((b: Body) => {
    const f = topFace(b);
    // Snap flat onto the face that is up (it is already within a few degrees).
    b.q = qnorm(qmul(qbetween(rot(b.q, f.normal), [0, 0, 1]), b.q));
    const r = DIE_SIZE[b.kind] / 2;
    const { w, h, top = 0 } = bounds.current;
    b.p = [Math.min(Math.max(b.p[0], r), w - r), Math.min(Math.max(b.p[1], top + r), h - r), f.inradius];
    b.v = [0, 0, 0]; b.w = [0, 0, 0]; b.awake = false; b.still = 0;
    paint(b);
    setShown((s) => ({ ...s, [b.kind]: f.value }));
    setRolling((s) => ({ ...s, [b.kind]: false }));
    settleRef.current({ kind: b.kind, x: b.p[0], y: b.p[1], value: f.value });
  }, [paint]);

  const loop = useCallback((t: number) => {
    // Up to 1/20 s per frame (substepped), so a slow phone still sees real-time physics.
    const frame = Math.min(0.05, (t - (last.current || t)) / 1000);
    last.current = t;
    const { w, h, top = 0 } = bounds.current;
    const N = Math.max(1, Math.ceil(frame / (1 / 720)));
    const dt = frame / N;
    // Held dice spin in the hand (shaking), the axis wandering a little every frame.
    for (const b of bodies) {
      if (!b.held) continue;
      const mag = len(b.w) || 1;
      b.w = mul(norm(add(b.w, [(Math.random() - 0.5) * mag * 0.5, (Math.random() - 0.5) * mag * 0.5, (Math.random() - 0.5) * mag * 0.5])), mag);
      b.q = qnorm(qmul(qaxis(b.w, mag * frame), b.q));
    }
    for (let i = 0; i < N; i++) {
      for (const b of bodies) {
        if (!b.awake || b.held || b.still >= 99) continue;
        const floor = step(b, dt, w, h, top);
        b.t += dt;
        if (restTick(b, floor, dt)) b.still = 99;
      }
      if (bodies.length === 2) collideDice(bodies[0], bodies[1]);
    }
    for (const b of bodies) {
      if (b.awake && !b.held && (b.still >= 99 || b.t > 8)) settle(b);
      else if (b.awake || b.held) paint(b);
    }
    if (bodies.some((b) => b.awake || b.held)) raf.current = requestAnimationFrame(loop);
    else { raf.current = null; last.current = 0; }
  }, [bodies, paint, settle]);

  const kick = useCallback(() => { if (raf.current == null) { last.current = 0; raf.current = requestAnimationFrame(loop); } }, [loop]);
  useEffect(() => { bodies.forEach(paint); return () => { if (raf.current != null) cancelAnimationFrame(raf.current); }; }, [bodies, paint]);

  const shake = (b: Body, mag: number) => {
    const r: V = [Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5];
    b.w = mul(norm(r), mag);
  };

  /** Let go of a die with velocity v. A die that isn't already in the hand is picked up and shaken for a
   *  moment first; the orientation is scrambled while it spins, so the throw is fair. */
  const launch = useCallback((kind: DieKind, v: V) => {
    const b = bodies.find((x) => x.kind === kind);
    if (!b) return;
    onThrow?.(kind);
    if (reduced) {
      // No tumbling: a fair random orientation, read off its top face like any other throw.
      b.held = false;
      b.q = uniformQ();
      settle(b);
      return;
    }
    const fire = () => {
      const sp = Math.hypot(v[0], v[1]);
      const cap = sp > 2600 ? 2600 / sp : 1;
      b.q = uniformQ();
      b.v = [v[0] * cap, v[1] * cap, v[2]];
      // Roll forward along the throw (axis = up x velocity) plus a random tumble.
      const rollAxis: V = sp > 1 ? [-v[1] / sp, v[0] / sp, 0] : [1, 0, 0];
      const rnd: V = [(Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2];
      b.w = add(mul(rollAxis, (Math.min(sp, 2600) / b.geo.radius) * 0.55), mul(rnd, 12));
      b.p = [b.p[0], b.p[1], Math.max(b.p[2], b.geo.radius + 4)];
      b.awake = true; b.held = false; b.still = 0; b.t = 0;
      kick();
    };
    setRolling((s) => ({ ...s, [kind]: true }));
    if (b.held) { fire(); return; }
    b.held = true; b.awake = false;
    b.p = [b.p[0], b.p[1], b.geo.radius + 30];
    shake(b, 26);
    kick();
    window.setTimeout(fire, 160);
  }, [bodies, kick, reduced, settle, onThrow]);

  const roll = useCallback((kind: DieKind) => {
    const a = Math.random() * Math.PI * 2, s = 300 + Math.random() * 350;
    launch(kind, [Math.cos(a) * s, Math.sin(a) * s, 560 + Math.random() * 240]);
  }, [launch]);

  useImperativeHandle(ref, () => ({
    roll,
    rollAll: () => { roll('d6'); setTimeout(() => roll('d20'), 90); },
    throwAt: (kind, x, y) => {
      const b = bodies.find((k) => k.kind === kind);
      if (!b) return;
      // Roughly ballistic toward the target; the felt and rolling eat the rest.
      launch(kind, [(x - b.p[0]) * 1.5, (y - b.p[1]) * 1.5, 700]);
    },
    place: (kind, x, y) => {
      const b = bodies.find((k) => k.kind === kind);
      if (!b || b.awake || b.held) return;
      const r = DIE_SIZE[kind] / 2, { w, h, top = 0 } = bounds.current;
      b.p = [Math.min(Math.max(x, r), w - r), Math.min(Math.max(y, top + r), h - r), b.p[2]];
      paint(b);
    },
    rest: () => bodies.map((b) => ({ kind: b.kind, x: b.p[0], y: b.p[1], value: topFace(b).value })),
  }), [bodies, launch, paint, roll]);

  // ---------- pointer: pick up, carry, flick ----------
  const grab = useRef<{ kind: DieKind; pid: number; sx: number; sy: number; ox: number; oy: number; moved: boolean; hist: { x: number; y: number; t: number }[] } | null>(null);
  const onDown = (e: RPointerEvent<HTMLDivElement>, kind: DieKind) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const b = bodies.find((k) => k.kind === kind)!;
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ }
    grab.current = { kind, pid: e.pointerId, sx: e.clientX, sy: e.clientY, ox: b.p[0], oy: b.p[1], moved: false, hist: [{ x: e.clientX, y: e.clientY, t: performance.now() }] };
  };
  const onMove = (e: RPointerEvent<HTMLDivElement>) => {
    const g = grab.current;
    if (!g || g.pid !== e.pointerId) return;
    const dx = e.clientX - g.sx, dy = e.clientY - g.sy;
    if (!g.moved && Math.hypot(dx, dy) < 4) return;
    const b = bodies.find((k) => k.kind === g.kind)!;
    if (!g.moved) { g.moved = true; b.held = true; b.awake = false; b.v = [0, 0, 0]; shake(b, 9); kick(); }
    const now = performance.now();
    g.hist.push({ x: e.clientX, y: e.clientY, t: now });
    while (g.hist.length > 2 && now - g.hist[0].t > 80) g.hist.shift();
    const r = DIE_SIZE[g.kind] / 2;
    const { w, h, top = 0 } = bounds.current;
    const nx = Math.min(Math.max(g.ox + dx, r), w - r), ny = Math.min(Math.max(g.oy + dy, top + r), h - r);
    // Carried in the hand: lifted, turning over in the fingers (the loop spins it).
    b.p = [nx, ny, b.geo.radius + 46];
  };
  const onUp = (e: RPointerEvent<HTMLDivElement>) => {
    const g = grab.current;
    if (!g || g.pid !== e.pointerId) return;
    grab.current = null;
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* already released */ }
    const b = bodies.find((k) => k.kind === g.kind)!;
    if (!g.moved) { if (e.type !== 'pointercancel') roll(g.kind); return; }
    const a = g.hist[0], z = g.hist[g.hist.length - 1];
    const dt = Math.max(16, z.t - a.t) / 1000;
    // Hand speed -> throw speed: a flick across a phone or a desk both land on the felt.
    const vx = ((z.x - a.x) / dt) * 0.55, vy = ((z.y - a.y) / dt) * 0.55;
    if (Math.hypot(vx, vy) < 80) {
      // Set down: it drops out of the hand still turning and lands on whatever face ends up on top.
      onThrow?.(g.kind);
      b.held = false; b.q = uniformQ(); b.v = [0, 0, 0]; b.awake = true; b.still = 0; b.t = 0;
      setRolling((s) => ({ ...s, [g.kind]: true }));
      kick();
      return;
    }
    launch(g.kind, [vx, vy, 260 + Math.min(420, Math.hypot(vx, vy) * 0.25)]);
  };

  return (
    <div className="deck-dice-layer" aria-hidden={false}>
      {bodies.map((b) => (
        <div key={`s-${b.kind}`} className="deck-die3d-shadow" ref={(el) => { (els.current[b.kind] ??= { body: null, shadow: null, faces: [] }).shadow = el; }}
          style={{ width: DIE_SIZE[b.kind] * 0.95, height: DIE_SIZE[b.kind] * 0.95, borderRadius: b.kind === 'd6' ? '22%' : '50%' }} />
      ))}
      {bodies.map((b) => (
        <div key={b.kind} className={`deck-die3d deck-die3d--${b.kind} ${rolling[b.kind] ? 'is-rolling' : ''}`}
          ref={(el) => { (els.current[b.kind] ??= { body: null, shadow: null, faces: [] }).body = el; }}
          data-die={b.kind}
          role="button" tabIndex={0}
          aria-label={`${b.kind.toUpperCase()} showing ${shown[b.kind]}. Click to roll, or pick it up and flick it.`}
          title={`${b.kind.toUpperCase()} · click to roll, pick up and flick to throw`}
          onPointerDown={(e) => onDown(e, b.kind)} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); roll(b.kind); } }}>
          {b.geo.faces.map((f, i) => (
            <div key={i} className={`deck-die3d-face ${f.tri ? 'is-tri' : ''}`} data-value={f.value}
              ref={(el) => { (els.current[b.kind] ??= { body: null, shadow: null, faces: [] }).faces[i] = el; }}
              style={{ width: f.w, height: f.h, transform: f.matrix }}>
              {b.kind === 'd6' ? <Pips n={f.value} /> : <span className="deck-die3d-num" style={{ top: f.h * 0.64 }}>{f.value}{f.value === 6 || f.value === 9 ? '.' : ''}</span>}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
});

const PIPS: Record<number, [number, number][]> = {
  1: [[50, 50]],
  2: [[27, 27], [73, 73]],
  3: [[25, 25], [50, 50], [75, 75]],
  4: [[27, 27], [73, 27], [27, 73], [73, 73]],
  5: [[25, 25], [75, 25], [50, 50], [25, 75], [75, 75]],
  6: [[28, 23], [72, 23], [28, 50], [72, 50], [28, 77], [72, 77]],
};
function Pips({ n }: { n: number }) {
  return <>{(PIPS[n] ?? PIPS[1]).map(([x, y], i) => <i key={i} className={`deck-pip ${n === 1 ? 'is-ace' : ''}`} style={{ left: `${x}%`, top: `${y}%` }} />)}</>;
}
