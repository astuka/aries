

import React from 'react';
import { cn } from '@/lib/utils';
import type { SkillNodeType, SkillNodeStatus } from '@/lib/types';
import { STATUS_STYLE } from '@/lib/node-status';
import { useLinkedNotes } from '@/hooks/use-note-links';
import { openNote } from '@/lib/app-nav';
import { FileText } from 'lucide-react';
import { Check, Plus, Link } from 'lucide-react';

interface SkillNodeProps {
    id: string;
    type: SkillNodeType;
    x: number;
    y: number;
    label: string;
    checked: boolean;
    url?: string | null; // Optional URL attached to the node
    isActive?: boolean; // Highlighted/Hovered
    isSelected?: boolean; // Selected for multi-drag
    isHighlighted?: boolean; // Highlighted for daily planning
    onClick: (e: React.MouseEvent) => void;
    onDoubleClick?: (e: React.MouseEvent) => void;
    onAuxClick?: (e: React.MouseEvent) => void; // For middle mouse click
    onMouseDown: (e: React.MouseEvent) => void;
    onMouseUp: (e: React.MouseEvent) => void;
    // Touch event handlers for mobile support
    onTouchStart?: (e: React.TouchEvent) => void;
    onTouchMove?: (e: React.TouchEvent) => void;
    onTouchEnd?: (e: React.TouchEvent) => void;
    scale: number;
    // New props for streak and neglect
    streak?: number;
    daysSinceLastCompletion?: number | null; // Legacy - kept for backward compatibility
    resetsSinceLastCompletion?: number | null; // New reset-based tracking
    status?: SkillNodeStatus | null; // Star Map state: parked, shown as a dashed coloured ring
}

// Get neglect color based on days since last completion
// Starts at yellow, goes through orange to red as neglect increases
function getNeglectColor(days: number | null | undefined): string {
    if (days === null || days === undefined) return ''; // No color for first-time habits
    if (days <= 1) return ''; // Recently done, no neglect color
    if (days <= 3) return 'border-yellow-500 bg-yellow-900/50';
    if (days <= 7) return 'border-orange-500 bg-orange-900/50';
    return 'border-red-500 bg-red-900/50';
}

// Get decay color based on days since last completion (for routine/task nodes)
// Starts at yellow, goes through orange to red as decay increases
function getDecayColor(days: number | null | undefined): string {
    if (days === null || days === undefined) return ''; // No color if never completed or just completed
    if (days <= 1) return ''; // First day, no decay color (base penalty)
    if (days <= 3) return 'border-yellow-500 bg-yellow-900/50';
    if (days <= 7) return 'border-orange-500 bg-orange-900/50';
    return 'border-red-500 bg-red-900/50';
}

