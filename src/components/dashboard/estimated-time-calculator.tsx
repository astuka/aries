

import { useSkillTree } from '@/hooks/use-skill-tree';
import { Timer } from 'lucide-react';

// Flat 15 minutes per Task or Routine node
const MINUTES_PER_NODE = 15;

export function EstimatedTimeCalculator() {
  const { pendingTasksAndRoutines, isLoading } = useSkillTree();

  // Calculate total estimated time in minutes (15 min per node)
  const totalEstimatedMinutes = pendingTasksAndRoutines * MINUTES_PER_NODE;

  // Convert minutes to hours and minutes
  const hours = Math.floor(totalEstimatedMinutes / 60);
  const minutes = totalEstimatedMinutes % 60;
  const estimatedTime = `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}`;

  if (isLoading) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Timer className="h-4 w-4" />
        <span>Estimated: ...</span>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2 text-sm text-muted-foreground">
      <Timer className="h-4 w-4" />
      <span>Estimated: {estimatedTime}</span>
    </div>
  );
}
