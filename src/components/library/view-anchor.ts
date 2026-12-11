// "Keep my place": when the Library switches between reading and writing, the text that was at the top of the
// screen stays at the top of the screen (and a double-clicked line stays under the pointer).
//
// A ViewAnchor is a spot in the text (before/after context, see edit-spot.ts) plus the screen Y where the top of
// that spot's line was. `null` means "at the very start" (nothing scrolled: title and first lines in view).
import type { Editor } from '@tiptap/react';
import { caretAt, findInMarkdown, findSpot, spotFromText, type EditSpot } from './edit-spot';

export type ViewAnchor = { spot: EditSpot; y: number | null };

const PROBE = 4; // px below the visible top edge to sample the first visible line

/** Top of the visible area of a scroller, below any sticky bar inside it (the desk editor's toolbar). */
export function contentTop(sc: HTMLElement): number {
  let top = sc.getBoundingClientRect().top;
  sc.querySelectorAll<HTMLElement>('.doc-inline-bar').forEach((b) => { top = Math.max(top, b.getBoundingClientRect().bottom); });
  return top;
}

function contentBottom(sc: HTMLElement): number {
  const r = sc.getBoundingClientRect();
  const vv = window.visualViewport;
  return Math.min(r.bottom, vv ? vv.offsetTop + vv.height : window.innerHeight);
}

/** Screen top of the line holding a caret position in rendered text. */
function rectTop(node: Node, offset: number): number | null {
  try {
    const r = document.createRange();
    const len = node.nodeType === Node.TEXT_NODE ? (node.textContent?.length ?? 0) : node.childNodes.length;
    r.setStart(node, Math.min(offset, len));
    // A collapsed range at a line wrap can report the previous line; measure the next character instead.
    if (node.nodeType === Node.TEXT_NODE && offset < len) r.setEnd(node, offset + 1); else r.collapse(true);
    const rects = r.getClientRects();
    const box = rects.length ? rects[0] : r.getBoundingClientRect();
    return box && (box.height || box.top) ? box.top : null;
  } catch { return null; }
}

/** Top of the line under a screen point (double-click), or the point itself. */
export function lineTopAt(x: number, y: number): number {
  const c = caretAt(x, y);
  const t = c ? rectTop(c.node, c.offset) : null;
  return t != null && Math.abs(t - y) < 80 ? t : y - 12;
}

// ---------------------------------------------------------------- rendered markdown (the desk's reading sheet)

/** Flattened, whitespace-collapsed text of `root` with the DOM position of every character. */
function flatten(root: HTMLElement) {
  const chars: string[] = []; const at: [Text, number][] = [];
  let lastSpace = true;
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let prevBlock: Element | null = null;
  for (let n = w.nextNode() as Text | null; n; n = w.nextNode() as Text | null) {
    const block = n.parentElement?.closest('p,h1,h2,h3,h4,h5,h6,li,td,th,pre,blockquote') ?? null;
    if (block !== prevBlock && chars.length && !lastSpace) { chars.push(' '); at.push([n, 0]); lastSpace = true; }
    prevBlock = block;
    const t = n.data;
    for (let i = 0; i < t.length; i++) {
      const ch = /\s/.test(t[i]) ? ' ' : t[i];
      if (ch === ' ' && lastSpace) continue;
      chars.push(ch); at.push([n, i]); lastSpace = ch === ' ';
    }
  }
  return { flat: chars.join(''), at };
}

const norm = (s: string) => s.replace(/\s+/g, ' ');

function locate(flat: string, spot: EditSpot): number | null {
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
  return tryNeedle(before, after) ?? tryNeedle(before.slice(-12), after.slice(0, 12)) ?? tryNeedle('', after.slice(0, 16)) ?? tryNeedle(before.slice(-16), '')
    ?? (flat.length ? Math.min(flat.length - 1, Math.max(0, Math.round(expected))) : null);
}

