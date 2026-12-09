// Rigid-body dice physics (pure, no DOM): geometry for a D6 cube and a D20 icosahedron, vertex-contact
// impulses with Coulomb friction against the felt and the table rails, and top-face readout.
export type DieKind = 'd6' | 'd20';

export type V = [number, number, number];
export type Q = [number, number, number, number]; // w, x, y, z

// ---------- tiny vector / quaternion kit ----------
export const add = (a: V, b: V): V => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a: V, s: number): V => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a: V) => Math.hypot(a[0], a[1], a[2]);
export const norm = (a: V): V => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const qmul = (a: Q, b: Q): Q => [
  a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3],
  a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2],
  a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1],
  a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0],
];
export const qnorm = (q: Q): Q => { const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1; return [q[0] / l, q[1] / l, q[2] / l, q[3] / l]; };
export const qaxis = (axis: V, angle: number): Q => { const a = norm(axis), s = Math.sin(angle / 2); return [Math.cos(angle / 2), a[0] * s, a[1] * s, a[2] * s]; };
export function rot(q: Q, v: V): V {
  const [w, x, y, z] = q;
  const t = mul(cross([x, y, z], v), 2);
  return add(add(v, mul(t, w)), cross([x, y, z], t));
}
export function qmatrix(q: Q): number[] { // CSS matrix3d (column-major), rotation only
  const [w, x, y, z] = q;
  return [
    1 - 2 * (y * y + z * z), 2 * (x * y + w * z), 2 * (x * z - w * y), 0,
    2 * (x * y - w * z), 1 - 2 * (x * x + z * z), 2 * (y * z + w * x), 0,
    2 * (x * z + w * y), 2 * (y * z - w * x), 1 - 2 * (x * x + y * y), 0,
    0, 0, 0, 1,
  ];
}
/** Shortest rotation taking unit vector a onto unit vector b. */
export function qbetween(a: V, b: V): Q {
  const c = cross(a, b), d = dot(a, b);
  if (d < -0.9999) return qaxis(Math.abs(a[0]) < 0.9 ? cross(a, [1, 0, 0]) : cross(a, [0, 1, 0]), Math.PI);
  return qnorm([1 + d, c[0], c[1], c[2]]);
}

/** A uniformly random orientation (Shoemake). Applied while a die spins in the hand, so every throw
 *  starts from a fair orientation: an isotropic body spun about one axis would otherwise keep
 *  favouring the face it started on (weak throws really do that with real dice too). */
export function uniformQ(): Q {
  const u1 = Math.random(), u2 = Math.random() * 2 * Math.PI, u3 = Math.random() * 2 * Math.PI;
  const a = Math.sqrt(1 - u1), b = Math.sqrt(u1);
  return [a * Math.sin(u2), a * Math.cos(u2), b * Math.sin(u3), b * Math.cos(u3)];
}

// ---------- geometry ----------
export type Face = { value: number; normal: V; inradius: number; matrix: string; w: number; h: number; tri: boolean };
export type Geo = { verts: V[]; faces: Face[]; radius: number; inertia: number; /** felt rolling resistance (1/s) */ rollDrag: number };

function faceMatrix(o: V, e1: V, e2: V): string {
  const e3 = cross(e1, e2);
  return `matrix3d(${[...e1, 0, ...e2, 0, ...e3, 0, ...o, 1].map((n) => +n.toFixed(5)).join(',')})`;
}

function cube(a: number): Geo {
  const h = a / 2;
  const verts: V[] = [];
  for (const x of [-h, h]) for (const y of [-h, h]) for (const z of [-h, h]) verts.push([x, y, z]);
  // Opposite faces sum to 7, like a real die.
  const defs: [V, V, number][] = [[[0, 0, 1], [1, 0, 0], 1], [[0, 0, -1], [1, 0, 0], 6], [[1, 0, 0], [0, 1, 0], 2], [[-1, 0, 0], [0, 1, 0], 5], [[0, 1, 0], [0, 0, 1], 3], [[0, -1, 0], [0, 0, 1], 4]];
  const faces = defs.map(([n, u0, value]) => {
    const u = u0, v = cross(n, u); // u x v = n (outward)
    const o = sub(sub(mul(n, h), mul(u, h)), mul(v, h)); // top-left corner of the face div
    return { value, normal: n, inradius: h, matrix: faceMatrix(o, u, v), w: a, h: a, tri: false };
  });
  return { verts, faces, radius: h * Math.SQRT2, inertia: (a * a) / 6, rollDrag: 3.5 };
}

