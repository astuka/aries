import { POTION_CONFIG } from './constants';
import { UserProfile } from './types';

/**
 * Calculates the current cost of a health potion based on daily purchases
 * @param user - The user profile containing potion purchase tracking
 * @returns The current cost of a health potion
 */
export function getPotionCost(user: UserProfile): number {
  const purchasesToday = getPotionPurchasesToday(user);
  return POTION_CONFIG.baseCost * Math.pow(POTION_CONFIG.scalingMultiplier, purchasesToday);
}

/**
 * Gets the number of potions purchased today
 * @param user - The user profile containing potion purchase tracking
 * @returns Number of potions purchased today
 */
export function getPotionPurchasesToday(user: UserProfile): number {
  const today = new Date().toISOString().split('T')[0]; // YYYY-MM-DD format
  const lastResetDate = user.lastPotionResetDate ? user.lastPotionResetDate.split('T')[0] : null;
  
  // If no reset date or it's a new day, reset the count
  if (!lastResetDate || lastResetDate !== today) {
    return 0;
  }
  
  return user.dailyPotionPurchases || 0;
}

/**
 * Checks if the potion purchase count needs to be reset for a new day
 * @param user - The user profile containing potion purchase tracking
 * @returns True if the count should be reset
 */
export function shouldResetPotionCount(user: UserProfile): boolean {
  const today = new Date().toISOString().split('T')[0]; // YYYY-MM-DD format
  const lastResetDate = user.lastPotionResetDate ? user.lastPotionResetDate.split('T')[0] : null;
  
  return !lastResetDate || lastResetDate !== today;
}

/**
 * Gets the next potion cost (what it would cost if purchased now)
 * @param user - The user profile containing potion purchase tracking
 * @returns The cost of the next potion purchase
 */
export function getNextPotionCost(user: UserProfile): number {
  const purchasesToday = getPotionPurchasesToday(user);
  return POTION_CONFIG.baseCost * Math.pow(POTION_CONFIG.scalingMultiplier, purchasesToday);
}

/**
 * Gets the cost progression for the day (shows all possible costs)
 * @param user - The user profile containing potion purchase tracking
 * @returns Array of costs for each purchase in the day
 */
export function getPotionCostProgression(user: UserProfile): number[] {
  const purchasesToday = getPotionPurchasesToday(user);
  const progression: number[] = [];
  
  // Show up to 5 purchases to avoid extremely large numbers
  for (let i = 0; i < Math.max(5, purchasesToday + 1); i++) {
    progression.push(POTION_CONFIG.baseCost * Math.pow(POTION_CONFIG.scalingMultiplier, i));
  }
  
  return progression;
}
