
import { useState, Suspense } from "react";
import { useTodos } from "@/hooks/use-todos";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Todo, Context } from "@/lib/types";
import { useUser } from "@/hooks/use-user";
import { Button } from "../ui/button";
import { Settings, Target } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { ContextOrderModal } from "./context-order-modal";
import { isToday } from 'date-fns';
import { useSearchParams } from '@/lib/navigation';
import { Loader } from "../ui/loader";
import { TodoItem } from './shared';

const getTodayTodos = (todos: Todo[]) => {
    const today = new Date();
    return todos
        .filter(todo => {
            if (!todo.dueDate) return false;
            const todoDate = new Date(todo.dueDate);
            return isToday(todoDate);
        })
        .sort((a, b) => {
            if (a.completed !== b.completed) {
                return a.completed ? 1 : -1;
            }
            const priorityOrder = { high: 1, medium: 2, low: 3 };
            return (priorityOrder[a.priority!] || 4) - (priorityOrder[b.priority!] || 4);
        });
}

const groupTodosByContext = (todos: Todo[], contexts: Context[], generalContextOrder: number = 0) => {
    const grouped: { [key: string]: Todo[] } = {};
    
    todos.forEach(todo => {
        const contextName = todo.context || 'General Context';
        if (!grouped[contextName]) {
            grouped[contextName] = [];
        }
        grouped[contextName].push(todo);
    });
    
    // Create a map of context names to their order
    const contextOrderMap = new Map<string, number>();
    contextOrderMap.set('General Context', generalContextOrder);
    
    contexts.forEach(context => {
        contextOrderMap.set(context.name, context.order ?? 999);
    });
    
    // Sort the grouped object by context order, with delay context always at the end
    const sortedEntries = Object.entries(grouped).sort(([a], [b]) => {
        // Delay context always goes to the end
        if (a === 'Delay') return 1;
        if (b === 'Delay') return -1;
        
        const orderA = contextOrderMap.get(a) ?? 999;
        const orderB = contextOrderMap.get(b) ?? 999;
        return orderA - orderB;
    });
    
    // Convert back to object with sorted order
    const sortedGrouped: { [key: string]: Todo[] } = {};
    sortedEntries.forEach(([contextName, todos]) => {
        // For delay context, sort by delayedAt timestamp (most recent delay at bottom)
        if (contextName === 'Delay') {
            sortedGrouped[contextName] = todos.sort((a, b) => {
                if (a.completed !== b.completed) {
                    return a.completed ? 1 : -1;
                }
                // Sort by delayedAt timestamp, with null/undefined values first
                if (!a.delayedAt && !b.delayedAt) return 0;
                if (!a.delayedAt) return -1;
                if (!b.delayedAt) return 1;
                return new Date(a.delayedAt).getTime() - new Date(b.delayedAt).getTime();
            });
        } else {
            // For other contexts, sort by priority, then alphabetically
            sortedGrouped[contextName] = todos.sort((a, b) => {
                if (a.completed !== b.completed) {
                    return a.completed ? 1 : -1;
                }
                const priorityOrder = { high: 1, medium: 2, low: 3 };
                const priorityDiff = (priorityOrder[a.priority!] || 4) - (priorityOrder[b.priority!] || 4);
                if (priorityDiff !== 0) {
                    return priorityDiff;
                }
                // If priorities are the same, sort alphabetically by title
                return a.title.localeCompare(b.title);
            });
        }
    });
    
    return sortedGrouped;
}

