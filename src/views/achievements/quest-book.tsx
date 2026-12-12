import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { X, ExternalLink, BookMarked, Link2, Unlink, CheckCircle2, RotateCcw, Lock, ArrowLeftRight, Trash2, Factory, Repeat } from 'lucide-react';
import type { SkillNode, SkillNodeStatus } from '@/lib/types';
import { NODE_STATUSES } from '@/lib/node-status';
import { useLinkedNotes } from '@/hooks/use-note-links';
import { noteLink } from '@/lib/app-nav';
import { QUEST_ICONS, QuestIcon, questIconKey } from './icons';
import { QuestTileArt } from './quest-tile';
import { MapSheet } from '../skills/MapSheet';
import { STATE_STYLE, defaultShape, defaultSize, isComplete, stateInk, type Chapter, type QuestModel, type Shape, type Size } from './model';

const KIND_LABEL: Record<SkillNode['type'], string> = {
  task: 'Quest', skill: 'Chapter hub', goal: 'Final goal', routine: 'Routine', habit: 'Habit',
};

const STATUS_LABEL: Record<SkillNodeStatus, string> = {
  in_progress: 'In progress', blocked: 'Blocked', too_vague: 'Too vague', on_hold: 'On hold',
  continuous: 'Continuous', complete: 'Complete', draft: 'Draft',
};

