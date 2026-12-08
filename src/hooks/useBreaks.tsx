import {
  createContext,
  useContext,
  useState,
  ReactNode,
  useEffect,
  useCallback,
} from 'react';
import type { BreakActivity } from '@/lib/types';
import { getDb } from '@/lib/database';
import { useUser } from './use-user';
import { BREAK_COSTS } from '@/lib/constants';

interface BreaksContextType {
  breaks: BreakActivity[];
  addBreak: (description: string, time: 'short' | 'medium' | 'long', url?: string) => void;
  updateBreak: (id: string, updates: Partial<BreakActivity>) => void;
  deleteBreak: (id: string) => void;
  takeBreak: (cost: number) => void;
  isLoading: boolean;
}

const BreaksContext = createContext<BreaksContextType | undefined>(undefined);

function dbRowToBreak(row: Record<string, unknown>): BreakActivity {
  return {
    id: String(row.id),
    description: String(row.description),
    time: row.time as BreakActivity['time'],
    cost: Number(row.cost),
    url: row.url as string | null ?? null,
  };
}

export function BreaksProvider({ children }: { children: ReactNode }) {
  const [breaks, setBreaks] = useState<BreakActivity[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const { updateGold } = useUser();

  useEffect(() => {
    async function loadBreaks() {
      const db = getDb();
      try {
        const rows = await db.getAll('break_activities');
        setBreaks(rows.map(dbRowToBreak));
      } catch (error) {
        console.error('Failed to load breaks:', error);
      } finally {
        setIsLoading(false);
      }
    }
    loadBreaks();
  }, []);

  const addBreak = useCallback(
    (description: string, time: 'short' | 'medium' | 'long', url?: string) => {
      const db = getDb();
      const id = crypto.randomUUID();
      const newBreak: BreakActivity = {
        id,
        description,
        time,
        cost: BREAK_COSTS[time],
        url: url || null,
      };

      db.insert('break_activities', {
        id,
        description,
        time,
        cost: BREAK_COSTS[time],
        url: url || null,
      });
      setBreaks(prev => [...prev, newBreak]);
    },
    []
  );

  const updateBreak = useCallback((id: string, updates: Partial<BreakActivity>) => {
    const db = getDb();
    db.update('break_activities', id, updates as Record<string, unknown>);
    setBreaks(prev => prev.map(b => (b.id === id ? { ...b, ...updates } : b)));
  }, []);

  const deleteBreak = useCallback((id: string) => {
    const db = getDb();
    db.remove('break_activities', id);
    setBreaks(prev => prev.filter(b => b.id !== id));
  }, []);

  const takeBreak = useCallback(
    (cost: number) => {
      updateGold(-cost);
    },
    [updateGold]
  );

  return (
    <BreaksContext.Provider value={{ breaks, addBreak, updateBreak, deleteBreak, takeBreak, isLoading }}>
      {children}
    </BreaksContext.Provider>
  );
}

export function useBreaks() {
  const context = useContext(BreaksContext);
  if (context === undefined) {
    throw new Error('useBreaks must be used within a BreaksProvider');
  }
  return context;
}
