
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useUser } from "@/hooks/use-user";
import { useActivityLog } from "@/hooks/use-activity-log";
import { useTodoActions } from "@/hooks/use-todo-actions";
import { Trash2, Calendar, Repeat, ExternalLink, ChevronDown, ChevronUp, ArrowRight, ArrowDown as DelayIcon, Beaker } from "lucide-react";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { format } from 'date-fns';
import { calculateTodoStreak, getStreakDisplayText, getStreakColorClass } from '@/lib/streak-utils';
import type { Todo } from '@/lib/types';
import { hasDueTime, recurrenceLabel } from '@/lib/recurrence';
import { useLinkedNotes } from '@/hooks/use-note-links';
import { openNote } from '@/lib/app-nav';
import { FileText } from 'lucide-react';
import { EditTodoModal } from './edit-todo-modal';
import { useTodos } from '@/hooks/use-todos';

interface TodoItemProps {
    todo: Todo;
    isHighlighted?: boolean;
    isDescriptionExpanded?: boolean;
    onToggleDescription?: (todoId: string) => void;
    highlightRef?: (el: HTMLDivElement | null) => void;
    showDate?: boolean;
    dateLabel?: string;
}

export function TodoItem({
    todo,
    isHighlighted = false,
    isDescriptionExpanded = false,
    onToggleDescription,
    highlightRef,
    showDate = true,
    dateLabel
}: TodoItemProps) {
    const linkedNotes = useLinkedNotes('todo', todo.id);

    const { activityLogs } = useActivityLog();
    const { updateTodo } = useTodos();
    const {
        handleCheckChange,
        handleDeleteTodo,
        handlePuntTodo,
        handleDelayTodo,
        handleAtomicCompletion
    } = useTodoActions();



    return (
        <div
            ref={highlightRef}
            className={cn(
                "flex flex-col sm:flex-row items-start gap-3 p-4 border rounded-lg transition-colors",
                {
                    "bg-muted/50 text-muted-foreground line-through": todo.completed && !todo.atomicCompleted,
                    "bg-blue-50 text-blue-700 border-blue-200": todo.atomicCompleted,
                    "search-highlight-fade": isHighlighted
                }
            )}
        >
            <div className="flex items-start gap-3 w-full sm:flex-1">
                <Checkbox
                    id={`todo-${todo.id}`}
                    checked={todo.completed}
                    onCheckedChange={() => handleCheckChange(todo)}
                    className="mt-1 shrink-0"
                    disabled={todo.atomicCompleted}
                />
                <div className="flex-1 min-w-0">
                    <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                        <div className="flex items-center gap-2">
                            <label htmlFor={`todo-${todo.id}`} className="font-medium cursor-pointer wrap-break-word">{todo.title}</label>
                            {todo.atomicCompleted && (
                                <Badge variant="secondary" className="text-xs">
                                    <Beaker className="h-3 w-3 mr-1" />
                                    Atomic
                                </Badge>
                            )}
                        </div>
                        {todo.url && (
                            <a
                                href={todo.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-primary hover:text-primary/80 transition-colors shrink-0"
                                onClick={(e) => e.stopPropagation()}
                            >
                                <ExternalLink className="h-4 w-4" />
                            </a>
                        )}
                    </div>
                    <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4 text-sm text-muted-foreground mt-1">
                        {showDate && todo.dueDate && (
                            <div className="flex items-center gap-1">
                                <Calendar className="h-4 w-4" />
                                <span className={dateLabel ? "text-primary font-semibold" : ""}>
                                    {dateLabel
                                        ? (hasDueTime(todo.dueDate) ? `${dateLabel} ${format(new Date(todo.dueDate), 'h:mm a')}` : dateLabel)
                                        : format(new Date(todo.dueDate), hasDueTime(todo.dueDate) ? 'MMM d, yyyy h:mm a' : 'MMM d, yyyy')}
                                </span>
                            </div>
                        )}
                        {todo.recurrence && todo.recurrence !== 'none' && (
                            <div className="flex items-center gap-1">
                                <Repeat className="h-4 w-4" />
                                <span>{recurrenceLabel(todo.recurrence)}</span>
                                {todo.recurrence === 'repeatable' ? (
                                    <span className="text-xs font-semibold">played {todo.timesCompleted ?? 0}×</span>
                                ) : (() => {
                                    const streak = calculateTodoStreak(todo, activityLogs);
                                    const streakText = getStreakDisplayText(streak);
                                    const streakColorClass = getStreakColorClass(streak);
                                    return streakText ? (
                                        <span className={`text-xs font-semibold ${streakColorClass}`}>
                                            {streakText}
                                        </span>
                                    ) : null;
                                })()}
                            </div>
                        )}
                    </div>
                    {linkedNotes.length > 0 && (
                        <div className="mt-1 flex flex-wrap gap-1">
                            {linkedNotes.map((n) => (
                                <button key={n.linkId} type="button" title="Open in Library"
                                    onClick={(e) => { e.stopPropagation(); openNote(n.id); }}
                                    className="inline-flex max-w-[16rem] items-center gap-1 rounded border border-slate-700 px-1.5 py-0.5 text-xs text-sky-300 hover:bg-slate-800">
                                    <FileText className="h-3 w-3 shrink-0" /><span className="truncate">{n.title}</span>
                                </button>
                            ))}
                        </div>
                    )}
                    {isDescriptionExpanded && (
                        <div className="mt-3 p-3 bg-muted/50 rounded-md border-l-4 border-primary/20">
                            {todo.description && todo.description.trim().length > 0 && (
                                <p className="text-sm text-muted-foreground whitespace-pre-wrap mb-3">{todo.description}</p>
                            )}
                            <div className="flex flex-wrap gap-2">

                                <Badge variant={todo.difficulty === 'hard' ? 'destructive' : todo.difficulty === 'medium' ? 'secondary' : 'outline'}>{todo.difficulty}</Badge>
                                <Badge variant={todo.priority === 'high' ? 'destructive' : todo.priority === 'medium' ? 'secondary' : 'outline'}>{todo.priority}</Badge>
                            </div>
                        </div>
                    )}
                </div>
            </div>
            <div className="flex items-center gap-1 sm:gap-2 shrink-0">
                <Button
                    variant="ghost"
                    size="icon"
                    className={cn(
                        "h-8 w-8 pointer-coarse:h-11 pointer-coarse:w-11 text-muted-foreground hover:text-primary",
                        todo.atomicCompleted && "text-primary bg-primary/10"
                    )}
                    onClick={() => handleAtomicCompletion(todo)}
                    title="Atomic completion - no rewards but keeps streak"
                >
                    <Beaker className="h-4 w-4" />
                </Button>
                {onToggleDescription && (
                    <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 pointer-coarse:h-11 pointer-coarse:w-11 text-muted-foreground hover:text-primary"
                        onClick={() => onToggleDescription(todo.id)}
                    >
                        {isDescriptionExpanded ? (
                            <ChevronUp className="h-4 w-4" />
                        ) : (
                            <ChevronDown className="h-4 w-4" />
                        )}
                    </Button>
                )}
                <EditTodoModal
                    todo={todo}
                    onSave={(updates) => updateTodo(todo.id, updates)}
                />
                <AlertDialog>
                    <AlertDialogTrigger asChild>
                        <Button variant="ghost" size="icon" className="h-8 w-8 pointer-coarse:h-11 pointer-coarse:w-11 text-muted-foreground hover:text-destructive">
                            <Trash2 className="h-4 w-4" />
                        </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                        <AlertDialogHeader>
                            <AlertDialogTitle>Are you sure?</AlertDialogTitle>
                            <AlertDialogDescription>
                                This will permanently delete the todo "{todo.title}". This action cannot be undone.
                            </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                            <AlertDialogCancel>Cancel</AlertDialogCancel>
                            <AlertDialogAction onClick={() => handleDeleteTodo(todo.id, todo.title)} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
                                Delete
                            </AlertDialogAction>
                        </AlertDialogFooter>
                    </AlertDialogContent>
                </AlertDialog>
                <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 pointer-coarse:h-11 pointer-coarse:w-11 text-muted-foreground hover:text-primary"
                    onClick={() => handleDelayTodo(todo)}
                    title="Delay this task"
                >
                    <DelayIcon className="h-4 w-4" />
                </Button>
                <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 pointer-coarse:h-11 pointer-coarse:w-11 text-muted-foreground hover:text-primary"
                    onClick={() => handlePuntTodo(todo)}
                    title="Move to tomorrow"
                >
                    <ArrowRight className="h-4 w-4" />
                </Button>
            </div>
        </div>
    );
}

