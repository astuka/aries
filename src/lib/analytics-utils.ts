import type { ActivityLog, AnalyticsData, TimeRange } from '@/lib/types';

// Helper function to group dates based on time range
export function groupDateByTimeRange(date: Date, timeRange: TimeRange): string {
  const year = date.getFullYear();
  const month = date.getMonth() + 1;
  const day = date.getDate();

  switch (timeRange) {
    case '7days':
      return `${month}/${day}`;
    case '30days':
      // Group by week
      const weekStart = new Date(date);
      weekStart.setDate(date.getDate() - date.getDay());
      return `Week of ${weekStart.getMonth() + 1}/${weekStart.getDate()}`;
    case 'all':
      return `${year}-${month.toString().padStart(2, '0')}`;
    default:
      return `${month}/${day}`;
  }
}



// Process gold earned/spent over time
export function processGoldOverTime(
  activityLogs: ActivityLog[],
  timeRange: TimeRange
): AnalyticsData['goldOverTime'] {
  const goldMap = new Map<string, { earned: number; spent: number }>();

  activityLogs.forEach(log => {
    const date = groupDateByTimeRange(new Date(log.timestamp), timeRange);
    const current = goldMap.get(date) || { earned: 0, spent: 0 };

    if (log.goldChange > 0) {
      current.earned += log.goldChange;
    } else {
      current.spent += Math.abs(log.goldChange);
    }

    goldMap.set(date, current);
  });

  // Convert to array format
  const result: AnalyticsData['goldOverTime'] = [];
  goldMap.forEach((data, date) => {
    result.push({
      date,
      goldEarned: data.earned,
      goldSpent: data.spent,
      netGold: data.earned - data.spent
    });
  });

  return result.sort((a, b) => a.date.localeCompare(b.date));
}

// Process gold net score over time (earned - spent)
export function processGoldNetScore(
  activityLogs: ActivityLog[],
  timeRange: TimeRange
): Array<{
  date: string;
  netScore: number;
  earned: number;
  spent: number;
}> {
  const goldMap = new Map<string, { earned: number; spent: number }>();

  activityLogs.forEach(log => {
    const date = groupDateByTimeRange(new Date(log.timestamp), timeRange);
    const current = goldMap.get(date) || { earned: 0, spent: 0 };

    if (log.goldChange > 0) {
      current.earned += log.goldChange;
    } else {
      current.spent += Math.abs(log.goldChange);
    }

    goldMap.set(date, current);
  });

  // Convert to array format with net score
  const result: Array<{ date: string; netScore: number; earned: number; spent: number }> = [];
  goldMap.forEach((data, date) => {
    result.push({
      date,
      netScore: data.earned - data.spent,
      earned: data.earned,
      spent: data.spent
    });
  });

  return result.sort((a, b) => a.date.localeCompare(b.date));
}

// Process habit completion frequency
export function processHabitFrequency(
  activityLogs: ActivityLog[]
): AnalyticsData['habitFrequency'] {
  const habitMap = new Map<string, { description: string; completions: number }>();

  activityLogs
    .filter(log => log.type === 'habit' && log.action === 'completed')
    .forEach(log => {
      const habitId = log.metadata?.habitDescription || 'Unknown Habit';
      const current = habitMap.get(habitId) || { description: habitId, completions: 0 };
      current.completions += 1;
      habitMap.set(habitId, current);
    });

  // Convert to array format
  const result: AnalyticsData['habitFrequency'] = [];
  habitMap.forEach((data, habitId) => {
    result.push({
      habitId,
      habitDescription: data.description,
      completions: data.completions
    });
  });

  return result.sort((a, b) => b.completions - a.completions);
}

// Process task completion vs punted over time
export function processTaskCompletionVsPunted(
  activityLogs: ActivityLog[],
  timeRange: TimeRange
): Array<{
  date: string;
  completed: number;
  punted: number;
}> {
  const taskMap = new Map<string, { completed: number; punted: number }>();

  activityLogs
    .filter(log => log.type === 'todo' && (log.action === 'completed' || log.action === 'punted'))
    .forEach(log => {
      const date = groupDateByTimeRange(new Date(log.timestamp), timeRange);
      const current = taskMap.get(date) || { completed: 0, punted: 0 };

      if (log.action === 'completed') {
        current.completed += 1;
      } else if (log.action === 'punted') {
        current.punted += 1;
      }

      taskMap.set(date, current);
    });

  // Convert to array format
  const result: Array<{ date: string; completed: number; punted: number }> = [];
  taskMap.forEach((data, date) => {
    result.push({
      date,
      completed: data.completed,
      punted: data.punted
    });
  });

  return result.sort((a, b) => a.date.localeCompare(b.date));
}

// Process task completion net score over time (completed - punted)
export function processTaskCompletionNetScore(
  activityLogs: ActivityLog[],
  timeRange: TimeRange
): Array<{
  date: string;
  netScore: number;
  completed: number;
  punted: number;
}> {
  const taskMap = new Map<string, { completed: number; punted: number }>();

  activityLogs
    .filter(log => log.type === 'todo' && (log.action === 'completed' || log.action === 'punted'))
    .forEach(log => {
      const date = groupDateByTimeRange(new Date(log.timestamp), timeRange);
      const current = taskMap.get(date) || { completed: 0, punted: 0 };

      if (log.action === 'completed') {
        current.completed += 1;
      } else if (log.action === 'punted') {
        current.punted += 1;
      }

      taskMap.set(date, current);
    });

  // Convert to array format with net score
  const result: Array<{ date: string; netScore: number; completed: number; punted: number }> = [];
  taskMap.forEach((data, date) => {
    result.push({
      date,
      netScore: data.completed - data.punted,
      completed: data.completed,
      punted: data.punted
    });
  });

  return result.sort((a, b) => a.date.localeCompare(b.date));
}

// Process break usage patterns
export function processBreakUsage(
  activityLogs: ActivityLog[]
): Array<{
  breakType: string;
  count: number;
  totalGoldSpent: number;
}> {
  const breakMap = new Map<string, { count: number; totalGoldSpent: number }>();

  activityLogs
    .filter(log => log.type === 'break' && log.action === 'taken')
    .forEach(log => {
      // Separate health potions from regular breaks
      const isHealthPotion = log.metadata?.breakDescription === 'Health Potion';
      const breakType = isHealthPotion ? 'health_potion' : (log.metadata?.breakTime || 'unknown');

      const current = breakMap.get(breakType) || { count: 0, totalGoldSpent: 0 };
      current.count += 1;
      current.totalGoldSpent += Math.abs(log.goldChange);
      breakMap.set(breakType, current);
    });

  // Convert to array format
  const result: Array<{ breakType: string; count: number; totalGoldSpent: number }> = [];
  breakMap.forEach((data, breakType) => {
    result.push({
      breakType,
      count: data.count,
      totalGoldSpent: data.totalGoldSpent
    });
  });

  return result.sort((a, b) => b.count - a.count);
}


