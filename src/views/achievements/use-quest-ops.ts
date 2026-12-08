// Quest actions built on top of useSkillTree's existing functions (the hook is owned by the Factory view).
// The hook's mutators close over the current tree, so two calls in one tick would clobber each other.
// run() queues steps and executes one per render, each with the freshest hook API.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSkillTree } from '@/hooks/use-skill-tree';
import type { SkillNode, SkillNodeStatus } from '@/lib/types';

type Api = ReturnType<typeof useSkillTree>;
type Step = (api: Api) => void;

export function useQuestOps() {
  const api = useSkillTree();
  const queue = useRef<Step[]>([]);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const step = queue.current.shift();
    if (!step) return;
    step(api);
    setTick((t) => t + 1); // continue with the next step on the next render (after the tree updates)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick, api.nodes, api.edges]);

  const run = useCallback((...steps: Step[]) => {
    queue.current.push(...steps);
    setTick((t) => t + 1);
  }, []);

  /** Complete a quest. Tasks go through toggleNodeCheck (health reward, skill/goal auto-complete). */
  const complete = useCallback((n: SkillNode) => {
    if (n.type === 'task' || n.type === 'routine') {
      run(
        (a) => { if (!a.nodes[n.id]?.checked) a.toggleNodeCheck(n.id); },
        (a) => a.updateNode(n.id, { status: 'complete' }),
      );
    } else {
      run((a) => a.updateNode(n.id, { checked: true, status: 'complete' }));
    }
  }, [run]);

  /** Reopen or re-status a quest. Any non-empty status keeps it parked (no reset damage). */
  const setStatus = useCallback((n: SkillNode, status: SkillNodeStatus | null) => {
    if (status === 'complete') return complete(n);
    run(
      (a) => {
        const cur = a.nodes[n.id];
        if (!cur?.checked) return;
        if (cur.type === 'task') a.toggleNodeCheck(n.id); else a.updateNode(n.id, { checked: false });
      },
      (a) => a.updateNode(n.id, { status }),
    );
  }, [complete, run]);

  return { api, run, complete, setStatus };
}
