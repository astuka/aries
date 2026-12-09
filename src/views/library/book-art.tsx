import { memo, type CSSProperties } from 'react';
import type { LibraryNote } from '@/lib/library';
import type { BookLook } from './book-style';
import { cn } from '@/lib/utils';
import { spineTitle } from './data';

const KIND_MARK: Record<string, string> = { fiction: '❦', note: '✎', doc: '❧', reference: '✦', skill: '⚙', log: '☾' };

/** Cloth spine with foil bands and the title running top to bottom. */
export const SpineFace = memo(function SpineFace({ note, look, style }: { note: Pick<LibraryNote, 'title' | 'kind'>; look: BookLook; style?: CSSProperties }) {
  if (look.jacket) return <JacketSpine note={note} look={look} style={style} />;
  const title = spineTitle(note);
  const bands = look.bands;
  const font = look.w < 24 ? 10 : look.w < 34 ? 12 : 14;
  return (
    <div className="lib-spine absolute inset-0" style={{ background: look.spine, color: look.foil, ...style }}>
      {bands >= 1 && <><span className="lib-band" style={{ top: 9, background: look.foil }} /><span className="lib-band" style={{ top: 13, background: look.foil, height: 1 }} /></>}
      {bands >= 2 && <><span className="lib-band" style={{ bottom: 9, background: look.foil }} /><span className="lib-band" style={{ bottom: 13, background: look.foil, height: 1 }} /></>}
      {bands === 3 && <span className="lib-band" style={{ top: '50%', background: look.foil, height: 1 }} />}
      <div className="absolute inset-x-0 flex justify-center" style={{ top: bands >= 1 ? 20 : 10, bottom: look.label ? 40 : bands >= 2 ? 22 : 14 }}>
        <span className="lib-spine-title" style={{ fontSize: font, lineHeight: 1, maxHeight: '100%' }}>{title}</span>
      </div>
      {look.label && (
        <div className="absolute inset-x-[3px] bottom-[10px] flex h-[24px] items-center justify-center rounded-[1px]" style={{ background: 'hsl(40 40% 82%)', color: 'hsl(28 30% 22%)', fontSize: 11, boxShadow: 'inset 0 0 0 1px hsl(30 30% 40% / 0.5)' }}>
          {KIND_MARK[note.kind] ?? '·'}
        </div>
      )}
    </div>
  );
});

/** Front cover (face-out books, the book in flight, the closed book in the reader). */
export const CoverFace = memo(function CoverFace({ note, look, big = false }: { note: Pick<LibraryNote, 'title' | 'kind' | 'tags'>; look: BookLook; big?: boolean }) {
  if (look.jacket) return <JacketCover note={note} look={look} big={big} />;
  const title = spineTitle(note);
  const sub = note.kind === 'skill' && note.title.includes(': ') ? note.title.slice(note.title.indexOf(': ') + 2) : '';
  return (
    <div className="lib-cover absolute inset-0" style={{ background: look.cover, color: look.foil }}>
      <div className="lib-cover-frame" />
      <div className="absolute flex flex-col items-center text-center" style={{ inset: big ? '18% 16% 14% 22%' : '16% 14% 14% 21%' }}>
        <div style={{ fontSize: big ? 30 : 13, opacity: 0.8 }}>{KIND_MARK[note.kind] ?? '·'}</div>
        <div className="font-display mt-[6%] line-clamp-5" style={{ fontSize: big ? 30 : 12.5, lineHeight: 1.12, textShadow: '0 -1px 0 hsl(0 0% 0% / 0.4)' }}>{title}</div>
        {big && sub && <div className="mt-4 line-clamp-4 italic" style={{ fontSize: 14, opacity: 0.8 }}>{sub}</div>}
        <div className="mt-auto uppercase tracking-[0.2em]" style={{ fontSize: big ? 11 : 7, opacity: 0.7 }}>{note.tags.filter((t) => t !== 'hermes-skill').slice(0, 2).join(' · ') || note.kind}</div>
      </div>
    </div>
  );
});

const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
const rankMark = (rank: number | null) => (rank == null ? '' : ROMAN[rank] ?? String(rank));

/** Fiction: the spine of a hardcover novel in a printed dust jacket (rank roundel, title, a colophon). */
function JacketSpine({ note, look, style }: { note: Pick<LibraryNote, 'title' | 'kind'>; look: BookLook; style?: CSSProperties }) {
  const j = look.jacket!;
  const len = note.title.length;
  // Short titles run in one line; longer ones wrap onto two lines across the (wide) novel spine.
  const font = len <= 11 ? 15 : len <= 18 ? 13.5 : 12;
  return (
    <div className="lib-spine lib-jacket absolute inset-0" style={{ background: look.spine, color: j.ink, ...style }}>
      <span className="lib-jacket-band" style={{ top: 0, height: 16, background: j.accent }} />
      <span className="lib-jacket-band" style={{ bottom: 0, height: 22, background: j.accent }} />
      {j.rank != null && (
        <span className="lib-jacket-rank" style={{ top: 22, color: j.accent, borderColor: j.accent }}>{rankMark(j.rank)}</span>
      )}
      <div className="absolute inset-x-0 flex justify-center" style={{ top: j.rank != null ? 52 : 24, bottom: 30 }}>
        <span className={cn('lib-spine-title lib-jacket-title', len > 11 && 'is-wrap')} style={{ fontSize: font, lineHeight: 1.08, maxHeight: '100%' }}>{note.title}</span>
      </div>
      <span className="absolute inset-x-0 bottom-[3px] text-center" style={{ fontSize: 11, color: look.base, lineHeight: '16px' }}>❦</span>
    </div>
  );
}

/** Fiction: the front of the dust jacket (shown while the book flies out and when it lies closed). */
function JacketCover({ note, look, big }: { note: Pick<LibraryNote, 'title' | 'kind' | 'tags'>; look: BookLook; big: boolean }) {
  const j = look.jacket!;
  const words = note.title.split(/\s+/);
  const long = note.title.length > 20;
  const px = (b: number, s: number) => (big ? b : s);
  return (
    <div className="lib-cover lib-jacket absolute inset-0 overflow-hidden" style={{ background: look.cover, color: j.ink }}>
      <div className="absolute inset-x-0 text-center uppercase tracking-[0.32em]" style={{ top: '6%', fontSize: px(11, 6), opacity: 0.85, paddingLeft: '6%' }}>
        {j.rank != null ? `Shortlist · Nº ${j.rank}` : 'Fiction'}
      </div>
      <div className="absolute inset-x-0 flex flex-col items-center justify-center text-center font-display" style={{ top: '14%', height: '38%', background: j.accent, color: look.base, paddingLeft: '8%', paddingRight: '4%', fontSize: px(long ? 28 : 34, long ? 11.5 : 13.5), lineHeight: 1.04 }}>
        {words.map((w, i) => <span key={i} className="block uppercase tracking-[0.05em]">{w}</span>)}
      </div>
      <div className="absolute inset-x-0" style={{ top: `calc(52% + ${px(5, 2)}px)`, height: px(3, 1.5), background: j.accent }} />
      <div className="absolute inset-x-0 text-center" style={{ bottom: '15%', fontSize: px(28, 12), color: j.accent, paddingLeft: '6%' }}>❦</div>
      <div className="absolute inset-x-0 text-center uppercase tracking-[0.3em]" style={{ bottom: '7%', fontSize: px(10, 5.5), opacity: 0.75, paddingLeft: '6%' }}>A work in progress</div>
    </div>
  );
}
