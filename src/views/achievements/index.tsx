// Achievements: an FTB-Quests-style quest map for the Star Map: goal, skills (chapters), tasks, and every
// routine/habit that is not a Factory machine (onFactory). Edit mode = a labelled toolbar: Move (drag),
// Link, Unlink, Add (type + shape picker); the quest book carries Delete (archived, with undo).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Map as MapIcon, List, Pencil, Move, Spline, Plus, Check, Crown, Layers, HelpCircle, Unlink } from 'lucide-react';
import type { SkillNode, SkillNodeStatus } from '@/lib/types';
import { currentParam, navigate } from '@/lib/app-nav';
import { isOnFloor } from '@/lib/node-status';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { firstFreeCell } from '../factory/layout';
import { useToast } from '@/hooks/use-toast';
import { ToastAction } from '@/components/ui/toast';
import { useQuestOps } from './use-quest-ops';
import { ChapterMap, type EditTool } from './chapter-map';
import { MultiQuestBook, QuestBook } from './quest-book';
import { QuestIcon } from './icons';
import { QuestTileArt } from './quest-tile';
import {
  ALL_ID, STATE_STYLE, buildModel, stateText, defaultShape, isComplete, layoutChapter, progressOf, allFrame,
  type Chapter, type Line, type Pos, type QuestState, type Shape,
} from './model';
import { bottomCalc, useFormFactor } from '../skills/mobile';
import './achievements.css';

type Banner = { key: number; kind: 'quest' | 'chapter'; title: string; node: SkillNode };
type AddType = 'task' | 'routine' | 'skill' | 'goal';
const ADD_TYPES: Array<{ id: AddType; label: string; hint: string }> = [
  { id: 'task', label: 'Task', hint: 'A quest you finish once' },
  { id: 'routine', label: 'Routine', hint: 'Recurring; starts as a draft (no reset damage). Put it on the Factory from its book.' },
  { id: 'skill', label: 'Chapter', hint: 'A skill branch: becomes a new chapter feeding the goal' },
  { id: 'goal', label: 'Goal', hint: 'The final goal (only one per map)' },
];
const ADD_LABEL: Record<AddType, string> = { task: 'New quest', routine: 'New routine', skill: 'New chapter', goal: 'Final goal' };
const SHAPES: Array<Shape | 'auto'> = ['auto', 'square', 'hex', 'circle', 'diamond'];
const STAR_UNITS_PER_CELL = 40; // Star Map units per grid cell when placing brand-new quests
const LIST_ORDER: QuestState[] = ['in_progress', 'available', 'blocked', 'draft', 'locked', 'continuous', 'too_vague', 'on_hold', 'complete'];

