import { useOverdueCleanup } from '@/hooks/use-overdue-cleanup';

export function AutoPuntProvider() {
  // Note: The old useAutoPunt hook was removed as the skill tree daily reset
  // now handles auto-punt behavior for nodes. The TODO auto-punt was vestigial
  // and caused duplicate damage.
  useOverdueCleanup();
  return null;
}