/** What's at the top of the reading sheet now. null = not scrolled into the text yet. */
export function anchorInRendered(root: HTMLElement, sc: HTMLElement): ViewAnchor | null {
  const top = contentTop(sc);
  if (sc.scrollTop < 2) return null;
  const { flat, at } = flatten(root);
  if (!flat.length) return null;
  // First character whose line reaches below the visible top.
  let lo = 0; let hi = at.length - 1; let found = at.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const t = rectTop(at[mid][0], at[mid][1]);
    if (t != null && t >= top - PROBE) { found = mid; hi = mid - 1; } else lo = mid + 1;
  }
  // Back up to the start of that line.
  const lineY = rectTop(at[found][0], at[found][1]) ?? top;
  let i = found;
  while (i > 0 && Math.abs((rectTop(at[i - 1][0], at[i - 1][1]) ?? -1e9) - lineY) < 2) i--;
  return { spot: spotFromText(flat, i), y: lineY };
}

/** Scroll the reading sheet so the anchor's line sits where it was. */
export function applyInRendered(root: HTMLElement, sc: HTMLElement, anchor: ViewAnchor | null) {
  if (!anchor) { sc.scrollTop = 0; return; }
  const { flat, at } = flatten(root);
  const i = locate(flat, anchor.spot);
  if (i == null || !at[i]) return;
  const t = rectTop(at[i][0], at[i][1]);
  if (t == null) return;
  sc.scrollTop += t - targetY(sc, anchor.y);
}

function targetY(sc: HTMLElement, y: number | null): number {
  const top = contentTop(sc);
  if (y == null) return top + 8;
  // Keep a double-clicked line on screen even if the layout around it changed.
  return Math.max(top, Math.min(y, contentBottom(sc) - 48));
}

// ---------------------------------------------------------------- page editor (ProseMirror)

function editorText(ed: Editor) {
  const { doc } = ed.state;
  return doc.textBetween(0, doc.content.size, ' ', ' ');
}

/** What's at the top of the page editor now. null = scrolled to the start (title in view). */
export function anchorInEditor(ed: Editor, sc: HTMLElement): ViewAnchor | null {
  const top = contentTop(sc);
  const dom = ed.view.dom as HTMLElement;
  const r = dom.getBoundingClientRect();
  if (sc.scrollTop < 2) return null;
  const hit = ed.view.posAtCoords({ left: r.left + 2, top: Math.max(top + PROBE, r.top + 2) });
  if (!hit) return null;
  let pos = hit.pos;
  try {
    // Start of the visual line under the probe (posAtCoords may land mid-word near the left edge).
    const c = ed.view.coordsAtPos(pos);
    const lineStart = ed.view.posAtCoords({ left: r.left + 1, top: (c.top + c.bottom) / 2 });
    if (lineStart) pos = lineStart.pos;
  } catch { /* keep pos */ }
  const { doc } = ed.state;
  const y = (() => { try { return ed.view.coordsAtPos(pos).top; } catch { return top; } })();
  return { spot: spotFromText(editorText(ed), doc.textBetween(0, pos, ' ', ' ').length), y };
}

/** Scroll the page editor so the anchor's line sits at anchor.y (or just under the top). */
export function applyInEditor(ed: Editor, sc: HTMLElement, anchor: ViewAnchor | null) {
  if (!anchor) { sc.scrollTop = 0; return; }
  const pos = findSpot(ed.state.doc, anchor.spot);
  if (pos == null) return;
  let t: number;
  try { t = ed.view.coordsAtPos(pos).top; } catch { return; }
  if (anchor.y == null) {
    // Opening from a book page: if that text is already on the first screen, show the title too.
    const fromStart = t + sc.scrollTop - contentTop(sc);
    if (fromStart < sc.clientHeight * 0.5) { sc.scrollTop = 0; return; }
  }
  sc.scrollTop += t - targetY(sc, anchor.y);
}

// ---------------------------------------------------------------- markdown textarea

