

import { useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useInbox } from "@/hooks/use-inbox";
import { Inbox, Plus, Trash2, MapPin } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useToast } from "@/hooks/use-toast";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SkillNodeType } from "@/lib/types";

interface InboxModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAddToMap: (name: string, nodeCategory: SkillNodeType, url?: string | null) => void;
}

export function InboxModal({ open, onOpenChange, onAddToMap }: InboxModalProps) {
  const { items, addItem, updateItem, deleteItem, isLoading } = useInbox();
  const [nameInput, setNameInput] = useState("");
  const [urlInput, setUrlInput] = useState("");
  const { toast } = useToast();

  const handleSubmit = () => {
    if (!nameInput.trim()) {
      toast({
        title: "Name required",
        description: "Please enter a name for the item.",
        variant: "destructive",
      });
      return;
    }

    addItem(nameInput.trim(), urlInput.trim() || null, null);
    
    toast({
      title: "Item added",
      description: "Your item has been added to the inbox.",
    });

    setNameInput("");
    setUrlInput("");
  };

  const handleCategoryChange = (itemId: string, category: string) => {
    const nodeCategory = category === "none" ? null : (category as SkillNodeType);
    updateItem(itemId, { nodeCategory });
  };

  const handleAddToMap = (item: typeof items[0]) => {
    if (!item.nodeCategory) {
      toast({
        title: "Category required",
        description: "Please select a node category before adding to map.",
        variant: "destructive",
      });
      return;
    }

    onAddToMap(item.name, item.nodeCategory, item.url);
    deleteItem(item.id);
    
    toast({
      title: "Added to map",
      description: `"${item.name}" has been added to your skill tree.`,
    });
  };

  const nodeCategoryOptions: { value: SkillNodeType; label: string }[] = [
    { value: 'habit', label: 'Habit' },
    { value: 'routine', label: 'Routine' },
    { value: 'task', label: 'Task' },
    { value: 'skill', label: 'Skill' },
    { value: 'goal', label: 'Goal' },
  ];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[90vh] flex flex-col bg-slate-900 border-slate-700 text-white">
        <DialogHeader className="flex-shrink-0">
          <DialogTitle className="flex items-center gap-2 text-white">
            <Inbox className="h-5 w-5" />
            Inbox
          </DialogTitle>
          <DialogDescription className="text-slate-400">
            Capture ideas quickly and add them to your skill tree later
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4 overflow-y-auto flex-1 min-h-0 py-4">
          {/* Add New Item Form */}
          <div className="flex-shrink-0 space-y-3 p-4 rounded-lg bg-slate-800 border border-slate-700">
            <div className="space-y-2">
              <Label htmlFor="name" className="text-slate-300">Name *</Label>
              <Input
                id="name"
                placeholder="Enter a name for your idea..."
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    handleSubmit();
                  }
                }}
                className="bg-slate-900 border-slate-700 text-white placeholder:text-slate-500"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="url" className="text-slate-300">URL (optional)</Label>
              <Input
                id="url"
                type="url"
                placeholder="https://..."
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    handleSubmit();
                  }
                }}
                className="bg-slate-900 border-slate-700 text-white placeholder:text-slate-500"
              />
            </div>
            <Button
              onClick={handleSubmit}
              disabled={!nameInput.trim() || isLoading}
              className="w-full bg-blue-600 hover:bg-blue-500"
            >
              <Plus className="mr-2 h-4 w-4" />
              Add to Inbox
            </Button>
          </div>

          <Separator className="flex-shrink-0 bg-slate-700" />

          {/* Inbox Items List */}
          <div className="flex flex-col gap-2 flex-1 min-h-0">
            <h4 className="flex-shrink-0 text-sm font-medium text-slate-300">Inbox Items ({items.length})</h4>
            <ScrollArea className="flex-1 rounded-md border border-slate-700 p-4 bg-slate-800/50">
              {items.length === 0 ? (
                <p className="text-sm text-slate-500 text-center py-8">
                  Your inbox is empty. Add an item above to get started!
                </p>
              ) : (
                <div className="space-y-3">
                  {items.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-start gap-3 p-3 rounded-md bg-slate-900 border border-slate-700 hover:border-slate-600 transition-colors"
                    >
                      <div className="flex-1 space-y-2">
                        <div className="flex items-start gap-2">
                          <p className="text-sm font-medium text-white break-words flex-1">{item.name}</p>
                          {item.url && (
                            <Badge variant="secondary" className="bg-slate-800 text-slate-300 text-xs flex-shrink-0">
                              URL
                            </Badge>
                          )}
                        </div>
                        {item.url && (
                          <a
                            href={item.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-xs text-blue-400 hover:text-blue-300 truncate block max-w-md"
                          >
                            {item.url}
                          </a>
                        )}
                        <div className="flex items-center gap-2">
                          <Label htmlFor={`category-${item.id}`} className="text-xs text-slate-400">
                            Category:
                          </Label>
                          <Select
                            value={item.nodeCategory || "none"}
                            onValueChange={(value) => handleCategoryChange(item.id, value)}
                          >
                            <SelectTrigger
                              id={`category-${item.id}`}
                              className="w-[140px] h-8 text-xs bg-slate-800 border-slate-600 text-slate-300"
                            >
                              <SelectValue placeholder="Select category" />
                            </SelectTrigger>
                            <SelectContent className="bg-slate-800 border-slate-700">
                              <SelectItem value="none" className="text-slate-300">None</SelectItem>
                              {nodeCategoryOptions.map((option) => (
                                <SelectItem
                                  key={option.value}
                                  value={option.value}
                                  className="text-slate-300"
                                >
                                  {option.label}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      </div>
                      <div className="flex flex-col gap-2">
                        <Button
                          onClick={() => handleAddToMap(item)}
                          disabled={!item.nodeCategory}
                          className={`h-8 px-3 text-xs ${
                            item.nodeCategory
                              ? "bg-green-600 hover:bg-green-500"
                              : "bg-slate-700 text-slate-500 cursor-not-allowed"
                          }`}
                        >
                          <MapPin className="mr-1 h-3 w-3" />
                          Add to map
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => deleteItem(item.id)}
                          className="h-8 w-full text-slate-500 hover:text-red-400 hover:bg-slate-700"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </ScrollArea>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
