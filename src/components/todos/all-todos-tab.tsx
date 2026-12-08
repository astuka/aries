

import { useState, Suspense } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useTodos } from '@/hooks/use-todos';
import type { Todo } from '@/lib/types';
import { useSearchParams } from '@/lib/navigation';
import { Loader } from '../ui/loader';
import { TodoItem } from './shared';

function AllTodosTabContent() {
  const { todos } = useTodos();
  const searchParams = useSearchParams();
  const [expandedDescriptions, setExpandedDescriptions] = useState<Set<string>>(new Set());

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

  if (todos.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>No Todos</CardTitle>
          <CardDescription>
            You don't have any todos yet. Create some in the Inbox tab!
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  // Sort todos alphabetically by title
  const sortedTodos = [...todos].sort((a, b) => a.title.localeCompare(b.title));

  return (
    <Card>
      <CardHeader>
        <CardTitle>All Todos</CardTitle>
        <CardDescription>
          View and manage all your todos, sorted alphabetically.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {sortedTodos.map(todo => {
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
      </CardContent>
    </Card>
  );
}

export function AllTodosTab() {
    return (
        <Suspense fallback={<div className="flex h-full w-full items-center justify-center pt-10"><Loader /></div>}>
            <AllTodosTabContent />
        </Suspense>
    )
}
