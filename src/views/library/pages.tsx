import { memo, useLayoutEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { formatDistanceToNow } from 'date-fns';
import type { LibraryNote } from '@/lib/library';
import { cn } from '@/lib/utils';
import type { BookLook } from './book-style';
import { headingText, isChapter, packPages, splitMarkdown, type Block, type PageContent } from './paginate';


// Links open in a new tab; raw HTML stays escaped (react-markdown default, no rehype-raw).
const MD_COMPONENTS: Components = {
  a: ({ href, children }) => <a href={href} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>{children}</a>,
};

export const PAD = { x: 40, top: 46, bottom: 44 };

export type PageModel = { kind: 'endpaper' } | { kind: 'content'; content: PageContent; number: number } | { kind: 'blank'; last: boolean };

function TitleBlock({ note }: { note: LibraryNote }) {
  return (
    <div className="blk">
      <div className="blk-title">{note.title}</div>
      <div className="text-[12px] italic opacity-70">
        {note.kind}{note.tags.length ? ` · ${note.tags.map((t) => `#${t}`).join(' ')}` : ''}
      </div>
      <div className="blk-rule" />
    </div>
  );
}

export const BlockView = memo(function BlockView({ block, note }: { block: Block | 'title'; note: LibraryNote }) {
  if (block === 'title') return <TitleBlock note={note} />;
  return (
    <div className={cn('blk', block.kind === 'item' && 'is-item', block.cont && 'is-cont')} data-start={block.start}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={MD_COMPONENTS}>{block.md}</ReactMarkdown>
    </div>
  );
});

export function useBlocks(note: LibraryNote) {
  return useMemo(() => {
    const body = note.body.trim() ? note.body : '*Blank pages. Double-click here, or press **E**, to write.*';
    const blocks = splitMarkdown(body);
    // Where each block sits in the source (approximate for re-fenced code): lets a double-click find its spot.
    let at = 0;
    for (const b of blocks) {
      const probe = b.md.slice(0, 24);
      const i = probe ? body.indexOf(probe, at) : -1;
      b.start = i >= 0 ? i : at;
      at = b.start + Math.max(1, Math.min(b.md.length, body.length - b.start));
    }
    return blocks;
  }, [note.body]);
}

export const proseClass = (note: Pick<LibraryNote, 'kind'>) => cn('book-prose', note.kind === 'fiction' && 'is-novel');

export type Chapter = { title: string; page: number; level: number };

/** Renders every block invisibly at page width, measures, packs into pages. */
export function usePagination(note: LibraryNote, innerW: number, innerH: number) {
  const blocks = useBlocks(note);
  const ref = useRef<HTMLDivElement>(null);
  const [pages, setPages] = useState<PageModel[] | null>(null);
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [fontsTick, setFontsTick] = useState(0);
  const key = `${note.id}:${note.version}:${note.title}:${innerW}:${innerH}:${fontsTick}`;
  const [measuredKey, setMeasuredKey] = useState('');

  useLayoutEffect(() => {
    let alive = true;
    document.fonts?.ready.then(() => { if (alive) setFontsTick((t) => (t === 0 ? 1 : t)); });
    return () => { alive = false; };
  }, []);

  useLayoutEffect(() => {
    const el = ref.current; if (!el || measuredKey === key) return;
    const kids = Array.from(el.children) as HTMLElement[];
    const titleH = kids[0]?.offsetHeight ?? 0;
    const heights = kids.slice(1).map((k) => k.offsetHeight);
    // The title sits at the top of page 1: pack as if page 1 were shorter.
    const fiction = note.kind === 'fiction';
    const content = packPages([{ md: '', kind: 'title' }, ...blocks], [titleH, ...heights], innerH, fiction ? isChapter : undefined);
    const out: PageModel[] = [{ kind: 'endpaper' }];
    const chs: Chapter[] = [];
    content.forEach((c, i) => {
      const title = c.blocks.some((b) => b.kind === 'title');
      out.push({ kind: 'content', content: { ...c, title, blocks: c.blocks.filter((b) => b.kind !== 'title') }, number: i + 1 });
      for (const b of c.blocks) {
        const m = b.kind === 'heading' ? /^\s{0,3}(#{1,2})\s/.exec(b.md) : null;
        if (m && headingText(b.md)) chs.push({ title: headingText(b.md), page: i + 1, level: m[1].length });
      }
    });
    setPages(out);
    setChapters(chs);
    setMeasuredKey(key);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, measuredKey, blocks, innerH]);

  const measurer = measuredKey === key ? null : (
    <div aria-hidden ref={ref} className={cn(proseClass(note), 'pointer-events-none fixed left-[-99999px] top-0')} style={{ width: innerW, visibility: 'hidden' }}>
      <BlockView block="title" note={note} />
      {blocks.map((b, i) => <BlockView key={i} block={b} note={note} />)}
    </div>
  );
  return { pages, measurer, chapters };
}

function Endpaper({ note, look, pageCount }: { note: LibraryNote; look: BookLook; pageCount: number }) {
  const words = note.body.trim() ? note.body.trim().split(/\s+/).length : 0;
  return (
    <div className="absolute inset-0" style={{
      backgroundColor: look.base,
      backgroundImage: `radial-gradient(circle at 50% 50%, ${look.foil}33 0 1.5px, transparent 2px), repeating-linear-gradient(45deg, transparent 0 13px, ${look.dark} 13px 14px), repeating-linear-gradient(-45deg, transparent 0 13px, ${look.dark} 13px 14px), linear-gradient(90deg, ${look.dark}, transparent 12%, transparent 88%, ${look.dark})`,
      backgroundSize: '19.8px 19.8px, auto, auto, auto',
    }}>
      <div className="paper absolute left-1/2 top-1/2 w-[64%] -translate-x-1/2 -translate-y-1/2 rounded-[3px] p-5 text-center" style={{ boxShadow: '0 2px 10px hsl(0 0% 0% / 0.45), inset 0 0 0 1px hsl(30 30% 50% / 0.4)' }}>
        <div className="font-display text-[11px] tracking-[0.3em] opacity-70">EX LIBRIS</div>
        <div className="font-display mt-2 text-lg leading-tight">{note.title}</div>
        <div className="mx-auto my-3 h-px w-1/2 bg-[hsl(var(--paper-ink)/0.3)]" />
        <dl className="space-y-0.5 text-[12px]">
          <div>{note.kind}{note.slug ? <> · <span className="font-mono text-[11px]">/{note.slug}</span></> : null}</div>
          {note.tags.length > 0 && <div className="italic">{note.tags.map((t) => `#${t}`).join('  ')}</div>}
          <div>{words.toLocaleString()} words · {pageCount} pages · v{note.version}</div>
          <div className="opacity-70">updated {formatDistanceToNow(new Date(note.updated_at), { addSuffix: true })}{note.updated_by ? ` by ${note.updated_by}` : ''}</div>
        </dl>
      </div>
    </div>
  );
}

/** One sheet of paper. `side` picks the gutter shading. */
export const PageSheet = memo(function PageSheet({ model, side, note, look, pageCount }: {
  model: PageModel | undefined; side: 'left' | 'right'; note: LibraryNote; look: BookLook; pageCount: number;
}) {
  return (
    <div className={cn('lib-page', side === 'left' ? 'is-left' : 'is-right')} style={{ left: 0, width: '100%' }}>
      {model?.kind === 'endpaper' && <Endpaper note={note} look={look} pageCount={pageCount} />}
      {model?.kind === 'content' && note.kind === 'fiction' && model.content.title && !model.content.blocks.length ? (
        // A chapter break right after the title: page 1 becomes the book's title page.
        <div className="absolute inset-0 flex flex-col items-center justify-center px-10 text-center">
          <div className="font-display text-[11px] tracking-[0.3em] opacity-60">{shortlistLabel(note)}</div>
          <div className="font-display mt-5 text-[2rem] leading-tight tracking-[0.06em]" style={{ color: 'hsl(352 46% 28%)' }}>{note.title}</div>
          <div className="mt-6 text-2xl opacity-50">❦</div>
          <div className="absolute inset-x-0 bottom-4 text-center text-[12px] opacity-60">— {model.number} —</div>
        </div>
      ) : model?.kind === 'content' && (
        <>
          <div className="absolute inset-x-0 top-4 text-center font-display text-[10px] tracking-[0.25em] opacity-50">
            {side === 'left' ? note.title.slice(0, 60).toUpperCase() : (note.kind === 'fiction' ? currentChapter(model.content) ?? 'FICTION' : note.kind.toUpperCase())}
          </div>
          <div className={cn(proseClass(note), 'absolute', model.content.overflow && 'overflow-y-auto')} style={{ left: PAD.x, right: PAD.x, top: PAD.top, bottom: PAD.bottom }}>
            {model.content.title && <BlockView block="title" note={note} />}
            {model.content.blocks.map((b, i) => <BlockView key={i} block={b} note={note} />)}
          </div>
          <div className="absolute inset-x-0 bottom-4 text-center text-[12px] opacity-60">— {model.number} —</div>
        </>
      )}
      {model?.kind === 'blank' && model.last && <div className="absolute inset-0 flex items-center justify-center text-2xl opacity-30">❦</div>}
    </div>
  );
});

/** Running head for fiction: the first chapter heading on the page, if any. */
function currentChapter(c: PageContent) {
  const h = c.blocks.find((b) => b.kind === 'heading');
  return h ? headingText(h.md).slice(0, 48).toUpperCase() : null;
}

function shortlistLabel(note: LibraryNote) {
  const m = note.tags.map((t) => /^shortlist-(\d+)$/.exec(t)).find(Boolean);
  return m ? `SHORTLIST · Nº ${m[1]}` : 'FICTION';
}