function icosahedron(R: number): Geo {
  const p = (1 + Math.sqrt(5)) / 2;
  const raw: V[] = [];
  for (const s1 of [-1, 1]) for (const s2 of [-1, 1]) { raw.push([0, s1, s2 * p], [s1, s2 * p, 0], [s2 * p, 0, s1]); }
  const k = R / Math.hypot(1, p);
  const verts = raw.map((v) => mul(v, k));
  const edge = 2 * k;
  const close = (a: V, b: V) => Math.abs(len(sub(a, b)) - edge) < 0.01 * edge;
  const tris: [number, number, number][] = [];
  for (let i = 0; i < 12; i++) for (let j = i + 1; j < 12; j++) for (let m = j + 1; m < 12; m++) {
    if (close(verts[i], verts[j]) && close(verts[j], verts[m]) && close(verts[i], verts[m])) tris.push([i, j, m]);
  }
  const W = edge, H = (edge * Math.sqrt(3)) / 2;
  const raws = tris.map((t) => {
    const P = t.map((i) => verts[i]) as [V, V, V];
    const c = mul(add(add(P[0], P[1]), P[2]), 1 / 3);
    const n = norm(c);
    // Apex = the vertex highest on screen-ish axis, for a tidy number orientation.
    let [p0, p1, p2] = P;
    let e1 = mul(sub(p1, p2), 1 / W);
    let e2 = mul(sub(mul(add(p1, p2), 0.5), p0), 1 / H);
    if (dot(cross(e1, e2), n) < 0) { [p1, p2] = [p2, p1]; e1 = mul(e1, -1); }
    e2 = mul(sub(mul(add(p1, p2), 0.5), p0), 1 / H);
    const o = sub(p0, mul(e1, W / 2));
    return { normal: n, inradius: len(c), matrix: faceMatrix(o, e1, e2) };
  });
  // Opposite faces sum to 21.
  const value = new Array<number>(raws.length).fill(0);
  const order = raws.map((_, i) => i).sort((a, b) => raws[b].normal[2] - raws[a].normal[2] || Math.atan2(raws[a].normal[1], raws[a].normal[0]) - Math.atan2(raws[b].normal[1], raws[b].normal[0]));
  let next = 1;
  for (const i of order) {
    if (value[i]) continue;
    const opp = raws.findIndex((r) => dot(r.normal, raws[i].normal) < -0.999);
    value[i] = next; if (opp >= 0) value[opp] = 21 - next;
    next++;
  }
  // A real d20 shows 20 opposite 1 with 1 at the "bottom": nothing to fix, any bijection with opposite sums is fair.
  const faces = raws.map((r, i) => ({ ...r, value: value[i], w: W, h: H, tri: true }));
  return { verts, faces, radius: R, inertia: 0.4 * R * R * 0.95, rollDrag: 6 };
}

export const GEO: Record<DieKind, Geo> = { d6: cube(40), d20: icosahedron(35) };

// ---------- physics ----------
export type Body = {
  kind: DieKind; geo: Geo;
  p: V; v: V; q: Q; w: V;
  awake: boolean; held: boolean; still: number; t: number;
};
export const G = 2600; // px/s^2
export const LIGHT = norm([-0.45, -0.6, 0.75]);

export function topFace(b: Body): Face {
  let best = b.geo.faces[0], bz = -2;
  for (const f of b.geo.faces) { const z = rot(b.q, f.normal)[2]; if (z > bz) { bz = z; best = f; } }
  return best;
}

/** Cosine of the angle between the up face and the vertical (1 = lying flat). */
export function flatness(b: Body): number {
  return rot(b.q, topFace(b).normal)[2];
}

/** Advance the sleep timer; true once the die has lain flat and calm long enough to read. A die that is
 *  calm but tilted (leaning on a rail, balanced on an edge) gets a small nudge so it falls onto a face. */
export function restTick(b: Body, onFloor: boolean, dt: number): boolean {
  const calm = onFloor && len(b.v) < 7 && len(b.w) < 0.45;
  if (!calm) { b.still = 0; return false; }
  b.still += dt;
  if (flatness(b) > 0.9985) return b.still > 0.22;
  if (b.still > 0.35) {
    const f = rot(b.q, topFace(b).normal);
    // Tip toward the side the up face leans to.
    b.w = add(b.w, mul(norm([f[1], -f[0], 0.0001]), -2.5));
    b.v = add(b.v, [0, 0, 60]);
    b.still = 0;
  }
  return false;
}

