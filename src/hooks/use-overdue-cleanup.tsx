import { useEffect, useRef } from 'react';
import { useTodos } from './use-todos';
import { useToast } from './use-toast';
import { isRepeatable } from '@/lib/recurrence';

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
      if (isRepeatable(todo.recurrence)) return false; // do-anytime cards are never overdue
      const dueDate = todo.dueDate ? new Date(todo.dueDate) : null;
      if (!dueDate) return false;
      return dueDate < today;
    });

    if (overdueTasks.length > 0) {
      overdueTasks.forEach(todo => {
        // Move to today, keeping the task's own time of day (if it has one).
        const due = new Date(todo.dueDate!);
        const moved = new Date();
        moved.setHours(due.getHours(), due.getMinutes(), 0, 0);
        updateTodo(todo.id, { dueDate: moved.toISOString() });
      });

      toast({
        title: 'Overdue Tasks Restored',
        description: `Moved ${overdueTasks.length} overdue tasks to today.`,
      });
    }

    hasRunRef.current = true;
  }, [todos, updateTodo, toast, isLoading]);
}
