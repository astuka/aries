export type Todo = {
  id: string;
  title: string;
  difficulty?: 'easy' | 'medium' | 'hard' | null;
  priority?: 'low' | 'medium' | 'high' | null;
  skill?: string | null; // Keep for backward compatibility during data migration
  skillId?: string | null;
  context?: string | null; // Single context string
  contextId?: string | null;
  previousContext?: string | null; // Previous context before being moved to Delay
  questId?: string | null; // Quest assignment
  completed: boolean;
  atomicCompleted?: boolean; // Atomic completion - keeps streak but no rewards
  dueDate?: string | null; // ISO date string
  recurrence?: string | null; // see lib/recurrence.ts ('none' | 'daily' | 'weekly' | 'monthly' | 'yearly' | 'monthly-nth:<n>:<dow>' | 'repeatable')
  timesCompleted?: number; // repeatable todos: how many times it has been done
  completedAt?: string | null; // ISO; last time it was completed (repeatables: last play)
  url?: string | null; // Optional URL for the todo
  description?: string | null; // Optional long-text description for additional context
  createdAt?: string | null; // ISO date string for creation timestamp
  delayedAt?: string | null; // ISO date string for when the todo was last delayed
  urgent?: boolean; // Flag for urgent tasks that skip cleanup and have default values
  // Streak-related fields
  currentStreak?: number; // Positive for completion streaks, negative for punt streaks
  lastStreakUpdate?: string | null; // ISO date string for when streak was last updated
};

export type Note = {
  id: string;
  title: string;
  content: string; // Markdown
  createdAt: string;
};

export type BreakActivity = {
  id: string;
  description: string;
  time: 'short' | 'medium' | 'long';
  cost: number;
  url?: string | null; // Optional URL for the break activity
};

export type Habit = {
  id: string;
  description: string;
  difficulty: 'easy' | 'medium' | 'hard';
  skill?: string | null; // Keep for backward compatibility during data migration
  skillId?: string | null;
  lastCompletedAt?: string | null; // ISO date string for when habit was last completed
};

export type Context = {
  id: string;
  name: string;
  order?: number;
};

export type UserProfile = {
  id?: string;
  name: string;
  email: string;
  avatarUrl: string;
  gold_count: number;
  health: number;
  generalContextOrder?: number;
  damageTaken?: number; // Track total damage taken for fail state calculation
  // Daily potion purchase tracking
  dailyPotionPurchases?: number; // Number of potions purchased today
  lastPotionResetDate?: string; // ISO date string for when potion count was last reset
};

export type ActivityLog = {
  id: string;
  type: 'todo' | 'habit' | 'break';
  action: 'completed' | 'taken' | 'deleted' | 'punted' | 'delayed';
  timestamp: string; // ISO date string
  goldChange: number;
  xpChange: number;
  skillId?: string | null;
  difficulty?: 'easy' | 'medium' | 'hard' | null;
  metadata?: {
    todoTitle?: string;
    habitDescription?: string;
    breakDescription?: string;
    breakTime?: 'short' | 'medium' | 'long';
    refundAmount?: number;
    todoId?: string; // Add todoId to track which todo was punted
    autoPunt?: boolean; // Mark if this was an automatic punt
    atomicCompletion?: boolean; // Mark if this was an atomic completion
    // Daily bonus system metadata
    originalCost?: number; // Original break cost before discount
    discountedCost?: number; // Actual break cost after discount
    wasDiscounted?: boolean; // Whether break was discounted
    originalGold?: number; // Original habit gold before bonus
    bonusGold?: number; // Actual habit gold after bonus
    wasBonus?: boolean; // Whether habit had daily bonus
    // Neglect bonus system metadata
    originalXp?: number; // Original habit XP before bonus
    bonusXp?: number; // Actual habit XP after bonus
    neglectMultiplier?: number; // Neglect bonus multiplier applied
    daysSinceLastCompletion?: number | null; // Days since last completion
    hasNeglectBonus?: boolean; // Whether habit had neglect bonus
    completionCount?: number; // Number of completions for bulk habit completion
  };
};

export type TimeRange = '7days' | '30days' | 'all';

export type AnalyticsData = {
  goldOverTime: Array<{
    date: string;
    goldEarned: number;
    goldSpent: number;
    netGold: number;
  }>;
  habitFrequency: Array<{
    habitId: string;
    habitDescription: string;
    completions: number;
  }>;
  breakUsage: Array<{
    breakType: string;
    count: number;
    totalGoldSpent: number;
  }>;
};

export type DailyQuestion = {
  id: string;
  question: string;
  createdAt: string; // ISO date string
};

export type DailyNote = {
  id: string;
  question: string;
  answer: string;
  date: string; // ISO date string (YYYY-MM-DD)
  timestamp: string; // ISO date string with time
};

export type LifeCompass = {
  id: string;
  summary: string; // The AI-generated life compass summary
  createdAt: string; // ISO date string
  notesCount: number; // Number of notes used to generate this compass
};

export type InboxItem = {
  id: string;
  name: string;
  url?: string | null;
  nodeCategory?: SkillNodeType | null; // 'goal' | 'skill' | 'routine' | 'task' | 'habit'
  createdAt: string; // ISO date string
  userProfileId: string;
};

// Skill Tree Types
export type SkillNodeType = 'goal' | 'skill' | 'routine' | 'task' | 'habit';

