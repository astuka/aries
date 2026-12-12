import { isParked, isLever, computeLeverParked } from '@/lib/node-status';
import {
  createContext,
  useContext,
  useState,
  ReactNode,
  useEffect,
  useCallback,
  useRef,
  useMemo,
} from 'react';
import type {
  SkillNode,
  SkillEdge,
  SkillTreeData,
  SkillNodeType,
  TextBox,
  SkillTreeSnapshot,
  SkillNodeCompact,
} from '@/lib/types';
import { getDb, subscribeToChanges } from '@/lib/database';
import { supabase } from '@/lib/supabase';
import { useUser } from '@/hooks/use-user';
import { useToast } from '@/hooks/use-toast';

interface UpdateNodeOptions {
  skipPersist?: boolean;
}

interface SkillTreeContextType {
  nodes: Record<string, SkillNode>;
  edges: Record<string, SkillEdge>;
  textBoxes: Record<string, TextBox>;
  resetCount: number;
  addNode: (type: SkillNodeType, x: number, y: number, label?: string, extra?: Partial<SkillNode>) => string;
  updateNode: (id: string, data: Partial<SkillNode>, options?: UpdateNodeOptions) => void;
  updateNodes: (updates: Array<{ id: string; data: Partial<SkillNode> }>, options?: UpdateNodeOptions) => void;
  deleteNode: (id: string) => void;
  deleteNodes: (ids: string[]) => void;
  addEdge: (source: string, target: string) => void;
  deleteEdge: (id: string) => void;
  toggleNodeCheck: (id: string) => void;
  toggleNodeHighlight: (id: string) => void;
  addTextBox: (x: number, y: number, text?: string) => string;
  updateTextBox: (id: string, data: Partial<TextBox>, options?: UpdateNodeOptions) => void;
  deleteTextBox: (id: string) => void;
  isLoading: boolean;
  getIncomingEdges: (nodeId: string) => SkillEdge[];
  getOutgoingEdges: (nodeId: string) => SkillEdge[];
  pendingTasksAndRoutines: number;
  saveToDb: () => void;
  manualDailyReset: () => Promise<boolean>;
  manualDailyResetNoDamage: () => Promise<boolean>;
  resetAllDecay: () => void;
  resetHistory: SkillTreeSnapshot[];
  restoreSnapshot: (snapshot: SkillTreeSnapshot) => void;
  // Factory: ids parked by a lever this round (no damage/decay, not pending), and helpers.
  leverParkedIds: Set<string>;
  isNodeParked: (node: Pick<SkillNode, 'id' | 'status'>) => boolean;
  potentialDamage: number;
  /** Functional edit of the node map against the LATEST state (safe to call several times per tick). */
  mutateNodes: (fn: (nodes: Record<string, SkillNode>) => Record<string, SkillNode>, options?: { debounce?: boolean }) => void;
  pullLever: (leverId: string, choice: string | null) => void;
  /** Soft delete (like the agent's archive_node): removes the node + its edges and keeps a copy in
   *  skill_tree_archive. Resolves with what restoreArchivedNode needs for an undo. */
  archiveNode: (id: string) => Promise<ArchivedNode | null>;
  /** `patch` runs on the restored nodes before the single save (e.g. re-adding belts into it). */
  restoreArchivedNode: (a: ArchivedNode, patch?: (nodes: Record<string, SkillNode>) => Record<string, SkillNode>) => void;
  /** Batch soft delete: archives multiple nodes (skipping goals) in one save. */
  archiveNodes: (ids: string[]) => Promise<ArchivedNode[]>;
  /** Batch undo of archiveNodes in one save (restoring internal edges too). */
  restoreArchivedNodes: (list: ArchivedNode[], patch?: (nodes: Record<string, SkillNode>) => Record<string, SkillNode>) => void;
}

export type ArchivedNode = { node: SkillNode; edges: SkillEdge[]; archiveId: string | null };

const SkillTreeContext = createContext<SkillTreeContextType | undefined>(undefined);

const emptyData: SkillTreeData = {
  nodes: {},
  edges: {},
  textBoxes: {},
  resetCount: 0,
};

const MAX_SNAPSHOTS = 10;

// Base health reward for leaf nodes
const BASE_HEALTH_REWARD = 10;
// Combo multiplier for branch completion
const COMBO_MULTIPLIER = 5;

// Base health penalty for unchecked routine/task nodes
export const BASE_HEALTH_PENALTY = 10;
// Decay increment per reset
export const DECAY_INCREMENT = 5;

export function getDecayHealthPenalty(daysSinceLastCompletion: number | null | undefined): number {
  if (daysSinceLastCompletion === null || daysSinceLastCompletion === undefined) {
    return BASE_HEALTH_PENALTY;
  }
  return BASE_HEALTH_PENALTY + (daysSinceLastCompletion - 1) * DECAY_INCREMENT;
}

/**
 * Health lost at the next reset if nothing else gets done: every unchecked task / routine that is
 * not parked (Star Map status or factory lever), with decay. Shared by the sidebar calculators and
 * the Factory HUD so they always agree.
 */
export function computePotentialDamage(
  nodes: Record<string, SkillNode>,
  resetCount: number,
  leverParked: Set<string> = computeLeverParked(nodes),
): number {
  let total = 0;
  for (const node of Object.values(nodes)) {
    if (isParked(node) || leverParked.has(node.id)) continue;
    total += pendingResetPenalty(node, resetCount);
  }
  return total;
}

/**
 * What performDailyReset will charge this node if the round ended now (0 if done / not a task or
 * routine). Mirrors the reset's own arithmetic (resets counted to the NEXT round), so the preview
 * numbers equal what Next round actually takes. Parking is the caller's job.
 */
export function pendingResetPenalty(node: SkillNode, resetCount: number): number {
  if (node.type !== 'task' && node.type !== 'routine') return 0;
  const pending = node.type === 'task' ? !node.checked : node.lastResetCount !== resetCount;
  if (!pending) return 0;
  const resetsSince = node.lastResetCount !== null && node.lastResetCount !== undefined
    ? Math.max(0, resetCount + 1 - node.lastResetCount)
    : Math.max(0, (node.resetsSinceLastCompletion || 0) + 1);
  return getDecayHealthPenalty(resetsSince);
}

