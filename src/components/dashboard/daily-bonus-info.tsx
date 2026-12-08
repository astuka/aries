

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Tag, Gem, Coins } from 'lucide-react';
import { getCurrentPSTDate } from '@/lib/daily-bonuses';

export function DailyBonusInfo() {
  const today = getCurrentPSTDate();
  
  return (
    <Card className="border-purple-200 bg-purple-50/50">
      <CardHeader className="pb-3">
        <CardTitle className="text-lg flex items-center gap-2">
          <Tag className="h-5 w-5 text-purple-600" />
          Daily Bonuses
        </CardTitle>
        <CardDescription>
          Special rewards that reset every day at midnight PST
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex items-center gap-3 p-3 bg-orange-100 rounded-lg">
          <Coins className="h-5 w-5 text-orange-600" />
          <div>
            <p className="font-medium text-orange-800">Break Discounts</p>
            <p className="text-sm text-orange-700">~20% of breaks are 50% off today</p>
          </div>
        </div>
        
        <div className="flex items-center gap-3 p-3 bg-green-100 rounded-lg">
          <Gem className="h-5 w-5 text-green-600" />
          <div>
            <p className="font-medium text-green-800">Habit Bonuses</p>
            <p className="text-sm text-green-700">~20% of habits give 2x gold today</p>
          </div>
        </div>
        
        <div className="text-xs text-muted-foreground text-center pt-2 border-t">
          Today: {today} • Resets at midnight PST
        </div>
      </CardContent>
    </Card>
  );
}
