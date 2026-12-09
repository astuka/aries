
import { useSkillTree } from '@/hooks/use-skill-tree';
import { useUser } from '@/hooks/use-user';
import { Heart } from 'lucide-react';
import { useMemo } from 'react';
import { useSidebar } from '@/components/ui/sidebar';

export function FinalHealthCalculator({ expanded = false }: { expanded?: boolean } = {}) {
  // potentialDamage honours Star Map status parking and factory lever parking (use-skill-tree).
  const { potentialDamage, isLoading: skillTreeLoading } = useSkillTree();
  const { user, isLoading: userLoading } = useUser();
  const { state: sidebarState } = useSidebar();
  const state = expanded ? 'expanded' : sidebarState;

  const finalHealth = useMemo(() => {
    if (skillTreeLoading || userLoading) return null;
    return user.health - potentialDamage;
  }, [potentialDamage, skillTreeLoading, user, userLoading]);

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