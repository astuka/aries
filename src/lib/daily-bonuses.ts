/**
 * Daily bonus system for breaks and habits
 * 
 * Features:
 * - Random daily discounts on ~20% of breaks (50% off)
 * - Random daily bonuses on ~20% of habits (2x gold)
 * - Resets at midnight PST
 * - Deterministic selection based on date for consistency
 */

import type { BreakActivity, Habit } from '@/lib/types';

/**
 * Get the current date in PST timezone as a string (YYYY-MM-DD)
 * This ensures consistent daily selection across all users
 */
export function getCurrentPSTDate(): string {
  const now = new Date();
  const pstTime = new Date(now.toLocaleString("en-US", { timeZone: "America/Los_Angeles" }));
  return pstTime.toISOString().split('T')[0]; // YYYY-MM-DD format
}

/**
 * Simple seeded random number generator
 * Uses the date string as seed for deterministic daily selection
 */
function seededRandom(seed: string): () => number {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    const char = seed.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash = hash & hash; // Convert to 32-bit integer
  }
  
  let state = Math.abs(hash);
  
  return function() {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

/**
 * Select random items from an array using seeded random
 * @param items Array of items to select from
 * @param count Number of items to select
 * @param seed Seed for deterministic selection
 * @returns Array of selected items
 */
function selectRandomItems<T>(items: T[], count: number, seed: string): T[] {
  if (items.length === 0 || count <= 0) return [];
  if (count >= items.length) return [...items];
  
  const random = seededRandom(seed);
  const selected: T[] = [];
  const available = [...items];
  
  for (let i = 0; i < count; i++) {
    const randomIndex = Math.floor(random() * available.length);
    selected.push(available[randomIndex]);
    available.splice(randomIndex, 1);
  }
  
  return selected;
}

/**
 * Get the IDs of breaks that should have discounts today
 * @param breaks Array of all breaks
 * @returns Array of break IDs that should be discounted
 */
export function getDiscountedBreakIds(breaks: BreakActivity[]): string[] {
  if (breaks.length === 0) return [];
  
  const today = getCurrentPSTDate();
  const discountCount = Math.round(breaks.length * 0.2); // 20% of breaks
  
  const discountedBreaks = selectRandomItems(breaks, discountCount, `breaks-${today}`);
  return discountedBreaks.map(breakActivity => breakActivity.id);
}

/**
 * Get the IDs of habits that should have bonuses today
 * @param habits Array of all habits
 * @returns Array of habit IDs that should have bonuses
 */
export function getBonusHabitIds(habits: Habit[]): string[] {
  if (habits.length === 0) return [];
  
  const today = getCurrentPSTDate();
  const bonusCount = Math.round(habits.length * 0.2); // 20% of habits
  
  const bonusHabits = selectRandomItems(habits, bonusCount, `habits-${today}`);
  return bonusHabits.map(habit => habit.id);
}

/**
 * Check if a specific break should be discounted today
 * @param breakId The break ID to check
 * @param breaks Array of all breaks
 * @returns true if the break should be discounted
 */
export function isBreakDiscounted(breakId: string, breaks: BreakActivity[]): boolean {
  return getDiscountedBreakIds(breaks).includes(breakId);
}

/**
 * Check if a specific habit should have a bonus today
 * @param habitId The habit ID to check
 * @param habits Array of all habits
 * @returns true if the habit should have a bonus
 */
export function isHabitBonus(habitId: string, habits: Habit[]): boolean {
  return getBonusHabitIds(habits).includes(habitId);
}

/**
 * Calculate the discounted cost for a break
 * @param originalCost The original cost of the break
 * @param breakId The break ID
 * @param breaks Array of all breaks
 * @returns The discounted cost (50% off) or original cost
 */
export function getBreakCost(originalCost: number, breakId: string, breaks: BreakActivity[]): number {
  if (isBreakDiscounted(breakId, breaks)) {
    return Math.ceil(originalCost * 0.5); // 50% off, rounded up
  }
  return originalCost;
}

/**
 * Calculate the number of days since a habit was last completed
 * @param habit The habit to check
 * @returns Number of days since last completion, or null if never completed
 */
export function getDaysSinceLastCompletion(habit: Habit): number | null {
  if (!habit.lastCompletedAt) {
    return null; // Never completed
  }
  
  const lastCompleted = new Date(habit.lastCompletedAt);
  const now = new Date();
  const diffTime = now.getTime() - lastCompleted.getTime();
  const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24));
  
  return diffDays;
}

/**
 * Calculate the neglect bonus multiplier based on days since last completion
 * @param daysSinceLastCompletion Number of days since last completion
 * @returns Multiplier for gold/XP (1.0 = no bonus, higher = more bonus)
 */
export function getNeglectBonusMultiplier(daysSinceLastCompletion: number | null): number {
  if (daysSinceLastCompletion === null) {
    return 1.0; // No bonus for never completed habits
  }
  
  // Bonus starts after 3 days and caps at 3x after 30 days
  if (daysSinceLastCompletion < 3) {
    return 1.0; // No bonus for recent completions
  }
  
  // Linear scaling from 1.0x to 3.0x over 27 days (3 to 30 days)
  const maxBonus = 3.0;
  const minDays = 3;
  const maxDays = 30;
  
  const clampedDays = Math.min(daysSinceLastCompletion, maxDays);
  const progress = (clampedDays - minDays) / (maxDays - minDays);
  const multiplier = 1.0 + (progress * (maxBonus - 1.0));
  
  return Math.round(multiplier * 100) / 100; // Round to 2 decimal places
}

/**
 * Calculate the bonus XP for a habit including neglect bonus
 * @param originalXp The original XP reward
 * @param habitId The habit ID
 * @param habits Array of all habits
 * @returns The bonus XP with neglect bonus applied
 */
export function getHabitXp(originalXp: number, habitId: string, habits: Habit[]): number {
  const habit = habits.find(h => h.id === habitId);
  if (!habit) {
    return originalXp;
  }
  
  // Apply neglect bonus to XP (same as gold)
  const daysSinceLastCompletion = getDaysSinceLastCompletion(habit);
  const neglectMultiplier = getNeglectBonusMultiplier(daysSinceLastCompletion);
  const xp = Math.floor(originalXp * neglectMultiplier);
  
  return xp;
}

/**
 * Calculate the bonus gold for a habit including both daily bonus and neglect bonus
 * @param originalGold The original gold reward
 * @param habitId The habit ID
 * @param habits Array of all habits
 * @returns The bonus gold with all applicable bonuses
 */
export function getHabitGold(originalGold: number, habitId: string, habits: Habit[]): number {
  const habit = habits.find(h => h.id === habitId);
  if (!habit) {
    return originalGold;
  }
  
  let gold = originalGold;
  
  // Apply neglect bonus first
  const daysSinceLastCompletion = getDaysSinceLastCompletion(habit);
  const neglectMultiplier = getNeglectBonusMultiplier(daysSinceLastCompletion);
  gold = Math.floor(gold * neglectMultiplier);
  
  // Apply daily bonus on top of neglect bonus
  if (isHabitBonus(habitId, habits)) {
    gold = gold * 2; // 2x daily bonus
  }
  
  return gold;
}
