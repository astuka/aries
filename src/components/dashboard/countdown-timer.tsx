

import { useState, useEffect } from 'react';
import { Clock } from 'lucide-react';

export function CountdownTimer() {
  const [currentTime, setCurrentTime] = useState<string>('');
  const [timeTo8PM, setTimeTo8PM] = useState<string>('');

  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      
      // Use toLocaleString with timeZone to get proper Los Angeles time
      const laTime = new Date(now.toLocaleString("en-US", {timeZone: "America/Los_Angeles"}));
      
      // Format current LA time with AM/PM
      const timeString = laTime.toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: true
      });
      setCurrentTime(timeString);
      
      // Calculate time until 8:00 PM LA time
      const targetTime = new Date(laTime);
      targetTime.setHours(20, 0, 0, 0); // 8:00 PM
      
      // If it's already past 8 PM, set target to next day
      if (laTime >= targetTime) {
        targetTime.setDate(targetTime.getDate() + 1);
      }
      
      const diffMs = targetTime.getTime() - laTime.getTime();
      const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
      const diffMinutes = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));
      
      setTimeTo8PM(`${diffHours.toString().padStart(2, '0')}:${diffMinutes.toString().padStart(2, '0')}`);
    };

    // Update immediately
    updateTime();
    
    // Update every minute
    const interval = setInterval(updateTime, 60000);
    
    return () => clearInterval(interval);
  }, []);

  return (
    <div className="flex items-center gap-2 text-sm text-muted-foreground">
      <Clock className="h-4 w-4" />
      <div className="flex flex-col">
        <span>Time: {currentTime} PST</span>
        <span className="text-xs">Until 8PM: {timeTo8PM}</span>
      </div>
    </div>
  );
}
