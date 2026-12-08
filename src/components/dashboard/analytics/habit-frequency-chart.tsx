

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, ReferenceLine } from 'recharts';
import { Skeleton } from '@/components/ui/skeleton';
import type { TimeRange } from '@/lib/types';
import { processTaskCompletionNetScore } from '@/lib/analytics-utils';
import { useActivityLog } from '@/hooks/use-activity-log';

interface TaskCompletionChartProps {
  timeRange: TimeRange;
}

export function TaskCompletionChart({ timeRange }: TaskCompletionChartProps) {
  const { getFilteredLogs, isLoading } = useActivityLog();

  if (isLoading) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Task Performance Over Time</CardTitle>
        </CardHeader>
        <CardContent>
          <Skeleton className="h-64 w-full" />
        </CardContent>
      </Card>
    );
  }

  const activityLogs = getFilteredLogs(timeRange);
  const taskData = processTaskCompletionNetScore(activityLogs, timeRange);

  if (taskData.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Task Performance Over Time</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="text-center text-muted-foreground py-8">
            <p>No task activity for the selected time range.</p>
            <p className="text-sm">Complete or punt some tasks to see your progress!</p>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Task Performance Over Time</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={taskData}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="date" />
              <YAxis />
              <ReferenceLine y={0} stroke="#666" strokeDasharray="2 2" />
              <Tooltip 
                formatter={(value, name) => {
                    return [`${value}`, 'Net Score (Completed - Punted)'];
                }}
                labelFormatter={(label) => `Date: ${label}`}
              />
              <Legend />
              <Line
                type="monotone"
                dataKey="netScore"
                stroke="#3b82f6"
                strokeWidth={3}
                dot={{ r: 4 }}
                name="Net Productivity"
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </CardContent>
    </Card>
  );
}
