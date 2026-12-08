import { useRouter } from '@/lib/navigation';
import { useCallback } from "react";
import { isToday } from "date-fns";
import type { Todo } from "@/lib/types";

interface SearchResult {
  id: string;
  type: "todo" | "skillTreeNode";
  title: string;
  subtitle?: string;
  metadata?: string;
  priority?: "low" | "medium" | "high";
  difficulty?: "easy" | "medium" | "hard";
  dueDate?: string;
  nodeType?: "task" | "routine" | "habit" | "skill" | "goal";
}

export function useSearchNavigation() {
  const router = useRouter();

  const determineTodoTab = useCallback((todo: Partial<Todo>): string => {
    // Always go to the "all" tab for todos from search
    // This ensures todos are always visible regardless of their completion status
    return "all";
  }, []);

  const navigateToItem = useCallback((result: SearchResult) => {
    const baseUrl = "/dashboard";
    
    switch (result.type) {
      case "skillTreeNode":
        // Navigate to skill tree with node highlight query param
        router.push(`${baseUrl}?highlightNode=${result.id}`);
        break;
        
      default:
        console.warn("Unknown search result type:", result.type);
    }
  }, [router]);

  return {
    navigateToItem,
    determineTodoTab,
  };
}
