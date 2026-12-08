

import { useState, useEffect, useRef } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/hooks/use-toast';
import { useTodos } from '@/hooks/use-todos';
import type { Todo, Context } from '@/lib/types';
import { hasDueTime, nthRecurrenceFor, recurrenceLabel, withTime } from '@/lib/recurrence';
import { useUser } from '@/hooks/use-user';
import { useActivityLog } from '@/hooks/use-activity-log';

import { REFUND_CONFIG } from '@/lib/constants';
import { Combobox } from '../ui/combobox';
import { Trash2, Plus, Link, Gem, Target } from 'lucide-react';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '../ui/alert-dialog';
import { format, isValid } from 'date-fns';
import { cn } from '@/lib/utils';
import { useSearchParams } from '@/lib/navigation';
import { Label } from '../ui/label';

// A component for a single item in the cleanup list
function CleanupItem({ todo }: { todo: Todo }) {
  const { updateTodo, deleteTodo } = useTodos();
  const { contexts, addContext, updateGold } = useUser();
  const { toast } = useToast();
  const { logActivity } = useActivityLog();
  const searchParams = useSearchParams();
  const itemRef = useRef<HTMLDivElement>(null);

  // Local state for this specific todo item
  const [title, setTitle] = useState(todo.title);
  const [difficulty, setDifficulty] = useState(todo.difficulty || '');
  const [priority, setPriority] = useState(todo.priority || '');
  const [contextName, setContextName] = useState(todo.context || '');
  const [dueDate, setDueDate] = useState<Date | undefined>(todo.dueDate ? new Date(todo.dueDate) : undefined);
  const [recurrence, setRecurrence] = useState(todo.recurrence || 'none');
  const [dueTime, setDueTime] = useState(todo.dueDate && hasDueTime(todo.dueDate) ? format(new Date(todo.dueDate), 'HH:mm') : '');
  const [url, setUrl] = useState(todo.url || '');
  const [description, setDescription] = useState(todo.description || '');
  const [showOptionalFields, setShowOptionalFields] = useState(false);
  const [isHighlighted, setIsHighlighted] = useState(false);

  // Check if this item should be highlighted
  useEffect(() => {
    const highlightParam = searchParams.get('highlight');
    if (highlightParam === `todo-${todo.id}`) {
      setIsHighlighted(true);
      // Scroll into view
      setTimeout(() => {
        itemRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 100);
      // Remove highlight after animation
      setTimeout(() => {
        setIsHighlighted(false);
      }, 3000);
    }
  }, [searchParams, todo.id]);

  const handleSave = () => {
    if (title.trim() && difficulty && priority) {


      // Find the context object to get its ID
      let targetContext = null;
      if (contextName) {
        targetContext = contexts.find(c => c.name.toLowerCase() === contextName.toLowerCase());
        // If the context is new, add it
        if (!targetContext) {
          addContext(contextName);
        }
      }

      // Update the main todo state and Firestore
      const updateData: Partial<Todo> = {
        title,
        difficulty: difficulty as Todo['difficulty'],
        priority: priority as Todo['priority'],
        context: contextName || null,
        // Undated is allowed (Deck cards); repeatable todos never carry a due date.
                dueDate: dueDate && recurrence !== 'repeatable' ? withTime(dueDate, dueTime).toISOString() : null,
        recurrence: recurrence as Todo['recurrence'],
        url: url || null,
        description: description || null,
        contextId: targetContext ? targetContext.id : null,
      };

      updateTodo(todo.id, updateData);

      toast({
        title: 'Todo Updated!',
        description: `"${title}" has been categorized.`
      });
    } else {
      toast({
        variant: 'destructive',
        title: 'Incomplete!',
        description: 'Please fill out Title, Difficulty and Priority (the due date is optional).'
      })
    }
  };

  const handleDelete = () => {
    deleteTodo(todo.id);

    // Refund gold for todo deletion
    const refundAmount = REFUND_CONFIG.todo_deletion;
    updateGold(refundAmount);


    toast({
      title: 'Todo Deleted',
      description: `"${title}" has been removed. You received ${refundAmount} gold as a refund.`
    });
  }



  const contextOptions = contexts.map(c => ({
    value: c.name,
    label: c.name,
  }));




  return (
    <div
      ref={itemRef}
      className={cn(
        "p-4 border rounded-lg space-y-4 bg-card-foreground/5 transition-all duration-300",
        isHighlighted && "search-highlight-fade"
      )}
    >
      <Input
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        className="font-semibold text-lg"
        placeholder="Enter todo title..."
      />
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <Select onValueChange={setDifficulty} value={difficulty}>
          <SelectTrigger><SelectValue placeholder="Difficulty" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="easy">Easy</SelectItem>
            <SelectItem value="medium">Medium</SelectItem>
            <SelectItem value="hard">Hard</SelectItem>
          </SelectContent>
        </Select>
        <Select onValueChange={setPriority} value={priority}>
          <SelectTrigger><SelectValue placeholder="Priority" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="low">Low</SelectItem>
            <SelectItem value="medium">Medium</SelectItem>
            <SelectItem value="high">High</SelectItem>
          </SelectContent>
        </Select>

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

      {/* Optional fields toggle */}
      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          onClick={() => setShowOptionalFields(!showOptionalFields)}
          className="flex items-center gap-2"
        >
          <Plus className="h-4 w-4" />
          {showOptionalFields ? 'Hide' : 'Show'} Optional Fields
        </Button>
      </div>

      {/* Optional fields */}
      {showOptionalFields && (
        <div className="space-y-4 p-4 border rounded-lg bg-muted/50">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">

            <div className="space-y-2">
              <Label className="text-sm font-medium flex items-center gap-2">
                <Link className="h-4 w-4" />
                Context (Optional)
              </Label>
              <Combobox
                options={contextOptions}
                placeholder="Select or create context..."
                value={contextName}
                onChange={setContextName}
                className="w-full"
              />
            </div>
            <div className="space-y-2">
              <Label className="text-sm font-medium flex items-center gap-2">
                <Link className="h-4 w-4" />
                URL (Optional)
              </Label>
              <Input
                type="url"
                placeholder="https://example.com"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label className="text-sm font-medium">Recurrence (Optional)</Label>
              <Select onValueChange={(value) => setRecurrence(value || 'none')} value={recurrence}>
                <SelectTrigger><SelectValue placeholder="Recurrence" /></SelectTrigger>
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
          </div>
          <div className="space-y-2">
            <Label className="text-sm font-medium">Description (Optional)</Label>
            <Textarea
              placeholder="Add additional context or details for this task..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
              className="resize-none"
            />
          </div>
        </div>
      )}

      <div className="flex items-center gap-2">
        <Button onClick={handleSave}>Save</Button>
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button variant="ghost" className="text-muted-foreground hover:text-destructive">
              <Trash2 className="mr-2 h-4 w-4" />
              Delete
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Are you sure?</AlertDialogTitle>
              <AlertDialogDescription>
                This will permanently delete the todo "{title}". This action cannot be undone.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction onClick={handleDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
                Delete
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </div>
  );
}


export function CleanupTab() {
  const { todos, isLoading } = useTodos();

  const todosToClean = todos
    // Undated is allowed (backlog / 'next time' / Observed / Wishlist) once difficulty and priority are set.
    .filter((todo) => !todo.difficulty || !todo.priority)
    .sort((a, b) => {
      // Sort by creation date, oldest first
      const aCreatedAt = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const bCreatedAt = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      return aCreatedAt - bCreatedAt;
    });

  if (isLoading) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Cleanup Zone</CardTitle>
          <CardDescription>
            Loading your tasks...
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  if (todosToClean.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>All Clean!</CardTitle>
          <CardDescription>
            You've categorized all your tasks. Great job!
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Cleanup Zone</CardTitle>
        <CardDescription>
          Add details to your tasks to make them easier to manage and track.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {todosToClean.map((todo) => (
          <CleanupItem key={todo.id} todo={todo} />
        ))}
      </CardContent>
    </Card>
  );
}
