

import { useMemo } from 'react';
import { useSkillTree } from '@/hooks/use-skill-tree';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Bug } from 'lucide-react';
import { cn } from '@/lib/utils';

type SkillTreeNodeType = 'task' | 'routine' | 'habit';

interface DecayNeglectDebugModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function DecayNeglectDebugModal({ open, onOpenChange }: DecayNeglectDebugModalProps) {
  const { nodes, resetCount } = useSkillTree();

  const nodesWithDecayNeglect = useMemo(() => {
    if (!nodes) return [];
    
    const currentResetCount = resetCount ?? 0;
    const allNodes: Array<{
      id: string;
      type: SkillTreeNodeType;
      label: string;
      checked: boolean;
      resetsSince: number | null;
      lastResetCount: number | null | undefined;
      resetsSinceLastCompletion: number | null | undefined;
      valueType: 'decay' | 'neglect' | 'none';
    }> = [];

    Object.values(nodes).forEach(node => {
      // Only show task, routine, and habit nodes
      if (node.type !== 'task' && node.type !== 'routine' && node.type !== 'habit') {
        return;
      }

      let resetsSince: number | null = null;
      let valueType: 'decay' | 'neglect' | 'none' = 'none';

      if (node.type === 'task' || node.type === 'routine') {
        // Calculate decay for routine/task nodes
        if (node.type === 'routine') {
          // For routines: check if not checked this reset
          if (node.lastResetCount !== currentResetCount) {
            if (node.lastResetCount !== null && node.lastResetCount !== undefined) {
              resetsSince = Math.max(0, currentResetCount - node.lastResetCount);
            } else {
              // Never completed - use existing resetsSinceLastCompletion or default to 1
              resetsSince = Math.max(0, (node.resetsSinceLastCompletion || 0) + 1);
            }
          } else {
            // Checked this reset - no decay
            resetsSince = null;
          }
        } else {
          // For tasks: check if not checked
          if (!node.checked) {
            if (node.lastResetCount !== null && node.lastResetCount !== undefined) {
              resetsSince = Math.max(0, currentResetCount - node.lastResetCount);
            } else {
              // Never completed - use existing resetsSinceLastCompletion or default to 1
              resetsSince = Math.max(0, (node.resetsSinceLastCompletion || 0) + 1);
            }
          } else {
            // Checked - no decay
            resetsSince = null;
          }
        }
        
        valueType = resetsSince !== null ? 'decay' : 'none';
      } else if (node.type === 'habit') {
        // Calculate neglect for habit nodes
        // If checked this reset, no neglect
        if (node.lastResetCount === currentResetCount || (node.checkedThisReset && node.lastResetCount === currentResetCount)) {
          resetsSince = null;
        } else if (node.lastResetCount !== null && node.lastResetCount !== undefined) {
          // Calculate resets since last check
          resetsSince = Math.max(0, currentResetCount - node.lastResetCount);
        } else {
          // Use existing resetsSinceLastCompletion if available, or calculate from reset count
          resetsSince = node.resetsSinceLastCompletion !== null && node.resetsSinceLastCompletion !== undefined
            ? Math.max(0, node.resetsSinceLastCompletion)
            : Math.max(0, currentResetCount);
        }
        
        valueType = resetsSince !== null ? 'neglect' : 'none';
      }

      allNodes.push({
        id: node.id,
        type: node.type as SkillTreeNodeType,
        label: node.label,
        checked: node.checked,
        resetsSince,
        lastResetCount: node.lastResetCount,
        resetsSinceLastCompletion: node.resetsSinceLastCompletion,
        valueType,
      });
    });

    // Sort by resetsSince (highest first), then by type
    allNodes.sort((a, b) => {
      if (a.resetsSince === null && b.resetsSince === null) return 0;
      if (a.resetsSince === null) return 1;
      if (b.resetsSince === null) return -1;
      return b.resetsSince - a.resetsSince;
    });

    return allNodes;
  }, [nodes, resetCount]);

  const getItemTypeColor = (type: SkillTreeNodeType) => {
    switch (type) {
      case 'task':
        return 'bg-blue-100 text-blue-800';
      case 'routine':
        return 'bg-green-100 text-green-800';
      case 'habit':
        return 'bg-purple-100 text-purple-800';
      default:
        return 'bg-gray-100 text-gray-800';
    }
  };

  const getItemTypeIcon = (type: SkillTreeNodeType) => {
    switch (type) {
      case 'task':
        return '✓';
      case 'routine':
        return '🔄';
      case 'habit':
        return '➕';
      default:
        return '📄';
    }
  };

  const getValueDisplay = (node: typeof nodesWithDecayNeglect[0]) => {
    if (node.valueType === 'none') {
      return <span className="text-muted-foreground">None</span>;
    }
    
    const value = node.resetsSince;
    if (value === null) {
      return <span className="text-muted-foreground">None</span>;
    }

    const label = node.valueType === 'decay' ? 'Decay' : 'Neglect';
    return (
      <span className={cn(
        "font-mono",
        value > 0 ? "text-orange-600" : "text-muted-foreground"
      )}>
        {label}: {value} reset{value !== 1 ? 's' : ''}
      </span>
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[700px] max-h-[80vh]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Bug className="h-5 w-5" />
            Decay/Neglect Debug View
          </DialogTitle>
          <DialogDescription>
            Read-only view of all nodes and their current decay/neglect values. For debugging purposes only.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="text-sm text-muted-foreground">
            Showing {nodesWithDecayNeglect.length} node{nodesWithDecayNeglect.length !== 1 ? 's' : ''} (task, routine, habit)
          </div>
          
          <div className="max-h-[50vh] overflow-y-auto space-y-2">
            {nodesWithDecayNeglect.length === 0 ? (
              <div className="text-center py-8 text-muted-foreground">
                <p>No nodes found.</p>
              </div>
            ) : (
              nodesWithDecayNeglect.map((node) => (
                <Card key={node.id} className="bg-muted/30">
                  <CardContent className="p-4">
                    <div className="flex items-start gap-3">
                      <span className="text-lg">{getItemTypeIcon(node.type)}</span>
                      <div className="flex-1 min-w-0">
                        <div className="font-medium truncate">{node.label}</div>
                        <div className="flex items-center gap-2 mt-1 flex-wrap">
                          <Badge className={cn("text-xs", getItemTypeColor(node.type))}>
                            {node.type}
                          </Badge>
                          <Badge variant={node.checked ? "default" : "outline"} className="text-xs">
                            {node.checked ? 'Checked' : 'Unchecked'}
                          </Badge>
                        </div>
                        <div className="mt-2 space-y-1 text-sm">
                          {getValueDisplay(node)}
                          <div className="text-xs text-muted-foreground space-y-0.5">
                            <div>lastResetCount: {node.lastResetCount ?? 'null'}</div>
                            <div>resetsSinceLastCompletion: {node.resetsSinceLastCompletion ?? 'null'}</div>
                            <div>Current reset count: {resetCount ?? 0}</div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              ))
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

