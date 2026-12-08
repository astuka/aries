

import { useSkillTree } from '@/hooks/use-skill-tree';
import { CheckSquare } from 'lucide-react';

export function TasksLeftCounter() {
  const { pendingTasksAndRoutines, isLoading } = useSkillTree();

  if (isLoading) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <CheckSquare className="h-4 w-4" />
        <span>Tasks Left: ...</span>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2 text-sm text-muted-foreground">
      <CheckSquare className="h-4 w-4" />
      <span>Tasks Left: {pendingTasksAndRoutines}</span>
    </div>
  );
}
