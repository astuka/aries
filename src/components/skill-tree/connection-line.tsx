

import React from 'react';
import { cn } from '@/lib/utils';

interface ConnectionLineProps {
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    isActive?: boolean;
    edgeId?: string;
    onClick?: (e: React.MouseEvent) => void;
    isDeleteMode?: boolean;
}

export function ConnectionLine({ x1, y1, x2, y2, isActive = false, edgeId, onClick, isDeleteMode = false }: ConnectionLineProps) {
    // Calculate a nice localized curve
    // Distance between points
    const dist = Math.sqrt(Math.pow(x2 - x1, 2) + Math.pow(y2 - y1, 2));

    // Control point offset based on distance? Or simply fixed curvature?
    // Let's try a simple quadratic bezier or cubic.
    // Standard golden curved lines in PoE/FFX usually go straight then curve?
    // Let's just use a straight line for now, maybe with a slight glow.
    // Or a slight bezier. 
    // Let's do a straight line first, it's safer for arbitrary graph layouts.
    // Actually, PoE uses straight golden lines. FFX uses straight lines on grid.

    // Calculate angle for the line
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const hitAreaWidth = 20; // Wider hit area for easier clicking

    return (
        <g>
            {/* Invisible wider hit area for easier clicking */}
            {onClick && (
                <line
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    stroke="transparent"
                    strokeWidth={hitAreaWidth}
                    className={cn(
                        "cursor-pointer",
                        isDeleteMode && "hover:stroke-red-500/30"
                    )}
                    onClick={onClick}
                    style={{ pointerEvents: 'auto' }}
                    onMouseDown={(e) => {
                        e.stopPropagation();
                    }}
                />
            )}
            {/* Visible line */}
            <line
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={isActive ? "#fbbf24" : isDeleteMode ? "#ef4444" : "#4b5563"} // Red in delete mode, Amber-400 for active (gold), Gray-600 for inactive
                strokeWidth={isActive ? 3 : isDeleteMode ? 3 : 2}
                className={cn(
                    "transition-colors duration-300",
                    isDeleteMode && "hover:stroke-red-400"
                )}
                style={{
                    filter: isActive ? "drop-shadow(0 0 4px #fbbf24)" : isDeleteMode ? "drop-shadow(0 0 4px #ef4444)" : "none",
                    pointerEvents: onClick ? 'none' : 'auto' // Let the hit area handle clicks
                }}
            />
        </g>
    );
}
