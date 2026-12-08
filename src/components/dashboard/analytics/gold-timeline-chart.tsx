

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, ReferenceLine } from 'recharts';
import { Skeleton } from '@/components/ui/skeleton';
import type { TimeRange } from '@/lib/types';
import { processGoldNetScore } from '@/lib/analytics-utils';
import { useActivityLog } from '@/hooks/use-activity-log';

interface GoldTimelineChartProps {
  timeRange: TimeRange;
}

export function GoldTimelineChart({ timeRange }: GoldTimelineChartProps) {
  const { getFilteredLogs, isLoading } = useActivityLog();

  if (isLoading) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Gold Flow Over Time</CardTitle>
        </CardHeader>
        <CardContent>
          <Skeleton className="h-64 w-full" />
        </CardContent>
      </Card>
    );
  }

  const activityLogs = getFilteredLogs(timeRange);
  const goldData = processGoldNetScore(activityLogs, timeRange);

  if (goldData.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Gold Flow Over Time</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="text-center text-muted-foreground py-8">
            <p>No gold activity for the selected time range.</p>
            <p className="text-sm">Complete tasks or take breaks to see your gold flow!</p>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Gold Flow Over Time</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={goldData}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="date" />
              <YAxis />
              <ReferenceLine y={0} stroke="#666" strokeDasharray="2 2" />
              <Tooltip 
                formatter={(value, name) => {
                    return [`${value} gold`, 'Net Gold (Earned - Spent)'];
                }}
                labelFormatter={(label) => `Date: ${label}`}
              />
              <Legend />
              <Line
                type="monotone"
                dataKey="netScore"
                stroke="#f59e0b"
                strokeWidth={3}
                dot={{ r: 4 }}
                name="Net Gold"
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </CardContent>
    </Card>
  );
}