// Factory fields survive snapshots (so restoring a reset keeps the factory floor).
const FACTORY_KEYS = ['factoryX', 'factoryY', 'factoryOut', 'factoryKind', 'leverOutputs', 'leverChoice', 'questX', 'questY', 'questIcon', 'questShape', 'questSize', 'questChapter', 'questDescription', 'questRequires'] as const; // + achievements fields
type FactoryPart = Partial<Pick<SkillNode, typeof FACTORY_KEYS[number]>>;
function factoryPart(src: FactoryPart): FactoryPart {
  const out: Record<string, unknown> = {};
  for (const k of FACTORY_KEYS) {
    const v = src[k];
    if (v !== undefined && v !== null) out[k] = v;
  }
  return out as FactoryPart;
}

function compactNode(node: SkillNode): SkillNodeCompact {
  const compact: SkillNodeCompact = {
    id: node.id,
    type: node.type,
    x: node.x,
    y: node.y,
    label: node.label,
    checked: node.checked,
  };
  if (node.url) compact.url = node.url;
  if (node.lastResetCount !== null && node.lastResetCount !== undefined) compact.lastResetCount = node.lastResetCount;
  if (node.checkedThisReset) compact.checkedThisReset = node.checkedThisReset;
  if (node.timesCheckedThisReset && node.timesCheckedThisReset > 0) compact.timesCheckedThisReset = node.timesCheckedThisReset;
  if (node.streak && node.streak > 0) compact.streak = node.streak;
  if (node.resetsSinceLastCompletion !== null && node.resetsSinceLastCompletion !== undefined) {
    compact.resetsSinceLastCompletion = node.resetsSinceLastCompletion;
  }
  if (node.highlighted) compact.highlighted = node.highlighted;
  if (node.status) compact.status = node.status;
  if (node.sourceId) compact.sourceId = node.sourceId;
  return Object.assign(compact, factoryPart(node));
}

function expandNode(compact: SkillNodeCompact): SkillNode {
  return {
    id: compact.id,
    type: compact.type,
    x: compact.x,
    y: compact.y,
    label: compact.label,
    checked: compact.checked,
    url: compact.url ?? null,
    lastResetCount: compact.lastResetCount ?? null,
    lastCheckedDate: null,
    checkedThisReset: compact.checkedThisReset,
    timesCheckedThisReset: compact.timesCheckedThisReset,
    streak: compact.streak,
    resetsSinceLastCompletion: compact.resetsSinceLastCompletion ?? null,
    daysSinceLastCompletion: null,
    highlighted: compact.highlighted,
    status: compact.status ?? null,
    sourceId: compact.sourceId ?? null,
    ...factoryPart(compact as FactoryPart),
  };
}

function dbSnapshotToSnapshot(row: Record<string, unknown>): SkillTreeSnapshot {
  return {
    id: String(row.id),
    resetCount: Number(row.reset_count ?? 0),
    timestamp: String(row.timestamp),
    data: row.data as SkillTreeSnapshot['data'],
    health: row.health != null ? Number(row.health) : undefined,
    nodeCount: row.node_count != null ? Number(row.node_count) : undefined,
    edgeCount: row.edge_count != null ? Number(row.edge_count) : undefined,
  };
}