function TodayTabContent() {
    const { todos } = useTodos();
    const { user, contexts } = useUser();
    const searchParams = useSearchParams();
    const [expandedDescriptions, setExpandedDescriptions] = useState<Set<string>>(new Set());
    const [contextOrderModalOpen, setContextOrderModalOpen] = useState(false);
    const [focusMode, setFocusMode] = useState(true);

    const todayTodos = getTodayTodos(todos);
    const groupedTodos = groupTodosByContext(todayTodos, contexts, user.generalContextOrder ?? 0);

    // Get the highest priority todo for focus mode using combined priority logic
    const getHighestPriorityTodo = () => {
        if (todayTodos.length === 0) return null;
        
        // Filter out completed todos first
        const incompleteTodos = todayTodos.filter(todo => !todo.completed);
        if (incompleteTodos.length === 0) return null;
        
        // Group incomplete todos by context (same logic as groupTodosByContext)
        const grouped: { [key: string]: Todo[] } = {};
        incompleteTodos.forEach(todo => {
            const contextName = todo.context || 'General Context';
            if (!grouped[contextName]) {
                grouped[contextName] = [];
            }
            grouped[contextName].push(todo);
        });
        
        // Create a map of context names to their order
        const contextOrderMap = new Map<string, number>();
        contextOrderMap.set('General Context', user.generalContextOrder ?? 0);
        
        contexts.forEach(context => {
            contextOrderMap.set(context.name, context.order ?? 999);
        });
        
        // Sort contexts by order, with delay context always at the end
        const sortedContexts = Object.keys(grouped).sort((a, b) => {
            // Delay context always goes to the end
            if (a === 'Delay') return 1;
            if (b === 'Delay') return -1;
            
            const orderA = contextOrderMap.get(a) ?? 999;
            const orderB = contextOrderMap.get(b) ?? 999;
            return orderA - orderB;
        });
        
        // Find the first context that has incomplete todos
        for (const contextName of sortedContexts) {
            const contextTodos = grouped[contextName];
            if (contextTodos.length > 0) {
                // For delay context, return the oldest delayed task (first in delay queue)
                if (contextName === 'Delay') {
                    return contextTodos.sort((a, b) => {
                        // Sort by delayedAt timestamp, with null/undefined values first
                        if (!a.delayedAt && !b.delayedAt) return 0;
                        if (!a.delayedAt) return -1;
                        if (!b.delayedAt) return 1;
                        return new Date(a.delayedAt).getTime() - new Date(b.delayedAt).getTime();
                    })[0];
                } else {
                    // For other contexts, return the highest priority task (with alphabetical tiebreaker)
                    const priorityOrder = { high: 1, medium: 2, low: 3 };
                    return contextTodos.sort((a, b) => {
                        const priorityDiff = (priorityOrder[a.priority!] || 4) - (priorityOrder[b.priority!] || 4);
                        if (priorityDiff !== 0) {
                            return priorityDiff;
                        }
                        // If priorities are the same, sort alphabetically by title
                        return a.title.localeCompare(b.title);
                    })[0];
                }
            }
        }
        
        return null;
    };

    const highestPriorityTodo = getHighestPriorityTodo();

    const toggleDescription = (todoId: string) => {
        setExpandedDescriptions(prev => {
            const newSet = new Set(prev);
            if (newSet.has(todoId)) {
                newSet.delete(todoId);
            } else {
                newSet.add(todoId);
            }
            return newSet;
        });
    };

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <CardTitle>Today's Quests</CardTitle>
            <CardDescription>
              Your tasks for today, sorted by priority.
            </CardDescription>
          </div>
          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3">
            <div className="flex items-center gap-2">
              <Target className="h-4 w-4" />
              <span className="text-sm font-medium">Focus Mode</span>
              <Switch
                checked={focusMode}
                onCheckedChange={setFocusMode}
              />
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setContextOrderModalOpen(true)}
              className="flex items-center gap-2 w-full sm:w-auto"
            >
              <Settings className="h-4 w-4" />
              Context Order
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-6">
        {Object.keys(groupedTodos).length === 0 ? (
          <div className="flex items-center justify-center h-24">
            <p className="text-muted-foreground">No quests for today. Add some from the Inbox!</p>
          </div>
        ) : focusMode && highestPriorityTodo ? (
          // Focus mode: show only the highest priority todo
          <div className="space-y-3">
            <div className="flex items-center gap-2 mb-4">
              <Target className="h-5 w-5 text-primary" />
              <h3 className="text-lg font-semibold text-foreground">
                Focus: {highestPriorityTodo.title}
              </h3>
            </div>
            <div className="space-y-3">
              <TodoItem
                key={highestPriorityTodo.id}
                todo={highestPriorityTodo}
                isHighlighted={searchParams.get('highlight') === `todo-${highestPriorityTodo.id}`}
                isDescriptionExpanded={expandedDescriptions.has(highestPriorityTodo.id)}
                onToggleDescription={toggleDescription}
                dateLabel="Today"
                highlightRef={(el) => {
                  if (searchParams.get('highlight') === `todo-${highestPriorityTodo.id}` && el) {
                    setTimeout(() => {
                      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    }, 100);
                  }
                }}
              />
            </div>
          </div>
        ) : (
          // Normal mode: show all todos grouped by context
          Object.entries(groupedTodos).map(([contextName, contextTodos]) => (
            <div key={contextName} className="space-y-3">
              <h3 className="text-lg font-semibold text-foreground border-b pb-2">
                {contextName}
              </h3>
              <div className="space-y-3">
                {contextTodos.map(todo => {
                  const highlightParam = searchParams.get('highlight');
                  const isHighlighted = highlightParam === `todo-${todo.id}`;
                  const isDescriptionExpanded = expandedDescriptions.has(todo.id);
                  
                  return (
                    <TodoItem
                      key={todo.id}
                      todo={todo}
                      isHighlighted={isHighlighted}
                      isDescriptionExpanded={isDescriptionExpanded}
                      onToggleDescription={toggleDescription}
                      dateLabel="Today"
                      highlightRef={(el) => {
                        if (isHighlighted && el) {
                          setTimeout(() => {
                            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                          }, 100);
                        }
                      }}
                    />
                  );
                })}
              </div>
            </div>
          ))
        )}
      </CardContent>
      <ContextOrderModal 
        open={contextOrderModalOpen} 
        onOpenChange={setContextOrderModalOpen}
        generalContextOrder={user.generalContextOrder}
      />
    </Card>
  );
}

export function TodayTab() {
    return (
        <Suspense fallback={<div className="flex h-full w-full items-center justify-center pt-10"><Loader /></div>}>
            <TodayTabContent />
        </Suspense>
    );
}
