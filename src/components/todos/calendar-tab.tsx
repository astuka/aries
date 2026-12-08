
import { useState, useEffect, Suspense } from "react";
import { useTodos } from "@/hooks/use-todos";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Todo } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Button } from "../ui/button";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { format, isToday, isSameMonth, isSameDay, startOfMonth, endOfMonth, startOfWeek, endOfWeek, eachDayOfInterval, addMonths as addMonthsDate, subMonths } from 'date-fns';
import { useSearchParams } from '@/lib/navigation';
import { Loader } from "../ui/loader";
import { TodoItem } from './shared';

const getTodosForDate = (todos: Todo[], date: Date) => {
    return todos
        .filter(todo => {
            if (!todo.dueDate) return false;
            const todoDate = new Date(todo.dueDate);
            return isSameDay(todoDate, date);
        })
        .sort((a, b) => {
            if (a.completed !== b.completed) {
                return a.completed ? 1 : -1;
            }
            const priorityOrder = { high: 1, medium: 2, low: 3 };
            return (priorityOrder[a.priority!] || 4) - (priorityOrder[b.priority!] || 4);
        });
}

function CalendarTabContent() {
    const { todos } = useTodos();
    const searchParams = useSearchParams();
    
    const [currentMonth, setCurrentMonth] = useState(new Date());
    const [selectedDate, setSelectedDate] = useState<Date | null>(null);
    const [expandedDescriptions, setExpandedDescriptions] = useState<Set<string>>(new Set());

    // Handle highlighting from search
    useEffect(() => {
        const highlightParam = searchParams.get('highlight');
        if (highlightParam && highlightParam.startsWith('todo-')) {
            const todoId = highlightParam.replace('todo-', '');
            const todo = todos.find(t => t.id === todoId);
            if (todo && todo.dueDate) {
                const todoDate = new Date(todo.dueDate);
                setSelectedDate(todoDate);
                setCurrentMonth(todoDate);
            }
        }
    }, [searchParams, todos]);

    const monthStart = startOfMonth(currentMonth);
    const monthEnd = endOfMonth(currentMonth);
    const startDate = startOfWeek(monthStart);
    const endDate = endOfWeek(monthEnd);
    
    const calendarDays = eachDayOfInterval({ start: startDate, end: endDate });
    const selectedDateTodos = selectedDate ? getTodosForDate(todos, selectedDate) : [];

    const toggleDescription = (todoId: string) => {
        setExpandedDescriptions(prev => {
            const newSet = new Set(prev);
            if (newSet.has(todoId)) {
                newSet.delete(todoId);
            } else {
                newSet.add(todoId);
            }
            return newSet;
        });
    };

    const getTodosCountForDate = (date: Date) => {
        return todos.filter(todo => {
            if (!todo.dueDate) return false;
            const todoDate = new Date(todo.dueDate);
            return isSameDay(todoDate, date);
        }).length;
    }

    const getCompletedTodosCountForDate = (date: Date) => {
        return todos.filter(todo => {
            if (!todo.dueDate || !todo.completed) return false;
            const todoDate = new Date(todo.dueDate);
            return isSameDay(todoDate, date);
        }).length;
    }

    return (
        <div className="space-y-6">
            {/* Calendar */}
            <Card>
                <CardHeader>
                    <div className="flex items-center justify-between">
                        <CardTitle>Calendar View</CardTitle>
                        <div className="flex items-center gap-2">
                            <Button
                                variant="outline"
                                size="icon"
                                onClick={() => setCurrentMonth(subMonths(currentMonth, 1))}
                            >
                                <ChevronLeft className="h-4 w-4" />
                            </Button>
                            <h3 className="text-lg font-semibold">
                                {format(currentMonth, 'MMMM yyyy')}
                            </h3>
                            <Button
                                variant="outline"
                                size="icon"
                                onClick={() => setCurrentMonth(addMonthsDate(currentMonth, 1))}
                            >
                                <ChevronRight className="h-4 w-4" />
                            </Button>
                        </div>
                    </div>
                    <CardDescription>
                        Click on any date to view tasks for that day.
                    </CardDescription>
                </CardHeader>
                <CardContent>
                    <div className="grid grid-cols-7 gap-1 mb-4">
                        {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(day => (
                            <div key={day} className="p-2 text-center text-sm font-medium text-muted-foreground">
                                {day}
                            </div>
                        ))}
                    </div>
                    <div className="grid grid-cols-7 gap-1">
                        {calendarDays.map(day => {
                            const todosCount = getTodosCountForDate(day);
                            const completedCount = getCompletedTodosCountForDate(day);
                            const isCurrentMonth = isSameMonth(day, currentMonth);
                            const isTodayDate = isToday(day);
                            const isSelected = selectedDate && isSameDay(day, selectedDate);
                            
                            return (
                                <button
                                    key={day.toISOString()}
                                    onClick={() => setSelectedDate(day)}
                                    className={cn(
                                        "p-2 text-sm rounded-md transition-colors hover:bg-accent",
                                        {
                                            "text-muted-foreground": !isCurrentMonth,
                                            "bg-primary text-primary-foreground": isSelected,
                                            "font-bold": isTodayDate,
                                        }
                                    )}
                                >
                                    <div className="flex flex-col items-center gap-1">
                                        <span>{format(day, 'd')}</span>
                                        {todosCount > 0 && (
                                            <div className="flex gap-1">
                                                <div className={cn(
                                                    "w-2 h-2 rounded-full",
                                                    completedCount === todosCount ? "bg-green-500" : "bg-blue-500"
                                                )} />
                                                {todosCount > 1 && (
                                                    <span className="text-xs">{todosCount}</span>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                </button>
                            );
                        })}
                    </div>
                </CardContent>
            </Card>

            {/* Selected Date Tasks */}
            {selectedDate && (
                <Card>
                    <CardHeader>
                        <CardTitle>
                            {format(selectedDate, 'EEEE, MMMM d, yyyy')}
                        </CardTitle>
                        <CardDescription>
                            {selectedDateTodos.length} task{selectedDateTodos.length !== 1 ? 's' : ''} for this date
                        </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-3">
                        {selectedDateTodos.map(todo => {
                            const highlightParam = searchParams.get('highlight');
                            const isHighlighted = highlightParam === `todo-${todo.id}`;
                            const isDescriptionExpanded = expandedDescriptions.has(todo.id);
                            
                            return (
                                <TodoItem
                                    key={todo.id}
                                    todo={todo}
                                    isHighlighted={isHighlighted}
                                    isDescriptionExpanded={isDescriptionExpanded}
                                    onToggleDescription={toggleDescription}
                                    highlightRef={(el) => {
                                        if (isHighlighted && el) {
                                            setTimeout(() => {
                                                el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                                            }, 100);
                                        }
                                    }}
                                />
                            );
                        })}
                        {selectedDateTodos.length === 0 && (
                            <div className="flex items-center justify-center h-24">
                                <p className="text-muted-foreground text-sm">No tasks for this date</p>
                            </div>
                        )}
                    </CardContent>
                </Card>
            )}
        </div>
    );
}

export function CalendarTab() {
    return (
        <Suspense fallback={<div className="flex h-full w-full items-center justify-center pt-10"><Loader /></div>}>
            <CalendarTabContent />
        </Suspense>
    )
}
