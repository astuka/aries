import { useEffect, useRef } from 'react';
import { useTodos } from './use-todos';
import { useToast } from './use-toast';

export function useOverdueCleanup() {
  const { todos, updateTodo, isLoading } = useTodos();
  const { toast } = useToast();
  const hasRunRef = useRef(false);

  useEffect(() => {
    if (isLoading || hasRunRef.current) {
      return;
    }

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const overdueTasks = todos.filter(todo => {
      if (todo.completed) return false;
      const dueDate = todo.dueDate ? new Date(todo.dueDate) : null;
      if (!dueDate) return false;
      return dueDate < today;
    });

    if (overdueTasks.length > 0) {
      const todayISO = new Date().toISOString();
      overdueTasks.forEach(todo => {
        updateTodo(todo.id, { dueDate: todayISO });
      });

      toast({
        title: 'Overdue Tasks Restored',
        description: `Moved ${overdueTasks.length} overdue tasks to today.`,
      });
    }

    hasRunRef.current = true;
  }, [todos, updateTodo, toast, isLoading]);
}
