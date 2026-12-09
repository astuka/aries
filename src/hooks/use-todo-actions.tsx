import { useTodos } from './use-todos';
import { useUser } from './use-user';
import { useToast } from './use-toast';
import { useActivityLog } from './use-activity-log';
import { REWARD_CONFIG, REFUND_CONFIG } from '@/lib/constants';
import { addDays, format } from 'date-fns';
import { nextDueDate as nextDue, isRepeatable, isScheduledRecurrence } from '@/lib/recurrence';
import { calculateTodoStreak, calculateStreakGoldBonus, calculateStreakHealthPenalty, calculatePuntBreakBonus } from '@/lib/streak-utils';
import type { Todo } from '@/lib/types';
import { getDeckConfig, isFunContext } from '@/views/deck/deck-config';

/** Cards in the Deck's Fun pile (the Fun context plus any context merged into it) pay no gold:
 *  fun is what gold is spent on (drawing a Fun card costs gold in the Deck view). */
export function paysNoGold(todo: Pick<Todo, 'context'>): boolean {
    return isFunContext(getDeckConfig(), todo.context);
}

export function useTodoActions() {
    const { updateTodo, deleteTodo } = useTodos();
    const { updateGold, updateHealth } = useUser();
    const { toast } = useToast();
    const { logActivity, activityLogs } = useActivityLog();

    /** Repeatable todo ('Fun' cards, habits-as-todos): +1 play, completed_at = now, never closes.
     *  Pays the difficulty's base gold (no streaks). Returns the gold paid so the caller can undo. */
    const playRepeatable = (todo: Todo, opts: { quiet?: boolean; atomic?: boolean } = {}): number => {
        const now = new Date().toISOString();
        const times = (todo.timesCompleted ?? 0) + 1;
        updateTodo(todo.id, { timesCompleted: times, completedAt: now, completed: false, atomicCompleted: false });
        const gold = !opts.atomic && todo.difficulty && !paysNoGold(todo) ? REWARD_CONFIG.gold_count[todo.difficulty] : 0;
        if (gold) updateGold(gold);
        logActivity({
            type: 'todo',
            action: 'completed',
            timestamp: now,
            goldChange: gold,
            xpChange: 0,
            skillId: null,
            difficulty: todo.difficulty ?? null,
            metadata: { todoTitle: todo.title, todoId: todo.id, completionCount: times, ...(opts.atomic ? { atomicCompletion: true } : {}) },
        });
        if (!opts.quiet) {
            toast({
                title: 'Played again!',
                description: `"${todo.title}" done ${times} time${times === 1 ? '' : 's'}${gold ? `. +${gold} Gold` : ''}.`,
            });
        }
        return gold;
    };

    /** Undo one play of a repeatable todo (refunds the gold it paid). */
    const unplayRepeatable = (todo: Todo, previousCompletedAt: string | null, goldPaid: number) => {
        const times = Math.max(0, (todo.timesCompleted ?? 1) - 1);
        updateTodo(todo.id, { timesCompleted: times, completedAt: previousCompletedAt });
        if (goldPaid) updateGold(-goldPaid);
        logActivity({
            type: 'todo',
            action: 'completed',
            timestamp: new Date().toISOString(),
            goldChange: -goldPaid,
            xpChange: 0,
            skillId: null,
            difficulty: todo.difficulty ?? null,
            metadata: { todoTitle: todo.title, todoId: todo.id, completionCount: times },
        });
    };

    const handleCheckChange = (todo: Todo) => {
        // Repeatable: every check is one more play; it never becomes "completed".
        if (isRepeatable(todo.recurrence)) {
            playRepeatable(todo);
            return;
        }

        // Prevent regular completion if task is atomically completed
        if (todo.atomicCompleted) {
            toast({
                variant: "destructive",
                title: "Cannot modify task",
                description: "This task is atomically completed. Use the flask button to undo atomic completion."
            });
            return;
        }


        if (!todo.difficulty) {
            toast({ variant: "destructive", title: "Cannot complete task", description: "Task is missing a difficulty." });
            updateTodo(todo.id, { completed: !todo.completed });
            return;
        };

        const funCard = paysNoGold(todo);
        const baseGoldAmount = funCard ? 0 : REWARD_CONFIG.gold_count[todo.difficulty];
        const xpAmount = REWARD_CONFIG.xp[todo.difficulty];

        // Calculate streak bonuses
        const currentStreak = calculateTodoStreak(todo, activityLogs);
        const goldAmount = calculateStreakGoldBonus(baseGoldAmount, currentStreak);
        const puntBreakBonus = calculatePuntBreakBonus(baseGoldAmount, currentStreak);

        if (todo.completed) {
            // Undoing completion - remove rewards
            // Calculate total gold that was awarded (same as completion)
            const totalGoldAwarded = goldAmount + puntBreakBonus;
            
            updateTodo(todo.id, { completed: false, completedAt: null });

            // Remove Gold (including streak bonuses, same as what was awarded)
            updateGold(-totalGoldAwarded);

            // Log activity (negative values for undo)
            logActivity({
                type: 'todo',
                action: 'completed',
                timestamp: new Date().toISOString(),
                goldChange: -totalGoldAwarded,
                xpChange: 0,
                skillId: null,
                difficulty: todo.difficulty,
                metadata: {
                    todoTitle: todo.title,
                    todoId: todo.id
                }
            });

            // Create undo message with streak bonus info (mirroring completion message)
            let undoMessage = `"${todo.title}" has been marked as incomplete. Lost ${totalGoldAwarded} Gold`;
            if (currentStreak > 0) {
                const streakBonus = goldAmount - baseGoldAmount;
                undoMessage += ` (${streakBonus} bonus from ${currentStreak} streak removed)`;
            } else if (currentStreak < 0 && puntBreakBonus > 0) {
                undoMessage += ` (${puntBreakBonus} bonus for breaking ${Math.abs(currentStreak)} punt streak removed)`;
            }

            toast({
                title: "Quest Undone!",
                description: undoMessage + "."
            });

        } else {
            // Completing the todo - award rewards
            // If task is in Delay context, restore it to previous context or General Context
            let contextUpdate = {};
            if (todo.context === 'Delay') {
                const restoredContext = todo.previousContext || 'General Context';
                contextUpdate = {
                    context: restoredContext,
                    previousContext: null
                };
            }

            if (isScheduledRecurrence(todo.recurrence) && todo.dueDate) {
                const currentDate = new Date(todo.dueDate);
                const nextDueDate = nextDue(currentDate, todo.recurrence);
                updateTodo(todo.id, {
                    dueDate: nextDueDate.toISOString(),
                    completedAt: new Date().toISOString(),
                    ...contextUpdate
                });
                toast({
                    title: "Recurring Quest Done!",
                    description: `Great job! "${todo.title}" is now scheduled for ${format(nextDueDate, "PPP")}.`
                });
            } else {
                updateTodo(todo.id, {
                    completed: true,
                    completedAt: new Date().toISOString(),
                    ...contextUpdate
                });
                toast({
                    title: "Quest Complete!",
                    description: `You finished "${todo.title}".`
                });
            }

            // Award Gold (including streak bonuses)
            const totalGoldAwarded = goldAmount + puntBreakBonus;
            updateGold(totalGoldAwarded);

            // Log activity
            logActivity({
                type: 'todo',
                action: 'completed',
                timestamp: new Date().toISOString(),
                goldChange: totalGoldAwarded,
                xpChange: 0,
                skillId: null,
                difficulty: todo.difficulty,
                metadata: {
                    todoTitle: todo.title,
                    todoId: todo.id
                }
            });

            // Create reward message with streak bonuses
            let rewardMessage = funCard ? 'Fun card: no gold for fun' : `You earned ${totalGoldAwarded} Gold`;
            if (currentStreak > 0) {
                const streakBonus = goldAmount - baseGoldAmount;
                rewardMessage += ` (${streakBonus} bonus from ${currentStreak} streak!)`;
            } else if (currentStreak < 0 && puntBreakBonus > 0) {
                rewardMessage += ` (${puntBreakBonus} bonus for breaking ${Math.abs(currentStreak)} punt streak!)`;
            }

            toast({
                title: "Rewards Gained!",
                description: rewardMessage + "."
            });
        }
    };

    const handleDeleteTodo = (id: string, title: string) => {
        deleteTodo(id);

        // Refund gold for todo deletion
        const refundAmount = REFUND_CONFIG.todo_deletion;
        updateGold(refundAmount);

        // Log activity for the refund
        logActivity({
            type: 'todo',
            action: 'deleted',
            timestamp: new Date().toISOString(),
            goldChange: refundAmount,
            xpChange: 0,
            skillId: null,
            difficulty: null,
            metadata: {
                todoTitle: title,
                refundAmount: refundAmount
            }
        });

        toast({
            title: "Todo Deleted",
            description: `"${title}" has been removed from your quest log. You received ${refundAmount} gold as a refund.`
        });
    };

    const handlePuntTodo = (todo: Todo) => {
        const tomorrow = addDays(new Date(), 1);

        // If task is in Delay context, restore it to previous context or General Context
        let contextUpdate = {};
        if (todo.context === 'Delay') {
            const restoredContext = todo.previousContext || 'General Context';
            contextUpdate = {
                context: restoredContext,
                previousContext: null
            };
        }

        updateTodo(todo.id, {
            dueDate: tomorrow.toISOString(),
            ...contextUpdate
        });

        // Calculate base health loss based on priority
        let baseHealthLoss = 5;
        if (todo.priority === 'high') {
            baseHealthLoss = 15;
        } else if (todo.priority === 'medium') {
            baseHealthLoss = 10;
        } else if (todo.priority === 'low') {
            baseHealthLoss = 5;
        }

        // Apply streak penalty
        const currentStreak = calculateTodoStreak(todo, activityLogs);
        const healthLoss = calculateStreakHealthPenalty(baseHealthLoss, currentStreak);

        updateHealth(-healthLoss);

        // Log the punt activity
        logActivity({
            type: 'todo',
            action: 'punted',
            timestamp: new Date().toISOString(),
            goldChange: 0,
            xpChange: 0,
            skillId: null,
            difficulty: null,
            metadata: {
                todoTitle: todo.title,
                todoId: todo.id
            }
        });

        // Create message with streak penalty info
        let message = `"${todo.title}" has been moved to tomorrow. You lost ${healthLoss} health`;
        if (currentStreak < 0) {
            const penaltyAmount = healthLoss - baseHealthLoss;
            message += ` (${penaltyAmount} extra from ${Math.abs(currentStreak)} punt streak)`;
        }

        toast({
            title: "Task Punted!",
            description: message + "."
        });
    };

    const handleDelayTodo = (todo: Todo) => {
        const now = new Date().toISOString();

        // Apply health damage for delaying (always 5 health)
        const healthLoss = 5;
        updateHealth(-healthLoss);

        // Log the delay activity
        logActivity({
            type: 'todo',
            action: 'delayed',
            timestamp: new Date().toISOString(),
            goldChange: 0,
            xpChange: 0,
            skillId: null,
            difficulty: null,
            metadata: {
                todoTitle: todo.title,
                todoId: todo.id
            }
        });

        if (todo.context === 'Delay') {
            updateTodo(todo.id, { delayedAt: now });
            toast({
                title: "Task Delayed Again!",
                description: `"${todo.title}" has been moved to the bottom of the delay list. You lost ${healthLoss} health.`
            });
        } else {
            const previousContext = todo.context || 'General Context';
            updateTodo(todo.id, {
                context: 'Delay',
                delayedAt: now,
                previousContext: previousContext
            });
            toast({
                title: "Task Delayed!",
                description: `"${todo.title}" has been moved to the delay list. You lost ${healthLoss} health.`
            });
        }
    };

    const handleAtomicCompletion = (todo: Todo) => {
        if (isRepeatable(todo.recurrence)) {
            playRepeatable(todo, { atomic: true });
            return;
        }
        if (!todo.difficulty) {
            toast({ variant: "destructive", title: "Cannot complete task", description: "Task is missing a difficulty." });
            return;
        }

        if (todo.atomicCompleted) {
            // Undoing atomic completion
            let undoUpdate: Partial<Todo> = { atomicCompleted: false };

            if (isScheduledRecurrence(todo.recurrence)) {
                const today = new Date();
                undoUpdate.dueDate = today.toISOString();
                undoUpdate.completed = false;
            }

            updateTodo(todo.id, undoUpdate);

            const message = isScheduledRecurrence(todo.recurrence)
                ? `"${todo.title}" atomic completion undone and reset to today.`
                : `"${todo.title}" atomic completion has been undone.`;

            toast({
                title: "Atomic Completion Undone!",
                description: message
            });
        } else {
            // Atomic completion - mark as completed but no rewards
            let contextUpdate = {};
            if (todo.context === 'Delay') {
                const restoredContext = todo.previousContext || 'General Context';
                contextUpdate = {
                    context: restoredContext,
                    previousContext: null
                };
            }

            if (isScheduledRecurrence(todo.recurrence) && todo.dueDate) {
                const currentDate = new Date(todo.dueDate);
                const nextDueDate = nextDue(currentDate, todo.recurrence);
                updateTodo(todo.id, {
                    dueDate: nextDueDate.toISOString(),
                    atomicCompleted: false,
                    ...contextUpdate
                });
                toast({
                    title: "Recurring Atomic Completion!",
                    description: `"${todo.title}" completed atomically - no rewards but streak maintained. Now scheduled for ${format(nextDueDate, "PPP")}.`
                });
            } else {
                updateTodo(todo.id, {
                    completed: true,
                    atomicCompleted: true,
                    ...contextUpdate
                });
                toast({
                    title: "Atomic Completion!",
                    description: `"${todo.title}" completed atomically - no rewards but streak maintained.`
                });
            }

            // Log activity for atomic completion
            logActivity({
                type: 'todo',
                action: 'completed',
                timestamp: new Date().toISOString(),
                goldChange: 0,
                xpChange: 0,
                skillId: null,
                difficulty: todo.difficulty,
                metadata: {
                    todoTitle: todo.title,
                    todoId: todo.id,
                    atomicCompletion: true
                }
            });
        }
    };

    return {
        playRepeatable,
        unplayRepeatable,
        handleCheckChange,
        handleDeleteTodo,
        handlePuntTodo,
        handleDelayTodo,
        handleAtomicCompletion
    };
}