export function SkillNodeComponent({
    status,
    id,
    type,
    x,
    y,
    label,
    checked,
    url,
    isActive,
    isSelected,
    isHighlighted,
    onClick,
    onDoubleClick,
    onAuxClick,
    onMouseDown,
    onMouseUp,
    onTouchStart,
    onTouchMove,
    onTouchEnd,
    scale,
    streak,
    daysSinceLastCompletion,
    resetsSinceLastCompletion,
}: SkillNodeProps) {
    // Styles based on types (PoE/FFX inspiration)
    // Goal: Large, ornate, Gold/Purple center.
    // Skill: Medium, Silver/Gray.
    // Routine/Task/Habit: Small, plain/White.

    const size = type === 'goal' ? 80 : type === 'skill' ? 50 : 30;

    let baseClasses = "rounded-full flex items-center justify-center border-2 transition-all duration-300 relative select-none";
    let typeClasses = "";
    const isRoutine = type === 'routine';
    const isHabit = type === 'habit';
    const isTask = type === 'task';

    // Use resetsSinceLastCompletion if available, otherwise fall back to daysSinceLastCompletion for migration
    const resetsSince = resetsSinceLastCompletion !== null && resetsSinceLastCompletion !== undefined 
        ? resetsSinceLastCompletion 
        : daysSinceLastCompletion;
    
    // Get neglect color for habit nodes (silent - only visual)
    const neglectColorClass = isHabit && !checked ? getNeglectColor(resetsSince) : '';
    // Get decay color for routine/task nodes (visual indicator of increasing health loss)
    const decayColorClass = (isRoutine || isTask) && !checked && !status ? getDecayColor(resetsSince) : '';
    const statusStyle = status ? STATUS_STYLE[status] : null;
    const linkedNotes = useLinkedNotes('node', id);

    if (type === 'goal') {
        typeClasses = checked
            ? "bg-yellow-500 border-yellow-300 shadow-[0_0_20px_rgba(234,179,8,0.6)]"
            : "bg-gray-900 border-yellow-700";
    } else if (type === 'skill') {
        typeClasses = checked
            ? "bg-slate-500 border-slate-300 shadow-[0_0_15px_rgba(148,163,184,0.5)]"
            : "bg-gray-900 border-slate-700";
    } else if (isHabit && neglectColorClass) {
        // Habit with neglect - use neglect color
        typeClasses = checked
            ? "bg-white border-white shadow-[0_0_10px_rgba(255,255,255,0.4)] text-black"
            : neglectColorClass;
    } else if (decayColorClass) {
        // Routine/Task with decay - use decay color
        typeClasses = checked
            ? "bg-white border-white shadow-[0_0_10px_rgba(255,255,255,0.4)] text-black"
            : decayColorClass;
    } else { // Routine, Task, or Habit without neglect/decay
        typeClasses = checked
            ? "bg-white border-white shadow-[0_0_10px_rgba(255,255,255,0.4)] text-black"
            : "bg-gray-900 border-gray-500 text-gray-400";
    }

    // Label positioning
    const showLabel = scale > 0.5; // Hide labels when zoomed out too far

    // Show streak for routine nodes (number in center)
    const showStreak = isRoutine && streak && streak > 0;

    return (
        <div
            className={cn("absolute transform -translate-x-1/2 -translate-y-1/2 group cursor-pointer touch-none", isActive && "z-10", "group-hover:z-50")}
            style={{
                left: x,
                top: y,
                width: size,
                height: size,
            }}
            onClick={onClick}
            onDoubleClick={onDoubleClick}
            onAuxClick={onAuxClick}
            onMouseDown={onMouseDown}
            onMouseUp={onMouseUp}
            onTouchStart={onTouchStart}
            onTouchMove={onTouchMove}
            onTouchEnd={onTouchEnd}
        >
            {/* Star Map status ring (parked node) */}
            {statusStyle && (
                <div
                    title={statusStyle.label}
                    className="absolute rounded-full border-2 border-dashed pointer-events-none"
                    style={{ width: size + 12, height: size + 12, left: -6, top: -6, borderColor: statusStyle.color }}
                />
            )}
            {/* Highlight Ring - outer ring for daily planning highlights */}
            {isHighlighted && (
                <div 
                    className="absolute inset-0 rounded-full border-4 border-yellow-400 shadow-[0_0_15px_rgba(250,204,21,0.8)] pointer-events-none"
                    style={{
                        width: size + 8,
                        height: size + 8,
                        left: -4,
                        top: -4,
                    }}
                />
            )}
            
            {/* URL Indicator - small circle with link icon in top-right */}
            {url && (
                <div 
                    className="absolute flex items-center justify-center rounded-full bg-blue-500 border border-blue-400 shadow-[0_0_6px_rgba(59,130,246,0.6)] pointer-events-none z-20"
                    style={{
                        width: size > 40 ? 16 : 12,
                        height: size > 40 ? 16 : 12,
                        right: size > 40 ? -4 : -2,
                        top: size > 40 ? -4 : -2,
                    }}
                >
                    <Link className={cn("text-white", size > 40 ? "w-2.5 h-2.5" : "w-2 h-2")} />
                </div>
            )}
            
            {/* Notes badge - linked Library notes; click opens the first one */}
            {linkedNotes.length > 0 && (
                <button
                    type="button"
                    title={linkedNotes.map((n) => n.title).join('\n')}
                    aria-label={`Open note: ${linkedNotes[0].title}`}
                    onMouseDown={(e) => e.stopPropagation()}
                    onTouchStart={(e) => e.stopPropagation()}
                    onClick={(e) => { e.stopPropagation(); openNote(linkedNotes[0].id); }}
                    className="absolute z-20 flex items-center justify-center rounded-full border border-amber-300 bg-amber-500 shadow-[0_0_6px_rgba(245,158,11,0.6)]"
                    style={{ width: size > 40 ? 16 : 12, height: size > 40 ? 16 : 12, left: size > 40 ? -4 : -2, top: size > 40 ? -4 : -2 }}
                >
                    <FileText className={cn('text-white', size > 40 ? 'h-2.5 w-2.5' : 'h-2 w-2')} />
                </button>
            )}

            {/* Main Node Circle */}
            <div className={cn(
                baseClasses, 
                typeClasses, 
                "w-full h-full", 
                isRoutine && "border-dashed",
                isTask && "border-solid",
                isSelected && "ring-2 ring-blue-400 ring-offset-2 ring-offset-gray-900"
            )}>
                {/* Inner Ring for aesthetics */}
                <div className={cn(
                    "rounded-full border w-[80%] h-[80%]",
                    checked ? "border-current opacity-50" : "border-gray-700"
                )} />

                {/* Streak display for routine nodes (number in center) */}
                {showStreak ? (
                    <span className={cn(
                        "absolute text-xs font-bold",
                        checked ? "text-black" : "text-white"
                    )}>
                        {streak}
                    </span>
                ) : isHabit ? (
                    // Habit nodes always show a plus icon (checked or unchecked)
                    <Plus className={cn("absolute", "w-4 h-4", checked ? "text-black" : neglectColorClass ? "text-current" : "text-gray-400")} />
                ) : checked ? (
                    // Other nodes show check icon only when checked
                    <Check className={cn("absolute", (type === 'routine' || type === 'task') ? "w-4 h-4" : "w-8 h-8")} />
                ) : null}

                {/* Hover Glow */}
                <div className="absolute inset-0 rounded-full opacity-0 group-hover:opacity-100 bg-white/10 transition-opacity" />
            </div>

            {/* Label */}
            {showLabel && (
                <div className={cn(
                    "absolute top-full mt-2 left-1/2 -translate-x-1/2 whitespace-nowrap text-xs font-semibold px-2 py-1 rounded bg-black/80 text-white pointer-events-none transition-opacity z-9999",
                    isActive ? "opacity-100" : "opacity-0 group-hover:opacity-100"
                )}>
                    {label}
                </div>
            )}
        </div>
    );
}
