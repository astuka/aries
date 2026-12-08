import {
  createContext,
  useContext,
  useState,
  ReactNode,
  useEffect,
  useCallback,
} from 'react';
import type { Todo } from '@/lib/types';
import { getDb, subscribeToChanges } from '@/lib/database';

interface TodosContextType {
  todos: Todo[];
  /** Returns the new id. `extra` sets any other fields (context, recurrence, priority, ...). */
  addTodo: (title: string, url?: string, urgent?: boolean, extra?: Partial<Todo>) => string;
  updateTodo: (id: string, updates: Partial<Todo>) => void;
  deleteTodo: (id: string) => void;
  /** Soft-hide (archived_at = now); the row stays in the DB. Undo with unarchiveTodo. */
  archiveTodo: (id: string) => void;
  unarchiveTodo: (todo: Todo) => void;
  removeSkillFromTodos: (skillId: string) => void;
  completeTodo: (todo: Todo) => void;
  isLoading: boolean;
}

const TodosContext = createContext<TodosContextType | undefined>(undefined);

function dbRowToTodo(row: Record<string, unknown>): Todo {
  return {
    id: String(row.id),
    title: String(row.title),
    difficulty: (row.difficulty as Todo['difficulty']) ?? null,
    priority: (row.priority as Todo['priority']) ?? null,
    skill: row.skill as string | null ?? null,
    skillId: row.skill_id as string | null ?? null,
    context: row.context as string | null ?? null,
    contextId: row.context_id as string | null ?? null,
    previousContext: row.previous_context as string | null ?? null,
    questId: row.quest_id as string | null ?? null,
    completed: Boolean(row.completed),
    atomicCompleted: Boolean(row.atomic_completed),
    dueDate: row.due_date as string | null ?? null,
    recurrence: (row.recurrence as Todo['recurrence']) ?? 'none',
    url: row.url as string | null ?? null,
    description: row.description as string | null ?? null,
    createdAt: row.created_at as string | null ?? null,
    delayedAt: row.delayed_at as string | null ?? null,
    urgent: Boolean(row.urgent),
    currentStreak: Number(row.current_streak ?? 0),
    lastStreakUpdate: row.last_streak_update as string | null ?? null,
    timesCompleted: Number(row.times_completed ?? 0),
    completedAt: row.completed_at as string | null ?? null,
  };
}

function todoToDbRow(updates: Partial<Todo>): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  if ('title' in updates) row.title = updates.title;
  if ('difficulty' in updates) row.difficulty = updates.difficulty;
  if ('priority' in updates) row.priority = updates.priority;
  if ('skill' in updates) row.skill = updates.skill;
  if ('skillId' in updates) row.skill_id = updates.skillId;
  if ('context' in updates) row.context = updates.context;
  if ('contextId' in updates) row.context_id = updates.contextId;
  if ('previousContext' in updates) row.previous_context = updates.previousContext;
  if ('questId' in updates) row.quest_id = updates.questId;
  if ('completed' in updates) row.completed = updates.completed ? 1 : 0;
  if ('atomicCompleted' in updates) row.atomic_completed = updates.atomicCompleted ? 1 : 0;
  if ('dueDate' in updates) row.due_date = updates.dueDate;
  if ('recurrence' in updates) row.recurrence = updates.recurrence;
  if ('url' in updates) row.url = updates.url;
  if ('description' in updates) row.description = updates.description;
  if ('createdAt' in updates) row.created_at = updates.createdAt;
  if ('delayedAt' in updates) row.delayed_at = updates.delayedAt;
  if ('urgent' in updates) row.urgent = updates.urgent ? 1 : 0;
  if ('currentStreak' in updates) row.current_streak = updates.currentStreak;
  if ('lastStreakUpdate' in updates) row.last_streak_update = updates.lastStreakUpdate;
  if ('timesCompleted' in updates) row.times_completed = updates.timesCompleted ?? 0;
  if ('completedAt' in updates) row.completed_at = updates.completedAt;
  return row;
}

