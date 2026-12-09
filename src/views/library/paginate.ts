// Split markdown into small blocks that can be measured and packed onto book pages.
// Big things (long code fences, long lists, long tables, long paragraphs) are cut into page-sized pieces.

export type Block = {
  md: string; kind: 'heading' | 'item' | 'code' | 'other' | 'title';
  /** A later piece of a paragraph that was cut to fit pages (no first-line indent in novels). */
  cont?: boolean;
  /** Character offset of the block in the markdown source (finds the spot when you double-click to edit). */
  start?: number;
};

const FENCE = /^\s{0,3}(```+|~~~+)(.*)$/;
const ITEM = /^\s{0,3}([-*+]|\d{1,9}[.)])\s+/;
const TOP_ITEM = /^\s?([-*+]|\d{1,9}[.)])\s+/;
const HEADING = /^\s{0,3}#{1,6}\s/;
const CODE_LINES = 20;
const TABLE_ROWS = 12;
const PARA_CHARS = 480;

function splitParagraph(text: string): string[] {
  if (text.length <= PARA_CHARS) return [text];
  const sentences = text.match(/[^.!?]+[.!?]+["')\]]*\s*|[^.!?]+$/g) ?? [text];
  const out: string[] = [];
  let cur = '';
  for (const s of sentences) {
    if (cur && (cur + s).length > PARA_CHARS * 0.85) { out.push(cur.trim()); cur = ''; }
    cur += s;
  }
  if (cur.trim()) out.push(cur.trim());
  // A single giant "sentence" (no punctuation): hard cut on spaces.
  return out.flatMap((p) => {
    if (p.length <= PARA_CHARS * 1.6) return [p];
    const words = p.split(' '); const parts: string[] = []; let c = '';
    for (const w of words) { if (c && (c + ' ' + w).length > PARA_CHARS) { parts.push(c); c = w; } else c = c ? c + ' ' + w : w; }
    if (c) parts.push(c);
    return parts;
  });
}

function pushChunk(lines: string[], out: Block[]) {
  if (!lines.length) return;
  // Headings glued to the text below them get their own block (so they can stay with the next one).
  let rest = lines;
  while (rest.length && HEADING.test(rest[0])) { out.push({ md: rest[0], kind: 'heading' }); rest = rest.slice(1); }
  if (!rest.length) return;
  const first = rest[0];
  if (ITEM.test(first)) {
    // List: one block per top-level item (keeps ordered numbers: "3. x" renders <ol start=3>).
    let cur: string[] = [];
    for (const l of rest) {
      if (TOP_ITEM.test(l)) { if (cur.length) out.push({ md: cur.join('\n'), kind: 'item' }); cur = [l]; }
      else cur.push(l);
    }
    if (cur.length) out.push({ md: cur.join('\n'), kind: 'item' });
    return;
  }
  if (/^\s*\|/.test(first) && rest.length > TABLE_ROWS + 2 && /^\s*\|?\s*:?-{2,}/.test(rest[1] ?? '')) {
    const head = rest.slice(0, 2);
    for (let i = 2; i < rest.length; i += TABLE_ROWS) out.push({ md: [...head, ...rest.slice(i, i + TABLE_ROWS)].join('\n'), kind: 'other' });
    return;
  }
  const isPlainPara = !/^\s{0,3}(>|\||<)/.test(first) && !/^\s{4,}/.test(first);
  if (isPlainPara) { splitParagraph(rest.join('\n')).forEach((p, i) => out.push({ md: p, kind: 'other', cont: i > 0 })); return; }
  out.push({ md: rest.join('\n'), kind: 'other' });
}

export function splitMarkdown(md: string): Block[] {
  const lines = md.replace(/\r\n?/g, '\n').split('\n');
  const out: Block[] = [];
  let chunk: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    // YAML front matter (skills carry it after a mirror note): show it as a yaml block, not a setext heading.
    if (/^---\s*$/.test(line) && /^[A-Za-z_][\w-]*:/.test(lines[i + 1] ?? '')) {
      const end = lines.findIndex((l, j) => j > i && /^---\s*$/.test(l));
      if (end > i && end - i < 60 && lines.slice(i + 1, end).every((l) => !l.trim() || /^(\s+|[A-Za-z_][\w-]*:|- )/.test(l))) {
        pushChunk(chunk, out); chunk = [];
        const yaml = lines.slice(i + 1, end);
        for (let j = 0; j < yaml.length; j += CODE_LINES) out.push({ md: '```yaml\n' + yaml.slice(j, j + CODE_LINES).join('\n') + '\n```', kind: 'code' });
        i = end;
        continue;
      }
    }
    const f = line.match(FENCE);
    if (f) {
      pushChunk(chunk, out); chunk = [];
      const marker = f[1]; const lang = f[2].trim();
      const body: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith(marker)) body.push(lines[i++]);
      for (let j = 0; j < Math.max(1, body.length); j += CODE_LINES) {
        out.push({ md: `${marker}${lang}\n${body.slice(j, j + CODE_LINES).join('\n')}\n${marker}`, kind: 'code' });
      }
      continue;
    }
    if (!line.trim()) { pushChunk(chunk, out); chunk = []; continue; }
    if (HEADING.test(line) && chunk.length) { pushChunk(chunk, out); chunk = []; }
    chunk.push(line);
  }
  pushChunk(chunk, out);
  return out;
}

export type PageContent = { blocks: Block[]; overflow?: boolean; title?: boolean };

/** Greedy pack measured blocks into pages of `pageH`; headings never end a page. `breakBefore` starts a new
 *  page (fiction: every chapter, i.e. top-level heading, opens on a fresh page). */
export function packPages(blocks: Block[], heights: number[], pageH: number, breakBefore?: (b: Block) => boolean): PageContent[] {
  const pages: PageContent[] = [];
  let cur: Block[] = []; let used = 0;
  const flush = () => { if (cur.length) pages.push({ blocks: cur }); cur = []; used = 0; };
  for (let i = 0; i < blocks.length; i++) {
    const h = heights[i] ?? 0;
    if (breakBefore && cur.length && breakBefore(blocks[i])) flush();
    if (h > pageH) { flush(); pages.push({ blocks: [blocks[i]], overflow: true }); continue; }
    let need = h;
    // A heading travels with the block after it (unless that block needs a page of its own anyway).
    if (blocks[i].kind === 'heading' && i + 1 < blocks.length && (heights[i + 1] ?? 0) <= pageH) need += heights[i + 1] ?? 0;
    if (used + need > pageH && cur.length) flush();
    cur.push(blocks[i]); used += h;
  }
  flush();
  return pages;
}

/** Top-level chapter heading (`# ...`), used for fiction page breaks. */
export const isChapter = (b: Block) => b.kind === 'heading' && /^\s{0,3}#\s+\S/.test(b.md); // empty `#` placeholders don't break pages

/** Headings (h1/h2) for a fiction book's chapter list. */
export function headingText(md: string) {
  return md.replace(/^\s{0,3}#{1,6}\s+/, '').replace(/\\([\\`*_{}\[\]()#+\-.!>|~])/g, '$1').replace(/[*_`]/g, '').trim();
}
