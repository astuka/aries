
import { isParked } from '@/lib/node-status';

import { useSkillTree, getDecayHealthPenalty } from '@/hooks/use-skill-tree';
import { useUser } from '@/hooks/use-user';
import { Heart } from 'lucide-react';
import { useMemo } from 'react';
import { useSidebar } from '@/components/ui/sidebar';

// Helper function to get today's date string in LA timezone (same as use-skill-tree.tsx)
function getTodayStringStatic(): string {
  const now = new Date();
  const laTime = new Date(now.toLocaleString("en-US", { timeZone: "America/Los_Angeles" }));
  return laTime.toISOString().split('T')[0];
}

// Helper function to calculate days between two dates
function getDaysBetween(date1: string, date2: string): number {
  const d1 = new Date(date1);
  const d2 = new Date(date2);
  const diffTime = Math.abs(d2.getTime() - d1.getTime());
  return Math.floor(diffTime / (1000 * 60 * 60 * 24));
}

export function FinalHealthCalculator() {
  const { nodes, resetCount, isLoading: skillTreeLoading } = useSkillTree();
  const { user, isLoading: userLoading } = useUser();
  const { state } = useSidebar();

  const finalHealth = useMemo(() => {
    if (skillTreeLoading || userLoading || !nodes) return null;

    const currentHealth = user.health;
    const currentResetCount = resetCount ?? 0;
    let totalDamage = 0;

    // Calculate damage for pending tasks and routines (same logic as PotentialDamageCalculator, including decay)
    Object.values(nodes).forEach(node => {
      // Only count task and routine nodes (not habits - they are optional)
      if (node.type !== 'task' && node.type !== 'routine') return;
      if (isParked(node)) return; // Star Map status = parked, no damage

      // Tasks: not checked = pending
      if (node.type === 'task' && !node.checked) {
        // Calculate resets since last completion for decay
        let resetsSince = 1; // Default to 1 reset if never completed
        if (node.lastResetCount !== null && node.lastResetCount !== undefined) {
          resetsSince = Math.max(0, currentResetCount - node.lastResetCount);
        } else {
          // Never completed - check if we have resetsSinceLastCompletion from previous resets
          resetsSince = Math.max(0, (node.resetsSinceLastCompletion || 0) + 1);
        }
        
        // Apply decay health penalty (works with resets)
        totalDamage += getDecayHealthPenalty(resetsSince);
      }
      
      // Routines: not checked this reset = pending
      if (node.type === 'routine' && node.lastResetCount !== currentResetCount) {
        // Calculate resets since last completion for decay
        let resetsSince = 1; // Default to 1 reset if never completed
        if (node.lastResetCount !== null && node.lastResetCount !== undefined) {
          resetsSince = Math.max(0, currentResetCount - node.lastResetCount);
        } else {
          // Never completed - check if we have resetsSinceLastCompletion from previous resets
          resetsSince = Math.max(0, (node.resetsSinceLastCompletion || 0) + 1);
        }
        
        // Apply decay health penalty (works with resets)
        totalDamage += getDecayHealthPenalty(resetsSince);
      }
    });

    return currentHealth - totalDamage;
  }, [nodes, resetCount, skillTreeLoading, user, userLoading]);

  const isLoading = skillTreeLoading || userLoading;

  if (finalHealth === null) {
    return null;
  }

  // Determine styling based on final health value
  const isLowHealth = finalHealth <= 25;
  const isCriticalHealth = finalHealth <= 10;
  const isNegative = finalHealth < 0;

  if (state === "collapsed") {
    if (isLoading) {
      return (
        <div className="flex flex-col items-center gap-1" title="Final Health">
          <Heart className="h-3 w-3 text-muted-foreground" />
          <span className="text-xs text-muted-foreground">...</span>
        </div>
      );
    }
    return (
      <div className="flex flex-col items-center gap-1" title="Final Health">
        <Heart className={`h-3 w-3 ${
          isCriticalHealth || isNegative
            ? 'text-red-500 fill-red-500'
            : isLowHealth
            ? 'text-orange-500 fill-orange-500'
            : 'text-green-500 fill-green-500'
        }`} />
        <span className={`text-xs font-medium ${
          isCriticalHealth || isNegative
            ? 'text-red-500'
            : isLowHealth
            ? 'text-orange-500'
            : 'text-green-500'
        }`}>
          {finalHealth}
        </span>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Heart className="h-4 w-4" />
        <span>Final Health: ...</span>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2 text-sm">
      <Heart className={`h-4 w-4 ${
        isCriticalHealth || isNegative
          ? 'text-red-500 fill-red-500'
          : isLowHealth
          ? 'text-orange-500 fill-orange-500'
          : 'text-green-500 fill-green-500'
      }`} />
      <span className={
        isCriticalHealth || isNegative
          ? 'text-red-500'
          : isLowHealth
          ? 'text-orange-500'
          : 'text-green-500'
      }>
        Final Health: {finalHealth}
      </span>
    </div>
  );
}
