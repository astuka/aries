import {
  createContext,
  useContext,
  useState,
  ReactNode,
  useEffect,
  useCallback,
} from 'react';
import type { ActivityLog, TimeRange } from '@/lib/types';
import { getDb } from '@/lib/database';

interface ActivityLogContextType {
  activityLogs: ActivityLog[];
  logActivity: (activity: Omit<ActivityLog, 'id'>) => void;
  getFilteredLogs: (timeRange: TimeRange) => ActivityLog[];
  isLoading: boolean;
}

const ActivityLogContext = createContext<ActivityLogContextType | undefined>(undefined);

function dbRowToActivityLog(row: Record<string, unknown>): ActivityLog {
  return {
    id: String(row.id),
    type: row.type as ActivityLog['type'],
    action: row.action as ActivityLog['action'],
    timestamp: String(row.timestamp),
    goldChange: Number(row.gold_change ?? 0),
    xpChange: Number(row.xp_change ?? 0),
    skillId: row.skill_id as string | null ?? null,
    difficulty: (row.difficulty as ActivityLog['difficulty']) ?? null,
    metadata: row.metadata ? JSON.parse(String(row.metadata)) : undefined,
  };
}

export function ActivityLogProvider({ children }: { children: ReactNode }) {
  const [activityLogs, setActivityLogs] = useState<ActivityLog[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    async function loadLogs() {
      const db = getDb();
      try {
        const rows = await db.getAll('activity_logs');
        setActivityLogs(rows.map(dbRowToActivityLog));
      } catch (error) {
        console.error('Failed to load activity logs:', error);
      } finally {
        setIsLoading(false);
      }
    }
    loadLogs();
  }, []);

  const logActivity = useCallback(
    (activity: Omit<ActivityLog, 'id'>) => {
      const db = getDb();
      const id = crypto.randomUUID();

      const dbRow: Record<string, unknown> = {
        id,
        type: activity.type,
        action: activity.action,
        timestamp: activity.timestamp,
        gold_change: activity.goldChange,
        xp_change: activity.xpChange,
        skill_id: activity.skillId ?? null,
        difficulty: activity.difficulty ?? null,
        metadata: activity.metadata ? JSON.stringify(activity.metadata) : null,
      };

      db.insert('activity_logs', dbRow);
      setActivityLogs(prev => [...prev, { ...activity, id }]);
    },
    []
  );

  const getFilteredLogs = useCallback(
    (timeRange: TimeRange): ActivityLog[] => {
      const now = new Date();
      let cutoffDate: Date;

      switch (timeRange) {
        case '7days':
          cutoffDate = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
          break;
        case '30days':
          cutoffDate = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
          break;
        case 'all':
          return activityLogs;
        default:
          return activityLogs;
      }

      return activityLogs.filter(log => {
        const logDate = new Date(log.timestamp);
        return logDate >= cutoffDate;
      });
    },
    [activityLogs]
  );

  return (
    <ActivityLogContext.Provider value={{ activityLogs, logActivity, getFilteredLogs, isLoading }}>
      {children}
    </ActivityLogContext.Provider>
  );
}

export function useActivityLog() {
  const context = useContext(ActivityLogContext);
  if (context === undefined) {
    throw new Error('useActivityLog must be used within an ActivityLogProvider');
  }
  return context;
}
