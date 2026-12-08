import { useState, useEffect, useRef } from "react";
import { useSearchNavigation } from "@/hooks/use-search-navigation";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Badge } from "@/components/ui/badge";
import { Activity } from "lucide-react";
import { useSkillTree } from '@/hooks/use-skill-tree';
import type { SkillNodeType } from '@/lib/types';

interface SearchResult {
  id: string;
  type: "skillTreeNode";
  title: string;
  subtitle?: string;
  metadata?: string;
  nodeType?: "task" | "routine" | "habit" | "skill" | "goal";
}

interface GlobalSearchModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function GlobalSearchModal({ isOpen, onClose }: GlobalSearchModalProps) {
  const [query, setQuery] = useState("");
  const { nodes } = useSkillTree();
  const { navigateToItem } = useSearchNavigation();
  const inputRef = useRef<HTMLInputElement>(null);

  // Focus input when modal opens
  useEffect(() => {
    if (isOpen && inputRef.current) {
      // Small delay to ensure the modal is fully rendered
      setTimeout(() => {
        inputRef.current?.focus();
      }, 100);
    }
  }, [isOpen]);

  // Reset query when modal closes
  useEffect(() => {
    if (!isOpen) {
      setQuery("");
    }
  }, [isOpen]);

  // Search filtering function for skill tree nodes
  const searchSkillTreeNodes = (searchQuery: string): SearchResult[] => {
    const trimmedQuery = searchQuery.trim();

    return Object.values(nodes)
      .filter(node =>
        !trimmedQuery || node.label.toLowerCase().includes(trimmedQuery.toLowerCase())
      )
      .map(node => ({
        id: node.id,
        type: "skillTreeNode" as const,
        title: node.label,
        subtitle: node.type.charAt(0).toUpperCase() + node.type.slice(1),
        metadata: node.checked ? "Completed" : "Pending",
        nodeType: node.type,
      }));
  };

  // Get search results
  const skillTreeResults = searchSkillTreeNodes(query);
  const hasResults = skillTreeResults.length > 0;

  // Handle result selection
  const handleSelect = (result: SearchResult) => {
    navigateToItem(result);
    onClose();
  };

  // Keyboard shortcut to open search
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        // This will be handled by the parent component
      }
    };

    document.addEventListener("keydown", down);
    return () => document.removeEventListener("keydown", down);
  }, []);


  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="max-w-2xl max-h-[80vh] p-0">
        <DialogHeader className="px-6 py-4 border-b">
          <DialogTitle>Search</DialogTitle>
        </DialogHeader>

        <div className="p-6">
          <Command className="relative">
            <CommandInput
              ref={inputRef}
              placeholder="Search skill tree nodes..."
              value={query}
              onValueChange={setQuery}
              className="h-12 text-base"
            />

            <CommandList className="mt-4 max-h-96 overflow-auto">
              {!hasResults && query.trim() && (
                <CommandEmpty>No results found.</CommandEmpty>
              )}

              {skillTreeResults.length > 0 && (
                <CommandGroup heading="Skill Tree Nodes">
                  {skillTreeResults.map((result) => (
                    <CommandItem
                      key={result.id}
                      onSelect={() => handleSelect(result)}
                      className="flex items-center gap-3 p-3 cursor-pointer"
                    >
                      <Activity className="h-4 w-4 text-purple-600" />
                      <div className="flex-1 min-w-0">
                        <div className="font-medium truncate">{result.title}</div>
                        <div className="text-sm text-muted-foreground flex items-center gap-2">
                          <span>{result.subtitle}</span>
                          <span>•</span>
                          <span>{result.metadata}</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-1">
                        <Badge variant="outline" className="text-xs">
                          {result.nodeType}
                        </Badge>
                      </div>
                    </CommandItem>
                  ))}
                </CommandGroup>
              )}
            </CommandList>
          </Command>
        </div>
      </DialogContent>
    </Dialog>
  );
}
