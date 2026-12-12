import { Check, Lock, Ban, Pause, Repeat } from 'lucide-react';
import type { SkillNode } from '@/lib/types';
import { QuestIcon } from './icons';
import { STATE_STYLE, SIZE_PX, type QuestState, type Shape, type Size } from './model';

/** The quest tile itself (frame + face + icon + state badge). Positioning is the caller's job. */
export function QuestTileArt({
  node, state, shape, size, dragging, burst, selected, linkSource,
}: {
  node: SkillNode; state: QuestState; shape: Shape; size: Size;
  dragging?: boolean; burst?: boolean; selected?: boolean; linkSource?: boolean;
}) {
  const st = STATE_STYLE[state];
  const px = SIZE_PX[size];
  const frame = selected || linkSource ? '#fff3c4' : st.frame;
  const dim = state === 'locked' || state === 'on_hold' || state === 'too_vague';
  const glowing = Boolean(st.glow) && state !== 'blocked';
  const cls = [
    'q-tile relative',
    dragging ? 'q-tile-dragging' : '',
    selected ? 'q-tile-glow' : state === 'in_progress' ? 'q-tile-pulse' : glowing || state === 'blocked' ? 'q-tile-glow' : '',
  ].join(' ');
  const border = shape === 'circle' ? 4 : shape === 'diamond' ? 5 : 4;
  return (
    <div className={cls} style={{ width: px, height: px, ['--q-glow' as string]: selected || linkSource ? '#fff3c4' : st.glow ?? 'transparent' }}>
      <div className={`q-shape-${shape} absolute inset-0`} style={{ background: frame }}>
        {state === 'complete' && (
          <div className={`q-shape-${shape} absolute inset-0`} style={{ background: 'linear-gradient(145deg,#fff1b8,#c8902c 55%,#8a5d17)' }} />
        )}
        <div
          className={`q-shape-${shape} absolute ${state === 'complete' ? 'q-face-complete' : 'q-face'}`}
          style={{ inset: border, opacity: 1 }}
        />
        {state === 'draft' && (
          <div className={`q-shape-${shape} absolute`} style={{ inset: border + 3, outline: '1.5px dashed #5fb3dc', outlineOffset: -2 }} />
        )}
      </div>
      <div className="absolute inset-0 flex items-center justify-center" style={{ opacity: dim ? 0.38 : 1, filter: dim ? 'grayscale(1)' : undefined }}>
        <QuestIcon
          node={node}
          className={`h-[48%] w-[48%] ${state === 'complete' ? 'text-[#ffe9a8]' : 'text-[#efe2c6]'}`}
        />
      </div>
      {state === 'complete' && <Badge bg="#3f8f3a"><Check className="h-3 w-3" strokeWidth={3.5} /></Badge>}
      {state === 'locked' && <Badge bg="#2a2520"><Lock className="h-2.5 w-2.5" strokeWidth={3} /></Badge>}
      {state === 'blocked' && <Badge bg="#a3302a"><Ban className="h-2.5 w-2.5" strokeWidth={3} /></Badge>}
      {state === 'on_hold' && <Badge bg="#55504a"><Pause className="h-2.5 w-2.5" strokeWidth={3} /></Badge>}
      {(node.type === 'routine' || node.type === 'habit') && (
        <span
          className="absolute -left-1 -top-1 flex h-[18px] w-[18px] items-center justify-center rounded-full text-[#1d1509]"
          style={{ background: '#a08ae0', boxShadow: '0 0 0 2px #120f0c' }}
          title={node.type === 'routine' ? 'Routine (recurring)' : 'Habit (optional, repeatable)'}
        >
          <Repeat className="h-2.5 w-2.5" strokeWidth={3} />
        </span>
      )}
      {burst && <span className="q-burst" />}
    </div>
  );
}

function Badge({ bg, children }: { bg: string; children: React.ReactNode }) {
  return (
    <span
      className="absolute -right-1 -bottom-1 flex h-[18px] w-[18px] items-center justify-center rounded-full text-white"
      style={{ background: bg, boxShadow: '0 0 0 2px #120f0c' }}
    >
      {children}
    </span>
  );
}
