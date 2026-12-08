import {
  createContext,
  useContext,
  useState,
  ReactNode,
  useEffect,
  useCallback,
} from 'react';
import type { Habit } from '@/lib/types';
import { getDb } from '@/lib/database';

interface HabitsContextType {
  habits: Habit[];
  addHabit: (newHabit: Omit<Habit, 'id'>) => void;
  updateHabit: (id: string, updates: Partial<Habit>) => void;
  deleteHabit: (id: string) => void;
  isLoading: boolean;
}

const HabitsContext = createContext<HabitsContextType | undefined>(undefined);

function dbRowToHabit(row: Record<string, unknown>): Habit {
  return {
    id: String(row.id),
    description: String(row.description),
    difficulty: (row.difficulty as Habit['difficulty']) ?? 'medium',
    skill: row.skill as string | null ?? null,
    skillId: row.skill_id as string | null ?? null,
    lastCompletedAt: row.last_completed_at as string | null ?? null,
  };
}

function habitToDbRow(data: Partial<Habit>): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  if ('description' in data) row.description = data.description;
  if ('difficulty' in data) row.difficulty = data.difficulty;
  if ('skill' in data) row.skill = data.skill;
  if ('skillId' in data) row.skill_id = data.skillId;
  if ('lastCompletedAt' in data) row.last_completed_at = data.lastCompletedAt;
  return row;
}

export function HabitsProvider({ children }: { children: ReactNode }) {
  const [habits, setHabits] = useState<Habit[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    async function loadHabits() {
      const db = getDb();
      try {
        const rows = await db.getAll('habits');
        setHabits(rows.map(dbRowToHabit));
      } catch (error) {
        console.error('Failed to load habits:', error);
      } finally {
        setIsLoading(false);
      }
    }
    loadHabits();
  }, []);

  const addHabit = useCallback((newHabit: Omit<Habit, 'id'>) => {
    const db = getDb();
    const id = crypto.randomUUID();
    const habit: Habit = { ...newHabit, id };

    const dbRow = habitToDbRow(habit);
    dbRow.id = id;
    dbRow.description = habit.description;
    dbRow.difficulty = habit.difficulty;
    db.insert('habits', dbRow);
    setHabits(prev => [...prev, habit]);
  }, []);

  const updateHabit = useCallback((id: string, updates: Partial<Habit>) => {
    const db = getDb();
    db.update('habits', id, habitToDbRow(updates));
    setHabits(prev => prev.map(h => (h.id === id ? { ...h, ...updates } : h)));
  }, []);

  const deleteHabit = useCallback((id: string) => {
    const db = getDb();
    db.remove('habits', id);
    setHabits(prev => prev.filter(h => h.id !== id));
  }, []);

  return (
    <HabitsContext.Provider value={{ habits, addHabit, updateHabit, deleteHabit, isLoading }}>
      {children}
    </HabitsContext.Provider>
  );
}

export function useHabits() {
  const context = useContext(HabitsContext);
  if (context === undefined) {
    throw new Error('useHabits must be used within a HabitsProvider');
  }
  return context;
}
