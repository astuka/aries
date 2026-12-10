// The Library's page editor speaks markdown: notes are stored as markdown (agents read and write it), the editor
// shows them formatted (TipTap/ProseMirror) and writes markdown back. Raw HTML is never rendered: marked's HTML
// tokens become plain text, and the serializer escapes < > &.
import type { AnyExtension, JSONContent } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { Paragraph } from '@tiptap/extension-paragraph';
import { Heading } from '@tiptap/extension-heading';
import { getSchema } from '@tiptap/core';
import { Node as PMNode } from '@tiptap/pm/model';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { TableKit } from '@tiptap/extension-table';
import { CharacterCount, Placeholder } from '@tiptap/extensions';
import { Markdown, MarkdownManager } from '@tiptap/markdown';
import { Marked } from 'marked';

// Never turn HTML found in a note into document nodes: show it as the literal text it is (the reader does the
// same; react-markdown runs without rehype-raw). Notes containing HTML therefore open in markdown mode.
type HtmlToken = { text?: string; raw?: string; block?: boolean };
const proto = MarkdownManager.prototype as unknown as {
  parseHTMLToken: (t: HtmlToken) => unknown; htmlAsLiteralText: (html: string, block: boolean) => unknown;
};
proto.parseHTMLToken = function parseHTMLAsText(this: typeof proto, t: HtmlToken) {
  const html = t.text || t.raw || '';
  return html.trim() ? this.htmlAsLiteralText(html, !!t.block) : null;
};

/**
 * Typed text that would turn into block syntax when the markdown is read back ("# ", "- ", "1. ", "---",
 * "===", "~~~") gets a backslash, so what you see stays what is stored. Applied to every line of a paragraph.
 */
