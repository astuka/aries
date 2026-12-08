

import { useUser } from '@/hooks/use-user';
import { Heart } from 'lucide-react';
import { Skeleton } from '../ui/skeleton';

export function HealthIndicator() {
  const { user, isLoading } = useUser();

  if (isLoading) {
    return <Skeleton className="h-8 w-20" />;
  }

  // Health can go infinitely high, but still show warnings for low health
  const health = user.health;
  const isLowHealth = health <= 25;
  const isCriticalHealth = health <= 10;
  const isHighHealth = health > 100;

  return (
    <div className="flex items-center gap-2 rounded-full border bg-card px-3 py-1 text-sm font-medium shadow-xs">
      <Heart 
        className={`h-5 w-5 ${
          isCriticalHealth 
            ? 'text-red-500 fill-red-500' 
            : isLowHealth 
            ? 'text-orange-500 fill-orange-500' 
            : isHighHealth
            ? 'text-blue-500 fill-blue-500'
            : 'text-green-500 fill-green-500'
        }`} 
      />
      <span className="font-semibold">{health}</span>
      <span className="sr-only">Health</span>
    </div>
  );
}
