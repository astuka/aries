import {
  createContext,
  useContext,
  useState,
  ReactNode,
  useEffect,
  useCallback,
} from 'react';
import type { DailyQuestion, DailyNote, LifeCompass } from '@/lib/types';
import { getDb } from '@/lib/database';

interface DailyNotesContextType {
  questions: DailyQuestion[];
  notes: DailyNote[];
  compass: LifeCompass | null;
  addQuestion: (question: string) => void;
  deleteQuestion: (id: string) => void;
  addNote: (question: string, answer: string) => void;
  deleteAllNotes: () => void;
  saveCompass: (summary: string, notesCount: number) => void;
  getTodaysNotes: () => DailyNote[];
  hasCompletedToday: () => boolean;
  isLoading: boolean;
}

const DailyNotesContext = createContext<DailyNotesContextType | undefined>(undefined);

function dbRowToQuestion(row: Record<string, unknown>): DailyQuestion {
  return {
    id: String(row.id),
    question: String(row.question),
    createdAt: String(row.created_at),
  };
}

function dbRowToNote(row: Record<string, unknown>): DailyNote {
  return {
    id: String(row.id),
    question: String(row.question),
    answer: String(row.answer),
    date: String(row.date),
    timestamp: String(row.timestamp),
  };
}

function dbRowToCompass(row: Record<string, unknown>): LifeCompass {
  return {
    id: String(row.id),
    summary: String(row.summary),
    createdAt: String(row.created_at),
    notesCount: Number(row.notes_count ?? 0),
  };
}

export function DailyNotesProvider({ children }: { children: ReactNode }) {
  const [questions, setQuestions] = useState<DailyQuestion[]>([]);
  const [notes, setNotes] = useState<DailyNote[]>([]);
  const [compass, setCompass] = useState<LifeCompass | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    async function loadData() {
      const db = getDb();
      try {
        const [questionRows, noteRows, compassRows] = await Promise.all([
          db.getAll('daily_questions'),
          db.getAll('daily_notes'),
          db.getAll('life_compass'),
        ]);
        setQuestions(questionRows.map(dbRowToQuestion));
        setNotes(noteRows.map(dbRowToNote));

        if (compassRows.length > 0) {
          const compassItems = compassRows.map(dbRowToCompass);
          compassItems.sort((a, b) =>
            new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
          );
          setCompass(compassItems[0]);
        }
      } catch (error) {
        console.error('Failed to load daily notes:', error);
      } finally {
        setIsLoading(false);
      }
    }
    loadData();
  }, []);

  const addQuestion = useCallback((question: string) => {
    const db = getDb();
    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();

    db.insert('daily_questions', { id, question, created_at: createdAt });
    setQuestions(prev => [...prev, { id, question, createdAt }]);
  }, []);

  const deleteQuestion = useCallback((id: string) => {
    const db = getDb();
    db.remove('daily_questions', id);
    setQuestions(prev => prev.filter(q => q.id !== id));
  }, []);

  const addNote = useCallback((question: string, answer: string) => {
    const db = getDb();
    const id = crypto.randomUUID();
    const today = new Date();
    const todayString = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    const timestamp = new Date().toISOString();

    db.insert('daily_notes', { id, question, answer, date: todayString, timestamp });
    setNotes(prev => [...prev, { id, question, answer, date: todayString, timestamp }]);
  }, []);

  const getTodaysNotes = useCallback(() => {
    const today = new Date();
    const todayString = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    return notes.filter(note => note.date === todayString);
  }, [notes]);

  const deleteAllNotes = useCallback(() => {
    const db = getDb();
    notes.forEach(note => {
      db.remove('daily_notes', note.id);
    });
    setNotes([]);
  }, [notes]);

  const saveCompass = useCallback((summary: string, notesCount: number) => {
    const db = getDb();
    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();

    db.insert('life_compass', { id, summary, created_at: createdAt, notes_count: notesCount });
    setCompass({ id, summary, createdAt, notesCount });
  }, []);

  const hasCompletedToday = useCallback(() => {
    const todaysNotes = getTodaysNotes();
    return todaysNotes.length > 0;
  }, [getTodaysNotes]);

  return (
    <DailyNotesContext.Provider
      value={{
        questions,
        notes,
        compass,
        addQuestion,
        deleteQuestion,
        addNote,
        deleteAllNotes,
        saveCompass,
        getTodaysNotes,
        hasCompletedToday,
        isLoading,
      }}
    >
      {children}
    </DailyNotesContext.Provider>
  );
}

export function useDailyNotes() {
  const context = useContext(DailyNotesContext);
  if (context === undefined) {
    throw new Error('useDailyNotes must be used within a DailyNotesProvider');
  }
  return context;
}
