

import React, { useState, useRef, useEffect, useCallback } from 'react';
import { useSearchParams, useRouter } from '@/lib/navigation';
import { useSkillTree } from '@/hooks/use-skill-tree';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Plus, Move, Edit, CheckSquare, ZoomIn, ZoomOut, Maximize, MousePointer2, Trash2, Hand, Highlighter, Type, Calendar, Sparkles, Dice6, Inbox, Heart } from 'lucide-react';
import { SkillNodeComponent } from './skill-node';
import { ConnectionLine } from './connection-line';
import { TextBoxComponent } from './text-box';
import { SkillNodeType } from '@/lib/types';
import { isLever } from '@/lib/node-status'; // factory levers live only on the Factory floor
import { cn } from '@/lib/utils'; // Assuming global utils
import { useToast } from '@/hooks/use-toast';
import { useTouchGestures } from '@/hooks/use-touch-gestures';
import { useIsMobile } from '@/hooks/use-mobile';
import { useInbox } from '@/hooks/use-inbox';
import { useUser } from '@/hooks/use-user';
import { InboxModal } from '@/components/dashboard/inbox-modal';
import { Badge } from '@/components/ui/badge';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';

export function SkillTreeCanvas() {
    const {
        nodes,
        edges,
        textBoxes,
        addNode,
        updateNode,
        updateNodes,
        deleteNode,
        deleteNodes,
        addEdge,
        deleteEdge,
        toggleNodeCheck,
        toggleNodeHighlight,
        addTextBox,
        updateTextBox,
        deleteTextBox,
        isLoading,
        saveToDb,
        manualDailyReset,
        manualDailyResetNoDamage,
        pendingTasksAndRoutines,
    } = useSkillTree();
    const { toast } = useToast();
    const searchParams = useSearchParams();
    const router = useRouter();
    const isMobile = useIsMobile();
    const { items: inboxItems } = useInbox();
    const { user, isLoading: userLoading } = useUser();
    const [inboxOpen, setInboxOpen] = useState(false);
    const [dailyResetConfirmOpen, setDailyResetConfirmOpen] = useState(false);
    const [isResetting, setIsResetting] = useState(false);

    // Canvas State
    const wrapperRef = useRef<HTMLDivElement>(null);
    const [viewport, setViewport] = useState({ x: 0, y: 0, scale: 1 });
    const [isEditMode, setIsEditMode] = useState(false);
    const [activeTool, setActiveTool] = useState<'move' | 'connect' | 'delete' | 'select' | 'highlighter' | 'textbox' | 'goal' | 'skill' | 'routine' | 'task' | 'habit'>('move');
    const hasCenteredRef = useRef(false);

    // Interaction State
    const [isDragging, setIsDragging] = useState(false);
    const [dragStart, setDragStart] = useState({ x: 0, y: 0 });
    const [tempLine, setTempLine] = useState<{ sourceId: string; x2: number; y2: number } | null>(null);
    const [draggedNode, setDraggedNode] = useState<string | null>(null);
    
    // Multi-select state
    const [selectedNodes, setSelectedNodes] = useState<Set<string>>(new Set());
    const [selectionBox, setSelectionBox] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null);
    const [isDraggingSelection, setIsDraggingSelection] = useState(false);
    const [dragSelectionStart, setDragSelectionStart] = useState<{ x: number; y: number; nodeOffsets: Map<string, { dx: number; dy: number }> } | null>(null);
    
    // Track if we actually dragged (to prevent rename modal on drag)
    const [hasDragged, setHasDragged] = useState(false);
    const [mouseDownPos, setMouseDownPos] = useState<{ x: number; y: number } | null>(null);
    
    // Node Creation Drag State
    const [draggingNodeType, setDraggingNodeType] = useState<SkillNodeType | null>(null);
    const [dragPreviewPos, setDragPreviewPos] = useState<{ x: number; y: number } | null>(null);
    
    // Text Box Creation Drag State
    const [draggingTextBox, setDraggingTextBox] = useState<boolean>(false);
    const [textBoxDragPreviewPos, setTextBoxDragPreviewPos] = useState<{ x: number; y: number } | null>(null);
    
    // Rename Dialog State
    const [renameDialogOpen, setRenameDialogOpen] = useState(false);
    const [nodeToRename, setNodeToRename] = useState<string | null>(null);
    const [renameValue, setRenameValue] = useState('');
    const [urlValue, setUrlValue] = useState('');
    const [nodeTypeValue, setNodeTypeValue] = useState<SkillNodeType>('task');
    
    // Text Box State
    const [draggedTextBox, setDraggedTextBox] = useState<string | null>(null);
    const [editingTextBox, setEditingTextBox] = useState<string | null>(null);
    const [textBoxEditValue, setTextBoxEditValue] = useState('');
    const [textBoxEditDialogOpen, setTextBoxEditDialogOpen] = useState(false);

    // Touch-specific state
    const [touchDraggedNode, setTouchDraggedNode] = useState<string | null>(null);
    const touchNodeStartPosRef = useRef<{ nodeId: string; startX: number; startY: number; nodeX: number; nodeY: number } | null>(null);
    const lastTouchTapRef = useRef<{ nodeId: string; time: number } | null>(null);
    const pinchStartViewportRef = useRef<{ x: number; y: number; scale: number } | null>(null);
    // Track if we've handled a touch event to prevent double-firing from click events on mobile
    const touchHandledRef = useRef<{ nodeId: string; time: number } | null>(null);

    // Helper to convert screen coordinates to world coordinates for touch
    const screenToWorldTouch = useCallback((screenX: number, screenY: number) => {
        if (!wrapperRef.current) return { x: 0, y: 0 };
        const rect = wrapperRef.current.getBoundingClientRect();
        return {
            x: (screenX - viewport.x) / viewport.scale,
            y: (screenY - viewport.y) / viewport.scale
        };
    }, [viewport]);

    // Touch gesture handlers for canvas
    const { handlers: touchHandlers, isPinching } = useTouchGestures({
        onPinchStart: useCallback((center: { x: number; y: number }) => {
            // Store current viewport state for pinch calculations
            pinchStartViewportRef.current = { ...viewport };
        }, [viewport]),
        
        onPinch: useCallback((center: { x: number; y: number }, scale: number) => {
            if (!pinchStartViewportRef.current || !wrapperRef.current) return;
            
            const startViewport = pinchStartViewportRef.current;
            const newScale = Math.min(Math.max(0.1, startViewport.scale * scale), 3);
            
            // Calculate world position of pinch center before zoom
            const worldCenterX = (center.x - startViewport.x) / startViewport.scale;
            const worldCenterY = (center.y - startViewport.y) / startViewport.scale;
            
            // Adjust viewport so the same world point stays under the pinch center
            const newX = center.x - worldCenterX * newScale;
            const newY = center.y - worldCenterY * newScale;
            
            setViewport({
                x: newX,
                y: newY,
                scale: newScale
            });
        }, []),
        
        onPinchEnd: useCallback(() => {
            pinchStartViewportRef.current = null;
        }, []),
        
        onPanStart: useCallback(() => {
            // Panning handled in onPan
        }, []),
        
        onPan: useCallback((dx: number, dy: number) => {
            setViewport(prev => ({
                ...prev,
                x: prev.x + dx,
                y: prev.y + dy
            }));
        }, []),
        
        longPressDelay: 300,
        doubleTapDelay: 300,
    });

    // Zoom Handling
    const handleWheel = (e: React.WheelEvent) => {
        e.preventDefault(); // Prevent page scroll when zooming
        if (!wrapperRef.current) return;

        const rect = wrapperRef.current.getBoundingClientRect();
        // Get mouse position relative to the canvas
        const screenMouseX = e.clientX - rect.left;
        const screenMouseY = e.clientY - rect.top;

        const scaleAmount = -e.deltaY * 0.001;
        const oldScale = viewport.scale;
        const newScale = Math.min(Math.max(0.1, oldScale + scaleAmount));

        // Calculate world position of mouse before zoom
        // worldMouse = (screenMouse - viewport.xy) / currentScale
        const worldMouseX = (screenMouseX - viewport.x) / oldScale;
        const worldMouseY = (screenMouseY - viewport.y) / oldScale;

        // Adjust viewport so the same world point stays under the cursor
        // newViewport.xy = screenMouse - worldMouse * newScale
        const newViewportX = screenMouseX - worldMouseX * newScale;
        const newViewportY = screenMouseY - worldMouseY * newScale;

        setViewport({
            x: newViewportX,
            y: newViewportY,
            scale: newScale
        });
    };

    // Mobile zoom handlers (zoom centered on viewport center)
    const handleZoomIn = useCallback(() => {
        if (!wrapperRef.current) return;
        
        const rect = wrapperRef.current.getBoundingClientRect();
        const centerX = rect.width / 2;
        const centerY = rect.height / 2;
        
        const oldScale = viewport.scale;
        const scaleAmount = 0.2;
        const newScale = Math.min(Math.max(0.1, oldScale + scaleAmount), 3);
        
        // Calculate world position of center before zoom
        const worldCenterX = (centerX - viewport.x) / oldScale;
        const worldCenterY = (centerY - viewport.y) / oldScale;
        
        // Adjust viewport so the same world point stays at the center
        const newViewportX = centerX - worldCenterX * newScale;
        const newViewportY = centerY - worldCenterY * newScale;
        
        setViewport({
            x: newViewportX,
            y: newViewportY,
            scale: newScale
        });
    }, [viewport]);

    const handleZoomOut = useCallback(() => {
        if (!wrapperRef.current) return;
        
        const rect = wrapperRef.current.getBoundingClientRect();
        const centerX = rect.width / 2;
        const centerY = rect.height / 2;
        
        const oldScale = viewport.scale;
        const scaleAmount = -0.2;
        const newScale = Math.min(Math.max(0.1, oldScale + scaleAmount), 3);
        
        // Calculate world position of center before zoom
        const worldCenterX = (centerX - viewport.x) / oldScale;
        const worldCenterY = (centerY - viewport.y) / oldScale;
        
        // Adjust viewport so the same world point stays at the center
        const newViewportX = centerX - worldCenterX * newScale;
        const newViewportY = centerY - worldCenterY * newScale;
        
        setViewport({
            x: newViewportX,
            y: newViewportY,
            scale: newScale
        });
    }, [viewport]);

    const screenToWorld = useCallback((sx: number, sy: number) => {
        if (!wrapperRef.current) return { x: 0, y: 0 };
        const rect = wrapperRef.current.getBoundingClientRect();
        return {
            x: (sx - rect.left - viewport.x) / viewport.scale,
            y: (sy - rect.top - viewport.y) / viewport.scale
        };
    }, [viewport]);

    // Handle starting to drag a node from toolbar
    const handleNodeButtonMouseDown = (e: React.MouseEvent, nodeType: SkillNodeType) => {
        e.preventDefault();
        e.stopPropagation();
        
        // Check if trying to drag a goal node when one already exists
        if (nodeType === 'goal') {
            const existingGoal = Object.values(nodes).find(node => node.type === 'goal');
            if (existingGoal) {
                toast({
                    variant: 'destructive',
                    title: 'Only One Goal Node Allowed',
                    description: 'You can only have one goal node at a time. Please delete your existing goal node before adding a new one.',
                });
                return;
            }
        }
        
        setDraggingNodeType(nodeType);
        setActiveTool(nodeType);
        
        // Set initial preview position
        if (wrapperRef.current) {
            const rect = wrapperRef.current.getBoundingClientRect();
            const pos = screenToWorld(e.clientX, e.clientY);
            setDragPreviewPos(pos);
        }
    };

    // Handle starting to drag a text box from toolbar
    const handleTextBoxButtonMouseDown = (e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        
        setDraggingTextBox(true);
        setActiveTool('textbox');
        
        // Set initial preview position
        if (wrapperRef.current) {
            const rect = wrapperRef.current.getBoundingClientRect();
            const pos = screenToWorld(e.clientX, e.clientY);
            setTextBoxDragPreviewPos(pos);
        }
    };

    // Global mouse move handler for dragging nodes from toolbar
    useEffect(() => {
        if (!draggingNodeType) return;

        const handleGlobalMouseMove = (e: MouseEvent) => {
            if (wrapperRef.current) {
                const rect = wrapperRef.current.getBoundingClientRect();
                // Check if mouse is over canvas
                if (e.clientX >= rect.left && e.clientX <= rect.right && 
                    e.clientY >= rect.top && e.clientY <= rect.bottom) {
                    // Calculate world position directly
                    const x = (e.clientX - rect.left - viewport.x) / viewport.scale;
                    const y = (e.clientY - rect.top - viewport.y) / viewport.scale;
                    setDragPreviewPos({ x, y });
                } else {
                    // Clear preview if outside canvas
                    setDragPreviewPos(null);
                }
            }
        };

        const handleGlobalMouseUp = (e: MouseEvent) => {
            if (draggingNodeType && dragPreviewPos && wrapperRef.current) {
                const rect = wrapperRef.current.getBoundingClientRect();
                // Only place node if mouse is over canvas
                if (e.clientX >= rect.left && e.clientX <= rect.right && 
                    e.clientY >= rect.top && e.clientY <= rect.bottom) {
                    addNode(draggingNodeType, dragPreviewPos.x, dragPreviewPos.y);
                }
            }
            setDraggingNodeType(null);
            setDragPreviewPos(null);
            setActiveTool('move');
        };

        window.addEventListener('mousemove', handleGlobalMouseMove);
        window.addEventListener('mouseup', handleGlobalMouseUp);

        return () => {
            window.removeEventListener('mousemove', handleGlobalMouseMove);
            window.removeEventListener('mouseup', handleGlobalMouseUp);
        };
    }, [draggingNodeType, dragPreviewPos, addNode, viewport]);

    // Global mouse move handler for dragging text boxes from toolbar
    useEffect(() => {
        if (!draggingTextBox) return;

        const handleGlobalMouseMove = (e: MouseEvent) => {
            if (wrapperRef.current) {
                const rect = wrapperRef.current.getBoundingClientRect();
                // Check if mouse is over canvas
                if (e.clientX >= rect.left && e.clientX <= rect.right && 
                    e.clientY >= rect.top && e.clientY <= rect.bottom) {
                    // Calculate world position directly
                    const x = (e.clientX - rect.left - viewport.x) / viewport.scale;
                    const y = (e.clientY - rect.top - viewport.y) / viewport.scale;
                    setTextBoxDragPreviewPos({ x, y });
                } else {
                    // Clear preview if outside canvas
                    setTextBoxDragPreviewPos(null);
                }
            }
        };

        const handleGlobalMouseUp = (e: MouseEvent) => {
            if (draggingTextBox && textBoxDragPreviewPos && wrapperRef.current) {
                const rect = wrapperRef.current.getBoundingClientRect();
                // Only place text box if mouse is over canvas
                if (e.clientX >= rect.left && e.clientX <= rect.right && 
                    e.clientY >= rect.top && e.clientY <= rect.bottom) {
                    addTextBox(textBoxDragPreviewPos.x, textBoxDragPreviewPos.y, '');
                }
            }
            setDraggingTextBox(false);
            setTextBoxDragPreviewPos(null);
            setActiveTool('move');
        };

        window.addEventListener('mousemove', handleGlobalMouseMove);
        window.addEventListener('mouseup', handleGlobalMouseUp);

        return () => {
            window.removeEventListener('mousemove', handleGlobalMouseMove);
            window.removeEventListener('mouseup', handleGlobalMouseUp);
        };
    }, [draggingTextBox, textBoxDragPreviewPos, addTextBox, viewport]);

    // Background Dragging (Pan) and Selection Box
    const handleMouseDown = (e: React.MouseEvent) => {
        // Only pan if clicking on background (target is the wrapper)
        if ((e.target as HTMLElement).classList.contains('canvas-bg')) {
            if (activeTool === 'select' && isEditMode) {
                // Start selection box
                const pos = screenToWorld(e.clientX, e.clientY);
                setSelectionBox({ x1: pos.x, y1: pos.y, x2: pos.x, y2: pos.y });
                // Store whether we should add to selection or replace
                // We'll handle this in mouse move/up
                // Clear selection if not holding Ctrl/Cmd
                if (!e.ctrlKey && !e.metaKey) {
                    setSelectedNodes(new Set());
                }
            } else if (activeTool === 'move' || !isEditMode) {
                setIsDragging(true);
                setDragStart({ x: e.clientX, y: e.clientY });
            }
        }
    };

    const handleMouseMove = (e: React.MouseEvent) => {
        if (isDragging) {
            const dx = e.clientX - dragStart.x;
            const dy = e.clientY - dragStart.y;
            setViewport(prev => ({ ...prev, x: prev.x + dx, y: prev.y + dy }));
            setDragStart({ x: e.clientX, y: e.clientY });
        }

        // Update drag preview position when dragging a new node
        if (draggingNodeType) {
            const pos = screenToWorld(e.clientX, e.clientY);
            setDragPreviewPos(pos);
        }

        // Update selection box
        if (selectionBox) {
            const pos = screenToWorld(e.clientX, e.clientY);
            setSelectionBox(prev => prev ? { ...prev, x2: pos.x, y2: pos.y } : null);
            
            // Update selected nodes based on selection box
            const box = { ...selectionBox, x2: pos.x, y2: pos.y };
            const minX = Math.min(box.x1, box.x2);
            const maxX = Math.max(box.x1, box.x2);
            const minY = Math.min(box.y1, box.y2);
            const maxY = Math.max(box.y1, box.y2);
            
            // Find nodes within selection box
            const nodesInBox = new Set<string>();
            Object.values(nodes).forEach(node => {
                const nodeSize = node.type === 'goal' ? 80 : node.type === 'skill' ? 50 : 30;
                const halfSize = nodeSize / 2;
                // Check if node center is within selection box
                if (node.x >= minX - halfSize && node.x <= maxX + halfSize &&
                    node.y >= minY - halfSize && node.y <= maxY + halfSize) {
                    nodesInBox.add(node.id);
                }
            });
            
            // If Ctrl/Cmd is held, add to selection, otherwise replace
            // Note: We check this when the box is finalized in mouseUp
            // For now, just update based on current selection state
            const newSelected = new Set(selectedNodes);
            nodesInBox.forEach(id => newSelected.add(id));
            setSelectedNodes(newSelected);
        }

        // Drag selected nodes together
        if (isDraggingSelection && dragSelectionStart) {
            e.preventDefault(); // Prevent any default behavior
            const pos = screenToWorld(e.clientX, e.clientY);
            const dx = pos.x - dragSelectionStart.x;
            const dy = pos.y - dragSelectionStart.y;
            
            // Collect all updates to batch them together
            const updates: Array<{ id: string; data: { x: number; y: number } }> = [];
            
            dragSelectionStart.nodeOffsets.forEach((initialPos, nodeId) => {
                // Calculate new position: initial position + drag delta
                const newX = initialPos.dx + dx;
                const newY = initialPos.dy + dy;
                // Only update if position actually changed to avoid unnecessary updates
                const currentNode = nodes[nodeId];
                if (currentNode && (Math.abs(currentNode.x - newX) > 0.1 || Math.abs(currentNode.y - newY) > 0.1)) {
                    updates.push({ id: nodeId, data: { x: newX, y: newY } });
                }
            });
            
            // Batch update all nodes at once, skip Firestore during drag (save on mouseUp)
            if (updates.length > 0) {
                updateNodes(updates, { skipPersist: true });
            }
        }

        // Only handle single-node drag if we're not dragging a selection
        if (isEditMode && draggedNode && activeTool === 'move' && !isDraggingSelection) {
            const pos = screenToWorld(e.clientX, e.clientY);
            // Skip Firestore during drag (save on mouseUp)
            updateNode(draggedNode, { x: pos.x, y: pos.y }, { skipPersist: true });
        }

        // Handle text box dragging
        if (isEditMode && draggedTextBox && activeTool === 'move') {
            const pos = screenToWorld(e.clientX, e.clientY);
            // Skip Firestore during drag (save on mouseUp)
            updateTextBox(draggedTextBox, { x: pos.x, y: pos.y }, { skipPersist: true });
        }

        if (isEditMode && tempLine) {
            const pos = screenToWorld(e.clientX, e.clientY);
            setTempLine(prev => prev ? { ...prev, x2: pos.x, y2: pos.y } : null);
        }
    };

    const handleMouseUp = (e?: React.MouseEvent) => {
        // Track if we were dragging nodes or text boxes (to know if we need to flush to Firestore)
        const wasDraggingNodes = draggedNode !== null || isDraggingSelection;
        const wasDraggingTextBox = draggedTextBox !== null;
        
        // Finalize selection box if it exists
        if (selectionBox && e) {
            const pos = screenToWorld(e.clientX, e.clientY);
            const box = { ...selectionBox, x2: pos.x, y2: pos.y };
            const minX = Math.min(box.x1, box.x2);
            const maxX = Math.max(box.x1, box.x2);
            const minY = Math.min(box.y1, box.y2);
            const maxY = Math.max(box.y1, box.y2);
            
            // Find nodes within final selection box
            const nodesInBox = new Set<string>();
            Object.values(nodes).forEach(node => {
                const nodeSize = node.type === 'goal' ? 80 : node.type === 'skill' ? 50 : 30;
                const halfSize = nodeSize / 2;
                if (node.x >= minX - halfSize && node.x <= maxX + halfSize &&
                    node.y >= minY - halfSize && node.y <= maxY + halfSize) {
                    nodesInBox.add(node.id);
                }
            });
            
            // If Ctrl/Cmd was held, add to selection, otherwise replace
            if (e.ctrlKey || e.metaKey) {
                const newSelected = new Set(selectedNodes);
                nodesInBox.forEach(id => newSelected.add(id));
                setSelectedNodes(newSelected);
            } else {
                setSelectedNodes(nodesInBox);
            }
        }
        
        // If we were dragging a new node, place it on the canvas
        if (draggingNodeType && dragPreviewPos) {
            addNode(draggingNodeType, dragPreviewPos.x, dragPreviewPos.y);
            setDraggingNodeType(null);
            setDragPreviewPos(null);
            setActiveTool('move'); // Reset to move tool after placing
            setHasDragged(true); // Mark as dragged to prevent rename modal
        }

        setIsDragging(false);
        setDraggedNode(null);
        setDraggedTextBox(null);
        setTempLine(null);
        setSelectionBox(null);
        setIsDraggingSelection(false);
        setDragSelectionStart(null);
        
        // Flush to Firestore after drag operations end (we skipped Firestore during drag)
        if (wasDraggingNodes || wasDraggingTextBox) {
            saveToDb();
        }
        
        // Reset drag tracking after a short delay to allow click handler to check it
        setTimeout(() => {
            setHasDragged(false);
            setMouseDownPos(null);
        }, 0);
    };

    // Node Interaction
    const handleNodeMouseDown = (e: React.MouseEvent, nodeId: string) => {
        e.stopPropagation(); // Don't trigger background pan

        if (!isEditMode) {
            // Check-in mode: Handled by click, but prevent drag
            return;
        }

        // Track mouse position to detect drags
        setMouseDownPos({ x: e.clientX, y: e.clientY });
        setHasDragged(false);

        if (activeTool === 'select') {
            // Select tool: Only handle selection, no dragging
            // Selection is handled in handleNodeClick
        } else if (activeTool === 'move') {
            // Move tool: Handle dragging
            const pos = screenToWorld(e.clientX, e.clientY);
            
            // If we have selected nodes and the clicked node is selected, drag all selected nodes
            if (selectedNodes.size > 0 && selectedNodes.has(nodeId)) {
                // Calculate initial positions for all selected nodes
                const nodeOffsets = new Map<string, { dx: number; dy: number }>();
                selectedNodes.forEach(id => {
                    const node = nodes[id];
                    if (node) {
                        nodeOffsets.set(id, { dx: node.x, dy: node.y });
                    }
                });
                
                if (nodeOffsets.size > 0) {
                    setDragSelectionStart({ x: pos.x, y: pos.y, nodeOffsets });
                    setIsDraggingSelection(true);
                }
            } else {
                // Single node drag
                setDraggedNode(nodeId);
            }
        } else if (activeTool === 'connect') {
            const node = nodes[nodeId];
            setTempLine({ sourceId: nodeId, x2: node.x, y2: node.y });
        } else if (activeTool === 'delete') {
            // Delete is handled on click, not mouse down
        }
    };

    const handleNodeMouseUp = (e: React.MouseEvent, nodeId: string) => {
        e.stopPropagation();

        // Track if we were dragging nodes (to know if we need to flush to Firestore)
        const wasDraggingNodes = draggedNode !== null || isDraggingSelection;

        if (isEditMode && activeTool === 'connect' && tempLine) {
            if (tempLine.sourceId !== nodeId) {
                addEdge(tempLine.sourceId, nodeId);
            }
        }

        // Clear all drag-related states
        // This is necessary because stopPropagation prevents the canvas's handleMouseUp from running
        if (activeTool !== 'select') {
            setDraggedNode(null);
        }
        setTempLine(null);
        setIsDraggingSelection(false);
        setDragSelectionStart(null);

        // Flush to Firestore after drag operations end (we skipped Firestore during drag)
        if (wasDraggingNodes) {
            saveToDb();
        }

        // Reset drag tracking after a short delay to allow click handler to check it
        setTimeout(() => {
            setHasDragged(false);
            setMouseDownPos(null);
        }, 0);
    };

    const handleNodeClick = (e: React.MouseEvent, nodeId: string) => {
        e.stopPropagation();
        
        // Prevent double-firing on mobile: if we recently handled a touch event for this node,
        // ignore the click event (mobile browsers fire click events ~300ms after touch events)
        if (touchHandledRef.current && 
            touchHandledRef.current.nodeId === nodeId &&
            Date.now() - touchHandledRef.current.time < 500) {
            touchHandledRef.current = null; // Clear the flag
            return;
        }
        
        // Don't handle clicks if we just dragged
        if (hasDragged) {
            return;
        }
        
        // Handle Ctrl/Cmd+LMB to open URL (for MacOS compatibility, since MMB isn't available)
        if ((e.ctrlKey || e.metaKey) && !isEditMode) {
            const node = nodes[nodeId];
            if (node?.url) {
                e.preventDefault();
                // Open URL in new background tab
                window.open(node.url, '_blank', 'noopener,noreferrer');
                return;
            }
            // If Ctrl/Cmd+LMB but no URL, don't do anything (don't toggle check)
            return;
        }
        
        if (!isEditMode) {
            // Check-in mode - left click does check-in
            toggleNodeCheck(nodeId);
        } else if (isEditMode && activeTool === 'select') {
            // Handle selection
            if (e.ctrlKey || e.metaKey) {
                // Toggle selection
                const newSelected = new Set(selectedNodes);
                if (newSelected.has(nodeId)) {
                    newSelected.delete(nodeId);
                } else {
                    newSelected.add(nodeId);
                }
                setSelectedNodes(newSelected);
            } else {
                // Single click without Ctrl - select only this node
                setSelectedNodes(new Set([nodeId]));
            }
        } else if (isEditMode && activeTool === 'delete') {
            deleteNode(nodeId);
        } else if (isEditMode && activeTool === 'highlighter') {
            toggleNodeHighlight(nodeId);
        }
        // Removed rename dialog from single click - now handled by double-click
    };

    // Text Box Interaction Handlers
    const handleTextBoxMouseDown = (e: React.MouseEvent, textBoxId: string) => {
        e.stopPropagation();
        
        if (isEditMode && activeTool === 'move') {
            setDraggedTextBox(textBoxId);
            setMouseDownPos({ x: e.clientX, y: e.clientY });
            setHasDragged(false);
        }
        // Delete is handled in click, not mouseDown (for consistency with nodes)
    };

    const handleTextBoxClick = (e: React.MouseEvent, textBoxId: string) => {
        e.stopPropagation();
        
        if (hasDragged) {
            return;
        }
        
        // Clicking a text box in delete mode deletes it
        if (isEditMode && activeTool === 'delete') {
            deleteTextBox(textBoxId);
        }
    };

    const handleTextBoxDoubleClick = (e: React.MouseEvent, textBoxId: string) => {
        e.stopPropagation();
        
        // Double-click opens edit modal (only in edit mode, not in delete mode)
        if (isEditMode && activeTool !== 'delete') {
            const textBox = textBoxes[textBoxId];
            if (textBox) {
                setEditingTextBox(textBoxId);
                setTextBoxEditValue(textBox.text);
                setTextBoxEditDialogOpen(true);
            }
        }
    };

    const handleTextBoxEditSave = () => {
        if (editingTextBox !== null) {
            updateTextBox(editingTextBox, { text: textBoxEditValue });
            setEditingTextBox(null);
            setTextBoxEditValue('');
            setTextBoxEditDialogOpen(false);
        }
    };

    const handleNodeDoubleClick = (e: React.MouseEvent, nodeId: string) => {
        e.stopPropagation();
        
        // Only open rename dialog in edit mode (not in check-in mode)
        if (isEditMode && activeTool !== 'delete' && activeTool !== 'connect' && activeTool !== 'select') {
            const node = nodes[nodeId];
            if (node) {
                setNodeToRename(nodeId);
                setRenameValue(node.label);
                setUrlValue(node.url || '');
                setNodeTypeValue(node.type);
                setRenameDialogOpen(true);
            }
        }
    };

    // Handle middle mouse click to open URL in background tab (check-in mode only)
    // Note: Ctrl/Cmd+LMB is also supported (handled in handleNodeClick) for MacOS compatibility
    const handleNodeAuxClick = (e: React.MouseEvent, nodeId: string) => {
        e.stopPropagation();
        e.preventDefault();
        
        // Middle mouse button is button 1
        if (e.button === 1 && !isEditMode) {
            const node = nodes[nodeId];
            if (node?.url) {
                // Open URL in new background tab
                window.open(node.url, '_blank', 'noopener,noreferrer');
            }
        }
    };

    // Touch handlers for nodes
    const handleNodeTouchStart = useCallback((e: React.TouchEvent, nodeId: string) => {
        e.stopPropagation();
        
        if (e.touches.length !== 1) return;
        
        const touch = e.touches[0];
        const rect = wrapperRef.current?.getBoundingClientRect();
        if (!rect) return;
        
        const touchX = touch.clientX - rect.left;
        const touchY = touch.clientY - rect.top;
        const node = nodes[nodeId];
        
        if (!node) return;
        
        // Store the starting position for potential drag
        touchNodeStartPosRef.current = {
            nodeId,
            startX: touchX,
            startY: touchY,
            nodeX: node.x,
            nodeY: node.y
        };
        
        // Check for double tap to rename
        const now = Date.now();
        if (lastTouchTapRef.current && 
            lastTouchTapRef.current.nodeId === nodeId && 
            now - lastTouchTapRef.current.time < 300) {
            // Double tap detected - open rename dialog
            if (isEditMode && activeTool !== 'delete' && activeTool !== 'connect' && activeTool !== 'select') {
                const node = nodes[nodeId];
                if (node) {
                    setNodeToRename(nodeId);
                    setRenameValue(node.label);
                    setUrlValue(node.url || '');
                    setNodeTypeValue(node.type);
                    setRenameDialogOpen(true);
                }
            }
            lastTouchTapRef.current = null;
            return;
        }
        
        // Start long press timer for dragging
        if (isEditMode && activeTool === 'move') {
            // For edit mode with move tool, start drag immediately after small delay
            const longPressTimer = setTimeout(() => {
                if (touchNodeStartPosRef.current?.nodeId === nodeId) {
                    setTouchDraggedNode(nodeId);
                }
            }, 150);
            
            // Store timer to clear it if touch ends early
            (touchNodeStartPosRef.current as typeof touchNodeStartPosRef.current & { timer?: ReturnType<typeof setTimeout> }).timer = longPressTimer;
        }
    }, [nodes, isEditMode, activeTool]);

    const handleNodeTouchMove = useCallback((e: React.TouchEvent, nodeId: string) => {
        e.stopPropagation();
        
        if (!touchNodeStartPosRef.current || touchNodeStartPosRef.current.nodeId !== nodeId) return;
        if (e.touches.length !== 1) return;
        
        const touch = e.touches[0];
        const rect = wrapperRef.current?.getBoundingClientRect();
        if (!rect) return;
        
        const touchX = touch.clientX - rect.left;
        const touchY = touch.clientY - rect.top;
        const startData = touchNodeStartPosRef.current;
        
        // Calculate movement in screen space
        const screenDx = touchX - startData.startX;
        const screenDy = touchY - startData.startY;
        
        // If we've moved enough, start dragging
        if (Math.abs(screenDx) > 10 || Math.abs(screenDy) > 10) {
            setTouchDraggedNode(nodeId);
        }
        
        // If dragging, update node position
        if (touchDraggedNode === nodeId && isEditMode && activeTool === 'move') {
            e.preventDefault();
            
            // Convert screen movement to world movement
            const worldDx = screenDx / viewport.scale;
            const worldDy = screenDy / viewport.scale;
            
            const newX = startData.nodeX + worldDx;
            const newY = startData.nodeY + worldDy;
            
            updateNode(nodeId, { x: newX, y: newY }, { skipPersist: true });
        }
    }, [touchDraggedNode, isEditMode, activeTool, viewport.scale, updateNode]);

    const handleNodeTouchEnd = useCallback((e: React.TouchEvent, nodeId: string) => {
        e.stopPropagation();
        
        // Clear timer if exists
        if (touchNodeStartPosRef.current) {
            const timerRef = touchNodeStartPosRef.current as typeof touchNodeStartPosRef.current & { timer?: ReturnType<typeof setTimeout> };
            if (timerRef.timer) {
                clearTimeout(timerRef.timer);
            }
        }
        
        const wasDragging = touchDraggedNode === nodeId;
        
        // If we were dragging, flush to Firestore
        if (wasDragging) {
            saveToDb();
            setTouchDraggedNode(null);
        } else if (touchNodeStartPosRef.current?.nodeId === nodeId) {
            // It was a tap (no drag)
            const now = Date.now();
            
            // Prevent default to avoid double-click from browser's synthetic click event
            e.preventDefault();
            
            if (!isEditMode) {
                // Check-in mode: toggle node
                toggleNodeCheck(nodeId);
            } else if (activeTool === 'delete') {
                deleteNode(nodeId);
            } else if (activeTool === 'highlighter') {
                toggleNodeHighlight(nodeId);
            }
            
            // Record that we handled a touch event to prevent double-firing from click event
            touchHandledRef.current = { nodeId, time: now };
            
            // Record tap time for double-tap detection
            lastTouchTapRef.current = { nodeId, time: now };
        }
        
        touchNodeStartPosRef.current = null;
    }, [touchDraggedNode, isEditMode, activeTool, toggleNodeCheck, deleteNode, saveToDb]);
    
    const handleRenameSave = () => {
        if (nodeToRename && renameValue.trim()) {
            const node = nodes[nodeToRename];
            const updates: { label: string; url: string | null; type?: SkillNodeType } = {
                label: renameValue.trim(),
                url: urlValue.trim() || null,
            };
            
            // Only update type if it's a task/routine/habit node and the type has changed
            if (node && (node.type === 'task' || node.type === 'routine' || node.type === 'habit')) {
                if (nodeTypeValue !== node.type) {
                    updates.type = nodeTypeValue;
                }
            }
            
            updateNode(nodeToRename, updates);
            setRenameDialogOpen(false);
            setNodeToRename(null);
            setRenameValue('');
            setUrlValue('');
            setNodeTypeValue('task');
        }
    };

    // Clear checked task nodes
    const handleClearCheckedTasks = () => {
        const checkedTaskNodes = Object.values(nodes).filter(
            node => node.type === 'task' && node.checked
        );
        
        if (checkedTaskNodes.length === 0) {
            toast({
                title: "No Tasks to Clear",
                description: "There are no completed task nodes to remove.",
                variant: "default",
            });
            return;
        }
        
        // Batch delete all checked task nodes at once to prevent race conditions
        const nodeIdsToDelete = checkedTaskNodes.map(node => node.id);
        deleteNodes(nodeIdsToDelete);
        
        toast({
            title: "Tasks Cleared",
            description: `Removed ${checkedTaskNodes.length} completed task${checkedTaskNodes.length !== 1 ? 's' : ''} from the canvas.`,
            variant: "default",
        });
    };

    // Select random node (task, routine, or habit)
    const handleSelectRandomNode = () => {
        // Filter to only task, routine, and habit nodes that are uncompleted
        const eligibleNodes = Object.values(nodes).filter(
            node => (node.type === 'task' || node.type === 'routine' || node.type === 'habit') && !node.checked
        );
        
        if (eligibleNodes.length === 0) {
            toast({
                title: "No Nodes Available",
                description: "There are no uncompleted task, routine, or habit nodes to select.",
                variant: "default",
            });
            return;
        }
        
        // First, try to find highlighted uncompleted nodes
        const highlightedNodes = eligibleNodes.filter(node => node.highlighted);
        
        // If there are highlighted nodes, use those; otherwise use all eligible nodes
        const nodesToChooseFrom = highlightedNodes.length > 0 ? highlightedNodes : eligibleNodes;
        
        // Randomly select one node
        const randomIndex = Math.floor(Math.random() * nodesToChooseFrom.length);
        const selectedNode = nodesToChooseFrom[randomIndex];
        
        // Center on the selected node
        centerOnNode(selectedNode.id, false);
    };

    // Center viewport on goal node
    const handleCenterOnGoal = () => {
        if (!wrapperRef.current) return;
        
        const goalNode = Object.values(nodes).find(node => node.type === 'goal');
        if (goalNode) {
            const rect = wrapperRef.current.getBoundingClientRect();
            const centerX = rect.width / 2;
            const centerY = rect.height / 2;
            
            // Calculate viewport position to center the goal node
            const scale = 1; // Start at scale 1
            const newX = centerX - goalNode.x * scale;
            const newY = centerY - goalNode.y * scale;
            
            setViewport({ x: newX, y: newY, scale });
        } else {
            toast({
                title: "No Goal Node",
                description: "There is no goal node to center on.",
                variant: "default",
            });
        }
    };

    // Keyboard hotkeys for tools (1-6), mode toggle (Space), and zoom (=/+, -)
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            // Only handle if not typing in an input field
            if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
                return;
            }

            // Spacebar: Toggle between checkin and edit mode
            if (e.key === ' ') {
                e.preventDefault(); // Prevent page scroll
                setIsEditMode(!isEditMode);
                return;
            }

            // Zoom controls: =, + for zoom in, - for zoom out
            if (e.key === '=' || e.key === '+') {
                e.preventDefault();
                handleZoomIn();
                return;
            }
            if (e.key === '-') {
                e.preventDefault();
                handleZoomOut();
                return;
            }

            // Random node hotkey: r (works in any mode)
            if (e.key === 'r' || e.key === 'R') {
                e.preventDefault();
                handleSelectRandomNode();
                return;
            }

            // Tool hotkeys (only in edit mode)
            if (!isEditMode) return;

            switch (e.key) {
                case '1':
                    setActiveTool('move');
                    break;
                case '2':
                    setActiveTool('select');
                    if (activeTool !== 'select') {
                        setSelectedNodes(new Set());
                    }
                    break;
                case '3':
                    setActiveTool('connect');
                    break;
                case '4':
                    setActiveTool('delete');
                    break;
                case '5':
                    setActiveTool('highlighter');
                    break;
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [isEditMode, activeTool, handleZoomIn, handleZoomOut]);

    // Function to center viewport on a specific node
    const centerOnNode = useCallback((nodeId: string, shouldHighlight: boolean = false) => {
        const node = nodes[nodeId];
        if (!node || !wrapperRef.current) return;

        const rect = wrapperRef.current.getBoundingClientRect();
        const centerX = rect.width / 2;
        const centerY = rect.height / 2;
        
        // Calculate viewport position to center the node
        const scale = 1.5; // Zoom in a bit when centering on a node
        const newX = centerX - node.x * scale;
        const newY = centerY - node.y * scale;
        
        setViewport({ x: newX, y: newY, scale });
        
        // Highlight the node if requested
        if (shouldHighlight && !node.highlighted) {
            toggleNodeHighlight(nodeId);
        }
    }, [nodes, toggleNodeHighlight]);

    // Function to center viewport on specific coordinates
    const centerOnCoordinates = useCallback((x: number, y: number, scale: number = 1.5) => {
        if (!wrapperRef.current) return;

        const rect = wrapperRef.current.getBoundingClientRect();
        const centerX = rect.width / 2;
        const centerY = rect.height / 2;
        
        // Calculate viewport position to center the coordinates
        const newX = centerX - x * scale;
        const newY = centerY - y * scale;
        
        setViewport({ x: newX, y: newY, scale });
    }, []);

    // Handle adding node from inbox
    const handleAddNodeFromInbox = useCallback((name: string, nodeCategory: SkillNodeType, url?: string | null) => {
        const nodeId = addNode(nodeCategory, 0, 0, name);
        
        if (!nodeId) {
            // Node creation failed (e.g., trying to add a second goal)
            return;
        }
        
        // Set URL if provided
        if (url) {
            updateNode(nodeId, { url });
        }
        
        // Focus on the new node at 0,0
        centerOnCoordinates(0, 0);
        
        // Highlight the node after a short delay to ensure it's in the DOM
        setTimeout(() => {
            if (nodes[nodeId]) {
                toggleNodeHighlight(nodeId);
            }
        }, 100);
    }, [addNode, updateNode, centerOnCoordinates, toggleNodeHighlight, nodes]);

    // Handle highlightNode query parameter
    useEffect(() => {
        const highlightNodeId = searchParams.get('highlightNode');
        if (highlightNodeId && nodes[highlightNodeId] && !isLoading) {
            // Center on the node and highlight it
            centerOnNode(highlightNodeId, true);
            
            // Clear the query parameter after a short delay to allow re-navigation
            setTimeout(() => {
                const params = new URLSearchParams(searchParams.toString());
                params.delete('highlightNode');
                const newUrl = params.toString() ? `?${params.toString()}` : '';
                router.replace(`/dashboard${newUrl}`);
            }, 100);
        }
    }, [searchParams, nodes, isLoading, centerOnNode, router]);

    // Center on goal node when first loaded (if no highlightNode param)
    useEffect(() => {
        if (isLoading || hasCenteredRef.current || !wrapperRef.current) return;
        
        // Don't auto-center if we're highlighting a specific node
        if (searchParams.get('highlightNode')) {
            hasCenteredRef.current = true;
            return;
        }

        const goalNode = Object.values(nodes).find(node => node.type === 'goal');
        if (goalNode) {
            const rect = wrapperRef.current.getBoundingClientRect();
            const centerX = rect.width / 2;
            const centerY = rect.height / 2;
            
            // Calculate viewport position to center the goal node
            // viewport.x = centerX - goalNode.x * scale
            // viewport.y = centerY - goalNode.y * scale
            const scale = 1; // Start at scale 1
            const newX = centerX - goalNode.x * scale;
            const newY = centerY - goalNode.y * scale;
            
            setViewport({ x: newX, y: newY, scale });
            hasCenteredRef.current = true;
        }
    }, [nodes, isLoading, searchParams]);

    if (isLoading) {
        return (
            <div className="flex h-full w-full items-center justify-center text-white">
                <div className="text-center">
                    <div className="text-lg font-semibold mb-2">Loading Skill Tree...</div>
                    <div className="text-sm text-slate-400">Please wait while we load your skill tree data.</div>
                </div>
            </div>
        );
    }

    // Ensure we have valid nodes and edges objects
    const nodesCount = Object.keys(nodes || {}).length;
    const edgesCount = Object.keys(edges || {}).length;

    return (
        <div className="relative w-full h-full bg-[#0f172a] overflow-hidden flex flex-col" style={{ height: '100%' }}>
            {/* Toolbar */}
            <div className="absolute top-4 left-4 z-20 flex flex-col gap-2 p-2 bg-slate-900/80 backdrop-blur-sm rounded-lg border border-slate-700">
                <div className="flex items-center gap-2 mb-2">
                    <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Mode</span>
                    <Button
                        size="sm"
                        variant={isEditMode ? "default" : "outline"}
                        onClick={() => setIsEditMode(!isEditMode)}
                        className={isEditMode ? "bg-blue-600 hover:bg-blue-500" : "bg-transparent border-slate-600 hover:bg-slate-800 text-slate-300"}
                    >
                        {isEditMode ? <Edit className="w-4 h-4 mr-2" /> : <CheckSquare className="w-4 h-4 mr-2" />}
                        {isEditMode ? "Editing" : "Check-in"}
                    </Button>
                </div>
                
                {/* Health and Pending Tasks */}
                <div className="flex items-center gap-2 mb-2">
                    <div className="flex items-center gap-2 rounded-full border border-slate-700 bg-slate-800/80 px-3 py-1 text-sm font-medium">
                        <Heart 
                            className={`h-4 w-4 ${
                                !userLoading && user?.health <= 10
                                    ? 'text-red-500 fill-red-500' 
                                    : !userLoading && user?.health <= 25
                                    ? 'text-orange-500 fill-orange-500' 
                                    : !userLoading && user?.health > 100
                                    ? 'text-blue-500 fill-blue-500'
                                    : 'text-green-500 fill-green-500'
                            }`} 
                        />
                        <span className="text-white font-semibold text-xs">{userLoading ? '...' : user?.health ?? 100}</span>
                    </div>
                    {pendingTasksAndRoutines > 0 && (
                        <Badge variant="secondary" className="bg-blue-600/20 text-blue-400 border border-blue-600/30 text-xs">
                            {pendingTasksAndRoutines} tasks
                        </Badge>
                    )}
                </div>

                {isEditMode && (
                    <>
                        <div className="h-px bg-slate-700 my-1" />
                        <span className="text-[10px] text-slate-500 font-bold uppercase">Tools</span>

                        {/* 3x4 Grid Layout */}
                        <div className="grid grid-cols-3 gap-1">
                            {/* Row 1: Move, Select, Connect */}
                            <Button
                                size="icon"
                                variant="ghost"
                                className={cn("text-white relative", activeTool === 'move' && "bg-slate-700")}
                                onClick={() => setActiveTool('move')}
                                title="Move / Pan (1)"
                            >
                                <Move className="w-4 h-4" />
                                <span className="absolute -top-1 -right-1 w-4 h-4 bg-slate-600 text-[10px] font-bold rounded-full flex items-center justify-center text-white">
                                    1
                                </span>
                            </Button>

                            <Button
                                size="icon"
                                variant="ghost"
                                className={cn("text-white relative", activeTool === 'select' && "bg-slate-700")}
                                onClick={() => {
                                    setActiveTool('select');
                                    // Clear selection when switching away from select tool
                                    if (activeTool !== 'select') {
                                        setSelectedNodes(new Set());
                                    }
                                }}
                                title="Select & Drag Multiple Nodes (2)"
                            >
                                <Hand className="w-4 h-4" />
                                <span className="absolute -top-1 -right-1 w-4 h-4 bg-slate-600 text-[10px] font-bold rounded-full flex items-center justify-center text-white">
                                    2
                                </span>
                            </Button>

                            <Button
                                size="icon"
                                variant="ghost"
                                className={cn("text-white relative", activeTool === 'connect' && "bg-slate-700")}
                                onClick={() => setActiveTool('connect')}
                                title="Connect Nodes (3)"
                            >
                                <MousePointer2 className="w-4 h-4 rotate-90" />
                                <span className="absolute -top-1 -right-1 w-4 h-4 bg-slate-600 text-[10px] font-bold rounded-full flex items-center justify-center text-white">
                                    3
                                </span>
                            </Button>

                            {/* Row 2: Delete, Highlighter, Empty */}
                            <Button
                                size="icon"
                                variant="ghost"
                                className={cn("text-white relative", activeTool === 'delete' && "bg-red-900/50 text-red-400")}
                                onClick={() => setActiveTool('delete')}
                                title="Delete Nodes (4)"
                            >
                                <Trash2 className="w-4 h-4" />
                                <span className="absolute -top-1 -right-1 w-4 h-4 bg-slate-600 text-[10px] font-bold rounded-full flex items-center justify-center text-white">
                                    4
                                </span>
                            </Button>

                            <Button
                                size="icon"
                                variant="ghost"
                                className={cn("text-white relative", activeTool === 'highlighter' && "bg-yellow-900/50 text-yellow-400")}
                                onClick={() => setActiveTool('highlighter')}
                                title="Highlight Nodes (5)"
                            >
                                <Highlighter className="w-4 h-4" />
                                <span className="absolute -top-1 -right-1 w-4 h-4 bg-slate-600 text-[10px] font-bold rounded-full flex items-center justify-center text-white">
                                    5
                                </span>
                            </Button>

                            <div /> {/* Empty cell */}

                            {/* Row 3: Goal, Skill, Routine */}
                            <Button
                                size="icon"
                                variant="ghost"
                                className={cn("text-white cursor-grab active:cursor-grabbing", activeTool === 'goal' && "bg-yellow-900/50 text-yellow-400 border border-yellow-700", draggingNodeType === 'goal' && "ring-2 ring-yellow-400")}
                                onMouseDown={(e) => handleNodeButtonMouseDown(e, 'goal')}
                                title="Drag to add Goal Node"
                            >
                                <div className="w-4 h-4 rounded-full border-2 border-current bg-transparent" />
                            </Button>

                            <Button
                                size="icon"
                                variant="ghost"
                                className={cn("text-white cursor-grab active:cursor-grabbing", activeTool === 'skill' && "bg-slate-800 text-slate-300 border border-slate-600", draggingNodeType === 'skill' && "ring-2 ring-slate-400")}
                                onMouseDown={(e) => handleNodeButtonMouseDown(e, 'skill')}
                                title="Drag to add Skill Node"
                            >
                                <div className="w-3 h-3 rounded-full border border-current bg-transparent" />
                            </Button>

                            <Button
                                size="icon"
                                variant="ghost"
                                className={cn("text-white cursor-grab active:cursor-grabbing", activeTool === 'routine' && "bg-white/10 border border-white/30 border-dashed", draggingNodeType === 'routine' && "ring-2 ring-white/50")}
                                onMouseDown={(e) => handleNodeButtonMouseDown(e, 'routine')}
                                title="Drag to add Routine Node"
                            >
                                <div className="w-2 h-2 rounded-full border border-dashed border-current bg-transparent" />
                            </Button>

                            {/* Row 4: Task, Habit, Empty */}
                            <Button
                                size="icon"
                                variant="ghost"
                                className={cn("text-white cursor-grab active:cursor-grabbing", activeTool === 'task' && "bg-white/10 border border-white/30", draggingNodeType === 'task' && "ring-2 ring-white/50")}
                                onMouseDown={(e) => handleNodeButtonMouseDown(e, 'task')}
                                title="Drag to add Task Node"
                            >
                                <div className="w-2 h-2 rounded-full border border-current bg-transparent" />
                            </Button>

                            <Button
                                size="icon"
                                variant="ghost"
                                className={cn("text-white cursor-grab active:cursor-grabbing", activeTool === 'habit' && "bg-white/10 border border-white/30", draggingNodeType === 'habit' && "ring-2 ring-white/50")}
                                onMouseDown={(e) => handleNodeButtonMouseDown(e, 'habit')}
                                title="Drag to add Habit Node"
                            >
                                <Plus className="w-3 h-3" />
                            </Button>

                            <Button
                                size="icon"
                                variant="ghost"
                                className={cn("text-white cursor-grab active:cursor-grabbing", activeTool === 'textbox' && "bg-slate-700", draggingTextBox && "ring-2 ring-slate-400")}
                                onMouseDown={handleTextBoxButtonMouseDown}
                                title="Drag to add Text Box"
                            >
                                <Type className="w-4 h-4" />
                            </Button>
                        </div>
                    </>
                )}
            </div>

            {/* Instructions overlay */}
            <div className="absolute bottom-4 left-4 z-20 text-xs text-slate-500 pointer-events-none p-2 bg-black/50 rounded hidden md:pointer-fine:block" style={{ marginBottom: 'var(--app-bottom-inset, 0px)' }}>
                {isEditMode ? (
                    <>
                        <p><strong>Drag from Toolbar:</strong> Add nodes to canvas</p>
                        {activeTool === 'select' ? (
                            <>
                                <p><strong>Click Node:</strong> Select</p>
                                <p><strong>Ctrl/Cmd + Click:</strong> Multi-select</p>
                                <p><strong>Drag on BG:</strong> Selection box</p>
                            </>
                        ) : activeTool === 'move' ? (
                            <>
                                {selectedNodes.size > 0 ? (
                                    <p><strong>Drag Selected Node:</strong> Move all selected</p>
                                ) : (
                                    <p><strong>Drag Node:</strong> Move single node</p>
                                )}
                                <p><strong>Drag BG:</strong> Pan canvas</p>
                            </>
                        ) : activeTool === 'connect' ? (
                            <p><strong>Drag Node &rarr; Node:</strong> Connect</p>
                        ) : activeTool === 'delete' ? (
                            <>
                                <p><strong>Click Node:</strong> Delete</p>
                                <p><strong>Click Text Box:</strong> Delete</p>
                                <p><strong>Click Connection:</strong> Delete</p>
                            </>
                        ) : activeTool === 'highlighter' ? (
                            <p><strong>Click Node:</strong> Toggle highlight (clears on daily reset)</p>
                        ) : activeTool === 'textbox' ? (
                            <p><strong>Drag from Toolbar:</strong> Add text box to canvas</p>
                        ) : (
                            <>
                                <p><strong>Double-Click Node:</strong> Rename</p>
                                <p><strong>Double-Click Text Box:</strong> Edit</p>
                            </>
                        )}
                    </>
                ) : (
                    <>
                        <p><strong>Left Click Node:</strong> Check/Uncheck</p>
                        <p><strong>Middle Click / Ctrl/Cmd+Click Node:</strong> Open URL (if set)</p>
                        <p><strong>Drag BG:</strong> Pan</p>
                        <p><strong>Scroll:</strong> Zoom</p>
                    </>
                )}
            </div>
            
            {/* Mobile Touch Instructions */}
            <div className="absolute bottom-4 left-4 z-20 text-xs text-slate-500 pointer-events-none p-2 bg-black/50 rounded md:pointer-fine:hidden" style={{ marginBottom: 'var(--app-bottom-inset, 0px)' }}>
                {isEditMode ? (
                    <>
                        <p><strong>Tap Node:</strong> {activeTool === 'delete' ? 'Delete' : activeTool === 'highlighter' ? 'Toggle Highlight' : activeTool === 'textbox' ? 'Drag to Add' : 'Select'}</p>
                        <p><strong>Tap Text Box:</strong> {activeTool === 'delete' ? 'Delete' : 'Select'}</p>
                        <p><strong>Hold + Drag Node:</strong> Move</p>
                        <p><strong>Double Tap Node:</strong> Rename</p>
                        <p><strong>Double Tap Text Box:</strong> Edit</p>
                        <p><strong>One Finger Drag:</strong> Pan</p>
                        <p><strong>Pinch:</strong> Zoom</p>
                    </>
                ) : (
                    <>
                        <p><strong>Tap Node:</strong> Check/Uncheck</p>
                        <p><strong>One Finger Drag:</strong> Pan</p>
                        <p><strong>Pinch:</strong> Zoom</p>
                    </>
                )}
            </div>

            {/* Canvas Area */}
            <div
                ref={wrapperRef}
                className={cn(
                    "w-full h-full relative canvas-bg touch-none",
                    draggingNodeType ? "cursor-crosshair" : "cursor-grab active:cursor-grabbing"
                )}
                onWheel={handleWheel}
                onMouseDown={handleMouseDown}
                onMouseMove={handleMouseMove}
                onMouseUp={handleMouseUp}
                onMouseLeave={handleMouseUp}
                {...touchHandlers}
            >
                {/* Transformed Content */}
                <div
                    className="absolute top-0 left-0 w-full h-full pointer-events-none"
                    style={{
                        transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.scale})`,
                        transformOrigin: '0 0'
                    }}
                >
                    {/* SVG Layer for Edges */}
                    <svg className="overflow-visible absolute top-0 left-0 w-full h-full" style={{ pointerEvents: 'none' }}>
                        {Object.values(edges).map(edge => {
                            const source = nodes[edge.source];
                            const target = nodes[edge.target];
                            if (!source || !target) return null;
                            const isActive = source.checked && target.checked; // Active if both ends connected? Or active if source feeds target?
                            // Let's say edge lights up if the source is contributing to target logic?
                            // Visually, just light up if source is checked?
                            // For Task -> Skill, if Task is checked, line is active.
                            // For Skill -> Goal, if Skill is checked, line is active.
                            // Let's assume edges point UPWARDS. But we don't strictly enforce direction in storage.
                            // Let's just light up if EITHER is checked? Or BOTH?
                            // Let's say connection is active if connection requirements met.
                            // Simple visual: Active if both nodes are checked = "Flow complete".
                            return (
                                <ConnectionLine
                                    key={edge.id}
                                    x1={source.x}
                                    y1={source.y}
                                    x2={target.x}
                                    y2={target.y}
                                    isActive={source.checked && target.checked}
                                    edgeId={edge.id}
                                    onClick={isEditMode && activeTool === 'delete' ? (e) => {
                                        e.stopPropagation();
                                        deleteEdge(edge.id);
                                    } : undefined}
                                    isDeleteMode={isEditMode && activeTool === 'delete'}
                                />
                            );
                        })}
                        {isEditMode && tempLine && (
                            <line
                                x1={nodes[tempLine.sourceId].x}
                                y1={nodes[tempLine.sourceId].y}
                                x2={tempLine.x2}
                                y2={tempLine.y2}
                                stroke="#94a3b8"
                                strokeWidth="2"
                                strokeDasharray="5,5"
                            />
                        )}
                    </svg>

                    {/* HTML Layer for Nodes */}
                    <div className="pointer-events-auto">
                        {Object.values(nodes).filter(node => !isLever(node)).map(node => (
                            <SkillNodeComponent
                                key={node.id}
                                {...node}
                                scale={viewport.scale}
                                isActive={draggedNode === node.id || touchDraggedNode === node.id || tempLine?.sourceId === node.id}
                                isSelected={selectedNodes.has(node.id)}
                                isHighlighted={node.highlighted}
                                onClick={(e) => handleNodeClick(e, node.id)}
                                onDoubleClick={(e) => handleNodeDoubleClick(e, node.id)}
                                onAuxClick={(e) => handleNodeAuxClick(e, node.id)}
                                onMouseDown={(e) => handleNodeMouseDown(e, node.id)}
                                onMouseUp={(e) => handleNodeMouseUp(e, node.id)}
                                onTouchStart={(e) => handleNodeTouchStart(e, node.id)}
                                onTouchMove={(e) => handleNodeTouchMove(e, node.id)}
                                onTouchEnd={(e) => handleNodeTouchEnd(e, node.id)}
                                streak={node.streak}
                                daysSinceLastCompletion={node.daysSinceLastCompletion}
                                resetsSinceLastCompletion={node.resetsSinceLastCompletion}
                                status={node.status}
                            />
                        ))}
                        
                        {/* Text Boxes */}
                        {textBoxes && Object.values(textBoxes).map(textBox => (
                            <TextBoxComponent
                                key={textBox.id}
                                id={textBox.id}
                                x={textBox.x}
                                y={textBox.y}
                                text={textBox.text}
                                width={textBox.width}
                                scale={viewport.scale}
                                isEditing={false}
                                onEditStart={() => {}}
                                onEditEnd={() => {}}
                                onClick={(e) => handleTextBoxClick(e, textBox.id)}
                                onMouseDown={(e) => handleTextBoxMouseDown(e, textBox.id)}
                                onDoubleClick={(e) => handleTextBoxDoubleClick(e, textBox.id)}
                            />
                        ))}
                        
                        {/* Preview text box while dragging from toolbar */}
                        {draggingTextBox && textBoxDragPreviewPos && (
                            <div className="opacity-50 pointer-events-none">
                                <TextBoxComponent
                                    id="preview"
                                    x={textBoxDragPreviewPos.x}
                                    y={textBoxDragPreviewPos.y}
                                    text=""
                                    width={200}
                                    scale={viewport.scale}
                                    isEditing={false}
                                    onEditStart={() => {}}
                                    onEditEnd={() => {}}
                                    onClick={() => {}}
                                    onMouseDown={() => {}}
                                    onDoubleClick={() => {}}
                                />
                            </div>
                        )}
                        
                        {/* Selection Box */}
                        {selectionBox && (
                            <div
                                className="absolute border-2 border-blue-400 bg-blue-400/10 pointer-events-none"
                                style={{
                                    left: Math.min(selectionBox.x1, selectionBox.x2),
                                    top: Math.min(selectionBox.y1, selectionBox.y2),
                                    width: Math.abs(selectionBox.x2 - selectionBox.x1),
                                    height: Math.abs(selectionBox.y2 - selectionBox.y1),
                                }}
                            />
                        )}
                        
                        {/* Preview node while dragging from toolbar */}
                        {draggingNodeType && dragPreviewPos && (
                            <div className="opacity-50 pointer-events-none">
                                <SkillNodeComponent
                                    id="preview"
                                    type={draggingNodeType}
                                    x={dragPreviewPos.x}
                                    y={dragPreviewPos.y}
                                    label={
                                        draggingNodeType === 'goal' ? 'Main Goal' :
                                        draggingNodeType === 'skill' ? 'New Skill' :
                                        draggingNodeType === 'routine' ? 'New Routine' :
                                        draggingNodeType === 'task' ? 'New Task' :
                                        draggingNodeType === 'habit' ? 'New Habit' : 'New Node'
                                    }
                                    checked={false}
                                    scale={viewport.scale}
                                    isActive={false}
                                    isSelected={false}
                                    onClick={() => {}}
                                    onDoubleClick={() => {}}
                                    onMouseDown={() => {}}
                                    onMouseUp={() => {}}
                                />
                            </div>
                        )}
                    </div>
                </div>
            </div>

            {/* Action Buttons - Top Right */}
            <div className={cn("absolute top-4 right-4 z-20 flex gap-2", isMobile && "flex-col")}>
                <TooltipProvider>
                    <Tooltip>
                        <TooltipTrigger asChild>
                            <Button
                                size="icon"
                                variant="secondary"
                                onClick={handleSelectRandomNode}
                                className="bg-slate-900/80 backdrop-blur-sm border border-slate-700 text-white hover:bg-slate-800"
                            >
                                <Dice6 className="w-4 h-4" />
                            </Button>
                        </TooltipTrigger>
                        <TooltipContent>
                            <p>Select Random Node</p>
                        </TooltipContent>
                    </Tooltip>
                </TooltipProvider>
                <TooltipProvider>
                    <Tooltip>
                        <TooltipTrigger asChild>
                            <Button
                                size="icon"
                                variant="secondary"
                                onClick={handleClearCheckedTasks}
                                className="bg-slate-900/80 backdrop-blur-sm border border-slate-700 text-white hover:bg-slate-800"
                            >
                                <Sparkles className="w-4 h-4" />
                            </Button>
                        </TooltipTrigger>
                        <TooltipContent>
                            <p>Clear Checked Tasks</p>
                        </TooltipContent>
                    </Tooltip>
                </TooltipProvider>
                <TooltipProvider>
                    <Tooltip>
                        <TooltipTrigger asChild>
                            <div className="relative">
                                <Button
                                    size="icon"
                                    variant="secondary"
                                    onClick={() => setInboxOpen(true)}
                                    className="bg-slate-900/80 backdrop-blur-sm border border-slate-700 text-white hover:bg-slate-800"
                                >
                                    <Inbox className="w-4 h-4" />
                                </Button>
                                {inboxItems.length > 0 ? (
                                    <span className="absolute -top-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-blue-600 text-[10px] font-bold text-white">
                                        {inboxItems.length}
                                    </span>
                                ) : null}
                            </div>
                        </TooltipTrigger>
                        <TooltipContent>
                            <p>Inbox</p>
                        </TooltipContent>
                    </Tooltip>
                </TooltipProvider>
                <TooltipProvider>
                    <Tooltip>
                        <TooltipTrigger asChild>
                            <Button
                                size="icon"
                                variant="secondary"
                                onClick={() => setDailyResetConfirmOpen(true)}
                                className="bg-slate-900/80 backdrop-blur-sm border border-slate-700 text-white hover:bg-slate-800"
                            >
                                <Calendar className="w-4 h-4" />
                            </Button>
                        </TooltipTrigger>
                        <TooltipContent>
                            <p>Daily Reset</p>
                        </TooltipContent>
                    </Tooltip>
                </TooltipProvider>
            </div>
            
            {/* Inbox Modal */}
            <InboxModal open={inboxOpen} onOpenChange={setInboxOpen} onAddToMap={handleAddNodeFromInbox} />

            {/* Daily Reset Confirmation Dialog */}
            <Dialog open={dailyResetConfirmOpen} onOpenChange={(open) => {
                if (!isResetting) {
                    setDailyResetConfirmOpen(open);
                }
            }}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Confirm Daily Reset</DialogTitle>
                        <DialogDescription>
                            Are you sure you want to run a daily reset? This will:
                            <ul className="list-disc list-inside mt-2 space-y-1">
                                <li>Reset all routine and habit check-ins</li>
                                <li>Apply health penalties for unchecked routines and tasks</li>
                                <li>Clear all highlighted nodes</li>
                                <li>Create a snapshot for rollback</li>
                            </ul>
                        </DialogDescription>
                    </DialogHeader>
                    <DialogFooter className="flex-col sm:flex-row gap-2">
                        <Button variant="outline" onClick={() => setDailyResetConfirmOpen(false)} disabled={isResetting}>
                            Cancel
                        </Button>
                        <Button 
                            variant="secondary"
                            disabled={isResetting}
                            onClick={async () => {
                                setIsResetting(true);
                                try {
                                    const success = await manualDailyResetNoDamage();
                                    if (success) {
                                        setDailyResetConfirmOpen(false);
                                    }
                                } finally {
                                    setIsResetting(false);
                                }
                            }}
                        >
                            <Heart className="w-4 h-4 mr-2" />
                            {isResetting ? 'Resetting...' : 'Reset (No Damage)'}
                        </Button>
                        <Button 
                            variant="destructive"
                            disabled={isResetting}
                            onClick={async () => {
                                setIsResetting(true);
                                try {
                                    const success = await manualDailyReset();
                                    if (success) {
                                        setDailyResetConfirmOpen(false);
                                    }
                                } finally {
                                    setIsResetting(false);
                                }
                            }}
                        >
                            {isResetting ? 'Resetting...' : 'Confirm Reset'}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Zoom Controls and Viewport Reset - Bottom Right */}
            <div className="absolute bottom-4 right-4 z-20 flex flex-col gap-2" style={{ marginBottom: 'var(--app-bottom-inset, 0px)' }}>
                <TooltipProvider>
                    <Tooltip>
                        <TooltipTrigger asChild>
                            <Button 
                                size="icon" 
                                variant="secondary" 
                                onClick={handleZoomIn}
                                className="bg-slate-900/80 backdrop-blur-sm border border-slate-700 text-white hover:bg-slate-800"
                            >
                                <ZoomIn className="w-4 h-4" />
                            </Button>
                        </TooltipTrigger>
                        <TooltipContent>
                            <p>Zoom In</p>
                        </TooltipContent>
                    </Tooltip>
                </TooltipProvider>
                <TooltipProvider>
                    <Tooltip>
                        <TooltipTrigger asChild>
                            <Button 
                                size="icon" 
                                variant="secondary" 
                                onClick={handleZoomOut}
                                className="bg-slate-900/80 backdrop-blur-sm border border-slate-700 text-white hover:bg-slate-800"
                            >
                                <ZoomOut className="w-4 h-4" />
                            </Button>
                        </TooltipTrigger>
                        <TooltipContent>
                            <p>Zoom Out</p>
                        </TooltipContent>
                    </Tooltip>
                </TooltipProvider>
                <TooltipProvider>
                    <Tooltip>
                        <TooltipTrigger asChild>
                            <Button size="icon" variant="secondary" onClick={handleCenterOnGoal} className="bg-slate-900/80 backdrop-blur-sm border border-slate-700 text-white hover:bg-slate-800">
                                <Maximize className="w-4 h-4" />
                            </Button>
                        </TooltipTrigger>
                        <TooltipContent>
                            <p>Center on Goal Node</p>
                        </TooltipContent>
                    </Tooltip>
                </TooltipProvider>
            </div>

            {/* Rename Dialog */}
            <Dialog open={renameDialogOpen} onOpenChange={setRenameDialogOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Edit Node</DialogTitle>
                        <DialogDescription>
                            Update the node name and optionally attach a URL (middle-click to open in check-in mode).
                        </DialogDescription>
                    </DialogHeader>
                    <div className="grid gap-4 py-4">
                        <div className="grid gap-2">
                            <Label htmlFor="rename">Node Name</Label>
                            <Input
                                id="rename"
                                value={renameValue}
                                onChange={(e) => setRenameValue(e.target.value)}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                        handleRenameSave();
                                    }
                                }}
                                placeholder="Enter node name"
                                autoFocus
                            />
                        </div>
                        {nodeToRename && nodes[nodeToRename] && (nodes[nodeToRename].type === 'task' || nodes[nodeToRename].type === 'routine' || nodes[nodeToRename].type === 'habit') && (
                            <div className="grid gap-2">
                                <Label htmlFor="nodeType">Node Type</Label>
                                <Select value={nodeTypeValue} onValueChange={(value) => setNodeTypeValue(value as SkillNodeType)}>
                                    <SelectTrigger id="nodeType">
                                        <SelectValue placeholder="Select node type" />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="task">Task</SelectItem>
                                        <SelectItem value="routine">Daily</SelectItem>
                                        <SelectItem value="habit">Habit</SelectItem>
                                    </SelectContent>
                                </Select>
                            </div>
                        )}
                        <div className="grid gap-2">
                            <Label htmlFor="url">URL (optional)</Label>
                            <Input
                                id="url"
                                type="url"
                                value={urlValue}
                                onChange={(e) => setUrlValue(e.target.value)}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                        handleRenameSave();
                                    }
                                }}
                                placeholder="https://example.com"
                            />
                        </div>
                    </div>
                    <DialogFooter>
                        <Button variant="outline" onClick={() => {
                            setRenameDialogOpen(false);
                            setNodeToRename(null);
                            setRenameValue('');
                            setUrlValue('');
                            setNodeTypeValue('task');
                        }}>
                            Cancel
                        </Button>
                        <Button onClick={handleRenameSave} disabled={!renameValue.trim()}>
                            Save
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Text Box Edit Dialog */}
            <Dialog open={textBoxEditDialogOpen} onOpenChange={setTextBoxEditDialogOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Edit Text Box</DialogTitle>
                        <DialogDescription>
                            Update the text box content. URLs will be automatically converted to clickable links.
                        </DialogDescription>
                    </DialogHeader>
                    <div className="grid gap-4 py-4">
                        <div className="grid gap-2">
                            <Label htmlFor="textBoxContent">Text Content</Label>
                            <Textarea
                                id="textBoxContent"
                                value={textBoxEditValue}
                                onChange={(e) => setTextBoxEditValue(e.target.value)}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                                        e.preventDefault();
                                        handleTextBoxEditSave();
                                    }
                                }}
                                placeholder="Enter text (URLs will be clickable)"
                                className="min-h-[150px]"
                                autoFocus
                            />
                            <div className="text-xs text-slate-400">
                                Ctrl/Cmd + Enter to save
                            </div>
                        </div>
                    </div>
                    <DialogFooter>
                        <Button variant="outline" onClick={() => {
                            setTextBoxEditDialogOpen(false);
                            setEditingTextBox(null);
                            setTextBoxEditValue('');
                        }}>
                            Cancel
                        </Button>
                        <Button onClick={handleTextBoxEditSave}>
                            Save
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
}
