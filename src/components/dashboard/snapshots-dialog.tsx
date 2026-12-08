
import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useSkillTree } from "@/hooks/use-skill-tree";
import { useToast } from "@/hooks/use-toast";
import { SkillTreeSnapshot } from "@/lib/types";
import { RotateCcw, Clock, Database } from "lucide-react";
import { format } from "date-fns";

interface SnapshotsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function SnapshotsDialog({ open, onOpenChange }: SnapshotsDialogProps) {
  const { resetHistory, restoreSnapshot, resetCount, isLoading } = useSkillTree();
  const { toast } = useToast();
  const [restoring, setRestoring] = useState<string | null>(null);

  const handleRestore = async (snapshot: SkillTreeSnapshot) => {
    setRestoring(snapshot.timestamp);
    try {
      restoreSnapshot(snapshot);
      onOpenChange(false);
    } catch (error) {
      toast({
        title: "Restore Error",
        description: "An error occurred while restoring the snapshot.",
        variant: "destructive",
      });
    } finally {
      setRestoring(null);
    }
  };

  // Snapshots are already ordered by recency (most recent first)
  const snapshots = resetHistory || [];

  // Helper to format storage size estimate
  const formatSize = (nodeCount: number, edgeCount: number) => {
    // Rough estimate: ~200 bytes per compact node, ~50 bytes per edge
    const estimatedBytes = (nodeCount * 200) + (edgeCount * 50);
    if (estimatedBytes < 1024) return `~${estimatedBytes} B`;
    if (estimatedBytes < 1024 * 1024) return `~${(estimatedBytes / 1024).toFixed(1)} KB`;
    return `~${(estimatedBytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Snapshots</DialogTitle>
          <DialogDescription>
            Restore your skill tree to a previous state. Current reset: #{resetCount}
          </DialogDescription>
        </DialogHeader>
        
        {isLoading ? (
          <div className="py-8 text-center text-muted-foreground">
            <div className="h-12 w-12 mx-auto mb-4 animate-spin rounded-full border-4 border-primary border-t-transparent" />
            <p>Loading snapshots...</p>
          </div>
        ) : snapshots.length === 0 ? (
          <div className="py-8 text-center text-muted-foreground">
            <Clock className="h-12 w-12 mx-auto mb-4 opacity-50" />
            <p>No snapshots available yet.</p>
            <p className="text-sm mt-2">Snapshots are created automatically when you perform a reset.</p>
          </div>
        ) : (
          <div className="space-y-3 mt-4">
            {snapshots.map((snapshot) => {
              const snapshotDate = new Date(snapshot.timestamp);
              const isCurrent = snapshot.resetCount === resetCount;
              // Use metadata if available, otherwise calculate from data
              const nodeCount = snapshot.nodeCount ?? Object.keys(snapshot.data.nodes || {}).length;
              const edgeCount = snapshot.edgeCount ?? Object.keys(snapshot.data.edges || {}).length;
              
              return (
                <div
                  key={snapshot.id || snapshot.timestamp}
                  className="flex items-center justify-between p-4 border rounded-lg hover:bg-accent/50 transition-colors"
                >
                  <div className="flex-1">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="font-semibold">Reset #{snapshot.resetCount}</span>
                      {isCurrent && (
                        <span className="text-xs px-2 py-0.5 bg-primary/10 text-primary rounded">
                          Current
                        </span>
                      )}
                      {snapshot.health !== undefined && (
                        <span className="text-xs px-2 py-0.5 bg-red-500/10 text-red-500 rounded">
                          ❤️ {snapshot.health}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 text-sm text-muted-foreground">
                      <Clock className="h-3 w-3" />
                      <span>{format(snapshotDate, "PPpp")}</span>
                    </div>
                    <div className="flex items-center gap-3 text-xs text-muted-foreground mt-1">
                      <span>{nodeCount} nodes, {edgeCount} edges</span>
                      <span className="flex items-center gap-1">
                        <Database className="h-3 w-3" />
                        {formatSize(nodeCount, edgeCount)}
                      </span>
                    </div>
                  </div>
                  <Button
                    variant={isCurrent ? "outline" : "default"}
                    size="sm"
                    onClick={() => handleRestore(snapshot)}
                    disabled={isCurrent || restoring === snapshot.timestamp}
                    className="ml-4"
                  >
                    {restoring === snapshot.timestamp ? (
                      <>Restoring...</>
                    ) : (
                      <>
                        <RotateCcw className="mr-2 h-4 w-4" />
                        Restore
                      </>
                    )}
                  </Button>
                </div>
              );
            })}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