export function QuestBook({
  node, nodes, model, chapters, editMode, onClose, onJump, onUpdate, onStatus, onComplete, onReopen, onUnlink, onFlip, sheet,
  onDelete, onToFactory,
}: {
  /** Edit mode: archive the quest (the caller confirms and offers undo). Absent for the goal. */
  onDelete?: () => void;
  /** Routines: make it a machine on the Factory floor (it leaves this map). */
  onToFactory?: () => void;
  /** Phones / iPad portrait: a draggable bottom sheet instead of the right-hand page. */
  sheet?: boolean;
  node: SkillNode;
  nodes: Record<string, SkillNode>;
  model: QuestModel;
  chapters: Chapter[];
  editMode: boolean;
  onClose: () => void;
  onJump: (id: string) => void;
  onUpdate: (patch: Partial<SkillNode>) => void;
  onStatus: (s: SkillNodeStatus | null) => void;
  onComplete: () => void;
  onReopen: () => void;
  onUnlink: (otherId: string) => void;
  onFlip: (dependent: string, prereq: string) => void;
}) {
  const state = model.state[node.id];
  const pre = model.prereqs[node.id] ?? [];
  const deps = model.dependents[node.id] ?? [];
  const notes = useLinkedNotes('node', node.id);
  const [title, setTitle] = useState(node.label);
  const [desc, setDesc] = useState(node.questDescription ?? '');
  const [url, setUrl] = useState(node.url ?? '');
  useEffect(() => { setTitle(node.label); setDesc(node.questDescription ?? ''); setUrl(node.url ?? ''); }, [node.id, node.label, node.questDescription, node.url]);
  const done = isComplete(node);
  const recurring = node.type === 'routine' || node.type === 'habit';
  const openPre = pre.filter((id) => nodes[id] && !isComplete(nodes[id]));
  const shape = defaultShape(node, pre.length);
  const size = defaultSize(node, pre.length);
  const chapterTitle = chapters.find((c) => c.id === model.chapterOf[node.id])?.title;

  const content = (<>
      <div data-sheet-drag={sheet ? '' : undefined} className={`flex items-start gap-3 border-b border-[hsl(var(--paper-edge))] ${sheet ? 'px-4 pb-3 pt-0' : 'p-4'}`}>
        <div className="shrink-0 pt-1"><QuestTileArt node={node} state={state} shape={shape} size="md" /></div>
        <div className="min-w-0 flex-1">
          <div className="text-[11px] uppercase tracking-widest opacity-60">
            {KIND_LABEL[node.type]}
            {chapterTitle && node.type !== 'skill' && node.type !== 'goal' ? ` · ${chapterTitle}` : ''}
          </div>
          <input
            className={`font-display mt-0.5 w-full rounded px-1 leading-tight ${sheet ? 'text-lg' : 'text-xl'} !bg-transparent !border-transparent hover:!border-[hsl(var(--paper-edge))] focus:!bg-white/50`}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={() => { const t = title.trim(); if (t && t !== node.label) onUpdate({ label: t }); else setTitle(node.label); }}
            onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
            aria-label="Quest title"
          />
          <div className="mt-1 flex items-center gap-1.5 text-xs font-medium" style={{ color: stateInk(state) }}>
            <span className="inline-block h-2 w-2 rounded-full" style={{ background: STATE_STYLE[state].frame }} />
            {STATE_STYLE[state].label}
          </div>
        </div>
        <button className="q-close rounded p-1 opacity-60 hover:bg-black/10 hover:opacity-100" onClick={onClose} aria-label="Close quest book (Esc)"><X className="h-4 w-4" /></button>
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-4 text-sm">
        <textarea
          className="min-h-[84px] w-full resize-y rounded p-2 text-sm leading-relaxed"
          placeholder="What does finishing this look like? Notes, steps, why it matters..."
          value={desc}
          onChange={(e) => setDesc(e.target.value)}
          onBlur={() => { if (desc !== (node.questDescription ?? '')) onUpdate({ questDescription: desc }); }}
          aria-label="Quest description"
        />

        <section>
          <h4 className="font-display mb-1.5 text-sm opacity-80">Status</h4>
          <div className="flex flex-wrap gap-1.5">
            {NODE_STATUSES.filter((s) => s !== 'complete').map((s) => (
              <button
                key={s}
                onClick={() => onStatus(node.status === s && !done ? null : s)}
                className="q-chip rounded-full border px-2.5 py-0.5 text-xs transition-colors"
                style={{
                  borderColor: STATE_STYLE[s].frame,
                  background: !done && node.status === s ? STATE_STYLE[s].frame : 'transparent',
                  color: !done && node.status === s ? '#1a140c' : 'inherit',
                }}
              >
                {STATUS_LABEL[s]}
              </button>
            ))}
            <button
              onClick={() => onStatus(null)}
              title="No status: the node takes part in resets (damage if left unchecked)"
              className="q-chip rounded-full border border-dashed border-[hsl(var(--paper-edge))] px-2.5 py-0.5 text-xs"
              style={{ background: !done && !node.status ? 'hsl(var(--paper-edge))' : 'transparent' }}
            >
              Active (no status)
            </button>
          </div>
        </section>

        <DepList title="Requires" ids={pre} nodes={nodes} model={model} onJump={onJump} onUnlink={editMode ? onUnlink : undefined} onFlip={editMode ? (o) => onFlip(node.id, o) : undefined} empty="No prerequisites." />
        <DepList title="Unlocks" ids={deps} nodes={nodes} model={model} onJump={onJump} onUnlink={editMode ? onUnlink : undefined} onFlip={editMode ? (o) => onFlip(o, node.id) : undefined} empty="Nothing depends on this yet." />

        <section>
          <h4 className="font-display mb-1.5 flex items-center gap-1.5 text-sm opacity-80"><BookMarked className="h-3.5 w-3.5" /> Library notes</h4>
          {notes.length ? (
            <ul className="space-y-1">
              {notes.map((n) => (
                <li key={n.linkId}>
                  <a className="text-left underline decoration-dotted underline-offset-2 hover:text-[#7a2e2e]" {...noteLink(n.id)}>{n.title}</a>
                </li>
              ))}
            </ul>
          ) : <p className="text-xs opacity-60">No linked notes. Link one from the Library (link to tree node).</p>}
        </section>

        <section>
          <h4 className="font-display mb-1.5 flex items-center gap-1.5 text-sm opacity-80"><Link2 className="h-3.5 w-3.5" /> Link</h4>
          <div className="flex gap-1.5">
            <input
              className="min-w-0 flex-1 rounded px-2 py-1 text-xs"
              placeholder="https://"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              onBlur={() => { const u = url.trim(); if (u !== (node.url ?? '')) onUpdate({ url: u || null }); }}
              aria-label="Quest URL"
            />
            {node.url && (
              <a href={node.url} target="_blank" rel="noreferrer noopener" className="rounded border border-[hsl(var(--paper-edge))] p-1.5 hover:bg-black/5" title="Open link">
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}
          </div>
        </section>

        {editMode && (
          <section className="space-y-3 rounded-md border border-dashed border-[hsl(var(--paper-edge))] p-3">
            <h4 className="font-display text-sm opacity-80">Tile</h4>
            <div className="grid grid-cols-8 gap-1 min-[420px]:grid-cols-10">
              {Object.entries(QUEST_ICONS).map(([key, Icon]) => (
                <button
                  key={key}
                  title={key}
                  onClick={() => onUpdate({ questIcon: key })}
                  className="flex aspect-square min-h-8 items-center justify-center rounded hover:bg-black/10"
                  style={questIconKey(node) === key ? { background: '#2a2119', color: '#f5d98a' } : undefined}
                >
                  <Icon className="h-4 w-4" />
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="w-10 opacity-70">Shape</span>
              {(['square', 'hex', 'circle', 'diamond'] as Shape[]).map((s) => (
                <Chip key={s} on={shape === s} onClick={() => onUpdate({ questShape: s })}>{s === 'hex' ? 'hexagon' : s}</Chip>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="w-10 opacity-70">Size</span>
              {(['sm', 'md', 'lg'] as Size[]).map((s) => (
                <Chip key={s} on={size === s} onClick={() => onUpdate({ questSize: s })}>{s === 'sm' ? 'small' : s === 'md' ? 'medium' : 'large'}</Chip>
              ))}
            </div>
            {node.type !== 'skill' && node.type !== 'goal' && (
              <label className="flex items-center gap-2 text-xs">
                <span className="w-10 opacity-70">Chapter</span>
                <select
                  className="flex-1 rounded border border-[hsl(var(--paper-edge))] bg-white/50 px-1 py-0.5"
                  value={node.questChapter ?? model.chapterOf[node.id] ?? ''}
                  onChange={(e) => onUpdate({ questChapter: e.target.value, questX: undefined, questY: undefined })}
                >
                  {chapters.filter((c) => c.hubId).map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
                </select>
              </label>
            )}
          </section>
        )}
      </div>

      <div className="space-y-2 border-t border-[hsl(var(--paper-edge))] p-3">
        {done ? (
          <button onClick={onReopen} className="tactile flex w-full items-center justify-center gap-2 rounded-md border border-[hsl(var(--paper-edge))] py-2 text-sm">
            <RotateCcw className="h-4 w-4" /> {recurring ? 'Uncheck for this round' : 'Reopen quest'}
          </button>
        ) : recurring ? (
          <button
            onClick={onComplete}
            className="tactile font-display flex w-full items-center justify-center gap-2 rounded-md py-2.5 text-base text-[#1d1509]"
            style={{ background: 'linear-gradient(180deg,#c9b8f2,#8f78d6)', boxShadow: '0 2px 0 #5b4a9a, 0 6px 14px rgba(60,40,120,.3)' }}
          >
            <Repeat className="h-4 w-4" /> Check off this round
          </button>
        ) : (
          <button
            onClick={onComplete}
            className="tactile font-display flex w-full items-center justify-center gap-2 rounded-md py-2.5 text-base text-[#2a1c06]"
            style={{ background: 'linear-gradient(180deg,#f7d77a,#d39b32)', boxShadow: '0 2px 0 #8a5d17, 0 6px 14px rgba(120,70,10,.35)' }}
          >
            {openPre.length ? <Lock className="h-4 w-4" /> : <CheckCircle2 className="h-4 w-4" />}
            Complete quest
          </button>
        )}
        {!done && !recurring && openPre.length > 0 && (
          <p className="text-center text-[11px] opacity-60">{openPre.length} prerequisite{openPre.length > 1 ? 's' : ''} still open (you can still complete it).</p>
        )}
        {((onToFactory && node.type === 'routine') || (editMode && onDelete)) && (
          <div className={`grid gap-2 ${onToFactory && node.type === 'routine' && editMode && onDelete ? 'grid-cols-2' : 'grid-cols-1'}`}>
            {editMode && onDelete && (
              <button
                onClick={onDelete}
                data-testid="delete-quest"
                className="tactile flex min-h-10 items-center justify-center gap-1.5 rounded-md border-2 border-[#b3261e] bg-[#b3261e]/10 px-2 py-1.5 text-sm font-semibold text-[#9c1f18] hover:bg-[#b3261e] hover:text-white"
              >
                <Trash2 className="h-4 w-4 shrink-0" /> Delete {node.type === 'skill' ? 'chapter hub' : node.type === 'routine' ? 'routine' : 'quest'}
              </button>
            )}
            {onToFactory && node.type === 'routine' && (
              <button onClick={onToFactory} className="tactile flex min-h-10 items-center justify-center gap-1.5 rounded-md border border-[hsl(var(--paper-edge))] px-2 py-1.5 text-sm" title="Make it a machine on the Factory floor (it leaves this map; status and streak stay)">
                <Factory className="h-4 w-4 shrink-0" /> {editMode && onDelete ? 'To the Factory' : 'Put on the Factory floor'}
              </button>
            )}
          </div>
        )}
      </div>
  </>);

  if (sheet) {
    return (
      <MapSheet label={`Quest: ${node.label}`} onClose={onClose} className="q-book" handleClass="bg-black/25">
        {content}
      </MapSheet>
    );
  }
  return (
    <motion.aside
      key={node.id}
      initial={{ x: 40, opacity: 0, rotate: 1.5 }}
      animate={{ x: 0, opacity: 1, rotate: 0 }}
      exit={{ x: 40, opacity: 0 }}
      transition={{ type: 'spring', stiffness: 320, damping: 28 }}
      className="q-book absolute bottom-3 right-3 top-3 z-40 flex w-[380px] max-w-[calc(100%-24px)] flex-col overflow-hidden rounded-lg"
      onPointerDown={(e) => e.stopPropagation()}
      role="dialog"
      aria-label={`Quest: ${node.label}`}
    >
      {content}
    </motion.aside>
  );
}

/** Group inspector for multi-selected quests: edit shared fields (status, icon, shape, size, chapter) or delete together. */
export function MultiQuestBook({
  selectedNodes, model, chapters, editMode, sheet, onClose, onSelectOne, onUpdateMany, onStatusMany, onDeleteMany, onToFactoryMany,
}: {
  selectedNodes: SkillNode[];
  model: QuestModel;
  chapters: Chapter[];
  editMode: boolean;
  sheet?: boolean;
  onClose: () => void;
  onSelectOne: (id: string) => void;
  onUpdateMany: (patch: Partial<SkillNode>, filter?: (n: SkillNode) => boolean) => void;
  onStatusMany: (s: SkillNodeStatus | null) => void;
  onDeleteMany?: () => void;
  onToFactoryMany?: () => void;
}) {
  const count = selectedNodes.length;
  const deletable = selectedNodes.filter((n) => n.type !== 'goal');
  const chapterMovable = selectedNodes.filter((n) => n.type !== 'skill' && n.type !== 'goal');
  const routines = selectedNodes.filter((n) => n.type === 'routine');

  // Determine shared values across the selection (null/undefined if mixed).
  const sharedStatus = (() => {
    const vals = new Set(selectedNodes.map((n) => (isComplete(n) ? 'complete' : n.status ?? '__active')));
    return vals.size === 1 ? [...vals][0] : null;
  })();
  const sharedIcon = (() => {
    const vals = new Set(selectedNodes.map((n) => questIconKey(n)));
    return vals.size === 1 ? [...vals][0] : null;
  })();
  const sharedShape = (() => {
    const vals = new Set(selectedNodes.map((n) => defaultShape(n, model.prereqs[n.id]?.length ?? 0)));
    return vals.size === 1 ? [...vals][0] : null;
  })();
  const sharedSize = (() => {
    const vals = new Set(selectedNodes.map((n) => defaultSize(n, model.prereqs[n.id]?.length ?? 0)));
    return vals.size === 1 ? [...vals][0] : null;
  })();
  const sharedChapter = (() => {
    if (!chapterMovable.length) return '';
    const vals = new Set(chapterMovable.map((n) => n.questChapter ?? model.chapterOf[n.id] ?? ''));
    return vals.size === 1 ? [...vals][0] : '';
  })();

  const content = (<>
    <div data-sheet-drag={sheet ? '' : undefined} className={`flex items-start gap-3 border-b border-[hsl(var(--paper-edge))] ${sheet ? 'px-4 pb-3 pt-0' : 'p-4'}`}>
      <div className="min-w-0 flex-1">
        <div className="text-[11px] uppercase tracking-widest opacity-60">Group selection</div>
        <h3 className={`font-display mt-0.5 leading-tight ${sheet ? 'text-lg' : 'text-xl'}`}>{count} quests selected</h3>
        <div className="mt-1.5 flex max-h-20 flex-wrap gap-1 overflow-y-auto">
          {selectedNodes.map((n) => (
            <button
              key={n.id}
              onClick={() => onSelectOne(n.id)}
              title="Click to inspect just this quest"
              className="flex max-w-[160px] items-center gap-1 rounded-full border border-[hsl(var(--paper-edge))] bg-black/5 px-2 py-0.5 text-[11px] hover:bg-black/10"
            >
              <QuestIcon node={n} className="h-3 w-3 shrink-0 opacity-75" />
              <span className="truncate">{n.label}</span>
            </button>
          ))}
        </div>
      </div>
      <button className="q-close rounded p-1 opacity-60 hover:bg-black/10 hover:opacity-100" onClick={onClose} aria-label="Clear selection (Esc)"><X className="h-4 w-4" /></button>
    </div>

    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-4 text-sm">
      <section>
        <div className="mb-1.5 flex items-baseline justify-between">
          <h4 className="font-display text-sm opacity-80">Status (all {count})</h4>
          {sharedStatus === null && <span className="text-[11px] italic opacity-55">Mixed</span>}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {NODE_STATUSES.map((s) => (
            <button
              key={s}
              data-testid={`group-status-${s}`}
              onClick={() => onStatusMany(s)}
              className="q-chip rounded-full border px-2.5 py-0.5 text-xs transition-colors"
              style={{
                borderColor: STATE_STYLE[s].frame,
                background: sharedStatus === s ? STATE_STYLE[s].frame : 'transparent',
                color: sharedStatus === s ? '#1a140c' : 'inherit',
              }}
            >
              {STATUS_LABEL[s]}
            </button>
          ))}
          <button
            data-testid="group-status-active"
            onClick={() => onStatusMany(null)}
            title="No status: these nodes take part in resets (damage if left unchecked)"
            className="q-chip rounded-full border border-dashed border-[hsl(var(--paper-edge))] px-2.5 py-0.5 text-xs"
            style={{ background: sharedStatus === '__active' ? 'hsl(var(--paper-edge))' : 'transparent' }}
          >
            Active (no status)
          </button>
        </div>
      </section>

      {editMode && (
        <section className="space-y-3 rounded-md border border-dashed border-[hsl(var(--paper-edge))] p-3">
          <h4 className="font-display text-sm opacity-80">Tile (all {count})</h4>
          <div className="grid grid-cols-8 gap-1 min-[420px]:grid-cols-10">
            {Object.entries(QUEST_ICONS).map(([key, Icon]) => (
              <button
                key={key}
                title={key}
                data-testid={`group-icon-${key}`}
                onClick={() => onUpdateMany({ questIcon: key })}
                className="flex aspect-square min-h-8 items-center justify-center rounded hover:bg-black/10"
                style={sharedIcon === key ? { background: '#2a2119', color: '#f5d98a' } : undefined}
              >
                <Icon className="h-4 w-4" />
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="w-10 opacity-70">Shape</span>
            {(['square', 'hex', 'circle', 'diamond'] as Shape[]).map((s) => (
              <Chip key={s} on={sharedShape === s} onClick={() => onUpdateMany({ questShape: s })}>{s === 'hex' ? 'hexagon' : s}</Chip>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="w-10 opacity-70">Size</span>
            {(['sm', 'md', 'lg'] as Size[]).map((s) => (
              <Chip key={s} on={sharedSize === s} onClick={() => onUpdateMany({ questSize: s })}>{s === 'sm' ? 'small' : s === 'md' ? 'medium' : 'large'}</Chip>
            ))}
          </div>
          {chapterMovable.length > 0 && (
            <label className="flex items-center gap-2 text-xs">
              <span className="w-10 opacity-70">Chapter</span>
              <select
                aria-label="Move selected quests to chapter"
                data-testid="group-chapter"
                className="flex-1 rounded border border-[hsl(var(--paper-edge))] bg-white/50 px-1 py-0.5"
                value={sharedChapter}
                onChange={(e) => {
                  if (!e.target.value) return;
                  onUpdateMany({ questChapter: e.target.value, questX: undefined, questY: undefined }, (n) => n.type !== 'skill' && n.type !== 'goal');
                }}
              >
                {!sharedChapter && <option value="">Mixed chapters…</option>}
                {chapters.filter((c) => c.hubId).map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
              </select>
            </label>
          )}
        </section>
      )}
    </div>

    <div className="space-y-2 border-t border-[hsl(var(--paper-edge))] p-3">
      {onToFactoryMany && routines.length > 0 && (
        <button onClick={onToFactoryMany} className="tactile flex min-h-10 w-full items-center justify-center gap-1.5 rounded-md border border-[hsl(var(--paper-edge))] px-2 py-1.5 text-sm">
          <Factory className="h-4 w-4 shrink-0" /> Put {routines.length} routine{routines.length === 1 ? '' : 's'} on the Factory floor
        </button>
      )}
      {editMode && onDeleteMany && deletable.length > 0 && (
        <button
          onClick={onDeleteMany}
          data-testid="delete-selected-quests"
          className="tactile flex min-h-10 w-full items-center justify-center gap-1.5 rounded-md border-2 border-[#b3261e] bg-[#b3261e]/10 px-2 py-1.5 text-sm font-semibold text-[#9c1f18] hover:bg-[#b3261e] hover:text-white"
        >
          <Trash2 className="h-4 w-4 shrink-0" /> Delete {deletable.length} quest{deletable.length === 1 ? '' : 's'}
        </button>
      )}
      {editMode && deletable.length < count && (
        <p className="text-center text-[11px] opacity-60">The final goal cannot be deleted and will be skipped.</p>
      )}
    </div>
  </>);

  if (sheet) {
    return (
      <MapSheet label={`${count} quests selected`} onClose={onClose} className="q-book" handleClass="bg-black/25">
        <div className="flex min-h-0 flex-1 flex-col" data-testid="multi-quest-book">{content}</div>
      </MapSheet>
    );
  }
  return (
    <motion.aside
      key="multi-quest-book"
      initial={{ x: 40, opacity: 0, rotate: 1.5 }}
      animate={{ x: 0, opacity: 1, rotate: 0 }}
      exit={{ x: 40, opacity: 0 }}
      transition={{ type: 'spring', stiffness: 320, damping: 28 }}
      className="q-book absolute bottom-3 right-3 top-3 z-40 flex w-[380px] max-w-[calc(100%-24px)] flex-col overflow-hidden rounded-lg"
      onPointerDown={(e) => e.stopPropagation()}
      role="dialog"
      aria-label={`${count} quests selected`}
      data-testid="multi-quest-book"
    >
      {content}
    </motion.aside>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick} className="q-chip rounded border px-2 py-0.5 capitalize" style={{ borderColor: on ? '#2a2119' : 'hsl(var(--paper-edge))', background: on ? '#2a2119' : 'transparent', color: on ? '#f5d98a' : 'inherit' }}>
      {children}
    </button>
  );
}

function DepList({ title, ids, nodes, model, onJump, onUnlink, onFlip, empty }: {
  title: string; ids: string[]; nodes: Record<string, SkillNode>; model: QuestModel;
  onJump: (id: string) => void; onUnlink?: (id: string) => void; onFlip?: (id: string) => void; empty: string;
}) {
  return (
    <section>
      <h4 className="font-display mb-1.5 text-sm opacity-80">{title}</h4>
      {ids.length ? (
        <ul className="space-y-1">
          {ids.filter((id) => nodes[id]).map((id) => (
            <li key={id} className="q-dep group flex items-center gap-2">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-sm" style={{ background: '#211a13', boxShadow: `0 0 0 1.5px ${STATE_STYLE[model.state[id]].frame}` }}>
                <QuestIcon node={nodes[id]} className="h-3 w-3 text-[#efe2c6]" />
              </span>
              <button className="min-w-0 flex-1 truncate text-left hover:underline" onClick={() => onJump(id)} style={isComplete(nodes[id]) ? { textDecoration: 'line-through', opacity: 0.6 } : undefined}>
                {nodes[id].label}
              </button>
              {onFlip && (
                <button className="q-hover-reveal q-close opacity-0 group-hover:opacity-70 hover:!opacity-100" title="Flip direction" aria-label="Flip direction" onClick={() => onFlip(id)}>
                  <ArrowLeftRight className="h-3.5 w-3.5" />
                </button>
              )}
              {onUnlink && (
                <button className="q-hover-reveal q-close opacity-0 group-hover:opacity-70 hover:!opacity-100" title="Remove this dependency" aria-label="Remove this dependency" onClick={() => onUnlink(id)}>
                  <Unlink className="h-3.5 w-3.5" />
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : <p className="text-xs opacity-60">{empty}</p>}
    </section>
  );
}
