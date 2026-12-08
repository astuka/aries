
import { useState, useEffect } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Context } from "@/lib/types";
import { useUser } from "@/hooks/use-user";
import { useToast } from "@/hooks/use-toast";
import { GripVertical } from "lucide-react";

interface ContextOrderModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  generalContextOrder?: number;
}

interface DraggableContext extends Context {
  isDragging?: boolean;
}

export function ContextOrderModal({ open, onOpenChange, generalContextOrder = 0 }: ContextOrderModalProps) {
  const { contexts, updateContextOrder } = useUser();
  const { toast } = useToast();
  const [orderedContexts, setOrderedContexts] = useState<DraggableContext[]>([]);
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);

  // Initialize ordered contexts when modal opens
  useEffect(() => {
    if (open) {
      // Create a list with all contexts plus "General Context"
      const allContexts: DraggableContext[] = [
        { id: 'general', name: 'General Context', order: generalContextOrder },
        ...contexts.map(context => ({ ...context, order: context.order ?? 999 }))
      ];
      
      // Sort by order
      allContexts.sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
      
      setOrderedContexts(allContexts);
    }
  }, [open, contexts, generalContextOrder]);

  const handleDragStart = (e: React.DragEvent, index: number) => {
    setDraggedIndex(index);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/html', '');
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
  };

  const handleDrop = (e: React.DragEvent, dropIndex: number) => {
    e.preventDefault();
    
    if (draggedIndex === null || draggedIndex === dropIndex) {
      setDraggedIndex(null);
      return;
    }

    const newOrderedContexts = [...orderedContexts];
    const draggedItem = newOrderedContexts[draggedIndex];
    
    // Remove the dragged item
    newOrderedContexts.splice(draggedIndex, 1);
    
    // Insert it at the new position
    newOrderedContexts.splice(dropIndex, 0, draggedItem);
    
    setOrderedContexts(newOrderedContexts);
    setDraggedIndex(null);
  };

  const handleConfirmOrder = () => {
    // Find the position of the General Context
    const generalContextIndex = orderedContexts.findIndex(context => context.id === 'general');
    
    // Update the order for each context
    const contextIds = orderedContexts
      .filter(context => context.id !== 'general')
      .map(context => context.id);
    
    updateContextOrder(contextIds, generalContextIndex);
    
    toast({
      title: "Context Order Updated!",
      description: "Your contexts are now ordered as you specified."
    });
    
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[425px]">
        <DialogHeader>
          <DialogTitle>Context Order</DialogTitle>
          <DialogDescription>
            Drag and drop the contexts below to reorder them. The "General Context" (for todos without a specific context) can be moved to any position.
          </DialogDescription>
        </DialogHeader>
        
        <div className="space-y-2 max-h-96 overflow-y-auto">
          {orderedContexts.map((context, index) => (
            <div
              key={context.id}
              draggable
              onDragStart={(e) => handleDragStart(e, index)}
              onDragOver={handleDragOver}
              onDrop={(e) => handleDrop(e, index)}
              className={`
                flex items-center gap-3 p-3 border rounded-lg cursor-move transition-colors
                ${draggedIndex === index ? 'opacity-50 bg-muted' : 'hover:bg-muted/50'}
                ${context.id === 'general' ? 'bg-primary/5 border-primary/20' : ''}
              `}
            >
              <GripVertical className="h-4 w-4 text-muted-foreground" />
              <div className="flex-1">
                <span className="font-medium">{context.name}</span>
                {context.id === 'general' && (
                  <span className="text-sm text-muted-foreground ml-2">(todos without context)</span>
                )}
              </div>
            </div>
          ))}
        </div>
        
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={handleConfirmOrder}>
            Confirm Order
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
