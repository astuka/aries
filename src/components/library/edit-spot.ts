// "Double-click the text to write there": remember a little text around the point that was double-clicked in the
// rendered note (book page or desk), then find the same place in the editor's document.
import { useCallback, useRef } from 'react';
import type { Node as PMNode } from '@tiptap/pm/model';

export type EditSpot = { before: string; after: string; frac: number };

const CTX = 32;

export function caretAt(x: number, y: number): { node: Node; offset: number } | null {
  const d = document as Document & {
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
    caretRangeFromPoint?: (x: number, y: number) => Range | null;
  };
  if (d.caretPositionFromPoint) { const p = d.caretPositionFromPoint(x, y); if (p) return { node: p.offsetNode, offset: p.offset }; }
  if (d.caretRangeFromPoint) { const r = d.caretRangeFromPoint(x, y); if (r) return { node: r.startContainer, offset: r.startOffset }; }
  return null;
}

/** Text before/after the point inside `root`, plus roughly how far through the whole note it is (0..1). */
export function spotFromPoint(x: number, y: number, root: HTMLElement, locate?: (el: Element, textOffset: number) => number): EditSpot | null {
  const c = caretAt(x, y);
  if (!c || !root.contains(c.node)) return null;
  let node = c.node; let offset = c.offset;
  if (node.nodeType !== Node.TEXT_NODE) {
    // Landed between elements: use the nearest text node after it.
    const w = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    const t = w.nextNode(); if (!t) return null;
    node = t; offset = 0;
  }
  // Text of the enclosing block (one paragraph / heading / list item) and the caret's offset in it.
  const block = (node.parentElement?.closest('p,h1,h2,h3,h4,h5,h6,li,td,th,blockquote,pre') ?? node.parentElement) as HTMLElement | null;
  if (!block) return null;
  let pre = 0;
  const w = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  for (let t = w.nextNode(); t && t !== node; t = w.nextNode()) pre += t.textContent?.length ?? 0;
  const text = block.textContent ?? '';
  const at = pre + offset;
  const frac = locate ? locate(block, at) : 0.5;
  return { before: text.slice(Math.max(0, at - CTX), at), after: text.slice(at, at + CTX), frac };
}

/** Start of the given text in a rendered page (used by the pencil: open the editor at the page you are reading). */
export function spotAtStartOf(el: Element | null, frac: number): EditSpot | null {
  if (!el) return null;
  const text = (el.textContent ?? '').trim();
  return text ? { before: '', after: text.slice(0, CTX), frac } : { before: '', after: '', frac };
}

/** Find the spot in a ProseMirror document: best match of before+after, nearest to the expected fraction. */
export function findSpot(doc: PMNode, spot: EditSpot): number | null {
  // Flatten the document's text with whitespace collapsed, remembering the document position of every char.
  const chars: string[] = []; const pos: number[] = [];
  let lastSpace = true;
  doc.descendants((node, p) => {
    if (node.isText) {
      const t = node.text ?? '';
      for (let i = 0; i < t.length; i++) {
        const ch = /\s/.test(t[i]) ? ' ' : t[i];
        if (ch === ' ' && lastSpace) continue;
        chars.push(ch); pos.push(p + i); lastSpace = ch === ' ';
      }
    } else if (node.isBlock && chars.length && !lastSpace) {
      chars.push(' '); pos.push(p); lastSpace = true;
    }
    return true;
  });
  const flat = chars.join('');
  const norm = (s: string) => s.replace(/\s+/g, ' ');
  const before = norm(spot.before); const after = norm(spot.after);
  const expected = spot.frac * flat.length;
  const tryNeedle = (b: string, a: string): number | null => {
    const needle = b + a;
    if (needle.trim().length < 3) return null;
    let best: number | null = null; let bestD = Infinity;
    for (let i = flat.indexOf(needle); i >= 0; i = flat.indexOf(needle, i + 1)) {
      const d = Math.abs(i - expected);
      if (d < bestD) { bestD = d; best = i + b.length; }
    }
    return best;
  };
  const hit = tryNeedle(before, after) ?? tryNeedle(before.slice(-12), after.slice(0, 12)) ?? tryNeedle('', after.slice(0, 16)) ?? tryNeedle(before.slice(-16), '');
  if (hit != null) return hit >= pos.length ? (pos[pos.length - 1] ?? 0) + 1 : pos[hit];
  if (!pos.length) return null;
  // Nothing matched (e.g. the note changed): the same proportion of the way through.
  return pos[Math.min(pos.length - 1, Math.max(0, Math.round(expected)))];
}

/** A spot from a caret offset in some text (the editor's plain text, or the markdown in markdown mode). */
export function spotFromText(text: string, at: number): EditSpot {
  return { before: text.slice(Math.max(0, at - CTX), at), after: text.slice(at, at + CTX), frac: text.length ? at / text.length : 0 };
}

