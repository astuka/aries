import { Factory, Layers, Library, CalendarDays, PenTool, Hexagon, Map, type LucideIcon } from 'lucide-react';
import type { AppView } from './app-nav';

/** The main views, in sidebar order. Each view's root element sets data-view={id} so --view-accent applies. */
export const VIEWS: { id: AppView; label: string; icon: LucideIcon; hint: string }[] = [
  { id: 'factory', label: 'Factory', icon: Factory, hint: 'Daily routine floor' },
  { id: 'deck', label: 'Deck', icon: Layers, hint: 'Undated tasks and fun cards' },
  { id: 'schedule', label: 'Schedule', icon: CalendarDays, hint: 'Dated tasks on a calendar' },
  { id: 'library', label: 'Library', icon: Library, hint: 'Notes, docs and skills' },
  { id: 'reviews', label: 'Reviews', icon: PenTool, hint: 'Mark up images' },
  { id: 'skills', label: 'Skill Tree', icon: Hexagon, hint: 'Skill growth' },
  { id: 'achievements', label: 'Achievements', icon: Map, hint: 'Long-term quest map' },
];
