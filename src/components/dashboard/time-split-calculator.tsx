

import { useSkillTree } from '@/hooks/use-skill-tree';
import { useState, useEffect } from 'react';
import { Clock } from 'lucide-react';

// Flat 15 minutes per Task or Routine node
const MINUTES_PER_NODE = 15;

export function TimeSplitCalculator() {
  const { pendingTasksAndRoutines, isLoading } = useSkillTree();
  const [timeTo8PM, setTimeTo8PM] = useState<number>(0); // in minutes

  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      
      // Use toLocaleString with timeZone to get proper Los Angeles time
      const laTime = new Date(now.toLocaleString("en-US", {timeZone: "America/Los_Angeles"}));
      
      // Calculate time until 8:00 PM LA time
      const targetTime = new Date(laTime);
      targetTime.setHours(20, 0, 0, 0); // 8:00 PM
      
      // If it's already past 8 PM, set target to next day
      if (laTime >= targetTime) {
        targetTime.setDate(targetTime.getDate() + 1);
      }
      
      const diffMs = targetTime.getTime() - laTime.getTime();
      const diffMinutes = Math.floor(diffMs / (1000 * 60));
      
      setTimeTo8PM(diffMinutes);
    };

    // Update immediately
    updateTime();
    
    // Update every minute
    const interval = setInterval(updateTime, 60000);
    
    return () => clearInterval(interval);
  }, []);

  // Calculate total estimated time in minutes (15 min per node)
  const totalEstimatedMinutes = pendingTasksAndRoutines * MINUTES_PER_NODE;

  // Calculate split: time until 8pm - estimated time
  const splitMinutes = timeTo8PM - totalEstimatedMinutes;
  const isNegative = splitMinutes < 0;
  const absSplitMinutes = Math.abs(splitMinutes);
  
  // Convert to hours and minutes
  const hours = Math.floor(absSplitMinutes / 60);
  const minutes = absSplitMinutes % 60;
  const splitTime = `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}`;

  if (isLoading) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Clock className="h-4 w-4" />
        <span>Split: ...</span>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2 text-sm">
      <Clock className="h-4 w-4" />
      <span className={isNegative ? "text-red-500" : "text-green-500"}>
        Split: {isNegative ? '-' : '+'}{splitTime}
      </span>
    </div>
  );
}
