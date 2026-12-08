
import { useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Combobox } from "@/components/ui/combobox";
import { useUser } from "@/hooks/use-user";

import { useToast } from "@/hooks/use-toast";
import { format } from "date-fns";
import { Edit3, Edit } from "lucide-react";
import type { Todo } from "@/lib/types";
import { hasDueTime, nthRecurrenceFor, recurrenceLabel, withTime } from '@/lib/recurrence';

interface EditTodoModalProps {
    todo: Todo;
    onSave: (updates: Partial<Todo>) => void;
    variant?: "default" | "icon";
    iconVariant?: "edit" | "edit3";
}

export function EditTodoModal({ todo, onSave, variant = "icon", iconVariant = "edit3" }: EditTodoModalProps) {
    const [open, setOpen] = useState(false);
    const [title, setTitle] = useState(todo.title);
    const [difficulty, setDifficulty] = useState(todo.difficulty || '');
    const [priority, setPriority] = useState(todo.priority || '');
    const [contextName, setContextName] = useState(todo.context || '');
    const [dueDate, setDueDate] = useState<Date | undefined>(todo.dueDate ? new Date(todo.dueDate) : undefined);
    const [recurrence, setRecurrence] = useState(todo.recurrence || 'none');
    const [dueTime, setDueTime] = useState(todo.dueDate && hasDueTime(todo.dueDate) ? format(new Date(todo.dueDate), 'HH:mm') : '');
    const [url, setUrl] = useState(todo.url || '');
    const [description, setDescription] = useState(todo.description || '');
    const { contexts, addContext } = useUser();
    const { toast } = useToast();

    const handleSave = () => {
        if (title.trim() && difficulty && priority) {


            // Find the context object to get its ID
            let targetContext = null;
            if (contextName && contextName.trim()) {
                targetContext = contexts.find(c => c.name.toLowerCase() === contextName.toLowerCase());
                // If the context is new, add it
                if (!targetContext) {
                    addContext(contextName);
                }
            }

            const updateData: Partial<Todo> = {
                title,
                difficulty: difficulty as Todo['difficulty'],
                priority: priority as Todo['priority'],
                context: contextName && contextName.trim() ? contextName : null,
                // Undated is allowed (Deck cards); repeatable todos never carry a due date.
                dueDate: dueDate && recurrence !== 'repeatable' ? withTime(dueDate, dueTime).toISOString() : null,
                recurrence: recurrence as Todo['recurrence'],
                url: url || null,
                description: description || null,
                contextId: targetContext ? targetContext.id : null,
            };

            onSave(updateData);
            setOpen(false);

            toast({
                title: 'Todo Updated!',
                description: `"${title}" has been updated.`
            });
        } else {
            toast({
                variant: 'destructive',
                title: 'Incomplete!',
                description: 'Please fill out Title, Difficulty and Priority (the due date is optional).'
            });
        }
    };



    const contextOptions = [
        { value: '', label: 'None' },
        ...contexts.map(c => ({
            value: c.name,
            label: c.name,
        }))
    ];



    const IconComponent = iconVariant === "edit3" ? Edit3 : Edit;

    return (
        <Dialog open={open} onOpenChange={setOpen} key={todo.id}>
            <DialogTrigger asChild>
                {variant === "icon" ? (
                    <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground hover:text-primary">
                        <IconComponent className="h-4 w-4" />
                    </Button>
                ) : (
                    <Button variant="outline">
                        <IconComponent className="h-4 w-4 mr-2" />
                        Edit
                    </Button>
                )}
            </DialogTrigger>
            <DialogContent className="sm:max-w-[425px] max-h-[90vh] flex flex-col">
                <DialogHeader className="shrink-0">
                    <DialogTitle>Edit Todo</DialogTitle>
                    <DialogDescription>
                        Make changes to your todo. Click save when you're done.
                    </DialogDescription>
                </DialogHeader>
                <div className="grid gap-4 py-4 overflow-y-auto flex-1 min-h-0">
                    <div className="grid gap-2">
                        <Label htmlFor="title">Title</Label>
                        <Input
                            id="title"
                            value={title}
                            onChange={(e) => setTitle(e.target.value)}
                            placeholder="Enter todo title..."
                        />
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                        <div className="grid gap-2">
                            <Label htmlFor="difficulty">Difficulty</Label>
                            <Select onValueChange={setDifficulty} value={difficulty}>
                                <SelectTrigger>
                                    <SelectValue placeholder="Difficulty" />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="easy">Easy</SelectItem>
                                    <SelectItem value="medium">Medium</SelectItem>
                                    <SelectItem value="hard">Hard</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                        <div className="grid gap-2">
                            <Label htmlFor="priority">Priority</Label>
                            <Select onValueChange={setPriority} value={priority}>
                                <SelectTrigger>
                                    <SelectValue placeholder="Priority" />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="low">Low</SelectItem>
                                    <SelectItem value="medium">Medium</SelectItem>
                                    <SelectItem value="high">High</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                    </div>

                    <div className="grid gap-2">
                        <Label htmlFor="context">Context (Optional)</Label>
                        <Combobox
                            options={contextOptions}
                            placeholder="Select or create context..."
                            value={contextName}
                            onChange={setContextName}
                        />
                    </div>

                    <div className="grid gap-2">
                        <Label htmlFor="dueDate">Due Date</Label>
                        <Input
                            type="date"
                            value={dueDate ? format(dueDate, 'yyyy-MM-dd') : ''}
                            onChange={(e) => {
                                const dateValue = e.target.value;
                                if (dateValue) {
                                    // Create date in local timezone to avoid timezone offset issues
                                    const [year, month, day] = dateValue.split('-').map(Number);
                                    setDueDate(new Date(year, month - 1, day));
                                } else {
                                    setDueDate(undefined);
                                }
                            }}
                            className="w-full"
                        />
                        <Input
                            type="time"
                            aria-label="Due time (optional)"
                            value={dueTime}
                            onChange={(e) => setDueTime(e.target.value)}
                            className="w-full"
                        />
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                        <div className="grid gap-2">
                            <Label htmlFor="recurrence">Recurrence</Label>
                            <Select onValueChange={(value) => setRecurrence(value || 'none')} value={recurrence}>
                                <SelectTrigger>
                                    <SelectValue placeholder="Recurrence" />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="none">None</SelectItem>
                                    <SelectItem value="daily">Daily</SelectItem>
                                    <SelectItem value="weekly">Weekly</SelectItem>
                                    <SelectItem value="monthly">Monthly</SelectItem>
                                    {dueDate && <SelectItem value={nthRecurrenceFor(dueDate)}>{recurrenceLabel(nthRecurrenceFor(dueDate))}</SelectItem>}
                                    {recurrence.startsWith('monthly-nth') && (!dueDate || recurrence !== nthRecurrenceFor(dueDate)) && <SelectItem value={recurrence}>{recurrenceLabel(recurrence)}</SelectItem>}
                                    <SelectItem value="yearly">Yearly</SelectItem>
                  <SelectItem value="repeatable">Repeatable (any time, never closes)</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                        <div className="grid gap-2">
                            <Label htmlFor="url">URL (Optional)</Label>
                            <Input
                                id="url"
                                type="url"
                                placeholder="https://example.com"
                                value={url}
                                onChange={(e) => setUrl(e.target.value)}
                            />
                        </div>
                    </div>
                    <div className="grid gap-2">
                        <Label htmlFor="description">Description (Optional)</Label>
                        <Textarea
                            id="description"
                            placeholder="Add additional context or details for this task..."
                            value={description}
                            onChange={(e) => setDescription(e.target.value)}
                            rows={3}
                            className="resize-none"
                        />
                    </div>
                </div>
                <DialogFooter className="shrink-0 border-t pt-4">
                    <Button variant="outline" onClick={() => setOpen(false)}>
                        Cancel
                    </Button>
                    <Button onClick={handleSave}>
                        Save changes
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