// Markdown punctuation that never shows on the page: dropped when matching page text against the source.
const MARKUP = new Set(['*', '_', '`', '~', '\\', '#', '>', '|']);
function skeleton(src: string) {
  const chars: string[] = []; const pos: number[] = [];
  let lastSpace = true;
  for (let i = 0; i < src.length; i++) {
    if (src.startsWith('&nbsp;', i)) { i += 5; continue; }
    const c = src[i];
    if (MARKUP.has(c)) continue;
    const ch = /\s/.test(c) ? ' ' : c;
    if (ch === ' ' && lastSpace) continue;
    chars.push(ch); pos.push(i); lastSpace = ch === ' ';
  }
  return { flat: chars.join(''), pos };
}
const squash = (s: string) => skeleton(s).flat;

/** Character offset in markdown source for a spot (page text or markdown context), nearest to its fraction. */
export function findInMarkdown(md: string, spot: EditSpot): number | null {
  const { flat, pos } = skeleton(md);
  if (!pos.length) return null;
  const before = squash(spot.before); const after = squash(spot.after);
  const expected = spot.frac * flat.length;
  const tryNeedle = (b: string, a: string): number | null => {
    const needle = b + a;
    if (needle.trim().length < 3) return null;
    let best: number | null = null; let bestD = Infinity;
    for (let i = flat.indexOf(needle); i >= 0; i = flat.indexOf(needle, i + 1)) {
      const d = Math.abs(i - expected);
      if (d < bestD) { bestD = d; best = i + b.length; }
    }
    return best;
  };
  const hit = tryNeedle(before, after) ?? tryNeedle(before.slice(-12), after.slice(0, 12)) ?? tryNeedle('', after.slice(0, 16)) ?? tryNeedle(before.slice(-16), '');
  if (hit != null) return hit >= pos.length ? md.length : pos[hit];
  return pos[Math.min(pos.length - 1, Math.max(0, Math.round(expected)))];
}

/**
 * After a touch double-tap opens the editor, the browser still delivers the tap's compatibility mouse events
 * (mousedown/mouseup/click) at the same point, now on top of the editor, which would move the caret there.
 */
export function swallowGhostClicks(ms = 600) {
  const stop = (e: Event) => { e.preventDefault(); e.stopPropagation(); };
  const types = ['mousedown', 'mouseup', 'click', 'dblclick'] as const;
  types.forEach((t) => window.addEventListener(t, stop, true));
  window.setTimeout(() => types.forEach((t) => window.removeEventListener(t, stop, true)), ms);
}

/**
 * Double-click with a mouse, double-tap with a finger or pen (iOS Safari doesn't fire dblclick reliably on touch).
 * Returns pointer handlers; `onDouble(x, y)` runs inside the second pointerup, i.e. within the user gesture, so
 * the editor can focus and iOS shows the keyboard.
 */
export function useDoubleActivate(onDouble: (x: number, y: number, e: PointerEvent | MouseEvent) => void) {
  const last = useRef<{ t: number; x: number; y: number } | null>(null);
  const down = useRef<{ x: number; y: number; t: number } | null>(null);
  const onPointerDown = useCallback((e: React.PointerEvent) => {
    if (e.pointerType === 'mouse') return;
    down.current = { x: e.clientX, y: e.clientY, t: performance.now() };
  }, []);
  const onPointerUp = useCallback((e: React.PointerEvent) => {
    if (e.pointerType === 'mouse') return;
    const d = down.current; down.current = null;
    // Only taps (short, still) count; swipes and long-presses (text selection) don't.
    if (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 12 || performance.now() - d.t > 450) { last.current = null; return; }
    const now = performance.now(); const l = last.current;
    if (l && now - l.t < 360 && Math.hypot(e.clientX - l.x, e.clientY - l.y) < 36) {
      last.current = null;
      e.preventDefault();
      swallowGhostClicks();
      onDouble(e.clientX, e.clientY, e.nativeEvent);
    } else last.current = { t: now, x: e.clientX, y: e.clientY };
  }, [onDouble]);
  const onDoubleClick = useCallback((e: React.MouseEvent) => {
    // Touch double-taps are handled above; some browsers also synthesize dblclick for them.
    if ((e.nativeEvent as PointerEvent).pointerType && (e.nativeEvent as PointerEvent).pointerType !== 'mouse') return;
    if (performance.now() - (lastTouchDouble.current ?? 0) < 600) return;
    onDouble(e.clientX, e.clientY, e.nativeEvent);
  }, [onDouble]);
  const lastTouchDouble = useRef<number | null>(null);
  const wrapped = useCallback((e: React.PointerEvent) => { const before = last.current; onPointerUp(e); if (before && !last.current && e.pointerType !== 'mouse') lastTouchDouble.current = performance.now(); }, [onPointerUp]);
  /** True right after a tap that might become a double-tap (lets a single-tap action wait). */
  const pendingTap = () => !!last.current && performance.now() - last.current.t < 360;
  return { onPointerDown, onPointerUp: wrapped, onDoubleClick, pendingTap };
}