export function SkillTreeProvider({ children }: { children: ReactNode }) {
  const { user: currentUser, updateHealth } = useUser();
  const { toast } = useToast();

  const [data, setData] = useState<SkillTreeData>(emptyData);
  const [snapshots, setSnapshots] = useState<SkillTreeSnapshot[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const saveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Latest tree, for functional edits (mutateNodes) that may run several times before a re-render.
  const dataRef = useRef<SkillTreeData>(emptyData);
  dataRef.current = data;

  // Save to database (debounced for frequent updates like dragging)
  const saveToDB = useCallback((newData: SkillTreeData) => {
    const db = getDb();
    db.saveSkillTree(newData);
  }, []);

  // Debounced save for performance during drag operations
  const debouncedSave = useCallback((newData: SkillTreeData) => {
    if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
    saveTimeoutRef.current = setTimeout(() => {
      saveToDB(newData);
    }, 300);
  }, [saveToDB]);

  // Load on mount
  useEffect(() => {
    async function loadData() {
      const db = getDb();
      try {
        const [treeData, snapshotRows] = await Promise.all([
          db.getSkillTree(),
          db.getSnapshots(MAX_SNAPSHOTS),
        ]);

        const parsed = treeData as unknown as SkillTreeData;
        setData({
          ...parsed,
          nodes: parsed.nodes || {},
          edges: parsed.edges || {},
          textBoxes: parsed.textBoxes || {},
          resetCount: parsed.resetCount ?? 0,
        });

        setSnapshots((snapshotRows as Record<string, unknown>[]).map(dbSnapshotToSnapshot));
      } catch (error) {
        console.error('Failed to load skill tree:', error);
      } finally {
        setIsLoading(false);
      }
    }
    loadData();
  }, []);

  // Live sync: apply skill tree changes made elsewhere (agents, CLI, other devices).
  useEffect(() => {
    return subscribeToChanges('skill_tree', (row) => {
      const parsed = row.data as SkillTreeData | undefined;
      if (!parsed) return;
      // A pending debounced save holds stale data; drop it so it can't overwrite the newer tree.
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current);
        saveTimeoutRef.current = null;
      }
      setData({
        ...parsed,
        nodes: parsed.nodes || {},
        edges: parsed.edges || {},
        textBoxes: parsed.textBoxes || {},
        resetCount: parsed.resetCount ?? 0,
      });
    });
  }, []);

  const leverParkedIds = useMemo(() => computeLeverParked(data.nodes), [data.nodes]);
  const isNodeParked = useCallback(
    (node: Pick<SkillNode, 'id' | 'status'>) => isParked(node) || leverParkedIds.has(node.id),
    [leverParkedIds],
  );
  const potentialDamage = useMemo(
    () => computePotentialDamage(data.nodes, data.resetCount ?? 0, leverParkedIds),
    [data.nodes, data.resetCount, leverParkedIds],
  );

  const pendingTasksAndRoutines = useMemo(() => {
    const currentResetCount = data.resetCount ?? 0;
    return Object.values(data.nodes).filter(node => {
      if (node.type !== 'task' && node.type !== 'routine') return false;
      if (isParked(node) || leverParkedIds.has(node.id)) return false;
      if (node.type === 'task') return !node.checked;
      if (node.type === 'routine') return node.lastResetCount !== currentResetCount;
      return false;
    }).length;
  }, [data.nodes, data.resetCount, leverParkedIds]);

  const mutateNodes = useCallback((fn: (nodes: Record<string, SkillNode>) => Record<string, SkillNode>, options?: { debounce?: boolean }) => {
    const cur = dataRef.current;
    const nodes = fn(cur.nodes);
    if (nodes === cur.nodes) return;
    const newData = { ...cur, nodes };
    dataRef.current = newData;
    setData(newData);
    if (options?.debounce) debouncedSave(newData); else saveToDB(newData);
  }, [saveToDB, debouncedSave]);

  const pullLever = useCallback((leverId: string, choice: string | null) => {
    mutateNodes(nodes => {
      const lever = nodes[leverId];
      if (!lever || !isLever(lever) || (lever.leverChoice ?? null) === choice) return nodes;
      return { ...nodes, [leverId]: { ...lever, leverChoice: choice } };
    });
  }, [mutateNodes]);

  const addNode = useCallback((type: SkillNodeType, x: number, y: number, label: string = '', extra?: Partial<SkillNode>) => {
    if (type === 'goal') {
      const existingGoal = Object.values(data.nodes).find(node => node.type === 'goal');
      if (existingGoal) {
        toast({
          variant: 'destructive',
          title: 'Only One Goal Node Allowed',
          description: 'You can only have one goal node at a time.',
        });
        return '';
      }
    }

    const id = crypto.randomUUID();
    const defaultLabels: Record<SkillNodeType, string> = {
      goal: 'Main Goal',
      skill: 'New Skill',
      routine: 'New Routine',
      task: 'New Task',
      habit: 'New Habit',
    };
    const newNode: SkillNode = {
      id,
      type,
      x,
      y,
      label: label || defaultLabels[type] || 'New Node',
      checked: false,
      lastCheckedDate: null,
      lastResetCount: null,
      ...extra,
    };

    const cur = dataRef.current;
    const newData = { ...cur, nodes: { ...cur.nodes, [id]: newNode } };
    dataRef.current = newData;
    setData(newData);
    saveToDB(newData);
    return id;
  }, [data, saveToDB, toast]);

  const updateNode = useCallback((id: string, updates: Partial<SkillNode>, options?: UpdateNodeOptions) => {
    if (!data.nodes[id]) return;

    const newData = {
      ...data,
      nodes: { ...data.nodes, [id]: { ...data.nodes[id], ...updates } },
    };
    setData(newData);
    if (!options?.skipPersist) {
      saveToDB(newData);
    }
  }, [data, saveToDB]);

  const updateNodes = useCallback((updates: Array<{ id: string; data: Partial<SkillNode> }>, options?: UpdateNodeOptions) => {
    if (updates.length === 0) return;

    const newNodes = { ...data.nodes };
    let hasChanges = false;

    for (const update of updates) {
      if (newNodes[update.id]) {
        newNodes[update.id] = { ...newNodes[update.id], ...update.data };
        hasChanges = true;
      }
    }

    if (!hasChanges) return;

    const newData = { ...data, nodes: newNodes };
    setData(newData);
    if (!options?.skipPersist) {
      saveToDB(newData);
    }
  }, [data, saveToDB]);

  const saveToDb = useCallback(() => {
    saveToDB(data);
  }, [data, saveToDB]);

  const deleteNode = useCallback((id: string) => {
    const newNodes = { ...data.nodes };
    delete newNodes[id];

    const newEdges = { ...data.edges };
    Object.keys(newEdges).forEach(edgeId => {
      if (newEdges[edgeId].source === id || newEdges[edgeId].target === id) {
        delete newEdges[edgeId];
      }
    });

    const newData = { ...data, nodes: newNodes, edges: newEdges };
    setData(newData);
    saveToDB(newData);
  }, [data, saveToDB]);

  const deleteNodes = useCallback((ids: string[]) => {
    if (ids.length === 0) return;

    const newNodes = { ...data.nodes };
    ids.forEach(id => delete newNodes[id]);

    const newEdges = { ...data.edges };
    const deletedNodeIds = new Set(ids);
    Object.keys(newEdges).forEach(edgeId => {
      const edge = newEdges[edgeId];
      if (deletedNodeIds.has(edge.source) || deletedNodeIds.has(edge.target)) {
        delete newEdges[edgeId];
      }
    });

    const newData = { ...data, nodes: newNodes, edges: newEdges };
    setData(newData);
    saveToDB(newData);
  }, [data, saveToDB]);

  const addEdge = useCallback((source: string, target: string) => {
    if (source === target) return;
    const exists = Object.values(data.edges).some(e =>
      (e.source === source && e.target === target) ||
      (e.source === target && e.target === source)
    );
    if (exists) return;

    const id = crypto.randomUUID();
    const newEdge: SkillEdge = { id, source, target };
    const newData = { ...data, edges: { ...data.edges, [id]: newEdge } };
    setData(newData);
    saveToDB(newData);
  }, [data, saveToDB]);

  const deleteEdge = useCallback((id: string) => {
    const newEdges = { ...data.edges };
    delete newEdges[id];
    const newData = { ...data, edges: newEdges };
    setData(newData);
    saveToDB(newData);
  }, [data, saveToDB]);

  const archiveNode = useCallback(async (id: string): Promise<ArchivedNode | null> => {
    const cur = dataRef.current;
    const node = cur.nodes[id];
    if (!node || node.type === 'goal') return null;
    const edges = Object.values(cur.edges).filter(e => e.source === id || e.target === id);
    const nodes = { ...cur.nodes };
    delete nodes[id];
    // belts / quest dependencies pointing at it would dangle
    for (const n of Object.values(nodes)) {
      if (n.factoryOut?.some(b => b.to === id)) nodes[n.id] = { ...nodes[n.id], factoryOut: n.factoryOut.filter(b => b.to !== id) };
      if (n.questRequires?.includes(id)) nodes[n.id] = { ...nodes[n.id], questRequires: n.questRequires.filter(r => r !== id) };
    }
    const newEdges = { ...cur.edges };
    for (const e of edges) delete newEdges[e.id];
    const newData = { ...cur, nodes, edges: newEdges };
    dataRef.current = newData;
    setData(newData);
    saveToDB(newData);
    let archiveId: string | null = null;
    try {
      const { data: row, error } = await supabase.from('skill_tree_archive')
        .insert({ node_id: id, label: node.label, node, edges, archived_by: 'app' }).select('id').single();
      if (error) throw error;
      archiveId = (row as { id: string }).id;
    } catch (err) {
      console.error('archive copy failed (undo still works this session):', err);
    }
    return { node, edges, archiveId };
  }, [saveToDB]);

  const restoreArchivedNode = useCallback((a: ArchivedNode, patch?: (nodes: Record<string, SkillNode>) => Record<string, SkillNode>) => {
    const cur = dataRef.current;
    if (cur.nodes[a.node.id]) return;
    const edges = { ...cur.edges };
    for (const e of a.edges) {
      const other = e.source === a.node.id ? e.target : e.source;
      if (cur.nodes[other]) edges[e.id] = e;
    }
    const restored = { ...cur.nodes, [a.node.id]: a.node };
    const newData = { ...cur, nodes: patch ? patch(restored) : restored, edges };
    dataRef.current = newData;
    setData(newData);
    saveToDB(newData);
    if (a.archiveId) {
      void supabase.from('skill_tree_archive').update({ restored_at: new Date().toISOString() }).eq('id', a.archiveId)
        .then(({ error }) => { if (error) console.error('mark archive restored failed:', error); });
    }
  }, [saveToDB]);

  const archiveNodes = useCallback(async (ids: string[]): Promise<ArchivedNode[]> => {
    const cur = dataRef.current;
    const unique = [...new Set(ids)].filter(id => {
      const n = cur.nodes[id];
      return n && n.type !== 'goal';
    });
    if (unique.length === 0) return [];
    const removedSet = new Set(unique);
    const nodes = { ...cur.nodes };
    const perNodeEdges = new Map<string, SkillEdge[]>();
    for (const id of unique) {
      perNodeEdges.set(id, Object.values(cur.edges).filter(e => e.source === id || e.target === id));
      delete nodes[id];
    }
    for (const n of Object.values(nodes)) {
      const hasBelt = n.factoryOut?.some(b => removedSet.has(b.to));
      const hasReq = n.questRequires?.some(r => removedSet.has(r));
      if (hasBelt || hasReq) {
        nodes[n.id] = {
          ...nodes[n.id],
          ...(hasBelt ? { factoryOut: n.factoryOut!.filter(b => !removedSet.has(b.to)) } : {}),
          ...(hasReq ? { questRequires: n.questRequires!.filter(r => !removedSet.has(r)) } : {}),
        };
      }
    }
    const newEdges = { ...cur.edges };
    for (const e of Object.values(cur.edges)) {
      if (removedSet.has(e.source) || removedSet.has(e.target)) delete newEdges[e.id];
    }
    const newData = { ...cur, nodes, edges: newEdges };
    dataRef.current = newData;
    setData(newData);
    saveToDB(newData);

    const archiveIdByNode = new Map<string, string>();
    try {
      const rows = unique.map(id => ({
        node_id: id,
        label: cur.nodes[id].label,
        node: cur.nodes[id],
        edges: perNodeEdges.get(id) ?? [],
        archived_by: 'app',
      }));
      const { data: inserted, error } = await supabase.from('skill_tree_archive')
        .insert(rows).select('id, node_id');
      if (error) throw error;
      for (const r of (inserted as Array<{ id: string; node_id: string }> | null) ?? []) {
        archiveIdByNode.set(r.node_id, r.id);
      }
    } catch (err) {
      console.error('batch archive copy failed (undo still works this session):', err);
    }
    return unique.map(id => ({
      node: cur.nodes[id],
      edges: perNodeEdges.get(id) ?? [],
      archiveId: archiveIdByNode.get(id) ?? null,
    }));
  }, [saveToDB]);

  const restoreArchivedNodes = useCallback((list: ArchivedNode[], patch?: (nodes: Record<string, SkillNode>) => Record<string, SkillNode>) => {
    if (list.length === 0 && !patch) return;
    const cur = dataRef.current;
    const restored: Record<string, SkillNode> = { ...cur.nodes };
    for (const a of list) {
      if (!restored[a.node.id]) restored[a.node.id] = a.node;
    }
    const finalNodes = patch ? patch(restored) : restored;
    const edges = { ...cur.edges };
    for (const a of list) {
      for (const e of a.edges) {
        if (finalNodes[e.source] && finalNodes[e.target]) edges[e.id] = e;
      }
    }
    const newData = { ...cur, nodes: finalNodes, edges };
    dataRef.current = newData;
    setData(newData);
    saveToDB(newData);
    const archiveIds = list.map(a => a.archiveId).filter((x): x is string => Boolean(x));
    if (archiveIds.length) {
      void supabase.from('skill_tree_archive').update({ restored_at: new Date().toISOString() }).in('id', archiveIds)
        .then(({ error }) => { if (error) console.error('mark archive restored failed:', error); });
    }
  }, [saveToDB]);

  const getIncomingEdges = useCallback((nodeId: string) => {
    return Object.values(data.edges).filter(e => e.target === nodeId);
  }, [data.edges]);

  const getOutgoingEdges = useCallback((nodeId: string) => {
    return Object.values(data.edges).filter(e => e.source === nodeId);
  }, [data.edges]);

  const addTextBox = useCallback((x: number, y: number, text: string = 'New Text') => {
    const id = crypto.randomUUID();
    const newTextBox: TextBox = { id, x, y, text };
    const newData = {
      ...data,
      textBoxes: { ...data.textBoxes, [id]: newTextBox },
    };
    setData(newData);
    saveToDB(newData);
    return id;
  }, [data, saveToDB]);

  const updateTextBox = useCallback((id: string, updates: Partial<TextBox>, options?: UpdateNodeOptions) => {
    if (!data.textBoxes?.[id]) return;
    const newData = {
      ...data,
      textBoxes: {
        ...data.textBoxes,
        [id]: { ...data.textBoxes[id], ...updates },
      },
    };
    setData(newData);
    if (!options?.skipPersist) {
      saveToDB(newData);
    }
  }, [data, saveToDB]);

  const deleteTextBox = useCallback((id: string) => {
    const newTextBoxes = { ...data.textBoxes };
    delete newTextBoxes[id];
    const newData = { ...data, textBoxes: newTextBoxes };
    setData(newData);
    saveToDB(newData);
  }, [data, saveToDB]);

  // Helper to get all neighbors of a node
  const getAllNeighbors = useCallback((nId: string) => {
    const connectedIds = new Set<string>();
    Object.values(data.edges).forEach(e => {
      if (e.source === nId) connectedIds.add(e.target);
      if (e.target === nId) connectedIds.add(e.source);
    });
    return Object.values(data.nodes).filter(n => connectedIds.has(n.id));
  }, [data.edges, data.nodes]);

  // Calculate combo health for branch completion
  const calculateComboHealth = useCallback((nodeId: string, nodesState: Record<string, SkillNode>, incomingHealth: number = BASE_HEALTH_REWARD): number => {
    const node = nodesState[nodeId];
    if (!node) return incomingHealth;

    const childTypes: SkillNodeType[] = node.type === 'goal' ? ['skill'] : ['routine', 'task', 'habit'];
    const childNodes = getAllNeighbors(nodeId).filter(n => childTypes.includes(n.type));

    if (childNodes.length === 0) return incomingHealth;

    const allChildrenChecked = childNodes.every(child => nodesState[child.id]?.checked);
    if (!allChildrenChecked) return 0;

    let maxIncomingHealth = 0;
    childNodes.forEach(child => {
      const childNodeType = nodesState[child.id]?.type;
      if (childNodeType === 'task' || childNodeType === 'routine' || childNodeType === 'habit') {
        maxIncomingHealth = Math.max(maxIncomingHealth, BASE_HEALTH_REWARD);
      } else {
        const childCombo = calculateComboHealth(child.id, nodesState, BASE_HEALTH_REWARD);
        maxIncomingHealth = Math.max(maxIncomingHealth, childCombo);
      }
    });

    return maxIncomingHealth * COMBO_MULTIPLIER;
  }, [getAllNeighbors]);

  // Toggle node check (Reset Counter System)
  const toggleNodeCheck = useCallback((id: string) => {
    const node = data.nodes[id];
    if (!node || isLever(node)) return;

    const currentResetCount = data.resetCount ?? 0;
    const isRoutine = node.type === 'routine';
    const isTask = node.type === 'task';
    const isHabit = node.type === 'habit';

    const newNodes = { ...data.nodes };
    let isChecking = false;
    let shouldUpdate = false;

    if (isHabit) {
      const wasCheckedThisReset = node.checkedThisReset && node.lastResetCount === currentResetCount;
      if (!wasCheckedThisReset) {
        let resetsSince: number | null = null;
        if (node.lastResetCount !== null && node.lastResetCount !== undefined) {
          resetsSince = Math.max(0, currentResetCount - node.lastResetCount);
        } else {
          resetsSince = node.resetsSinceLastCompletion !== null && node.resetsSinceLastCompletion !== undefined
            ? Math.max(0, node.resetsSinceLastCompletion)
            : Math.max(0, currentResetCount);
        }
        isChecking = true;
        newNodes[id] = {
          ...node,
          checked: true,
          checkedThisReset: true,
          lastResetCount: currentResetCount,
          timesCheckedThisReset: 1,
          resetsSinceLastCompletion: resetsSince,
          highlighted: false,
        };
        shouldUpdate = true;
      } else {
        isChecking = true;
        newNodes[id] = {
          ...node,
          timesCheckedThisReset: (node.timesCheckedThisReset || 0) + 1,
          highlighted: false,
        };
        shouldUpdate = true;
      }
    } else if (isTask) {
      isChecking = !node.checked;
      newNodes[id] = {
        ...node,
        checked: isChecking,
        lastResetCount: isChecking ? currentResetCount : node.lastResetCount,
        resetsSinceLastCompletion: isChecking ? null : node.resetsSinceLastCompletion,
        highlighted: isChecking ? false : node.highlighted,
      };
      shouldUpdate = true;
    } else if (isRoutine) {
      const wasCheckedThisReset = node.checked && node.lastResetCount === currentResetCount;
      isChecking = !wasCheckedThisReset;

      if (isChecking) {
        newNodes[id] = {
          ...node,
          checked: true,
          lastResetCount: currentResetCount,
          streak: (node.streak || 0) + 1,
          resetsSinceLastCompletion: null,
          highlighted: false,
        };
      } else {
        newNodes[id] = {
          ...node,
          checked: false,
          lastResetCount: node.lastResetCount,
          streak: Math.max(0, (node.streak || 0) - 1),
        };
      }
      shouldUpdate = true;
    }

    if (!shouldUpdate) return;

    // Auto-check skill/goal nodes if all children are checked
    if (isChecking && (isTask || isRoutine || isHabit)) {
      const connectedSkillIds = new Set<string>();
      Object.values(data.edges).forEach(e => {
        if (e.source === id || e.target === id) {
          const otherId = e.source === id ? e.target : e.source;
          if (newNodes[otherId]?.type === 'skill') connectedSkillIds.add(otherId);
        }
      });

      connectedSkillIds.forEach(skillId => {
        const skillNode = newNodes[skillId];
        if (!skillNode || skillNode.checked) return;

        const childIds = new Set<string>();
        Object.values(data.edges).forEach(e => {
          if (e.source === skillId) childIds.add(e.target);
          if (e.target === skillId) childIds.add(e.source);
        });
        const childNodes = Object.values(newNodes).filter(n =>
          childIds.has(n.id) && (n.type === 'routine' || n.type === 'task' || n.type === 'habit')
        );

        const allChecked = childNodes.length > 0 && childNodes.every(child => child.checked);
        if (allChecked) {
          newNodes[skillId] = { ...skillNode, checked: true, lastResetCount: currentResetCount };

          // Check goal nodes
          const connectedGoalIds = new Set<string>();
          Object.values(data.edges).forEach(e => {
            if (e.source === skillId || e.target === skillId) {
              const otherId = e.source === skillId ? e.target : e.source;
              if (newNodes[otherId]?.type === 'goal') connectedGoalIds.add(otherId);
            }
          });

          connectedGoalIds.forEach(goalId => {
            const goalNode = newNodes[goalId];
            if (!goalNode || goalNode.checked) return;

            const goalChildIds = new Set<string>();
            Object.values(data.edges).forEach(e => {
              if (e.source === goalId) goalChildIds.add(e.target);
              if (e.target === goalId) goalChildIds.add(e.source);
            });
            const goalChildSkills = Object.values(newNodes).filter(n =>
              goalChildIds.has(n.id) && n.type === 'skill'
            );

            const allSkillsChecked = goalChildSkills.length > 0 && goalChildSkills.every(s => s.checked);
            if (allSkillsChecked) {
              newNodes[goalId] = { ...goalNode, checked: true, lastResetCount: currentResetCount };
            }
          });
        }
      });
    }

    // Award health for checking
    if (isChecking) {
      let healthReward = BASE_HEALTH_REWARD;

      // Check for combo rewards on parent skill/goal nodes
      const connectedIds = new Set<string>();
      Object.values(data.edges).forEach(e => {
        if (e.source === id) connectedIds.add(e.target);
        if (e.target === id) connectedIds.add(e.source);
      });

      connectedIds.forEach(parentId => {
        const parentNode = newNodes[parentId];
        if (parentNode && (parentNode.type === 'skill' || parentNode.type === 'goal') && parentNode.checked) {
          const comboHealth = calculateComboHealth(parentId, newNodes);
          if (comboHealth > healthReward) {
            healthReward = comboHealth;
          }
        }
      });

      if (healthReward > 0) {
        updateHealth(healthReward);
      }
    }

    const newData = { ...data, nodes: newNodes };
    setData(newData);
    saveToDB(newData);
  }, [data, saveToDB, updateHealth, calculateComboHealth]);

  const toggleNodeHighlight = useCallback((id: string) => {
    const node = data.nodes[id];
    if (!node) return;

    const newData = {
      ...data,
      nodes: {
        ...data.nodes,
        [id]: { ...node, highlighted: !node.highlighted },
      },
    };
    setData(newData);
    saveToDB(newData);
  }, [data, saveToDB]);

  // Daily reset
  const performDailyReset = useCallback(async (currentHealth?: number, options?: { skipHealthDamage?: boolean }): Promise<boolean> => {
    const skipHealthDamage = options?.skipHealthDamage ?? false;

    // Re-read latest data from DB to prevent stale state issues
    const db = getDb();
    let latestData = data;
    try {
      const treeData = await db.getSkillTree() as unknown as SkillTreeData;
      latestData = {
        ...treeData,
        nodes: treeData.nodes || {},
        edges: treeData.edges || {},
        textBoxes: treeData.textBoxes || {},
        resetCount: treeData.resetCount ?? 0,
      };
    } catch (error) {
      console.error('Error reading latest data during reset:', error);
    }

    const currentResetCount = latestData.resetCount ?? 0;
    const nextResetCount = currentResetCount + 1;

    // Create snapshot
    const compactNodes: Record<string, SkillNodeCompact> = {};
    for (const [nodeId, node] of Object.entries(latestData.nodes)) {
      compactNodes[nodeId] = compactNode(node);
    }

    const snapshot: Omit<SkillTreeSnapshot, 'id'> = {
      resetCount: currentResetCount,
      timestamp: new Date().toISOString(),
      data: {
        nodes: compactNodes,
        edges: { ...latestData.edges },
        textBoxes: latestData.textBoxes ? { ...latestData.textBoxes } : undefined,
      },
      health: currentHealth,
      nodeCount: Object.keys(compactNodes).length,
      edgeCount: Object.keys(latestData.edges).length,
    };

    // Lever parking is decided by the levers as they stand at the END of the round (before they clear).
    const leverParked = computeLeverParked(latestData.nodes);
    const routineNodes = Object.values(latestData.nodes).filter(n => n.type === 'routine' && !isParked(n) && !leverParked.has(n.id));
    const habitNodes = Object.values(latestData.nodes).filter(n => n.type === 'habit' && !isLever(n));
    const taskNodes = Object.values(latestData.nodes).filter(n => n.type === 'task' && !isParked(n) && !leverParked.has(n.id));
    const leverNodes = Object.values(latestData.nodes).filter(n => isLever(n));
    const leverParkedNodes = Object.values(latestData.nodes).filter(n =>
      (n.type === 'routine' || n.type === 'task') && !isParked(n) && leverParked.has(n.id));

    if (routineNodes.length === 0 && habitNodes.length === 0 && taskNodes.length === 0 && leverNodes.length === 0) {
      return true;
    }

    const newNodes = { ...latestData.nodes };

    // Factory: levers go back to unset for the new round.
    leverNodes.forEach(node => {
      newNodes[node.id] = { ...node, checked: false, leverChoice: null };
    });

    // Factory: machines parked by a lever skip damage AND decay. Their last-done marker moves forward
    // one round so the skipped round never counts toward decay later. Done-anyway machines just clear.
    leverParkedNodes.forEach(node => {
      const doneThisRound = node.lastResetCount === currentResetCount;
      if (node.type === 'routine') {
        newNodes[node.id] = doneThisRound
          ? { ...node, checked: false, resetsSinceLastCompletion: null }
          : {
              ...node,
              checked: false,
              lastResetCount: node.lastResetCount !== null && node.lastResetCount !== undefined
                ? node.lastResetCount + 1
                : node.lastResetCount,
            };
      } else if (!node.checked && node.lastResetCount !== null && node.lastResetCount !== undefined) {
        newNodes[node.id] = { ...node, lastResetCount: node.lastResetCount + 1 };
      }
    });
    let healthPenalty = 0;
    const uncheckedRoutines: string[] = [];
    const uncheckedTasks: string[] = [];

    // Reset routine nodes
    routineNodes.forEach(node => {
      const wasCheckedThisReset = node.lastResetCount === currentResetCount;

      if (!wasCheckedThisReset && node.checked) {
        newNodes[node.id] = { ...node, checked: false, streak: 0 };
      } else if (!wasCheckedThisReset) {
        let resetsSince = 1;
        if (node.lastResetCount !== null && node.lastResetCount !== undefined) {
          resetsSince = Math.max(0, nextResetCount - node.lastResetCount);
        } else {
          resetsSince = Math.max(0, (node.resetsSinceLastCompletion || 0) + 1);
        }

        if (!skipHealthDamage) {
          const penalty = getDecayHealthPenalty(resetsSince);
          healthPenalty += penalty;
          uncheckedRoutines.push(node.label);
        }

        newNodes[node.id] = {
          ...node,
          checked: false,
          streak: 0,
          resetsSinceLastCompletion: resetsSince,
        };
      } else {
        newNodes[node.id] = {
          ...node,
          checked: false,
          resetsSinceLastCompletion: null,
        };
      }
    });

    // Reset habit nodes
    habitNodes.forEach(node => {
      const wasCheckedThisReset = node.lastResetCount === currentResetCount;

      if (!wasCheckedThisReset) {
        let resetsSince = 1;
        if (node.lastResetCount !== null && node.lastResetCount !== undefined) {
          resetsSince = Math.max(0, nextResetCount - node.lastResetCount);
        } else {
          resetsSince = Math.max(0, (node.resetsSinceLastCompletion || 0) + 1);
        }
        newNodes[node.id] = {
          ...node,
          checked: false,
          checkedThisReset: false,
          timesCheckedThisReset: 0,
          resetsSinceLastCompletion: resetsSince,
        };
      } else {
        newNodes[node.id] = {
          ...node,
          checked: false,
          checkedThisReset: false,
          timesCheckedThisReset: 0,
          resetsSinceLastCompletion: null,
        };
      }
    });

    // Apply damage for unchecked task nodes
    taskNodes.forEach(node => {
      if (!node.checked) {
        let resetsSince = 1;
        if (node.lastResetCount !== null && node.lastResetCount !== undefined) {
          resetsSince = Math.max(0, nextResetCount - node.lastResetCount);
        } else {
          resetsSince = Math.max(0, (node.resetsSinceLastCompletion || 0) + 1);
        }

        if (!skipHealthDamage) {
          const penalty = getDecayHealthPenalty(resetsSince);
          healthPenalty += penalty;
          uncheckedTasks.push(node.label);
        }

        newNodes[node.id] = { ...node, resetsSinceLastCompletion: resetsSince };
      }
    });

    // Reset skill nodes
    const skillNodes = Object.values(newNodes).filter(n => n.type === 'skill');
    skillNodes.forEach(skillNode => {
      const connectedIds = new Set<string>();
      Object.values(latestData.edges).forEach(e => {
        if (e.source === skillNode.id) connectedIds.add(e.target);
        if (e.target === skillNode.id) connectedIds.add(e.source);
      });
      const childNodes = Object.values(newNodes).filter(n =>
        connectedIds.has(n.id) && (n.type === 'routine' || n.type === 'task' || n.type === 'habit')
      );
      const allChildrenChecked = childNodes.length > 0 && childNodes.every(child => child.checked);
      if (skillNode.checked && !allChildrenChecked) {
        newNodes[skillNode.id] = { ...skillNode, checked: false };
      }
    });

    // Reset goal nodes
    const goalNodes = Object.values(newNodes).filter(n => n.type === 'goal');
    goalNodes.forEach(goalNode => {
      const connectedIds = new Set<string>();
      Object.values(latestData.edges).forEach(e => {
        if (e.source === goalNode.id) connectedIds.add(e.target);
        if (e.target === goalNode.id) connectedIds.add(e.source);
      });
      const childSkills = Object.values(newNodes).filter(n =>
        connectedIds.has(n.id) && n.type === 'skill'
      );
      const allSkillsChecked = childSkills.length > 0 && childSkills.every(skill => skill.checked);
      if (goalNode.checked && !allSkillsChecked) {
        newNodes[goalNode.id] = { ...goalNode, checked: false };
      }
    });

    // Clear all highlights
    Object.keys(newNodes).forEach(nodeId => {
      if (newNodes[nodeId].highlighted) {
        newNodes[nodeId] = { ...newNodes[nodeId], highlighted: false };
      }
    });

    const newData: SkillTreeData = {
      ...latestData,
      nodes: newNodes,
      edges: latestData.edges,
      textBoxes: latestData.textBoxes,
      resetCount: nextResetCount,
    };

    try {
      // Save snapshot
      await db.saveSnapshot({
        resetCount: snapshot.resetCount,
        timestamp: snapshot.timestamp,
        data: snapshot.data,
        health: snapshot.health,
        nodeCount: snapshot.nodeCount,
        edgeCount: snapshot.edgeCount,
      });
      await db.deleteOldSnapshots(MAX_SNAPSHOTS);

      // Save tree data
      await db.saveSkillTree(newData);

      // Apply health penalty
      if (healthPenalty > 0 && !skipHealthDamage) {
        updateHealth(-healthPenalty);
      }

      setData(newData);

      // Reload snapshots
      const snapshotRows = await db.getSnapshots(MAX_SNAPSHOTS);
      setSnapshots((snapshotRows as Record<string, unknown>[]).map(dbSnapshotToSnapshot));

      // Show notification
      const totalUncheckedTasks = uncheckedTasks.length;
      const totalUncheckedRoutines = uncheckedRoutines.length;
      const totalUnchecked = totalUncheckedTasks + totalUncheckedRoutines;

      let message = `Reset #${nextResetCount} complete. ${routineNodes.length} routine${routineNodes.length !== 1 ? 's' : ''} and ${habitNodes.length} habit${habitNodes.length !== 1 ? 's' : ''} reset.`;
      if (leverParkedNodes.length > 0) {
        message += ` ${leverParkedNodes.length} parked by a lever (no damage).`;
      }

      if (skipHealthDamage) {
        message += ' (Health damage skipped)';
      } else if (totalUnchecked > 0) {
        message += ` You lost ${healthPenalty} health for `;
        const parts: string[] = [];
        if (totalUncheckedRoutines > 0) {
          parts.push(`${totalUncheckedRoutines} unchecked routine${totalUncheckedRoutines !== 1 ? 's' : ''}`);
        }
        if (totalUncheckedTasks > 0) {
          parts.push(`${totalUncheckedTasks} uncompleted task${totalUncheckedTasks !== 1 ? 's' : ''}`);
        }
        message += parts.join(' and ') + '.';
      }

      toast({
        title: 'Reset Complete',
        description: message,
        variant: totalUnchecked > 0 && !skipHealthDamage ? 'destructive' : 'default',
      });

      return true;
    } catch (error) {
      console.error('Daily reset failed:', error);
      toast({
        title: 'Reset Failed',
        description: 'Failed to save the reset. Please try again.',
        variant: 'destructive',
      });
      return false;
    }
  }, [data, saveToDB, updateHealth, toast]);

  const manualDailyReset = useCallback(async (): Promise<boolean> => {
    return performDailyReset(currentUser?.health, { skipHealthDamage: false });
  }, [performDailyReset, currentUser?.health]);

  const manualDailyResetNoDamage = useCallback(async (): Promise<boolean> => {
    return performDailyReset(currentUser?.health, { skipHealthDamage: true });
  }, [performDailyReset, currentUser?.health]);

  const resetAllDecay = useCallback(() => {
    const newNodes = { ...data.nodes };
    let nodesReset = 0;

    Object.keys(newNodes).forEach(nodeId => {
      const node = newNodes[nodeId];
      if (node.type === 'task' || node.type === 'routine' || node.type === 'habit') {
        newNodes[nodeId] = {
          ...node,
          resetsSinceLastCompletion: null,
          daysSinceLastCompletion: null,
        };
        nodesReset++;
      }
    });

    const newData = { ...data, nodes: newNodes };
    setData(newData);
    saveToDB(newData);

    toast({
      title: 'Decay Reset Complete',
      description: `Reset decay on ${nodesReset} nodes.`,
    });
  }, [data, saveToDB, toast]);

  const restoreSnapshot = useCallback((snapshot: SkillTreeSnapshot) => {
    const expandedNodes: Record<string, SkillNode> = {};
    for (const [nodeId, compactNodeData] of Object.entries(snapshot.data.nodes)) {
      if ('totalTasks' in compactNodeData || 'completedTasks' in compactNodeData) {
        expandedNodes[nodeId] = compactNodeData as unknown as SkillNode;
      } else {
        expandedNodes[nodeId] = expandNode(compactNodeData as SkillNodeCompact);
      }
    }

    const restoredData: SkillTreeData = {
      nodes: expandedNodes,
      edges: snapshot.data.edges,
      textBoxes: snapshot.data.textBoxes,
      resetCount: snapshot.resetCount,
    };

    setData(restoredData);
    saveToDB(restoredData);

    if (snapshot.health !== undefined && currentUser?.health !== undefined) {
      const healthDifference = snapshot.health - currentUser.health;
      if (healthDifference !== 0) {
        updateHealth(healthDifference);
      }
    }

    toast({
      title: 'Snapshot Restored',
      description: `Skill tree restored to reset #${snapshot.resetCount} (${new Date(snapshot.timestamp).toLocaleString()}).${snapshot.health !== undefined ? ` Health restored to ${snapshot.health}.` : ''}`,
    });
  }, [saveToDB, toast, currentUser?.health, updateHealth]);

  return (
    <SkillTreeContext.Provider
      value={{
        nodes: data.nodes,
        edges: data.edges,
        textBoxes: data.textBoxes || {},
        resetCount: data.resetCount ?? 0,
        addNode,
        updateNode,
        updateNodes,
        deleteNode,
        deleteNodes,
        addEdge,
        deleteEdge,
        toggleNodeCheck,
        toggleNodeHighlight,
        addTextBox,
        updateTextBox,
        deleteTextBox,
        isLoading,
        getIncomingEdges,
        getOutgoingEdges,
        pendingTasksAndRoutines,
        saveToDb,
        manualDailyReset,
        manualDailyResetNoDamage,
        resetAllDecay,
        resetHistory: snapshots,
        restoreSnapshot,
        leverParkedIds,
        isNodeParked,
        potentialDamage,
        mutateNodes,
        pullLever,
        archiveNode,
        restoreArchivedNode,
        archiveNodes,
        restoreArchivedNodes,
      }}
    >
      {children}
    </SkillTreeContext.Provider>
  );
}

export function useSkillTree() {
  const context = useContext(SkillTreeContext);
  if (context === undefined) {
    throw new Error('useSkillTree must be used within a SkillTreeProvider');
  }
  return context;
}
