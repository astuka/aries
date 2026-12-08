# Shared Todo Components Refactoring

## Overview

This document describes the refactoring of todo-related components to eliminate code duplication and establish a single source of truth.

## Problem

Previously, the `EditTodoModal` component and todo action handlers (`handleCheckChange`, `handleDeleteTodo`, `handlePuntTodo`, `handleDelayTodo`, `handleAtomicCompletion`) were duplicated across multiple tab files:
- `all-todos-tab.tsx` (882 lines → 88 lines, **90% reduction**)
- `today-tab.tsx` (1264 lines → 349 lines, **72% reduction**)
- `calendar-tab.tsx` (1020 lines → 266 lines, **74% reduction**)
- `cleanup-tab.tsx` (partially different implementation)

This duplication meant:
1. Bug fixes had to be applied to multiple files
2. New features required changes in 3-4 places
3. Inconsistencies could arise between implementations

## Solution

Created three shared components/hooks:

### 1. `src/components/todos/shared/edit-todo-modal.tsx`

A reusable modal component for editing todos with all form fields and validation logic.

**Props:**
- `todo: Todo` - The todo to edit
- `onSave: (updates: Partial<Todo>) => void` - Callback when save is clicked
- `variant?: "default" | "icon"` - Display variant (default: "icon")
- `iconVariant?: "edit" | "edit3"` - Icon style (default: "edit3")

**Features:**
- Handles all todo fields: title, difficulty, priority, skill, context, quest, due date, recurrence, URL, description
- Manages skill/context creation when new values are entered
- Validates required fields before saving
- Properly handles quest selection with 'none' value (fixes the empty string bug)

### 2. `src/hooks/use-todo-actions.tsx`

A custom hook that provides all common todo action handlers.

**Returned Functions:**
- `handleCheckChange(todo)` - Toggle todo completion with rewards/penalties
- `handleDeleteTodo(id, title)` - Delete todo with gold refund
- `handlePuntTodo(todo)` - Move todo to tomorrow with health penalty
- `handleDelayTodo(todo)` - Move todo to delay context
- `handleAtomicCompletion(todo)` - Complete without rewards (maintains streak)

**Features:**
- Calculates streak bonuses/penalties
- Awards gold and XP based on difficulty
- Handles recurring tasks
- Manages context restoration when completing delayed tasks
- Logs all activities for analytics

### 3. `src/components/todos/shared/todo-item.tsx`

A reusable component for displaying individual todo items with all actions.

**Props:**
- `todo: Todo` - The todo to display
- `isHighlighted?: boolean` - Whether this item is highlighted (from search)
- `isDescriptionExpanded?: boolean` - Whether to show full description
- `onToggleDescription?: (todoId) => void` - Callback to toggle description
- `highlightRef?: (el) => void` - Ref callback for scroll-to-item
- `showDate?: boolean` - Whether to show due date (default: true)
- `dateLabel?: string` - Custom label for date (e.g., "Today")

**Features:**
- Checkbox for completion
- Atomic completion button (flask icon)
- Description toggle
- Edit modal
- Delete confirmation dialog
- Delay button
- Punt button (move to tomorrow)
- Displays skill, difficulty, priority badges
- Shows recurrence info with streak indicators
- External link icon for todos with URLs

### 4. `src/components/todos/shared/index.ts`

Barrel export file for easy imports:
```typescript
export { EditTodoModal } from './edit-todo-modal';
export { TodoItem } from './todo-item';
```

## Usage Examples

### Basic Todo Display
```typescript
import { TodoItem } from '@/components/todos/shared';

<TodoItem 
  todo={todo}
  onToggleDescription={toggleDescription}
  isDescriptionExpanded={expandedDescriptions.has(todo.id)}
/>
```

### With Search Highlighting
```typescript
<TodoItem 
  todo={todo}
  isHighlighted={searchParams.get('highlight') === `todo-${todo.id}`}
  highlightRef={(el) => {
    if (isHighlighted && el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }}
/>
```

### Custom Date Label (for Today tab)
```typescript
<TodoItem 
  todo={todo}
  dateLabel="Today"
/>
```

### Using Action Handlers
```typescript
import { useTodoActions } from '@/hooks/use-todo-actions';

function MyComponent() {
  const { handleCheckChange, handleDeleteTodo } = useTodoActions();
  
  // Use handlers as needed
  return <button onClick={() => handleCheckChange(todo)}>Complete</button>;
}
```

### Direct Edit Modal Usage
```typescript
import { EditTodoModal } from '@/components/todos/shared';
import { useTodos } from '@/hooks/use-todos';

function MyComponent() {
  const { updateTodo } = useTodos();
  
  return (
    <EditTodoModal 
      todo={todo}
      onSave={(updates) => updateTodo(todo.id, updates)}
      variant="default"  // or "icon"
      iconVariant="edit"  // or "edit3"
    />
  );
}
```

## Benefits

1. **Single Source of Truth**: Bug fixes and features only need to be implemented once
2. **Consistency**: All tabs use the same logic and UI, ensuring consistent behavior
3. **Maintainability**: Much smaller tab files focused on their unique logic
4. **Testability**: Shared components can be tested independently
5. **Reduced Bundle Size**: Less duplicated code in the final bundle

## Tab-Specific Logic

Each tab maintains its unique features:

### all-todos-tab
- Alphabetical sorting
- No grouping

### today-tab
- Filter for today's tasks
- Context-based grouping
- Focus mode (shows highest priority task)
- Context order configuration

### calendar-tab
- Calendar view with date picker
- Date-based filtering
- Visual indicators for tasks per day

### cleanup-tab
- Inline editing (different from modal editing)
- Filters for incomplete tasks
- Shows only tasks missing required fields

## Future Improvements

1. Consider refactoring cleanup-tab to use the same edit modal pattern
2. Extract sorting logic into utility functions
3. Consider creating a `useExpandedDescriptions` hook for description toggling
4. Add unit tests for shared components
5. Consider adding optimistic UI updates

## Migration Notes

When adding new features to todos:
1. Check if the feature belongs in `TodoItem`, `EditTodoModal`, or `use-todo-actions`
2. Update the shared component once
3. All tabs will automatically inherit the new feature
4. Test across all tabs to ensure consistency