export function AchievementsView() {
  const { api, run, complete, setStatus, uncheck } = useQuestOps();
  const { nodes, edges, isLoading } = api;
  const { toast } = useToast();
  const model = useMemo(() => buildModel(nodes, edges), [nodes, edges]);

  const [chapterId, setChapterId] = useState<string>(() => localStorage.getItem('aries.achievements.chapter') || ALL_ID);
  const chapter: Chapter = model.chapters.find((c) => c.id === chapterId) ?? model.chapters[0];
  useEffect(() => { localStorage.setItem('aries.achievements.chapter', chapter.id); }, [chapter.id]);

  const [mode, setMode] = useState<'map' | 'list'>('map');
  const [edit, setEdit] = useState(false);
  const [tool, setToolRaw] = useState<EditTool>('move');
  const [addType, setAddType] = useState<AddType>('task');
  const [addShape, setAddShape] = useState<Shape | 'auto'>('auto');
  const [pendingDelete, setPendingDelete] = useState<SkillNode[] | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const setSelected = useCallback((id: string | null) => setSelectedIds(id ? [id] : []), []);
  const toggleSelected = useCallback((id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }, []);
  const [linkFrom, setLinkFrom] = useState<string | null>(null);
  const [burst, setBurst] = useState<string | null>(null);
  const [banner, setBanner] = useState<Banner | null>(null);
  const [focus, setFocus] = useState<{ id: string; n: number } | null>(null);
  const editable = edit && mode === 'map';
  const setTool = useCallback((t: EditTool) => { setToolRaw(t); setLinkFrom(null); }, []);
  const ff = useFormFactor();
  const [legendOpen, setLegendOpen] = useState(false);

  const positions = useMemo(() => layoutChapter(chapter, nodes, chapter.id !== ALL_ID, model.prereqs), [chapter, nodes, model.prereqs]);
  // All chapter <-> Star Map units (edits in All write x/y back, so All stays the Star Map)
  const allFr = useMemo(() => allFrame(model.chapters[0].questIds, nodes), [model.chapters, nodes]);
  const freezeAll = useCallback((): Array<{ id: string; data: Partial<SkillNode> }> => {
    if (allFr.frozen || !model.goalId) return [];
    return [{ id: model.goalId, data: { questAllScale: allFr.scale } }];
  }, [allFr, model.goalId]);
  const allToStar = useCallback((p: Pos) => ({ x: Math.round(allFr.ox + p.x / allFr.scale), y: Math.round(allFr.oy + p.y / allFr.scale) }), [allFr]);

  // Deep link: ?view=achievements&node=<id>
  const deepLinked = useRef(false);
  useEffect(() => {
    if (deepLinked.current || isLoading) return;
    const id = currentParam('node');
    if (!id || !nodes[id]) return;
    deepLinked.current = true;
    const ch = nodes[id].type === 'skill' ? id : model.chapterOf[id];
    if (ch && model.chapters.some((c) => c.id === ch)) setChapterId(ch);
    setSelected(id);
    setTimeout(() => setFocus({ id, n: Date.now() }), 50);
  }, [isLoading, nodes, model]);

  const jump = useCallback((id: string) => {
    const n = nodes[id];
    if (!n) return;
    if (!chapter.questIds.includes(id)) {
      const ch = n.type === 'skill' ? id : model.chapterOf[id];
      setChapterId(ch && model.chapters.some((c) => c.id === ch) ? ch : ALL_ID);
    }
    setSelected(id);
    setFocus({ id, n: Date.now() });
  }, [nodes, chapter.questIds, model]);

  /** Freeze the chapter's current (possibly derived) layout so later additions don't shuffle it. */
  const bake = useCallback((pos: Record<string, Pos>, extra: Record<string, Pos> = {}) => {
    const updates: Array<{ id: string; data: Partial<SkillNode> }> = [];
    for (const [id, p] of Object.entries({ ...pos, ...extra })) {
      const n = nodes[id];
      if (!n) continue;
      if (extra[id] || typeof n.questX !== 'number' || typeof n.questY !== 'number') updates.push({ id, data: { questX: p.x, questY: p.y } });
    }
    return updates;
  }, [nodes]);

  const celebrate = useCallback((n: SkillNode) => {
    setBurst(n.id);
    setTimeout(() => setBurst((b) => (b === n.id ? null : b)), 950);
    const ch = model.chapters.find((c) => c.id === model.chapterOf[n.id] && c.hubId);
    let kind: Banner['kind'] = 'quest';
    let title = n.label;
    if (ch && n.type === 'task') {
      const rest = ch.questIds.filter((id) => id !== n.id && nodes[id]?.type === 'task');
      if (rest.length > 0 && rest.every((id) => isComplete(nodes[id]))) { kind = 'chapter'; title = ch.title; }
    }
    setBanner({ key: Date.now(), kind, title, node: ch && kind === 'chapter' && ch.hubId ? nodes[ch.hubId] : n });
  }, [model, nodes]);
  useEffect(() => {
    if (!banner) return;
    const t = setTimeout(() => setBanner(null), banner.kind === 'chapter' ? 4200 : 3000);
    return () => clearTimeout(t);
  }, [banner]);

  const doComplete = useCallback((n: SkillNode) => { complete(n); celebrate(n); }, [complete, celebrate]);
  const doStatus = useCallback((n: SkillNode, s: SkillNodeStatus | null) => {
    if (s === null && n.type === 'task') {
      toast({ title: 'Quest is active', description: 'No status: it now takes reset damage while unchecked.' });
    }
    setStatus(n, s);
  }, [setStatus, toast]);

  const directEdge = useCallback((a: string, b: string) =>
    Object.values(edges).find((e) => (e.source === a && e.target === b) || (e.source === b && e.target === a)), [edges]);

  const removeEdge = useCallback((edgeId: string) => {
    const e = edges[edgeId];
    if (!e) return;
    api.deleteEdge(edgeId);
    // name the direction the map shows (stored edge direction is mixed)
    const [dep, pre] = model.prereqs[e.target]?.includes(e.source) ? [e.target, e.source] : [e.source, e.target];
    toast({
      title: 'Dependency removed',
      description: `${nodes[dep]?.label ?? '?'} no longer requires ${nodes[pre]?.label ?? '?'}.`,
      action: <ToastAction altText="Undo" onClick={() => run((a) => a.addEdge(e.source, e.target))}>Undo</ToastAction>,
    });
  }, [api, edges, nodes, run, toast, model.prereqs]);

  const onLineClick = useCallback((l: Line) => {
    if (l.edgeId) removeEdge(l.edgeId);
    else toast({ title: 'Linked through a routine', description: 'This line passes through a routine or habit; change it in the Factory or Star Map.' });
  }, [removeEdge, toast]);

  const onUnlink = useCallback((self: string, other: string) => {
    const e = directEdge(self, other);
    if (e) removeEdge(e.id); else onLineClick({ id: '', from: self, to: other, edgeId: null });
  }, [directEdge, removeEdge, onLineClick]);

  const onLinkClick = useCallback((id: string) => {
    if (!linkFrom) { setLinkFrom(id); return; }
    if (linkFrom === id) { setLinkFrom(null); return; }
    if (tool === 'unlink') {
      const e = directEdge(linkFrom, id);
      if (e) removeEdge(e.id);
      else toast({ title: 'Not directly linked', description: 'Those two are not joined by a line of their own (a dashed line runs through a Factory routine).' });
      setLinkFrom(null);
      return;
    }
    if (directEdge(linkFrom, id)) toast({ title: 'Already connected' });
    else {
      const pre = linkFrom;
      // Miro convention: edge source = prerequisite. questRequires pins the direction explicitly.
      api.updateNodes(requiresPatch(nodes, id, pre), { skipPersist: true });
      run((a) => a.addEdge(pre, id)); // one save carries both
      toast({ title: 'Dependency added', description: `${nodes[id]?.label} now requires ${nodes[pre]?.label}.` });
    }
    setLinkFrom(null);
  }, [linkFrom, directEdge, api, nodes, toast, run, tool, removeEdge]);

  const onFlip = useCallback((dependent: string, prereq: string) => {
    // currently `dependent` requires `prereq`; make it the other way round
    api.updateNodes(requiresPatch(nodes, prereq, dependent));
  }, [api, nodes]);

  const onMoveMany = useCallback((moves: Record<string, Pos>) => {
    const entries = Object.entries(moves);
    if (!entries.length) return;
    if (chapter.id === ALL_ID) {
      api.updateNodes([...freezeAll(), ...entries.map(([id, pos]) => ({ id, data: allToStar(pos) }))]);
    } else {
      api.updateNodes(bake(positions, moves));
    }
  }, [api, bake, positions, chapter.id, freezeAll, allToStar]);

  const createAt = useCallback((pos: Pos, override?: AddType) => {
    const type = override ?? addType;
    const list = Object.values(nodes);
    const goal = model.goalId ? nodes[model.goalId] : null;
    if (type === 'goal' && goal) {
      toast({ title: 'There is already a final goal', description: `“${goal.label}” is the goal; a map has one. Add a Chapter or a Task instead.` });
      return;
    }
    const inAll = chapter.id === ALL_ID;
    const hub = !inAll && chapter.hubId ? nodes[chapter.hubId] : null;
    const star = inAll ? allToStar(pos) : { x: Math.round((hub?.x ?? 0) + pos.x * STAR_UNITS_PER_CELL), y: Math.round((hub?.y ?? 0) + pos.y * STAR_UNITS_PER_CELL) };
    // parent: tasks/routines feed their chapter hub (in All: the nearest chapter hub); chapters feed the goal
    let parent: SkillNode | null = null;
    if (type === 'skill') parent = goal;
    else if (type !== 'goal') {
      parent = hub;
      if (!inAll && !hub) {
        // Unsorted (no hub): feed the nearest quest on this map so the new node is never orphaned
        const near = Object.entries(positions).sort(([, a], [, b]) => Math.hypot(a.x - pos.x, a.y - pos.y) - Math.hypot(b.x - pos.x, b.y - pos.y))[0];
        parent = near ? nodes[near[0]] ?? null : goal;
      }
      if (inAll) {
        const skills = list.filter((n) => n.type === 'skill');
        parent = skills.sort((a, b) => Math.hypot(a.x - star.x, a.y - star.y) - Math.hypot(b.x - star.x, b.y - star.y))[0] ?? goal;
      }
    }
    const extra: Partial<SkillNode> = {
      ...(addShape !== 'auto' ? { questShape: addShape } : {}),
      // new tasks/routines start parked as drafts: never surprise reset damage
      ...(type === 'task' || type === 'routine' ? { status: 'draft' as const } : {}),
      ...(type === 'routine' ? { onFactory: false } : {}),
      ...(!inAll && (type === 'task' || type === 'routine') ? { questX: pos.x, questY: pos.y } : {}),
      ...((type === 'task' || type === 'routine') && parent?.type === 'skill' ? { questChapter: parent.id } : {}),
    };
    const id = api.addNode(type, star.x, star.y, ADD_LABEL[type], extra);
    if (!id) return;
    const patches = inAll ? freezeAll() : type === 'task' || type === 'routine' ? bake(positions) : [];
    // One follow-up save carries everything: the patch is applied locally, then addEdge persists the
    // whole tree (separate rapid upserts can land out of order and drop the edge).
    run(
      (a) => { if (patches.length) a.updateNodes(patches, parent ? { skipPersist: true } : undefined); },
      (a) => { if (parent) a.addEdge(id, parent.id); }, // Miro convention: source = prerequisite (the new node feeds its parent)
    );
    if (type === 'skill' && !inAll) {
      setChapterId(id);
      toast({ title: 'New chapter', description: 'Rename it in the quest book, then add quests to it.' });
    }
    setSelected(id);
    if (type !== 'skill' || inAll) setFocus({ id, n: Date.now() });
  }, [addType, addShape, nodes, model.goalId, chapter, api, bake, positions, run, toast, allToStar, freezeAll]);

  const confirmDelete = useCallback(async () => {
    const list = pendingDelete;
    setPendingDelete(null);
    if (!list || list.length === 0) return;
    setSelectedIds([]);
    const archived = await api.archiveNodes(list.map((n) => n.id));
    if (!archived.length) return;
    const title = archived.length === 1 ? `Deleted “${archived[0].node.label}”` : `Deleted ${archived.length} quests`;
    toast({
      title,
      description: archived.some((a) => a.archiveId) ? 'A copy is kept in the archive.' : 'Undo is available for a moment.',
      action: <ToastAction altText="Undo delete" onClick={() => { api.restoreArchivedNodes(archived); setSelectedIds(archived.map((a) => a.node.id)); }}>Undo</ToastAction>,
    });
  }, [pendingDelete, api, toast]);

  const toFactoryMany = useCallback((list: SkillNode[]) => {
    const routines = list.filter((n) => n.type === 'routine');
    if (!routines.length) return;
    api.mutateNodes((ns) => {
      const out = { ...ns };
      const taken = new Set(Object.values(out).filter(isOnFloor).map((x) => `${x.factoryX},${x.factoryY}`));
      for (const n of routines) {
        const me = out[n.id];
        if (!me) continue;
        const cell = firstFreeCell(taken, { col: 0, row: 0 });
        taken.add(`${cell.col},${cell.row}`);
        out[n.id] = { ...me, onFactory: true, factoryX: cell.col, factoryY: cell.row, factoryOut: [] };
      }
      return out;
    });
    setSelectedIds([]);
    toast({
      title: 'On the Factory floor',
      description: routines.length === 1
        ? `“${routines[0].label}” is a machine now (status and streak unchanged).`
        : `${routines.length} routines are machines now (status and streaks unchanged).`,
      action: <ToastAction altText="Open the Factory" onClick={() => navigate('factory')}>Open</ToastAction>,
    });
  }, [api, toast]);

  const doStatusMany = useCallback((list: SkillNode[], s: SkillNodeStatus | null) => {
    if (!list.length) return;
    if (s === null && list.some((n) => n.type === 'task')) {
      toast({ title: 'Quests are active', description: 'No status: tasks now take reset damage while unchecked.' });
    }
    api.mutateNodes((ns) => {
      const out = { ...ns };
      for (const item of list) {
        const cur = out[item.id];
        if (!cur) continue;
        if (s === 'complete') {
          out[item.id] = cur.type === 'routine' || cur.type === 'habit'
            ? { ...cur, checked: true }
            : { ...cur, checked: true, status: 'complete' };
        } else {
          out[item.id] = { ...cur, checked: false, status: s };
        }
      }
      return out;
    });
  }, [api, toast]);

  const onUpdateMany = useCallback((list: SkillNode[], patch: Partial<SkillNode>, filter?: (n: SkillNode) => boolean) => {
    const targets = filter ? list.filter(filter) : list;
    if (!targets.length) return;
    api.updateNodes(targets.map((n) => ({ id: n.id, data: patch })));
  }, [api]);

  const addQuestNearCentre = useCallback(() => {
    // first free cell spiralling out from the hub
    const taken = new Set(Object.values(positions).map((p) => `${p.x},${p.y}`));
    const near = (x: number, y: number) => Object.values(positions).some((p) => Math.hypot(p.x - x, p.y - y) < 3);
    for (let r = 3; r < 40; r += 1) {
      for (let a = 0; a < 16; a++) {
        const x = Math.round(Math.cos((a / 16) * Math.PI * 2) * r), y = Math.round(Math.sin((a / 16) * Math.PI * 2) * r);
        if (!taken.has(`${x},${y}`) && !near(x, y)) { createAt({ x, y }); return; }
      }
    }
  }, [positions, createAt]);

  // keyboard: Esc, E edit, L list, [ ] chapters; in edit: V move, C link, U unlink, A add, Del delete
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input,textarea,select,[contenteditable=true],[role=alertdialog]') || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'Escape') { if (linkFrom) setLinkFrom(null); else setSelectedIds([]); }
      else if (e.key === 'e') setEdit((v) => !v);
      else if (edit && (e.key === 'v' || e.key === 'm')) setTool('move');
      else if (edit && e.key === 'c') setTool('link');
      else if (edit && e.key === 'u') setTool('unlink');
      else if (edit && e.key === 'a') setTool('add');
      else if (edit && (e.key === 'Delete' || e.key === 'Backspace')) {
        const deletable = selectedIds.map((id) => nodes[id]).filter((n): n is SkillNode => Boolean(n && n.type !== 'goal'));
        if (deletable.length) { e.preventDefault(); setPendingDelete(deletable); }
      }
      else if (e.key === 'l') setMode((m) => (m === 'map' ? 'list' : 'map'));
      else if (e.key === '[' || e.key === ']') {
        const i = model.chapters.findIndex((c) => c.id === chapter.id);
        const next = model.chapters[(i + (e.key === ']' ? 1 : -1) + model.chapters.length) % model.chapters.length];
        setChapterId(next.id);
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [linkFrom, model.chapters, chapter.id, edit, selectedIds, nodes, setTool]);
  useEffect(() => { if (!edit) { setLinkFrom(null); setSelectedIds((ids) => (ids.length > 1 ? ids.slice(0, 1) : ids)); } }, [edit]);

  const selectedNodes = useMemo(
    () => selectedIds.map((id) => nodes[id]).filter((n): n is SkillNode => Boolean(n)),
    [selectedIds, nodes],
  );
  const sel = selectedNodes.length === 1 ? selectedNodes[0] : null;
  const total = progressOf(model.chapters[0], nodes);
  const visibleChapters = model.chapters.filter((c) => c.id === ALL_ID || edit || c.id === chapter.id || progressOf(c, nodes).total > 0);
  const tap = ff.coarse ? 'Tap' : 'Click';

  const book = sel ? (
    <QuestBook
      key={sel.id}
      node={sel} nodes={nodes} model={model} chapters={model.chapters} editMode={edit} sheet={ff.sheet}
      onClose={() => setSelected(null)}
      onJump={jump}
      onUpdate={(patch) => api.updateNode(sel.id, patch)}
      onStatus={(s) => doStatus(sel, s)}
      onComplete={() => doComplete(sel)}
      onReopen={() => (sel.type === 'routine' || sel.type === 'habit' ? uncheck(sel) : setStatus(sel, 'in_progress'))}
      onUnlink={(other) => onUnlink(sel.id, other)}
      onFlip={onFlip}
      onDelete={sel.type === 'goal' ? undefined : () => setPendingDelete([sel])}
      onToFactory={sel.type === 'routine' ? () => toFactoryMany([sel]) : undefined}
    />
  ) : selectedNodes.length > 1 ? (
    <MultiQuestBook
      selectedNodes={selectedNodes}
      model={model}
      chapters={model.chapters}
      editMode={edit}
      sheet={ff.sheet}
      onClose={() => setSelectedIds([])}
      onSelectOne={(id) => setSelected(id)}
      onUpdateMany={(patch, filter) => onUpdateMany(selectedNodes, patch, filter)}
      onStatusMany={(s) => doStatusMany(selectedNodes, s)}
      onDeleteMany={() => {
        const deletable = selectedNodes.filter((n) => n.type !== 'goal');
        if (deletable.length) setPendingDelete(deletable);
      }}
      onToFactoryMany={selectedNodes.some((n) => n.type === 'routine') ? () => toFactoryMany(selectedNodes) : undefined}
    />
  ) : null;

  return (
    <div data-view="achievements" className={`workshop-surface relative flex h-full w-full overflow-hidden ${ff.narrow ? 'flex-col' : ''}`}>
      {ff.narrow ? (
        <ChapterStrip chapters={visibleChapters} activeId={chapter.id} nodes={nodes} onPick={(id) => { setChapterId(id); setSelected(null); }} />
      ) : (
      /* chapter column */
      <nav className="flex w-[232px] shrink-0 flex-col border-r border-[#3a3124] bg-[#14110d]/80" aria-label="Chapters">
        <div className="px-4 pb-3 pt-4">
          <div className="font-display text-xl view-accent">Quest Book</div>
          <div className="mt-0.5 text-xs text-muted-foreground">{total.done} / {total.total} quests complete</div>
          <ProgressBar done={total.done} total={total.total} />
        </div>
        <div className="flex-1 space-y-1 overflow-y-auto px-2 pb-3">
          {visibleChapters.map((c, i) => {
            const pr = progressOf(c, nodes);
            const on = c.id === chapter.id;
            const hub = c.hubId ? nodes[c.hubId] : null;
            const full = pr.total > 0 && pr.done === pr.total;
            return (
              <motion.button
                key={c.id}
                layout
                onClick={() => { setChapterId(c.id); setSelected(null); }}
                className={`q-row relative flex w-full items-center gap-2.5 rounded-md px-2 py-2 text-left outline-none focus-visible:ring-1 focus-visible:ring-[hsl(var(--view-accent))] ${on ? 'q-chapter-on' : 'hover:bg-white/[0.03]'}`}
                whileHover={{ x: 2 }}
                whileTap={{ scale: 0.98 }}
                title={i < 10 ? `${c.title} ([ / ] to switch)` : c.title}
              >
                <span
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md"
                  style={{ background: '#211b14', boxShadow: `0 0 0 1.5px ${full ? '#e8b84a' : on ? 'hsl(var(--view-accent))' : '#4a3f2c'}` }}
                >
                  {hub ? <QuestIcon node={hub} className="h-4 w-4 text-[#ecdcb8]" /> : c.id === ALL_ID ? <Crown className="h-4 w-4 text-[#ecdcb8]" /> : <Layers className="h-4 w-4 text-[#ecdcb8]" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className={`block truncate text-sm ${on ? 'text-[#f6e6bf]' : 'text-[#d6c8ab]'}`}>{c.title}</span>
                  <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                    {full && <Check className="h-3 w-3 text-[#e8b84a]" />}{pr.done}/{pr.total}
                    <span className="h-1 flex-1 overflow-hidden rounded-full bg-black/40">
                      <span className="block h-full rounded-full" style={{ width: `${pr.total ? (pr.done / pr.total) * 100 : 0}%`, background: '#d9a83c' }} />
                    </span>
                  </span>
                </span>
              </motion.button>
            );
          })}
        </div>
        <div className="border-t border-[#3a3124] px-3 py-2 text-[10px] leading-relaxed text-muted-foreground">
          <Legend />
        </div>
      </nav>
      )}

      {/* chapter panel */}
      <main className={`relative flex min-h-0 min-w-0 flex-1 flex-col ${ff.narrow ? 'px-2 pt-1' : 'px-3 pt-3'}`} style={{ paddingBottom: bottomCalc(ff.narrow ? 8 : 12) }}>
        <header className={`mb-2 flex flex-wrap items-center px-1 ${ff.narrow ? 'gap-2' : 'gap-3'}`}>
          <div className={`min-w-0 flex-1 ${ff.narrow ? 'basis-full' : ''}`}>
            <h1 className={`font-display truncate leading-tight text-[#f3e3ba] ${ff.narrow ? 'text-xl' : 'text-2xl'}`}>{chapter.title}</h1>
            <div className="truncate text-xs text-muted-foreground">
              {(() => { const pr = progressOf(chapter, nodes); return `${pr.done} of ${pr.total} quests complete`; })()}
              {chapter.id === ALL_ID && (ff.narrow ? ` · ${total.done}/${total.total} overall` : ' · the whole Star Map, as laid out there')}
            </div>
          </div>
          <div className={`ml-auto flex items-center justify-end gap-2 ${ff.narrow ? 'flex-nowrap' : 'flex-wrap'}`}>
            <div className="flex items-center gap-1 rounded-md border border-[#4a3f2c] bg-[#16120e] p-0.5">
              <ToolBtn on={mode === 'map'} onClick={() => setMode('map')} title="Map (L)"><MapIcon className="h-4 w-4" /></ToolBtn>
              <ToolBtn on={mode === 'list'} onClick={() => setMode('list')} title="List (L)"><List className="h-4 w-4" /></ToolBtn>
            </div>
            <ToolBtn on={edit} onClick={() => setEdit((v) => !v)} title={edit ? 'Finish editing (E)' : 'Edit the map: move, link, add and delete quests (E)'} bordered testId="edit-toggle">
              {edit ? <Check className="h-4 w-4" /> : <Pencil className="h-4 w-4" />} <span>{edit ? 'Done' : 'Edit map'}</span>
            </ToolBtn>
            {ff.narrow && <ToolBtn on={legendOpen} onClick={() => setLegendOpen((v) => !v)} title="Legend" bordered><HelpCircle className="h-4 w-4" /></ToolBtn>}
          </div>
        </header>
        {ff.narrow && legendOpen && (
          <div className="mb-2 rounded-md border border-[#3a3124] bg-[#14110d]/90 px-3 py-2 text-[12px] text-muted-foreground" onClick={() => setLegendOpen(false)}>
            <Legend />
          </div>
        )}
        {edit && mode === 'list' && (
          <div className="mb-2 px-1 text-xs text-[#c9b48a]">Switch to the map <MapIcon className="inline h-3 w-3" /> to move, link and add quests. Open a quest to delete it.</div>
        )}
        {editable && (
          <EditToolbar
            narrow={ff.narrow} tool={tool} setTool={setTool} addType={addType} setAddType={setAddType}
            addShape={addShape} setAddShape={setAddShape}
            onAddNow={addQuestNearCentre}
            hint={editHint({ tool, tap, coarse: ff.coarse, linkFrom: linkFrom ? nodes[linkFrom]?.label ?? '' : null, addType, all: chapter.id === ALL_ID })}
          />
        )}

        <div className="relative min-h-0 flex-1">
          {isLoading ? (
            <div className="q-panel flex h-full items-center justify-center rounded-xl text-muted-foreground">Opening the quest book...</div>
          ) : chapter.questIds.length === 0 ? (
            <div className="q-panel flex h-full flex-col items-center justify-center gap-2 rounded-xl text-muted-foreground">
              <p>No quests here yet.</p>
              {chapter.id !== ALL_ID && <button className="tactile rounded-md border border-[#4a3f2c] px-3 py-1.5 text-sm text-[#ecdcb8]" onClick={() => { setEdit(true); createAt({ x: -5, y: 0 }, 'task'); }}>Add the first quest</button>}
            </div>
          ) : mode === 'map' ? (
            <ChapterMap
              key={chapter.id}
              chapter={chapter} model={model} nodes={nodes} positions={positions}
              editable={editable} tool={tool} selectedIds={selectedIds} linkFrom={linkFrom} burstId={burst} focus={focus}
              sheet={ff.sheet} narrow={ff.narrow} fitFirst={ff.coarse || ff.narrow}
              onOpen={(id) => setSelected(id)} onSelectIds={setSelectedIds} onToggleSelect={toggleSelected}
              onLinkClick={onLinkClick} onMoveMany={onMoveMany} onLineClick={onLineClick} onCreateAt={createAt}
            />
          ) : (
            <QuestList chapter={chapter} model={model} nodes={nodes} onOpen={setSelected} onComplete={doComplete} />
          )}

          {!ff.sheet && <AnimatePresence>{book}</AnimatePresence>}

          <AnimatePresence>
            {banner && <QuestBanner key={banner.key} banner={banner} />}
          </AnimatePresence>
        </div>
      </main>
      {/* phones / iPad portrait: the quest book is a bottom sheet over the whole view */}
      {ff.sheet && <AnimatePresence>{book}</AnimatePresence>}
      <AlertDialog open={Boolean(pendingDelete?.length)} onOpenChange={(o) => { if (!o) setPendingDelete(null); }}>
        <AlertDialogContent className="aries-dialog">
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pendingDelete && pendingDelete.length > 1
                ? `Delete ${pendingDelete.length} quests?`
                : `Delete “${pendingDelete?.[0]?.label}”?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pendingDelete && pendingDelete.length > 1 ? (
                <>
                  These {pendingDelete.length} nodes and their links are removed from the map ({pendingDelete.slice(0, 4).map((n) => `“${n.label}”`).join(', ')}{pendingDelete.length > 4 ? `, and ${pendingDelete.length - 4} more` : ''}).{' '}
                </>
              ) : pendingDelete?.[0]?.type === 'skill' ? (
                'This chapter hub and its links are removed; its quests stay on the map (they move to whichever chapter they still connect to, or Unsorted). '
              ) : (
                `The ${pendingDelete?.[0]?.type === 'routine' ? 'routine' : pendingDelete?.[0]?.type === 'habit' ? 'habit' : 'quest'} and its links are removed from the map. `
              )}
              A copy goes to the archive and you can undo right after.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep {pendingDelete && pendingDelete.length > 1 ? 'them' : 'it'}</AlertDialogCancel>
            <AlertDialogAction onClick={() => void confirmDelete()} className="bg-[#b3261e] text-white hover:bg-[#931d17]" data-testid="confirm-delete">Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/** Phone chapter picker: a horizontally scrolling strip of chapter chips with progress. */
function ChapterStrip({ chapters, activeId, nodes, onPick }: { chapters: Chapter[]; activeId: string; nodes: Record<string, SkillNode>; onPick: (id: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current?.querySelector<HTMLElement>('[aria-current="true"]');
    el?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
  }, [activeId]);
  return (
    <nav ref={ref} aria-label="Chapters" className="q-strip flex shrink-0 gap-1.5 overflow-x-auto overscroll-x-contain border-b border-[#3a3124] bg-[#14110d]/80 px-2 pb-2"
      style={{ paddingTop: 'max(8px, env(safe-area-inset-top, 0px))' }}>
      {chapters.map((c) => {
        const pr = progressOf(c, nodes);
        const on = c.id === activeId;
        const hub = c.hubId ? nodes[c.hubId] : null;
        const full = pr.total > 0 && pr.done === pr.total;
        return (
          <button key={c.id} onClick={() => onPick(c.id)} aria-current={on}
            className={`relative flex min-h-11 shrink-0 items-center gap-2 rounded-full py-1 pl-1.5 pr-3 text-left ${on ? 'q-chapter-on' : 'bg-white/[0.03]'}`}
            style={{ boxShadow: `inset 0 0 0 1px ${on ? 'hsl(var(--view-accent))' : full ? '#e8b84a88' : '#3a3124'}` }}>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full" style={{ background: '#211b14' }}>
              {hub ? <QuestIcon node={hub} className="h-4 w-4 text-[#ecdcb8]" /> : c.id === ALL_ID ? <Crown className="h-4 w-4 text-[#ecdcb8]" /> : <Layers className="h-4 w-4 text-[#ecdcb8]" />}
            </span>
            <span className="flex flex-col leading-tight">
              <span className={`max-w-[150px] truncate text-sm ${on ? 'text-[#f6e6bf]' : 'text-[#d6c8ab]'}`}>{c.title}</span>
              <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
                {full && <Check className="h-3 w-3 text-[#e8b84a]" />}{pr.done}/{pr.total}
                <span className="h-1 w-10 overflow-hidden rounded-full bg-black/40"><span className="block h-full rounded-full" style={{ width: `${pr.total ? (pr.done / pr.total) * 100 : 0}%`, background: '#d9a83c' }} /></span>
              </span>
            </span>
          </button>
        );
      })}
    </nav>
  );
}

/** Patch so `dependent` explicitly requires `prereq` (and not the reverse). */
function requiresPatch(nodes: Record<string, SkillNode>, dependent: string, prereq: string) {
  const d = nodes[dependent], p = nodes[prereq];
  const out: Array<{ id: string; data: Partial<SkillNode> }> = [];
  if (d) out.push({ id: dependent, data: { questRequires: [...new Set([...(d.questRequires ?? []), prereq])] } });
  if (p?.questRequires?.includes(dependent)) out.push({ id: prereq, data: { questRequires: p.questRequires.filter((x) => x !== dependent) } });
  return out;
}

function QuestBanner({ banner }: { banner: Banner }) {
  const chapter = banner.kind === 'chapter';
  return (
    <motion.div
      initial={{ y: -90, opacity: 0, scale: 0.9 }}
      animate={{ y: 0, opacity: 1, scale: 1 }}
      exit={{ y: -60, opacity: 0 }}
      transition={{ type: 'spring', stiffness: 380, damping: 24 }}
      className="pointer-events-none absolute left-1/2 top-4 z-50 -translate-x-1/2"
      role="status"
    >
      <div
        className="flex items-center gap-3 rounded-md px-5 py-3"
        style={{
          background: 'linear-gradient(180deg,#2a2016,#16110b)',
          border: `2px solid ${chapter ? '#f5cd62' : '#c9963a'}`,
          boxShadow: `0 0 0 1px #000, 0 0 ${chapter ? 40 : 22}px rgba(245,205,98,.45), 0 12px 28px rgba(0,0,0,.6)`,
        }}
      >
        <QuestTileArt node={banner.node} state="complete" shape={defaultShape(banner.node, 0)} size="sm" />
        <div>
          <div className="font-display text-xs uppercase tracking-[0.25em] text-[#f5cd62]">{chapter ? 'Chapter complete!' : 'Quest complete!'}</div>
          <div className="font-display max-w-[min(360px,60vw)] truncate text-lg text-[#fff1cc]">{banner.title}</div>
        </div>
      </div>
    </motion.div>
  );
}

