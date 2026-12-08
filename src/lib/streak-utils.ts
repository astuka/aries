import { Todo, ActivityLog } from './types';
import { addDays, addWeeks, addMonths, isSameDay, isAfter, isBefore, parseISO } from 'date-fns';
import { STREAK_CONFIG } from './constants';

/**
 * Calculate the current streak for a recurring todo based on activity logs
 * @param todo - The todo to calculate streak for
 * @param activityLogs - All activity logs for the user
 * @returns The current streak (positive for completion streaks, negative for punt streaks)
 */
export function calculateTodoStreak(todo: Todo, activityLogs: ActivityLog[]): number {
  if (!todo.recurrence || todo.recurrence === 'none') {
    return 0; // No streak for non-recurring todos
  }

  // Filter logs for this specific todo by title (since todos with same title are considered the same recurring task)
  const todoLogs = activityLogs.filter(log => 
    log.type === 'todo' && 
    log.metadata?.todoTitle === todo.title &&
    (log.action === 'completed' || log.action === 'punted')
  );

  if (todoLogs.length === 0) {
    return 0; // No activity yet
  }

  // Sort logs by timestamp (most recent first)
  const sortedLogs = todoLogs.sort((a, b) => 
    new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
  );

  const mostRecentLog = sortedLogs[0];
  const mostRecentAction = mostRecentLog.action;
  const mostRecentDate = parseISO(mostRecentLog.timestamp);

  // Start from the most recent activity and work backwards
  let streak = 0;
  let currentDate = new Date(mostRecentDate);
  let currentAction = mostRecentAction;
  let logIndex = 0;

  while (logIndex < sortedLogs.length) {
    const log = sortedLogs[logIndex];
    const logDate = parseISO(log.timestamp);
    
    // Check if this log matches the current expected date and action
    if (isSameDay(logDate, currentDate) && log.action === currentAction) {
      streak += currentAction === 'completed' ? 1 : -1;
      
      // Move to the previous expected date
      switch (todo.recurrence) {
        case 'daily':
          currentDate = addDays(currentDate, -1);
          break;
        case 'weekly':
          currentDate = addWeeks(currentDate, -1);
          break;
        case 'monthly':
          currentDate = addMonths(currentDate, -1);
          break;
      }
      
      // Move to next log
      logIndex++;
    } else {
      // Check if we have a log for this date with the opposite action
      const oppositeAction = currentAction === 'completed' ? 'punted' : 'completed';
      const oppositeLog = sortedLogs.find(l => 
        isSameDay(parseISO(l.timestamp), currentDate) && l.action === oppositeAction
      );
      
      if (oppositeLog) {
        // Streak is broken, stop counting
        break;
      } else {
        // No activity for this date, streak is broken
        break;
      }
    }
  }

  return streak;
}

/**
 * Update a todo's streak based on the latest activity
 * @param todo - The todo to update
 * @param activityLogs - All activity logs for the user
 * @returns Updated todo with current streak
 */
export function updateTodoStreak(todo: Todo, activityLogs: ActivityLog[]): Todo {
  const currentStreak = calculateTodoStreak(todo, activityLogs);
  return {
    ...todo,
    currentStreak,
    lastStreakUpdate: new Date().toISOString()
  };
}

/**
 * Get streak display text for UI
 * @param streak - The streak number
 * @returns Formatted streak text
 */
export function getStreakDisplayText(streak: number): string {
  if (streak === 0) return '';
  if (streak > 0) return `+${streak}`;
  return streak.toString(); // Negative numbers already have the minus sign
}

/**
 * Get streak color class for UI styling
 * @param streak - The streak number
 * @returns CSS class for streak styling
 */
export function getStreakColorClass(streak: number): string {
  if (streak === 0) return 'text-muted-foreground';
  if (streak > 0) return 'text-green-600'; // Positive streak (completions)
  return 'text-red-600'; // Negative streak (punts)
}

/**
 * Calculate gold bonus based on completion streak
 * @param baseGold - Base gold amount
 * @param streak - Current completion streak
 * @returns Modified gold amount with streak bonus
 */
export function calculateStreakGoldBonus(baseGold: number, streak: number): number {
  if (streak <= 0) return baseGold;
  
  // Apply compound bonus: 1.1^streak
  const multiplier = Math.pow(STREAK_CONFIG.completion_gold_multiplier, streak);
  return Math.round(baseGold * multiplier);
}

/**
 * Calculate health penalty based on punt streak
 * @param baseHealthLoss - Base health loss amount
 * @param streak - Current punt streak (negative number)
 * @returns Modified health loss with streak penalty
 */
export function calculateStreakHealthPenalty(baseHealthLoss: number, streak: number): number {
  if (streak >= 0) return baseHealthLoss;
  
  // Apply compound penalty: 1.2^|streak|
  const streakLevel = Math.abs(streak);
  const multiplier = Math.pow(STREAK_CONFIG.punt_health_multiplier, streakLevel);
  return Math.round(baseHealthLoss * multiplier);
}

/**
 * Calculate bonus gold for breaking a punt streak
 * @param baseGold - Base gold amount
 * @param streak - Current punt streak (negative number)
 * @returns Bonus gold amount for breaking the streak
 */
export function calculatePuntBreakBonus(baseGold: number, streak: number): number {
  if (streak >= 0) return 0;
  
  // Apply bonus multiplier for breaking a punt streak
  const streakLevel = Math.abs(streak);
  const bonusMultiplier = Math.pow(STREAK_CONFIG.punt_break_bonus_multiplier, streakLevel);
  return Math.round(baseGold * (bonusMultiplier - 1)); // Only the bonus amount, not the total
}
