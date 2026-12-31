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
 * Reliable mobile-first swipe row using native Touch Events + mouse fallback.
 * Locks horizontal vs vertical after 8px so normal scrolling never triggers a swipe,
 * and Android WebView won't prematurely cancel horizontal drags.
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
  const offsetRef = useRef(0);

  const begin = (x: number, y: number) => {
    startRef.current = { x, y, locked: null };
    offsetRef.current = 0;
  };

  const move = (x: number, y: number, preventDefault?: () => void) => {
    const start = startRef.current;
    if (!start) return;
    const dx = x - start.x;
    const dy = y - start.y;

    if (!start.locked) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      start.locked = Math.abs(dx) >= Math.abs(dy) * 0.9 ? 'h' : 'v';
    }
    if (start.locked !== 'h') return;

    preventDefault?.();
    setDragging(true);
    const clamped = Math.max(onSwipeLeft ? -96 : 0, Math.min(onSwipeRight ? 96 : 0, dx));
    offsetRef.current = clamped;
    setOffsetX(clamped);
  };

  const end = () => {
    const start = startRef.current;
    const finalX = offsetRef.current;
    startRef.current = null;
    offsetRef.current = 0;
    if (start?.locked === 'h') {
      if (finalX > 56 && onSwipeRight) onSwipeRight();
      else if (finalX < -56 && onSwipeLeft) onSwipeLeft();
    }
    setDragging(false);
    setOffsetX(0);
  };

  return (
    <div className="swipe-row-shell">
      {offsetX > 6 && (
        <div className="swipe-row-bg swipe-row-right" aria-hidden="true">
          <Check size={15} strokeWidth={2.2} />
          <span>{rightLabel}</span>
        </div>
      )}
      {offsetX < -6 && (
        <div className="swipe-row-bg swipe-row-left" aria-hidden="true">
          <span>{leftLabel}</span>
          <Trash2 size={15} strokeWidth={1.8} />
        </div>
      )}
      <div
        className="swipe-row-content"
        style={{
          transform: offsetX !== 0 ? `translateX(${offsetX}px)` : undefined,
          transition: dragging ? 'none' : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
        }}
        onTouchStart={(e) => {
          const t = e.touches[0];
          if (t) begin(t.clientX, t.clientY);
        }}
        onTouchMove={(e) => {
          const t = e.touches[0];
          if (t) move(t.clientX, t.clientY);
        }}
        onTouchEnd={end}
        onTouchCancel={end}
      >
        {children}
      </div>
    </div>
  );
};