function QuestList({ chapter, model, nodes, onOpen, onComplete }: {
  chapter: Chapter; model: ReturnType<typeof buildModel>; nodes: Record<string, SkillNode>;
  onOpen: (id: string) => void; onComplete: (n: SkillNode) => void;
}) {
  const ids = chapter.questIds.filter((id) => nodes[id]).sort((a, b) => {
    const d = LIST_ORDER.indexOf(model.state[a]) - LIST_ORDER.indexOf(model.state[b]);
    return d || nodes[a].label.localeCompare(nodes[b].label);
  });
  return (
    <div className="q-panel h-full overflow-y-auto rounded-xl p-2">
      <ul className="divide-y divide-[#2c251c]">
        {ids.map((id) => {
          const n = nodes[id], st = model.state[id];
          const pre = model.prereqs[id] ?? [];
          return (
            <li key={id} className="q-row flex items-center gap-3 px-2 py-1.5 hover:bg-white/[0.03]">
              <button
                onClick={() => !isComplete(n) && onComplete(n)}
                className="q-check flex h-5 w-5 shrink-0 items-center justify-center rounded border"
                style={{ borderColor: STATE_STYLE[st].frame, background: st === 'complete' ? '#e8b84a' : 'transparent' }}
                title={isComplete(n) ? 'Complete' : 'Complete quest'}
                aria-label={`Complete ${n.label}`}
              >
                {st === 'complete' && <Check className="h-3.5 w-3.5 text-[#1a140c]" strokeWidth={3} />}
              </button>
              <QuestIcon node={n} className="h-4 w-4 shrink-0 text-[#cdbb93]" />
              <button className="min-w-0 flex-1 truncate text-left text-sm text-[#eadbb9] hover:underline" onClick={() => onOpen(id)} style={st === 'complete' ? { opacity: 0.55, textDecoration: 'line-through' } : undefined}>
                {n.label}
              </button>
              {pre.length > 0 && <span className="text-[11px] text-muted-foreground">{pre.filter((p) => nodes[p] && isComplete(nodes[p])).length}/{pre.length} req</span>}
              <span className="w-24 shrink-0 text-right text-xs max-[480px]:w-auto" style={{ color: stateText(st) }}>{STATE_STYLE[st].label}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function ToolBtn({ on, onClick, title, children, bordered, testId }: { on: boolean; onClick: () => void; title: string; children: React.ReactNode; bordered?: boolean; testId?: string }) {
  return (
    <button
      onClick={onClick}
      title={title}
      data-testid={testId}
      aria-pressed={on}
      className={`q-btn flex items-center gap-1.5 rounded px-2 py-1 text-xs transition-colors ${bordered ? 'border border-[#4a3f2c]' : ''}`}
      style={{ background: on ? 'hsl(var(--view-accent))' : bordered ? '#16120e' : 'transparent', color: on ? '#1d1509' : '#e4d3ac' }}
    >
      {children}
    </button>
  );
}

function editHint({ tool, tap, coarse, linkFrom, addType, all }: {
  tool: EditTool; tap: string; coarse: boolean; linkFrom: string | null; addType: AddType; all: boolean;
}) {
  const t = tap.toLowerCase();
  const allNote = all ? ' In All, moves also move the node on the Star Map.' : '';
  if (tool === 'link') {
    return linkFrom != null
      ? `Now ${t} the quest that requires “${linkFrom}”. ${coarse ? 'Tap it again to cancel.' : 'Esc cancels.'}`
      : `${tap} the prerequisite first, then the quest it unlocks.`;
  }
  if (tool === 'unlink') {
    return linkFrom != null
      ? `Now ${t} the other end of the link to remove. ${coarse ? 'Tap it again to cancel.' : 'Esc cancels.'}`
      : `${tap} a line to remove it, or ${t} two linked quests one after the other.`;
  }
  if (tool === 'add') {
    const what = ADD_TYPES.find((a) => a.id === addType)?.label.toLowerCase() ?? 'quest';
    return `${tap} an empty spot on the grid to place a new ${what} there (or use Add now). It joins ${addType === 'skill' ? 'the goal as a new chapter' : all ? 'the nearest chapter' : 'this chapter'}.`;
  }
  return coarse
    ? `Drag a quest with your finger to move it (snaps to the grid). ${tap} a quest to open its book: Delete is under Complete. ${tap} a line to remove a link.${allNote}`
    : `Drag empty canvas to box-select · Shift/Ctrl-click to multi-select · Drag to move (snaps to the grid) · Space+drag or middle-drag to pan.${allNote}`;
}

const TOOL_DEFS: Array<{ id: EditTool; label: string; key: string; icon: React.ReactNode; title: string }> = [
  { id: 'move', label: 'Move', key: 'V', icon: <Move className="h-4 w-4" />, title: 'Move / select: drag quests, tap to open (V)' },
  { id: 'link', label: 'Link', key: 'C', icon: <Spline className="h-4 w-4" />, title: 'Link two quests: prerequisite first, then the quest it unlocks (C)' },
  { id: 'unlink', label: 'Unlink', key: 'U', icon: <Unlink className="h-4 w-4" />, title: 'Remove a link: tap a line or two linked quests (U)' },
  { id: 'add', label: 'Add', key: 'A', icon: <Plus className="h-4 w-4" />, title: 'Add a new quest / routine / chapter where you tap (A)' },
];

/** The edit toolbar: always-labelled tools, the Add type + shape picker, and a hint for the active tool. */
function EditToolbar({ narrow, tool, setTool, addType, setAddType, addShape, setAddShape, onAddNow, hint }: {
  narrow: boolean; tool: EditTool; setTool: (t: EditTool) => void;
  addType: AddType; setAddType: (t: AddType) => void; addShape: Shape | 'auto'; setAddShape: (s: Shape | 'auto') => void;
  onAddNow: () => void; hint: string;
}) {
  return (
    <div className="q-editbar mb-2 rounded-lg border border-[hsl(var(--view-accent)/0.55)] bg-[#16120e] p-1.5 shadow-[0_4px_14px_rgba(0,0,0,.45)]" data-testid="edit-toolbar">
      <div className="flex items-center gap-1.5">
        {!narrow && <span className="font-display px-1.5 text-sm view-accent">Edit tools</span>}
        <div role="toolbar" aria-label="Map editing tools" className={`flex items-stretch gap-1 ${narrow ? 'flex-1' : ''}`}>
          {TOOL_DEFS.map((d) => {
            const on = tool === d.id;
            return (
              <button
                key={d.id}
                onClick={() => setTool(d.id)}
                title={d.title}
                aria-pressed={on}
                data-testid={`tool-${d.id}`}
                className={`q-tool flex items-center justify-center gap-1.5 rounded-md border px-2.5 transition-colors ${narrow ? 'min-h-12 flex-1 flex-col gap-0.5 px-1 text-[11px]' : 'min-h-9 text-sm pointer-coarse:min-h-11'}`}
                style={{
                  background: on ? 'hsl(var(--view-accent))' : '#1f1912',
                  borderColor: on ? 'hsl(var(--view-accent))' : '#4a3f2c',
                  color: on ? '#1d1509' : '#ecdcb8',
                }}
              >
                {d.icon}
                <span>{d.label}</span>
                {!narrow && <kbd className="hidden rounded border border-current/30 px-1 text-[10px] opacity-60 pointer-fine:inline">{d.key}</kbd>}
              </button>
            );
          })}
        </div>
      </div>
      {tool === 'add' && (
        <div className={`q-strip mt-1.5 flex items-center gap-x-3 gap-y-1.5 border-t border-[#3a3124] pt-1.5 ${narrow ? '-mx-1.5 flex-nowrap overflow-x-auto px-1.5 text-[12px]' : 'flex-wrap text-xs'}`}>
          <div className="flex shrink-0 items-center gap-1" role="radiogroup" aria-label="New node type">
            <span className="mr-0.5 text-muted-foreground">Type</span>
            {ADD_TYPES.map((t) => (
              <button key={t.id} role="radio" aria-checked={addType === t.id} title={t.hint} onClick={() => setAddType(t.id)} data-testid={`add-type-${t.id}`}
                className="q-chip rounded-full border px-2.5 py-1"
                style={{ borderColor: addType === t.id ? 'hsl(var(--view-accent))' : '#4a3f2c', background: addType === t.id ? 'hsl(var(--view-accent) / 0.25)' : 'transparent', color: '#ecdcb8' }}>
                {t.label}
              </button>
            ))}
          </div>
          <div className="flex shrink-0 items-center gap-1" role="radiogroup" aria-label="Tile shape">
            <span className="mr-0.5 text-muted-foreground">Shape</span>
            {SHAPES.map((s) => (
              <button key={s} role="radio" aria-checked={addShape === s} title={s === 'auto' ? 'Automatic (by type)' : s} onClick={() => setAddShape(s)}
                className="q-chip flex h-8 min-w-8 items-center justify-center rounded-md border px-1.5"
                style={{ borderColor: addShape === s ? 'hsl(var(--view-accent))' : '#4a3f2c', background: addShape === s ? 'hsl(var(--view-accent) / 0.25)' : 'transparent', color: '#ecdcb8' }}>
                {s === 'auto' ? 'Auto' : <span className={`q-shape-${s} block h-4 w-4`} style={{ background: '#d9c79f' }} />}
              </button>
            ))}
          </div>
          <button onClick={onAddNow} className="q-chip tactile ml-auto flex shrink-0 items-center gap-1 rounded-md border border-[hsl(var(--view-accent))] px-2.5 py-1 text-[#ecdcb8]" data-testid="add-now">
            <Plus className="h-3.5 w-3.5" /> Add now
          </button>
        </div>
      )}
      <div className={`mt-1 px-1 text-[#c9b48a] ${narrow ? 'line-clamp-2 text-[12px] leading-snug' : 'text-xs'}`} data-testid="edit-hint">{hint}</div>
    </div>
  );
}

function ProgressBar({ done, total }: { done: number; total: number }) {
  return (
    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-black/50 shadow-inner">
      <motion.div className="h-full rounded-full" style={{ background: 'linear-gradient(90deg,#b8862c,#f5cd62)' }} animate={{ width: `${total ? (done / total) * 100 : 0}%` }} />
    </div>
  );
}

function Legend() {
  const items: QuestState[] = ['available', 'in_progress', 'locked', 'blocked', 'on_hold', 'complete'];
  return (
    <div className="grid grid-cols-2 gap-x-2 gap-y-0.5">
      {items.map((s) => (
        <span key={s} className="flex items-center gap-1.5">
          <span className="inline-block h-2 w-2 rotate-45" style={{ background: STATE_STYLE[s].frame }} />{STATE_STYLE[s].label}
        </span>
      ))}
    </div>
  );
}
