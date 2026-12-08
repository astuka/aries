

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { Skeleton } from '@/components/ui/skeleton';
import type { TimeRange } from '@/lib/types';
import { useActivityLog } from '@/hooks/use-activity-log';

interface HourlyProductivityChartProps {
  timeRange: TimeRange;
}

export function HourlyProductivityChart({ timeRange }: HourlyProductivityChartProps) {
  const { getFilteredLogs, isLoading } = useActivityLog();

  if (isLoading) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Hourly Productivity</CardTitle>
        </CardHeader>
        <CardContent>
          <Skeleton className="h-64 w-full" />
        </CardContent>
      </Card>
    );
  }

  const activityLogs = getFilteredLogs(timeRange);
  const hourlyData = processHourlyProductivity(activityLogs);

  if (hourlyData.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Hourly Productivity</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="text-center text-muted-foreground py-8">
            <p>No task completion data for the selected time range.</p>
            <p className="text-sm">Complete some tasks to see your productivity patterns!</p>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Hourly Productivity</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={hourlyData}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis 
                dataKey="hour" 
                tickFormatter={(value) => {
                  const hour = parseInt(value);
                  if (hour === 0) return '12 AM';
                  if (hour < 12) return `${hour} AM`;
                  if (hour === 12) return '12 PM';
                  return `${hour - 12} PM`;
                }}
              />
              <YAxis />
              <Tooltip 
                formatter={(value) => [`${value} tasks`, 'Average Tasks Completed']}
                labelFormatter={(label) => {
                  const hour = parseInt(String(label));
                  if (hour === 0) return '12:00 AM';
                  if (hour < 12) return `${hour}:00 AM`;
                  if (hour === 12) return '12:00 PM';
                  return `${hour - 12}:00 PM`;
                }}
              />
              <Bar 
                dataKey="averageTasks" 
                fill="#3b82f6"
                radius={[4, 4, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </CardContent>
    </Card>
  );
}

// Process hourly productivity data
function processHourlyProductivity(activityLogs: any[]): Array<{
  hour: string;
  averageTasks: number;
}> {
  // Initialize hourly counters (7 AM to 8 PM = 14 hours)
  const hourlyCounts = new Map<number, { totalTasks: number; dayCount: number }>();
  
  // Initialize all hours from 7 to 20 (7 AM to 8 PM)
  for (let hour = 7; hour <= 20; hour++) {
    hourlyCounts.set(hour, { totalTasks: 0, dayCount: 0 });
  }

  // Track unique days to calculate averages
  const uniqueDays = new Set<string>();
  
  // Process activity logs for completed todos
  activityLogs
    .filter(log => log.type === 'todo' && log.action === 'completed')
    .forEach(log => {
      const date = new Date(log.timestamp);
      const hour = date.getHours();
      
      // Only include hours between 7 AM and 8 PM
      if (hour >= 7 && hour <= 20) {
        const dayKey = date.toDateString();
        uniqueDays.add(dayKey);
        
        const current = hourlyCounts.get(hour);
        if (current) {
          current.totalTasks += 1;
        }
      }
    });

  // Count how many days we have data for each hour
  const totalDays = uniqueDays.size;
  
  // Calculate averages and format data
  const result: Array<{ hour: string; averageTasks: number }> = [];
  
  for (let hour = 7; hour <= 20; hour++) {
    const data = hourlyCounts.get(hour);
    if (data) {
      // Count how many days had activity in this hour
      let daysWithActivity = 0;
      uniqueDays.forEach(dayKey => {
        const dayDate = new Date(dayKey);
        const hasActivityInHour = activityLogs.some(log => {
          if (log.type === 'todo' && log.action === 'completed') {
            const logDate = new Date(log.timestamp);
            return logDate.toDateString() === dayKey && logDate.getHours() === hour;
          }
          return false;
        });
        if (hasActivityInHour) {
          daysWithActivity++;
        }
      });
      
      const averageTasks = daysWithActivity > 0 ? data.totalTasks / daysWithActivity : 0;
      
      result.push({
        hour: hour.toString(),
        averageTasks: Math.round(averageTasks * 100) / 100 // Round to 2 decimal places
      });
    }
  }

  return result;
}