function mirrorOf(ta: HTMLTextAreaElement) {
  const cs = getComputedStyle(ta);
  const d = document.createElement('div');
  const s = d.style;
  s.position = 'fixed'; s.left = '-99999px'; s.top = '0'; s.visibility = 'hidden'; s.pointerEvents = 'none';
  s.boxSizing = 'border-box'; s.width = `${ta.clientWidth}px`; s.border = '0';
  s.padding = cs.padding; s.font = cs.font; s.lineHeight = cs.lineHeight; s.letterSpacing = cs.letterSpacing;
  s.whiteSpace = 'pre-wrap'; s.overflowWrap = 'break-word'; s.wordBreak = cs.wordBreak; s.tabSize = cs.tabSize;
  s.textTransform = cs.textTransform;
  document.body.appendChild(d);
  return { d, padTop: parseFloat(cs.paddingTop) || 0 };
}

/** Y (in the textarea's content, from its top padding edge) of the line holding `offset`. */
function textareaLineTop(ta: HTMLTextAreaElement, offset: number): number {
  const { d, padTop } = mirrorOf(ta);
  try {
    d.textContent = ta.value.slice(0, offset);
    const mark = document.createElement('span'); mark.textContent = '\u200b';
    d.appendChild(mark);
    return mark.offsetTop - padTop;
  } finally { d.remove(); }
}

/** Offset of the first source line whose wrapped box reaches below `y` (content coords). */
function textareaOffsetAtY(ta: HTMLTextAreaElement, y: number): number {
  const { d, padTop } = mirrorOf(ta);
  try {
    const lines = ta.value.split('\n');
    const els = lines.map((l) => { const e = document.createElement('div'); e.textContent = l || '\u200b'; d.appendChild(e); return e; });
    let off = 0;
    for (let i = 0; i < els.length; i++) {
      const e = els[i];
      if (e.offsetTop - padTop + e.offsetHeight > y + 1) return off;
      off += lines[i].length + 1;
    }
    return Math.max(0, ta.value.length);
  } finally { d.remove(); }
}

/** Visible top in the textarea's content coordinates (it can scroll inside itself, or the sheet scrolls it). */
function textareaVisibleY(ta: HTMLTextAreaElement, sc: HTMLElement | null) {
  const r = ta.getBoundingClientRect();
  const padTop = parseFloat(getComputedStyle(ta).paddingTop) || 0;
  const hidden = sc ? Math.max(0, contentTop(sc) - r.top) : 0;
  return { y: ta.scrollTop + hidden - padTop, r, padTop, hidden };
}

export function anchorInTextarea(ta: HTMLTextAreaElement, sc: HTMLElement | null): ViewAnchor | null {
  const { y, r, padTop, hidden } = textareaVisibleY(ta, sc);
  if (ta.scrollTop < 2 && hidden <= 0) return null;
  const off = textareaOffsetAtY(ta, Math.max(0, y + PROBE));
  const lineY = r.top + padTop + textareaLineTop(ta, off) - ta.scrollTop;
  return { spot: spotFromText(ta.value, off), y: lineY };
}

export function applyInTextarea(ta: HTMLTextAreaElement, sc: HTMLElement | null, anchor: ViewAnchor | null) {
  if (!anchor) { ta.scrollTop = 0; if (sc) sc.scrollTop = 0; return; }
  const off = findInMarkdown(ta.value, anchor.spot);
  if (off == null) return;
  const lineTop = textareaLineTop(ta, off);
  const padTop = parseFloat(getComputedStyle(ta).paddingTop) || 0;
  if (ta.scrollHeight > ta.clientHeight + 4) {
    // Scrolls inside itself: keep the sheet where it is, scroll the text.
    const r = ta.getBoundingClientRect();
    const want = sc ? targetY(sc, anchor.y) : (anchor.y ?? r.top);
    if (anchor.y == null && lineTop < ta.clientHeight * 0.5) { ta.scrollTop = 0; return; }
    ta.scrollTop = Math.max(0, padTop + lineTop - Math.max(0, want - r.top));
  } else if (sc) {
    const r = ta.getBoundingClientRect();
    const t = r.top + padTop + lineTop;
    if (anchor.y == null && t + sc.scrollTop - contentTop(sc) < sc.clientHeight * 0.5) { sc.scrollTop = 0; return; }
    sc.scrollTop += t - targetY(sc, anchor.y);
  }
}
