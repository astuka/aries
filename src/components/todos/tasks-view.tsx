import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { TodayTab } from './today-tab';
import { AllTodosTab } from './all-todos-tab';
import { CalendarTab } from './calendar-tab';
import { CleanupTab } from './cleanup-tab';

// The planner screens (kept from the desktop app) behind one view: Today, All, Calendar, Cleanup.
export function TasksView() {
  return (
    <div className="h-full overflow-y-auto overscroll-contain px-3 pt-4 sm:px-4 md:px-8 md:pt-20" style={{ paddingBottom: 'calc(2.5rem + var(--app-bottom-inset, 0px))' }}>
      <div className="mx-auto max-w-4xl">
        <Tabs defaultValue="today">
          <TabsList>
            <TabsTrigger value="today">Today</TabsTrigger>
            <TabsTrigger value="all">All</TabsTrigger>
            <TabsTrigger value="calendar">Calendar</TabsTrigger>
            <TabsTrigger value="cleanup">Cleanup</TabsTrigger>
          </TabsList>
          <TabsContent value="today"><TodayTab /></TabsContent>
          <TabsContent value="all"><AllTodosTab /></TabsContent>
          <TabsContent value="calendar"><CalendarTab /></TabsContent>
          <TabsContent value="cleanup"><CleanupTab /></TabsContent>
        </Tabs>
      </div>
    </div>
  );
}
