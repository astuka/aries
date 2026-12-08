

import React, { useState, useRef, useEffect } from 'react';
import { cn } from '@/lib/utils';

interface TextBoxProps {
    id: string;
    x: number;
    y: number;
    text: string;
    width?: number;
    scale: number;
    isEditing?: boolean;
    onEditStart: () => void;
    onEditEnd: (text: string) => void;
    onClick?: (e: React.MouseEvent) => void;
    onMouseDown: (e: React.MouseEvent) => void;
    onDoubleClick: (e: React.MouseEvent) => void;
}

// Function to detect URLs in text and convert them to clickable links
function parseTextWithLinks(text: string): React.ReactNode[] {
    // URL regex pattern - matches http://, https://, and www. URLs
    const urlRegex = /(https?:\/\/[^\s]+|www\.[^\s]+)/g;
    const parts: React.ReactNode[] = [];
    let lastIndex = 0;
    let match;

    while ((match = urlRegex.exec(text)) !== null) {
        // Add text before the URL
        if (match.index > lastIndex) {
            parts.push(text.substring(lastIndex, match.index));
        }

        // Add the URL as a clickable link
        const url = match[0];
        const href = url.startsWith('http') ? url : `https://${url}`;
        parts.push(
            <a
                key={match.index}
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className="text-blue-400 hover:text-blue-300 underline"
                onClick={(e) => e.stopPropagation()}
            >
                {url}
            </a>
        );

        lastIndex = match.index + url.length;
    }

    // Add remaining text after the last URL
    if (lastIndex < text.length) {
        parts.push(text.substring(lastIndex));
    }

    return parts.length > 0 ? parts : [text];
}

export function TextBoxComponent({
    id,
    x,
    y,
    text,
    width = 200,
    scale,
    isEditing,
    onEditStart,
    onEditEnd,
    onClick,
    onMouseDown,
    onDoubleClick,
}: TextBoxProps) {
    const [localText, setLocalText] = useState(text);
    const textareaRef = useRef<HTMLTextAreaElement>(null);

    useEffect(() => {
        setLocalText(text);
    }, [text]);

    useEffect(() => {
        if (isEditing && textareaRef.current) {
            // Use setTimeout to ensure the textarea is rendered before focusing
            setTimeout(() => {
                if (textareaRef.current) {
                    textareaRef.current.focus();
                    textareaRef.current.select();
                }
            }, 0);
        }
    }, [isEditing]);

    const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            // Ctrl/Cmd + Enter to save
            e.preventDefault();
            onEditEnd(localText);
        } else if (e.key === 'Escape') {
            // Escape to cancel
            setLocalText(text);
            onEditEnd(text);
        }
    };

    const handleBlur = () => {
        onEditEnd(localText);
    };


    return (
        <div
            className={cn(
                "absolute transform -translate-x-1/2 -translate-y-1/2 group",
                isEditing && "z-20"
            )}
            style={{
                left: x,
                top: y,
                width: width,
                minHeight: 40,
            }}
            onClick={onClick}
            onMouseDown={onMouseDown}
            onDoubleClick={onDoubleClick}
        >
            {isEditing ? (
                <div className="bg-slate-800 border-2 border-blue-500 rounded-lg p-2 shadow-lg">
                    <textarea
                        ref={textareaRef}
                        value={localText}
                        onChange={(e) => setLocalText(e.target.value)}
                        onKeyDown={handleKeyDown}
                        onBlur={handleBlur}
                        className="w-full bg-transparent text-white text-sm resize-none outline-hidden"
                        style={{ minHeight: 60 }}
                        rows={3}
                        onClick={(e) => e.stopPropagation()}
                    />
                    <div className="text-xs text-slate-400 mt-1">
                        Ctrl/Cmd + Enter to save, Esc to cancel
                    </div>
                </div>
            ) : (
                <div className="bg-slate-900/90 border border-slate-700 rounded-lg p-2 shadow-md backdrop-blur-xs">
                    <div className="text-white text-sm whitespace-pre-wrap wrap-break-word select-none">
                        {text ? parseTextWithLinks(text) : <span className="text-slate-500 italic">Empty text box</span>}
                    </div>
                </div>
            )}
        </div>
    );
}