export function escapeBlockStarts(md: string): string {
  return md.split('\n').map((line) => line
    .replace(/^(\s*)(#{1,6})(?=\s|$)/, '$1\\$2')
    .replace(/^(\s*)([-+])(?=\s|$)/, '$1\\$2')
    .replace(/^(\s*)(\d{1,9})([.)])(?=\s|$)/, '$1$2\\$3')
    .replace(/^(\s*)(=+|-+)(\s*)$/, (_m, a: string, b: string, c: string) => `${a}\\${b}${c}`)
    .replace(/^(\s*)(~{3,})/, '$1\\$2')).join('\n');
}

// Empty paragraphs (Enter pressed on a blank line) are stored as "&nbsp;" lines. TipTap writes "&nbsp;" only for
// the 2nd+ empty paragraph of a run (the 1st becomes a blank line, which reading back collapses), so every open +
// save lost one, and the note failed roundTripsCleanly and opened as raw markdown. At the top level, write every
// empty paragraph as "&nbsp;" so blank lines survive exactly. (List items / cells keep TipTap's behaviour.)
const EMPTY_PARAGRAPH = '&nbsp;';
const SafeParagraph = Paragraph.extend({
  renderMarkdown(node, h, ctx) {
    if (!node.content?.length && ctx?.parentType === 'doc') return EMPTY_PARAGRAPH;
    const parent = Paragraph.config.renderMarkdown;
    const out = typeof parent === 'function' ? parent.call(this, node, h, ctx) : h.renderChildren(node.content ?? []);
    return typeof out === 'string' ? escapeBlockStarts(out) : out;
  },
});

// An empty heading ("# " in a Google Docs export, a chapter placeholder) stays an empty heading, not a blank line.
const KeptHeading = Heading.extend({
  renderMarkdown(node, h) {
    const level = Number(node.attrs?.level) || 1;
    const inner = node.content?.length ? h.renderChildren(node.content) : '';
    return inner ? `${'#'.repeat(level)} ${inner}` : '#'.repeat(level);
  },
});

export function libraryExtensions(opts: { placeholder?: string; editor?: boolean } = {}): AnyExtension[] {
  const exts: AnyExtension[] = [
    StarterKit.configure({
      paragraph: false,
      heading: false,
      underline: false, // markdown has no underline; Ctrl+U would write HTML
      trailingNode: false, // it would add an empty paragraph to every note that ends in a list (a change on open)
      link: { openOnClick: false, autolink: true, defaultProtocol: 'https', HTMLAttributes: { rel: 'noopener noreferrer nofollow', target: '_blank' } },
    }),
    SafeParagraph,
    KeptHeading.configure({ levels: [1, 2, 3, 4, 5, 6] }),
    TaskList,
    TaskItem.configure({ nested: true }),
    TableKit.configure({ table: { resizable: false } }),
    Markdown.configure({ indentation: { style: 'space', size: 2 } }),
  ];
  if (opts.editor) {
    exts.push(CharacterCount, Placeholder.configure({ placeholder: opts.placeholder ?? 'Start writing…', showOnlyCurrent: true }));
  }
  return exts;
}

let manager: MarkdownManager | null = null;
/** A headless markdown manager with the same schema as the editor (round-trip checks, tests). */
export function libraryMarkdown(): MarkdownManager {
  if (!manager) {
    // The Markdown extension itself only wires the manager into an editor; the manager needs the content types.
    manager = new MarkdownManager({ extensions: libraryExtensions().filter((e) => e.name !== 'markdown') });
  }
  return manager;
}

/** Runs of blank lines outside code fences render the same as one; the editor would keep them as empty paragraphs. */
export function tidyBlankLines(md: string): string {
  const lines = md.replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  let fence: string | null = null;
  for (const l of lines) {
    const f = /^\s{0,3}(`{3,}|~{3,})/.exec(l);
    if (f) { if (!fence) fence = f[1][0]; else if (f[1][0] === fence) fence = null; }
    if (!fence && !l.trim() && out.length && !out[out.length - 1].trim()) continue;
    out.push(fence ? l : (l.trim() ? l : ''));
  }
  return out.join('\n');
}

let schema: ReturnType<typeof getSchema> | null = null;
/** markdown -> document JSON, normalised through the editor's ProseMirror schema exactly as the editor loads it. */
export const parseMarkdown = (md: string): JSONContent => {
  schema ??= getSchema(libraryExtensions().filter((e) => e.name !== 'markdown'));
  return PMNode.fromJSON(schema, libraryMarkdown().parse(tidyBlankLines(md))).toJSON() as JSONContent;
};
export const serializeMarkdown = (doc: JSONContent): string => libraryMarkdown().serialize(doc);

// A private marked instance: TipTap registers its own tokenizers on the shared one.
const reference = new Marked({ gfm: true, async: false });
const normHtml = (md: string) => (reference.parse(md) as string)
  .replace(/\s+/g, ' ').replace(/> </g, '><').replace(/<br> ?/g, '<br>')
  // Blank paragraphs ("&nbsp;" lines the editor itself writes) are spacing, not content.
  .replace(/<p>(?:&nbsp;|&#160;|\u00a0| )*<\/p>/g, '')
  // Loose vs tight lists (items wrapped in <p> or not) is spacing too. Two lists side by side in the editor are
  // written with a blank line between, which reads back as ONE loose list: same items, so not a change.
  .replace(/<li><p>/g, '<li>').replace(/<\/p><\/li>/g, '</li>').replace(/<\/p>(<[uo]l)/g, '$1').replace(/<\/ul><ul>/g, '').replace(/<\/ol><ol>/g, '')
  // Whitespace at the edges of a block is not content (Google Docs exports trailing "  " on list items).
  .replace(/ <\/(li|p|h[1-6]|td|th|blockquote)>/g, '</$1>').replace(/<(li|p|h[1-6]|td|th)> /g, '<$1>').trim();

/**
 * Would a load + save in the page editor keep this note exactly (same rendered result)? Notes the editor can't
 * represent (raw HTML, images, footnotes, YAML front matter, ...) open in markdown mode instead, so nothing is lost.
 */
export function roundTripsCleanly(md: string): { ok: boolean; out: string; at?: string } {
  if (!md.trim()) return { ok: true, out: md };
  let out: string;
  try { out = serializeMarkdown(parseMarkdown(md)); } catch { return { ok: false, out: md, at: 'parse error' }; }
  const a = normHtml(md); const b = normHtml(out);
  if (a === b) return { ok: true, out };
  let i = 0; while (i < a.length && a[i] === b[i]) i++;
  return { ok: false, out, at: a.slice(Math.max(0, i - 60), i + 60) };
}

/** Word count of markdown (for notes not open in the page editor). */
export function countWords(text: string) {
  const m = text.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu);
  return m ? m.length : 0;
}
