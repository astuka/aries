

import { useRef, useCallback, useState } from 'react';

interface TouchPoint {
    x: number;
    y: number;
    id: number;
}

interface PinchState {
    center: { x: number; y: number };
    distance: number;
    initialScale: number;
}

interface TouchGesturesConfig {
    onPinchStart?: (center: { x: number; y: number }, scale: number) => void;
    onPinch?: (center: { x: number; y: number }, scale: number, delta: number) => void;
    onPinchEnd?: () => void;
    onPan?: (dx: number, dy: number, x: number, y: number) => void;
    onPanStart?: (x: number, y: number) => void;
    onPanEnd?: () => void;
    onTap?: (x: number, y: number) => void;
    onDoubleTap?: (x: number, y: number) => void;
    onLongPress?: (x: number, y: number) => void;
    onLongPressMove?: (x: number, y: number) => void;
    onLongPressEnd?: () => void;
    longPressDelay?: number;
    doubleTapDelay?: number;
}

export function useTouchGestures(config: TouchGesturesConfig) {
    const {
        onPinchStart,
        onPinch,
        onPinchEnd,
        onPan,
        onPanStart,
        onPanEnd,
        onTap,
        onDoubleTap,
        onLongPress,
        onLongPressMove,
        onLongPressEnd,
        longPressDelay = 400,
        doubleTapDelay = 300,
    } = config;

    // Touch tracking state
    const touchesRef = useRef<TouchPoint[]>([]);
    const pinchStateRef = useRef<PinchState | null>(null);
    const isPanningRef = useRef(false);
    const lastPanPosRef = useRef<{ x: number; y: number } | null>(null);
    const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const isLongPressActiveRef = useRef(false);
    const lastTapTimeRef = useRef(0);
    const lastTapPosRef = useRef<{ x: number; y: number } | null>(null);
    const touchStartPosRef = useRef<{ x: number; y: number } | null>(null);
    const hasMoved = useRef(false);

    // State for external components to know if we're in a gesture
    const [isGestureActive, setIsGestureActive] = useState(false);
    const [isPinching, setIsPinching] = useState(false);

    const getDistance = (touch1: TouchPoint, touch2: TouchPoint) => {
        const dx = touch2.x - touch1.x;
        const dy = touch2.y - touch1.y;
        return Math.sqrt(dx * dx + dy * dy);
    };

    const getCenter = (touch1: TouchPoint, touch2: TouchPoint) => ({
        x: (touch1.x + touch2.x) / 2,
        y: (touch1.y + touch2.y) / 2,
    });

    const clearLongPressTimer = useCallback(() => {
        if (longPressTimerRef.current) {
            clearTimeout(longPressTimerRef.current);
            longPressTimerRef.current = null;
        }
    }, []);

    const handleTouchStart = useCallback((e: React.TouchEvent) => {
        const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
        
        // Convert touches to our format
        const newTouches: TouchPoint[] = [];
        for (let i = 0; i < e.touches.length; i++) {
            const touch = e.touches[i];
            newTouches.push({
                x: touch.clientX - rect.left,
                y: touch.clientY - rect.top,
                id: touch.identifier,
            });
        }
        touchesRef.current = newTouches;
        hasMoved.current = false;

        if (newTouches.length === 2) {
            // Start pinch
            clearLongPressTimer();
            isPanningRef.current = false;
            isLongPressActiveRef.current = false;
            
            const distance = getDistance(newTouches[0], newTouches[1]);
            const center = getCenter(newTouches[0], newTouches[1]);
            
            pinchStateRef.current = {
                center,
                distance,
                initialScale: 1,
            };
            
            setIsPinching(true);
            setIsGestureActive(true);
            onPinchStart?.(center, 1);
        } else if (newTouches.length === 1) {
            // Single touch - could be pan, tap, or long press
            const touch = newTouches[0];
            touchStartPosRef.current = { x: touch.x, y: touch.y };
            lastPanPosRef.current = { x: touch.x, y: touch.y };
            
            // Start long press timer
            longPressTimerRef.current = setTimeout(() => {
                if (!hasMoved.current && touchesRef.current.length === 1) {
                    isLongPressActiveRef.current = true;
                    setIsGestureActive(true);
                    onLongPress?.(touch.x, touch.y);
                }
            }, longPressDelay);
        }
    }, [onPinchStart, onLongPress, longPressDelay, clearLongPressTimer]);

    const handleTouchMove = useCallback((e: React.TouchEvent) => {
        const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
        
        // Convert touches to our format
        const newTouches: TouchPoint[] = [];
        for (let i = 0; i < e.touches.length; i++) {
            const touch = e.touches[i];
            newTouches.push({
                x: touch.clientX - rect.left,
                y: touch.clientY - rect.top,
                id: touch.identifier,
            });
        }
        touchesRef.current = newTouches;

        if (newTouches.length === 2 && pinchStateRef.current) {
            // Continue pinch
            e.preventDefault();
            
            const distance = getDistance(newTouches[0], newTouches[1]);
            const center = getCenter(newTouches[0], newTouches[1]);
            const scale = distance / pinchStateRef.current.distance;
            
            onPinch?.(center, scale, scale - 1);
            
            pinchStateRef.current.distance = distance;
            pinchStateRef.current.center = center;
        } else if (newTouches.length === 1) {
            const touch = newTouches[0];
            
            // Check if we've moved enough to cancel tap/long press
            if (touchStartPosRef.current) {
                const dx = Math.abs(touch.x - touchStartPosRef.current.x);
                const dy = Math.abs(touch.y - touchStartPosRef.current.y);
                if (dx > 10 || dy > 10) {
                    hasMoved.current = true;
                    clearLongPressTimer();
                }
            }
            
            if (isLongPressActiveRef.current) {
                // Long press drag
                e.preventDefault();
                onLongPressMove?.(touch.x, touch.y);
            } else if (!pinchStateRef.current && hasMoved.current) {
                // Panning
                if (!isPanningRef.current) {
                    isPanningRef.current = true;
                    setIsGestureActive(true);
                    onPanStart?.(touch.x, touch.y);
                }
                
                if (lastPanPosRef.current) {
                    const dx = touch.x - lastPanPosRef.current.x;
                    const dy = touch.y - lastPanPosRef.current.y;
                    onPan?.(dx, dy, touch.x, touch.y);
                }
                lastPanPosRef.current = { x: touch.x, y: touch.y };
            }
        }
    }, [onPinch, onPan, onPanStart, onLongPressMove, clearLongPressTimer]);

    const handleTouchEnd = useCallback((e: React.TouchEvent) => {
        const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
        
        // Get remaining touches
        const remainingTouches: TouchPoint[] = [];
        for (let i = 0; i < e.touches.length; i++) {
            const touch = e.touches[i];
            remainingTouches.push({
                x: touch.clientX - rect.left,
                y: touch.clientY - rect.top,
                id: touch.identifier,
            });
        }
        
        const prevTouchCount = touchesRef.current.length;
        touchesRef.current = remainingTouches;
        
        clearLongPressTimer();

        if (prevTouchCount === 2 && remainingTouches.length < 2) {
            // Pinch ended
            pinchStateRef.current = null;
            setIsPinching(false);
            setIsGestureActive(false);
            onPinchEnd?.();
        }

        if (remainingTouches.length === 0) {
            // All touches ended
            if (isLongPressActiveRef.current) {
                isLongPressActiveRef.current = false;
                setIsGestureActive(false);
                onLongPressEnd?.();
            } else if (isPanningRef.current) {
                isPanningRef.current = false;
                setIsGestureActive(false);
                onPanEnd?.();
            } else if (!hasMoved.current && touchStartPosRef.current) {
                // It was a tap - check for double tap
                const now = Date.now();
                const timeSinceLastTap = now - lastTapTimeRef.current;
                
                if (
                    timeSinceLastTap < doubleTapDelay &&
                    lastTapPosRef.current &&
                    Math.abs(touchStartPosRef.current.x - lastTapPosRef.current.x) < 30 &&
                    Math.abs(touchStartPosRef.current.y - lastTapPosRef.current.y) < 30
                ) {
                    // Double tap
                    onDoubleTap?.(touchStartPosRef.current.x, touchStartPosRef.current.y);
                    lastTapTimeRef.current = 0;
                    lastTapPosRef.current = null;
                } else {
                    // Single tap (with delay to check for double)
                    const tapPos = { ...touchStartPosRef.current };
                    lastTapTimeRef.current = now;
                    lastTapPosRef.current = tapPos;
                    
                    // Fire tap immediately - doubleTap will override if needed
                    onTap?.(tapPos.x, tapPos.y);
                }
            }
            
            touchStartPosRef.current = null;
            lastPanPosRef.current = null;
            hasMoved.current = false;
        }
    }, [onPinchEnd, onPanEnd, onLongPressEnd, onTap, onDoubleTap, doubleTapDelay, clearLongPressTimer]);

    const handleTouchCancel = useCallback(() => {
        clearLongPressTimer();
        touchesRef.current = [];
        pinchStateRef.current = null;
        isPanningRef.current = false;
        isLongPressActiveRef.current = false;
        touchStartPosRef.current = null;
        lastPanPosRef.current = null;
        hasMoved.current = false;
        setIsPinching(false);
        setIsGestureActive(false);
    }, [clearLongPressTimer]);

    return {
        handlers: {
            onTouchStart: handleTouchStart,
            onTouchMove: handleTouchMove,
            onTouchEnd: handleTouchEnd,
            onTouchCancel: handleTouchCancel,
        },
        isGestureActive,
        isPinching,
    };
}

