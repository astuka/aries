import { memo, type CSSProperties } from 'react';
import type { LibraryNote } from '@/lib/library';
import type { BookLook } from './book-style';
import { spineTitle } from './data';

const KIND_MARK: Record<string, string> = { note: '✎', doc: '❧', reference: '✦', skill: '⚙', log: '☾' };

/** Cloth spine with foil bands and the title running top to bottom. */
export const SpineFace = memo(function SpineFace({ note, look, style }: { note: Pick<LibraryNote, 'title' | 'kind'>; look: BookLook; style?: CSSProperties }) {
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
