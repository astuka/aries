export const REWARD_CONFIG = {
  gold_count: { easy: 10, medium: 25, hard: 50 },
  xp: { easy: 10, medium: 20, hard: 30 },
} as const;

export const STREAK_CONFIG = {
  // Multiplier for gold rewards based on completion streak
  completion_gold_multiplier: 1.1, // 10% bonus per streak level
  // Multiplier for health loss based on punt streak  
  punt_health_multiplier: 1.2, // 20% more health loss per punt streak
  // Bonus gold when breaking a punt streak by completing
  punt_break_bonus_multiplier: 2.0, // 2x normal gold when breaking a punt streak
} as const;

export const BREAK_COSTS = {
  short: 10,
  medium: 25,
  long: 50,
} as const;

export const REFUND_CONFIG = {
  todo_deletion: 5, // Gold refunded when deleting a todo
} as const;

export const POTION_CONFIG = {
  baseCost: 20, // Base cost of health potion
  scalingMultiplier: 2, // Cost doubles with each purchase
} as const;