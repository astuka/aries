

import { useState } from 'react';
import { useHealthZero } from '@/hooks/use-health-zero';
import { useSkillTree } from '@/hooks/use-skill-tree';
import { useToast } from '@/hooks/use-toast';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { AlertTriangle, Shuffle, User, Bug } from 'lucide-react';
import { cn } from '@/lib/utils';

type SkillTreeNodeType = 'task' | 'routine' | 'habit';

export function HealthZeroModal() {
  const { showModal, getAllActiveItems, deleteRandomItem, deleteSelectedItem, closeModal, deletionsRequired, deletionsCompleted, bugRecovery } = useHealthZero();
  const { resetHistory, restoreSnapshot } = useSkillTree();
  const { toast } = useToast();
  const [selectedItem, setSelectedItem] = useState<{ id: string; type: SkillTreeNodeType; title: string } | null>(null);
  const [showSelection, setShowSelection] = useState(false);

  const { all } = getAllActiveItems();

  const handleRandomDelete = () => {
    deleteRandomItem();
    const remaining = deletionsRequired - deletionsCompleted - 1;
    if (remaining > 0) {
      toast({
        title: "Node Deleted!",
        description: `A random skill tree node has been removed. ${remaining} more deletion${remaining > 1 ? 's' : ''} required.`,
        variant: "destructive"
      });
    } else {
      toast({
        title: "All Deletions Complete!",
        description: "All required nodes have been deleted. Your health has been restored to 100.",
        variant: "destructive"
      });
    }
  };

  const handleSelectDelete = () => {
    if (selectedItem) {
      deleteSelectedItem(selectedItem.id, selectedItem.type);
      const remaining = deletionsRequired - deletionsCompleted - 1;
      if (remaining > 0) {
        toast({
          title: "Node Deleted!",
          description: `"${selectedItem.title}" has been removed. ${remaining} more deletion${remaining > 1 ? 's' : ''} required.`,
          variant: "destructive"
        });
      } else {
        toast({
          title: "All Deletions Complete!",
          description: `"${selectedItem.title}" has been removed. All required nodes have been deleted. Your health has been restored to 100.`,
          variant: "destructive"
        });
      }
    }
  };

  const handleShowSelection = () => {
    if (all.length === 0) {
      toast({
        title: "No Nodes to Delete",
        description: "You have no task, routine, or habit nodes to delete.",
        variant: "destructive"
      });
      return;
    }
    setShowSelection(true);
  };

  const handleBugRecovery = () => {
    // Try to restore the most recent snapshot
    if (resetHistory && resetHistory.length > 0) {
      const previousSnapshot = resetHistory[0];
      restoreSnapshot(previousSnapshot);
      closeModal();
      toast({
        title: "Snapshot Restored",
        description: `Restored to reset #${previousSnapshot.resetCount}. ${previousSnapshot.health !== undefined ? `Health restored to ${previousSnapshot.health}.` : 'Health has been reset.'}`,
        variant: "default"
      });
    } else {
      // Fallback: just reset health if no snapshots available
      bugRecovery();
      toast({
        title: "Bug Recovery",
        description: "Health reset to 100. No previous snapshot was available to restore.",
        variant: "default"
      });
    }
  };

  const getItemTypeColor = (type: SkillTreeNodeType) => {
    switch (type) {
      case 'task':
        return 'bg-blue-600/20 text-blue-400 border-blue-600/30';
      case 'routine':
        return 'bg-green-600/20 text-green-400 border-green-600/30';
      case 'habit':
        return 'bg-purple-600/20 text-purple-400 border-purple-600/30';
      default:
        return 'bg-slate-700 text-slate-300 border-slate-600';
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

  if (!showModal) return null;

  return (
    <Dialog open={showModal} onOpenChange={() => {}}>
      <DialogContent className="sm:max-w-[600px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-red-600">
            <AlertTriangle className="h-6 w-6" />
            Health Critical!
          </DialogTitle>
          <DialogDescription>
            Your health has reached zero! You must delete {deletionsRequired} skill tree node{deletionsRequired > 1 ? 's' : ''} to continue. 
            {deletionsCompleted > 0 && (
              <span className="block mt-1 text-sm">
                Progress: {deletionsCompleted}/{deletionsRequired} deletions completed
              </span>
            )}
            Choose how you want to proceed:
          </DialogDescription>
        </DialogHeader>

        {!showSelection ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <Card className="cursor-pointer hover:bg-muted/50 transition-colors" onClick={handleRandomDelete}>
                <CardHeader className="pb-3">
                  <CardTitle className="flex items-center gap-2 text-lg">
                    <Shuffle className="h-5 w-5" />
                    Random Deletion
                  </CardTitle>
                  <CardDescription>
                    Let the system randomly choose a node to delete. You won't know what was removed.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <Button className="w-full" variant="destructive">
                    Delete Random Node ({deletionsRequired - deletionsCompleted} remaining)
                  </Button>
                </CardContent>
              </Card>

              <Card className="cursor-pointer hover:bg-muted/50 transition-colors" onClick={handleShowSelection}>
                <CardHeader className="pb-3">
                  <CardTitle className="flex items-center gap-2 text-lg">
                    <User className="h-5 w-5" />
                    Choose Node
                  </CardTitle>
                  <CardDescription>
                    Select which node you want to delete from your skill tree.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <Button className="w-full" variant="outline">
                    Let Me Choose ({deletionsRequired - deletionsCompleted} remaining)
                  </Button>
                </CardContent>
              </Card>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="text-sm text-muted-foreground">
              Select a node to delete ({all.length} nodes available):
            </div>
            
            <div className="max-h-60 overflow-y-auto space-y-2">
              {all.map((item) => (
                <Card 
                  key={`${item.type}-${item.id}`}
                  className={cn(
                    "cursor-pointer transition-colors",
                    selectedItem?.id === item.id && selectedItem?.type === item.type
                      ? "bg-primary/10 border-primary"
                      : "hover:bg-muted/50"
                  )}
                  onClick={() => setSelectedItem(item)}
                >
                  <CardContent className="p-3">
                    <div className="flex items-center gap-3">
                      <span className="text-lg">{getItemTypeIcon(item.type)}</span>
                      <div className="flex-1">
                        <div className="font-medium">{item.title}</div>
                        <Badge className={cn("text-xs", getItemTypeColor(item.type))}>
                          {item.type}
                        </Badge>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>

            {all.length === 0 && (
              <div className="text-center py-8 text-muted-foreground">
                <p>No nodes available to delete.</p>
                <p className="text-sm">Your health will be restored automatically.</p>
              </div>
            )}
          </div>
        )}

        <DialogFooter className="flex-col gap-2 sm:flex-col">
          {showSelection ? (
            <div className="flex gap-2 w-full">
              <Button variant="outline" onClick={() => setShowSelection(false)} className="flex-1">
                Back
              </Button>
              <Button 
                onClick={handleSelectDelete} 
                disabled={!selectedItem}
                variant="destructive"
                className="flex-1"
              >
                Delete Selected Node ({deletionsRequired - deletionsCompleted} remaining)
              </Button>
            </div>
          ) : (
            <Button variant="outline" onClick={closeModal} disabled>
              Cannot Continue Without Deleting
            </Button>
          )}
          <Button 
            variant="ghost" 
            size="sm" 
            onClick={handleBugRecovery}
            className="text-xs text-muted-foreground hover:text-foreground"
          >
            <Bug className="mr-1 h-3 w-3" />
            This was a bug - reset my health
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
