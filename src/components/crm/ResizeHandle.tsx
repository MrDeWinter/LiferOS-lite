import React, { useCallback, useRef, useState } from 'react';

/**
 * A width the viewer sets by dragging a border (like Apollo's and Frappe's side
 * panels). Remembered in this browser only; double-click the border to reset.
 */
export function useResizableWidth(key: string, initial: number, min: number, max: number) {
  const read = () => {
    try {
      const stored = Number(localStorage.getItem(key));
      return Number.isFinite(stored) && stored >= min && stored <= max ? stored : initial;
    } catch {
      return initial;
    }
  };
  const [width, setWidthState] = useState(read);
  const setWidth = useCallback(
    (next: number) => {
      const clamped = Math.round(Math.min(max, Math.max(min, next)));
      setWidthState(clamped);
      try {
        localStorage.setItem(key, String(clamped));
      } catch {
        // not remembered
      }
    },
    [key, min, max],
  );
  return { width, setWidth, reset: () => setWidth(initial), min, max };
}

interface ResizeHandleProps {
  width: number;
  min: number;
  max: number;
  onResize: (width: number) => void;
  onReset: () => void;
  /** Which side of the panel the handle sits on: 'left' grows the panel when dragged left. */
  edge: 'left' | 'right';
  label: string;
}

/** The draggable border itself: pointer drag, arrow keys (Shift for bigger steps), double-click to reset. */
export const ResizeHandle: React.FC<ResizeHandleProps> = ({ width, min, max, onResize, onReset, edge, label }) => {
  const start = useRef<{ x: number; width: number } | null>(null);
  const [dragging, setDragging] = useState(false);

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    start.current = { x: e.clientX, width };
    setDragging(true);
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!start.current) return;
    const delta = e.clientX - start.current.x;
    onResize(start.current.width + (edge === 'left' ? -delta : delta));
  };
  const end = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!start.current) return;
    start.current = null;
    setDragging(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 64 : 16;
    const grow = edge === 'left' ? 'ArrowLeft' : 'ArrowRight';
    const shrink = edge === 'left' ? 'ArrowRight' : 'ArrowLeft';
    if (e.key === grow) onResize(width + step);
    else if (e.key === shrink) onResize(width - step);
    else if (e.key === 'Home') onResize(min);
    else if (e.key === 'End') onResize(max);
    else return;
    e.preventDefault();
  };

  return (
    <div
      className="crm-resize"
      data-edge={edge}
      data-dragging={dragging ? '' : undefined}
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={width}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={0}
      title="Drag to resize · double-click to reset"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={end}
      onPointerCancel={end}
      onDoubleClick={onReset}
      onKeyDown={onKeyDown}
    />
  );
};