export function TodosProvider({ children }: { children: ReactNode }) {
  const [todos, setTodos] = useState<Todo[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    async function loadTodos() {
      const db = getDb();
      try {
        const rows = await db.getAll('todos');
        setTodos(rows.filter((r) => !r.archived_at).map(dbRowToTodo)); // archived = hidden, kept in the DB
      } catch (error) {
        console.error('Failed to load todos:', error);
      } finally {
        setIsLoading(false);
      }
    }
    loadTodos();
  }, []);

  // Live sync: reload when rows change elsewhere (agents, CLI, other devices).
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsubscribe = subscribeToChanges('todos', () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(async () => {
        try {
          const rows = await getDb().getAll('todos');
          setTodos(rows.filter((r) => !r.archived_at).map(dbRowToTodo)); // archived = hidden, kept in the DB
        } catch (error) {
          console.error('Failed to refresh todos:', error);
        }
      }, 400);
    });
    return () => { if (timer) clearTimeout(timer); unsubscribe(); };
  }, []);

  const addTodo = useCallback(
    (title: string, url?: string, urgent?: boolean, extra?: Partial<Todo>) => {
      const db = getDb();
      const id = crypto.randomUUID();

      const today = new Date();
      const todayString = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate() + 1).padStart(2, '0')}`;

      const newTodo: Todo = {
        id,
        title,
        completed: false,
        difficulty: urgent ? 'medium' : null,
        priority: urgent ? 'medium' : null,
        skill: null,
        skillId: null,
        dueDate: urgent ? todayString : null,
        recurrence: 'none',
        url: url || null,
        urgent: urgent || false,
        createdAt: new Date().toISOString(),
        ...extra,
      };

      const dbRow = todoToDbRow(newTodo);
      dbRow.id = id;
      db.insert('todos', dbRow);
      setTodos(prev => [...prev, newTodo]);
      return id;
    },
    []
  );

  const updateTodo = useCallback(
    (id: string, updates: Partial<Todo>) => {
      const db = getDb();
      db.update('todos', id, todoToDbRow(updates));
      setTodos(prev =>
        prev.map(t => (t.id === id ? { ...t, ...updates } : t))
      );
    },
    []
  );

  const deleteTodo = useCallback((id: string) => {
    const db = getDb();
    db.remove('todos', id);
    setTodos(prev => prev.filter(t => t.id !== id));
  }, []);

  const archiveTodo = useCallback((id: string) => {
    getDb().update('todos', id, { archived_at: new Date().toISOString() });
    setTodos(prev => prev.filter(t => t.id !== id));
  }, []);

  const unarchiveTodo = useCallback((todo: Todo) => {
    getDb().update('todos', todo.id, { archived_at: null });
    setTodos(prev => (prev.some(t => t.id === todo.id) ? prev : [...prev, todo]));
  }, []);

  const removeSkillFromTodos = useCallback(
    (skillId: string) => {
      const db = getDb();
      todos.forEach(todo => {
        if (todo.skillId === skillId) {
          db.update('todos', todo.id, todoToDbRow({ skillId: null, difficulty: null, priority: null }));
        }
      });
      setTodos(prev =>
        prev.map(t =>
          t.skillId === skillId
            ? { ...t, skillId: null, difficulty: null, priority: null }
            : t
        )
      );
    },
    [todos]
  );

  const completeTodo = useCallback((todo: Todo) => {
    console.log(`Completing todo: ${todo.title}`);
  }, []);

  return (
    <TodosContext.Provider
      value={{ todos, addTodo, updateTodo, deleteTodo, archiveTodo, unarchiveTodo, removeSkillFromTodos, completeTodo, isLoading }}
    >
      {children}
    </TodosContext.Provider>
  );
}

export function useTodos() {
  const context = useContext(TodosContext);
  if (context === undefined) {
    throw new Error('useTodos must be used within a TodosProvider');
  }
  return context;
}
