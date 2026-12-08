

import { useState } from 'react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { GoldTimelineChart } from './analytics/gold-timeline-chart';
import { TaskCompletionChart } from './analytics/habit-frequency-chart';
import { HourlyProductivityChart } from './analytics/hourly-productivity-chart';
import type { TimeRange } from '@/lib/types';

interface AnalyticsSectionProps { }

export function AnalyticsSection({ }: AnalyticsSectionProps) {
  const [timeRange, setTimeRange] = useState<TimeRange>('7days');

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-semibold">Analytics</h3>
        <Tabs value={timeRange} onValueChange={(value) => setTimeRange(value as TimeRange)}>
          <TabsList>
            <TabsTrigger value="7days">7 Days</TabsTrigger>
            <TabsTrigger value="30days">30 Days</TabsTrigger>
            <TabsTrigger value="all">All Time</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <div className="md:col-span-2">
          <GoldTimelineChart timeRange={timeRange} />
        </div>
        <div className="md:col-span-2">
          <TaskCompletionChart timeRange={timeRange} />
        </div>
        <div className="md:col-span-2">
          <HourlyProductivityChart timeRange={timeRange} />
        </div>
      </div>
    </div>
  );
}
