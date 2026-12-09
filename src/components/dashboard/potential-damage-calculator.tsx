
import { useSkillTree } from '@/hooks/use-skill-tree';
import { Shield } from 'lucide-react';
import { useSidebar } from '@/components/ui/sidebar';

export function PotentialDamageCalculator({ expanded = false }: { expanded?: boolean } = {}) {
  // Shared with the Factory HUD: skips Star Map-parked nodes AND machines parked by a factory lever.
  const { potentialDamage: liveDamage, isLoading } = useSkillTree();
  const { state: sidebarState } = useSidebar();
  const state = expanded ? 'expanded' : sidebarState;
  const potentialDamage = isLoading ? 0 : liveDamage;

  if (state === "collapsed") {
    if (isLoading) {
      return (
        <div className="flex flex-col items-center gap-1" title="Potential Damage">
          <Shield className="h-3 w-3 text-muted-foreground" />
          <span className="text-xs text-muted-foreground">...</span>
        </div>
      );
    }
    return (
      <div className="flex flex-col items-center gap-1" title="Potential Damage">
        <Shield className="h-3 w-3 text-muted-foreground" />
        <span className="text-xs font-medium text-muted-foreground">{potentialDamage}</span>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Shield className="h-4 w-4" />
        <span>Potential Damage: ...</span>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2 text-sm text-muted-foreground">
      <Shield className="h-4 w-4" />
      <span>Potential Damage: {potentialDamage}</span>
    </div>
  );
}