/** Orientation with face `value` up and a random spin about the vertical. */
export function restingQ(geo: Geo, value: number): Q {
  const f = geo.faces.find((x) => x.value === value) ?? geo.faces[0];
  const q = qbetween(f.normal, [0, 0, 1]);
  return qnorm(qmul(qaxis([0, 0, 1], (Math.random() - 0.5) * 0.8), q));
}

function applyImpulse(b: Body, r: V, j: V) {
  b.v = add(b.v, j);
  b.w = add(b.w, mul(cross(r, j), 1 / b.geo.inertia));
}

/** Resolve contacts of every vertex against a plane (n, offset d: n.x >= d inside). */
function collidePlane(b: Body, n: V, d: number, e0: number, mu: number) {
  let maxDepth = 0, touching = false;
  for (const lv of b.geo.verts) {
    const r = rot(b.q, lv);
    const pt = add(b.p, r);
    const depth = d - dot(n, pt);
    if (depth > -1.5) touching = true; // resting contact (within 1.5px)
    if (depth <= 0) continue;
    maxDepth = Math.max(maxDepth, depth);
    const vp = add(b.v, cross(b.w, r));
    const vn = dot(vp, n);
    if (vn >= 0) continue;
    const rn = cross(r, n);
    const kN = 1 + dot(rn, rn) / b.geo.inertia;
    const e = vn < -90 ? e0 : 0;
    const jn = (-(1 + e) * vn) / kN;
    applyImpulse(b, r, mul(n, jn));
    // Coulomb friction against the sliding velocity at the contact.
    const vp2 = add(b.v, cross(b.w, r));
    const vt = sub(vp2, mul(n, dot(vp2, n)));
    const vtl = len(vt);
    if (vtl > 1e-3) {
      const t = mul(vt, 1 / vtl);
      const rt = cross(r, t);
      const kT = 1 + dot(rt, rt) / b.geo.inertia;
      const jt = Math.min(vtl / kT, mu * jn);
      applyImpulse(b, r, mul(t, -jt));
    }
  }
  if (maxDepth > 0) b.p = add(b.p, mul(n, maxDepth));
  return touching;
}

export function step(b: Body, dt: number, w: number, h: number, top = 0) {
  b.v = add(b.v, [0, 0, -G * dt]);
  b.p = add(b.p, mul(b.v, dt));
  const wl = len(b.w);
  if (wl > 1e-6) b.q = qnorm(qmul(qaxis(b.w, wl * dt), b.q));
  const onFloor = collidePlane(b, [0, 0, 1], 0, 0.32, 0.65);
  collidePlane(b, [1, 0, 0], 0, 0.5, 0.2);
  collidePlane(b, [-1, 0, 0], -w, 0.5, 0.2);
  collidePlane(b, [0, 1, 0], top, 0.5, 0.2);
  collidePlane(b, [0, -1, 0], -h, 0.5, 0.2);
  // Air drag, plus felt rolling resistance while touching.
  const air = Math.exp(-0.15 * dt);
  b.v = [b.v[0] * air, b.v[1] * air, b.v[2]];
  b.w = mul(b.w, Math.exp(-(onFloor ? b.geo.rollDrag : 0.3) * dt));
  if (onFloor) { const f = Math.exp(-b.geo.rollDrag * dt); b.v = [b.v[0] * f, b.v[1] * f, b.v[2]]; }
  return onFloor;
}

export function collideDice(a: Body, b: Body) {
  const rA = a.geo.radius * 0.9, rB = b.geo.radius * 0.9;
  const d = sub(b.p, a.p);
  const dist = len(d);
  if (dist >= rA + rB || dist < 1e-3) return;
  const n = mul(d, 1 / dist);
  const push = (rA + rB - dist) / 2;
  if (!a.held) a.p = sub(a.p, mul(n, push));
  if (!b.held) b.p = add(b.p, mul(n, push));
  const rel = dot(sub(b.v, a.v), n);
  if (rel >= 0) return;
  const j = -(1 + 0.4) * rel / 2;
  if (!a.held) { a.v = sub(a.v, mul(n, j)); a.awake = true; }
  if (!b.held) { b.v = add(b.v, mul(n, j)); b.awake = true; }
}