// Star Map state (see lib/node-status.ts). Any status = parked: skipped by reset damage/decay.
export type SkillNodeStatus = 'in_progress' | 'blocked' | 'too_vague' | 'on_hold' | 'continuous' | 'complete' | 'draft';

export interface SkillNode {
  id: string;
  type: SkillNodeType;
  x: number;
  y: number;
  label: string;
  checked: boolean;
  // Optional URL for the node (opens on middle-click or Ctrl/Cmd+click in check-in mode)
  url?: string | null;
  // For skill nodes: count of connected tasks/routines/habits
  totalTasks?: number;
  completedTasks?: number;
  // Reset-based tracking (new system)
  lastResetCount?: number | null; // Reset count when node was last checked (null if never checked)
  // Legacy date-based tracking (kept for backward compatibility during migration)
  lastCheckedDate?: string | null; // ISO date string (YYYY-MM-DD) - deprecated, use lastResetCount
  // For habit nodes: track if they've been checked in current reset cycle
  checkedThisReset?: boolean;
  // For habit nodes: count of times checked in current reset cycle
  timesCheckedThisReset?: number;
  // For routine nodes: streak count (consecutive resets completed)
  streak?: number;
  // For habit/routine/task nodes: resets since last completion (for decay/neglect visual)
  resetsSinceLastCompletion?: number | null;
  // Legacy: days since last completion (deprecated, use resetsSinceLastCompletion)
  daysSinceLastCompletion?: number | null;
  // Highlighted state for daily planning (cleared on daily reset)
  highlighted?: boolean;
  // Star Map state; any value parks the node (no damage/decay). Optional Miro source id.
  status?: SkillNodeStatus | null;
  sourceId?: string | null;
  // factory fields (Factory view; see lib/node-status.ts computeLeverParked). All optional, so the Star Map ignores them.
  factoryX?: number | null; // grid column on the factory floor (null/undefined = not placed)
  factoryY?: number | null; // grid row
  factoryOut?: Array<{ to: string; port?: string | null }> | null; // conveyor belts leaving this machine (port = lever output id)
  factoryKind?: 'lever' | null; // 'lever' = a factory-only switch, stored as type 'habit' so reset damage/decay never touch it
  leverOutputs?: Array<{ id: string; label: string }> | null; // a lever's labelled outputs (2+)
  leverChoice?: string | null; // the output pulled this round; cleared by Next round
  onFactory?: boolean | null; // routine is a machine on the Factory floor (explicit membership; otherwise it lives on the Achievements map)
  // end factory fields
  // achievements fields (Achievements quest map; all optional, the Star Map ignores them)
  questX?: number; // grid cells, relative to the chapter hub
  questY?: number;
  questIcon?: string; // lucide icon key from views/achievements/icons.tsx
  questShape?: 'square' | 'hex' | 'circle' | 'diamond';
  questSize?: 'sm' | 'md' | 'lg';
  questChapter?: string; // skill node id the quest is filed under (overrides graph-derived chapter)
  questDescription?: string;
  questRequires?: string[]; // explicit dependency direction set on the map (node ids this quest requires)
  questAllScale?: number; // goal node only: frozen Star-Map-units -> grid-cells scale of the All chapter (set on its first edit)
}

export interface SkillEdge {
  id: string;
  source: string;
  target: string;
}

export interface TextBox {
  id: string;
  x: number;
  y: number;
  text: string;
  width?: number; // Optional width for text wrapping
}

// Compact node state for snapshots - only fields needed for restoration
export interface SkillNodeCompact {
  id: string;
  type: SkillNodeType;
  x: number;
  y: number;
  label: string;
  checked: boolean;
  url?: string | null;
  lastResetCount?: number | null;
  checkedThisReset?: boolean;
  timesCheckedThisReset?: number;
  streak?: number;
  resetsSinceLastCompletion?: number | null;
  highlighted?: boolean;
  status?: SkillNodeStatus | null;
  sourceId?: string | null;
}

// Snapshot for rollback functionality (stored in separate subcollection)
export interface SkillTreeSnapshot {
  id?: string; // Document ID in Firestore (generated from timestamp)
  resetCount: number;
  timestamp: string; // ISO date string
  data: {
    nodes: Record<string, SkillNodeCompact>; // Compact node data
    edges: Record<string, SkillEdge>;
    textBoxes?: Record<string, TextBox>;
  };
  health?: number; // User's health at the time of snapshot
  // Metadata for display
  nodeCount?: number;
  edgeCount?: number;
}

// Legacy snapshot type (embedded in main document - deprecated)
export interface SkillTreeSnapshotLegacy {
  resetCount: number;
  timestamp: string;
  data: Omit<SkillTreeData, 'resetCount' | 'resetHistory'>;
  health?: number;
}

export interface SkillTreeData {
  nodes: Record<string, SkillNode>;
  edges: Record<string, SkillEdge>;
  textBoxes?: Record<string, TextBox>; // Optional for backward compatibility
  // Reset counter system (new)
  resetCount?: number; // Current reset count (starts at 0, increments on each manual reset)
  // Legacy: resetHistory is now stored in separate subcollection (skill-tree-snapshots)
  // This field is kept for backward compatibility during migration, but will be removed
  resetHistory?: SkillTreeSnapshotLegacy[]; // DEPRECATED - use skill-tree-snapshots subcollection
  // Legacy date-based tracking (kept for backward compatibility)
  lastDailyResetDate?: string | null; // ISO date string (YYYY-MM-DD) - deprecated
}
