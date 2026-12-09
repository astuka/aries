// Skill practice timer (Skill Tree). One timer per browser tab: pick an attention level, Start, then Stop
// logs the elapsed minutes as a practice event (XP from the shared model), Cancel discards it.
//
// State lives in sessionStorage ONLY (never localStorage): it survives a reload of the same tab, and closing
// the tab loses it, which is the "closing the tab cancels" rule. Blur / visibility changes do nothing.
// "Duplicate tab" copies sessionStorage in most browsers, so a BroadcastChannel handshake drops the copy in
// the newer tab (the original keeps it) and two tabs can never log the same session twice.
import { useEffect, useState, useSyncExternalStore } from 'react';

export type SkillTimer = {
  id: string; // per-session id (dedupes duplicated tabs)
  skillId: string;
  skillName: string;
  hue: number;
  intensity: number; // 1..4 (Light, Steady, Focused, Deliberate)
  startedAt: number; // epoch ms
  note: string;
};

const KEY = 'aries.skillTimer';
const EVT = 'aries:skill-timer';
/** Sessions longer than this ask to confirm or trim before logging (a forgotten timer). */
export const LONG_SESSION_MIN = 240;
/** The log path accepts up to 12 h per event. */
export const MAX_SESSION_MIN = 720;

let cache: SkillTimer | null | undefined;

function read(): SkillTimer | null {
  if (cache !== undefined) return cache;
  try {
    const raw = sessionStorage.getItem(KEY);
    const t = raw ? (JSON.parse(raw) as SkillTimer) : null;
    cache = t && typeof t.startedAt === 'number' && t.skillId ? t : null;
  } catch { cache = null; }
  return cache;
}

function write(t: SkillTimer | null) {
  cache = t;
  try { if (t) sessionStorage.setItem(KEY, JSON.stringify(t)); else sessionStorage.removeItem(KEY); } catch { /* private mode: in-memory only */ }
  window.dispatchEvent(new Event(EVT));
}

export function getTimer() { return read(); }

export function startTimer(t: Omit<SkillTimer, 'id' | 'startedAt' | 'note'> & { note?: string }) {
  const id = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : String(Math.random()).slice(2);
  write({ note: '', ...t, id, startedAt: Date.now() });
  announce();
}

export function patchTimer(p: Partial<Pick<SkillTimer, 'intensity' | 'note' | 'skillName' | 'hue'>>) {
  const t = read(); if (!t) return;
  write({ ...t, ...p });
}

export function clearTimer() { write(null); }

/** Put a session back (e.g. the log request failed after Stop cleared it). */
export function restoreTimer(t: SkillTimer) { if (!read()) write(t); }

export function elapsedMs(t: SkillTimer, now = Date.now()) { return Math.max(0, now - t.startedAt); }

/** Minutes to log for a session: rounded, 0 when under 30 seconds. */
export function sessionMinutes(t: SkillTimer, now = Date.now()) { return Math.round(elapsedMs(t, now) / 60000); }

export function fmtClock(ms: number) {
  const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`;
}

/** Short form for tight spots (rail, tab bar): "42m", "1h05". */
export function fmtShort(ms: number) {
  const m = Math.floor(ms / 60000);
  return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}`;
}

function subscribe(cb: () => void) {
  const onStorage = (e: StorageEvent) => { if (e.key === KEY) { cache = undefined; cb(); } };
  window.addEventListener(EVT, cb);
  window.addEventListener('storage', onStorage);
  return () => { window.removeEventListener(EVT, cb); window.removeEventListener('storage', onStorage); };
}

export function useSkillTimer() {
  return useSyncExternalStore(subscribe, read, () => null);
}

/** Re-render every `ms` while `on` (for elapsed clocks). */
export function useTick(on: boolean, ms = 1000) {
  const [, setN] = useState(0);
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => setN((n) => n + 1), ms);
    return () => clearInterval(t);
  }, [on, ms]);
}

// ── duplicate-tab guard ──
const TAB = String(Math.random()).slice(2) + Date.now();
let channel: BroadcastChannel | null = null;
function announce() {
  const t = read();
  if (t && channel) channel.postMessage({ type: 'hello', id: t.id, tab: TAB });
}
if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
  try {
    channel = new BroadcastChannel('aries-skill-timer');
    channel.onmessage = (e: MessageEvent<{ type: string; id: string; tab: string }>) => {
      const t = read(); const m = e.data;
      if (!t || !m || m.tab === TAB || m.id !== t.id) return;
      if (m.type === 'hello') channel!.postMessage({ type: 'mine', id: t.id, tab: TAB }); // I had it first
      else if (m.type === 'mine') write(null); // I'm the duplicate: drop my copy
    };
    announce(); // on page load: if another tab already runs this exact session, it answers and we drop ours
  } catch { channel = null; }
}
