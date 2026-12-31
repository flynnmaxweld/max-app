import React, { useRef, useState } from 'react';
import { Check, Trash2 } from 'lucide-react';

interface SwipeRowProps {
  children: React.ReactNode;
  onSwipeRight?: () => void;
  onSwipeLeft?: () => void;
  rightLabel?: string;
  leftLabel?: string;
}

/**
 * Lightweight Pointer Events swipe row (zero dependencies).
 * Requires >10px horizontal intent before locking so vertical scrolling stays native.
 */
export const SwipeRow: React.FC<SwipeRowProps> = ({
  children,
  onSwipeRight,
  onSwipeLeft,
  rightLabel = 'Done',
  leftLabel = 'Delete',
}) => {
  const [offsetX, setOffsetX] = useState(0);
  const [dragging, setDragging] = useState(false);
  const startRef = useRef<{ x: number; y: number; locked: 'h' | 'v' | null } | null>(null);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    startRef.current = { x: e.clientX, y: e.clientY, locked: null };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const start = startRef.current;
    if (!start) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;

    if (!start.locked) {
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
      start.locked = Math.abs(dx) > Math.abs(dy) ? 'h' : 'v';
    }
    if (start.locked !== 'h') return;

    setDragging(true);
    const clamped = Math.max(onSwipeLeft ? -96 : 0, Math.min(onSwipeRight ? 96 : 0, dx));
    setOffsetX(clamped);
  };

  const handlePointerUp = () => {
    const start = startRef.current;
    startRef.current = null;
    if (start?.locked === 'h') {
      if (offsetX > 64 && onSwipeRight) onSwipeRight();
      else if (offsetX < -64 && onSwipeLeft) onSwipeLeft();
    }
    setDragging(false);
    setOffsetX(0);
  };

  return (
    <div className="swipe-row-shell">
      {offsetX > 8 && (
        <div className="swipe-row-bg swipe-row-right" aria-hidden="true">
          <Check size={15} strokeWidth={2.2} />
          <span>{rightLabel}</span>
        </div>
      )}
      {offsetX < -8 && (
        <div className="swipe-row-bg swipe-row-left" aria-hidden="true">
          <span>{leftLabel}</span>
          <Trash2 size={15} strokeWidth={1.8} />
        </div>
      )}
      <div
        className="swipe-row-content"
        style={{
          transform: offsetX !== 0 ? `translateX(${offsetX}px)` : undefined,
          transition: dragging ? 'none' : 'transform 220ms var(--ease-out)',
        }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      >
        {children}
      </div>
    </div>
  );
};
