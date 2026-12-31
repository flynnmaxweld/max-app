import React, { useEffect, useRef, useState } from 'react';
import { Check, Trash2 } from 'lucide-react';

interface SwipeRowProps {
  children: React.ReactNode;
  onSwipeRight?: () => void;
  onSwipeLeft?: () => void;
  rightLabel?: string;
  leftLabel?: string;
}

/**
 * 60fps mobile + desktop swipeable row using native { passive: false } touchmove
 * listeners and direct DOM transforms so Android WebView/Chrome never drops drags.
 */
export const SwipeRow: React.FC<SwipeRowProps> = ({
  children,
  onSwipeRight,
  onSwipeLeft,
  rightLabel = 'Done',
  leftLabel = 'Delete',
}) => {
  const contentRef = useRef<HTMLDivElement>(null);
  const [reveal, setReveal] = useState<'none' | 'right' | 'left'>('none');

  // Keep latest callbacks in refs so native listeners stay lightweight
  const cbRef = useRef({ onSwipeRight, onSwipeLeft });
  cbRef.current = { onSwipeRight, onSwipeLeft };

  useEffect(() => {
    const el = contentRef.current;
    if (!el) return;

    let startX = 0;
    let startY = 0;
    let active = false;
    let locked: 'h' | 'v' | null = null;
    let currentX = 0;
    let lastReveal: 'none' | 'right' | 'left' = 'none';

    const updateVisual = (x: number, dragging: boolean) => {
      el.style.transition = dragging ? 'none' : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)';
      el.style.transform = x !== 0 ? `translate3d(${x}px, 0, 0)` : '';
      const nextReveal: 'none' | 'right' | 'left' = x > 8 ? 'right' : x < -8 ? 'left' : 'none';
      if (nextReveal !== lastReveal) {
        lastReveal = nextReveal;
        setReveal(nextReveal);
      }
    };

    const start = (x: number, y: number) => {
      startX = x;
      startY = y;
      active = true;
      locked = null;
      currentX = 0;
    };

    const move = (x: number, y: number, e?: Event) => {
      if (!active) return;
      const dx = x - startX;
      const dy = y - startY;

      if (!locked) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        locked = Math.abs(dx) > Math.abs(dy) ? 'h' : 'v';
      }
      if (locked !== 'h') return;

      if (e && e.cancelable) e.preventDefault();

      const minX = cbRef.current.onSwipeLeft ? -104 : 0;
      const maxX = cbRef.current.onSwipeRight ? 104 : 0;
      currentX = Math.max(minX, Math.min(maxX, dx));
      updateVisual(currentX, true);
    };

    const finish = () => {
      if (!active) return;
      const wasH = locked === 'h';
      const finalX = currentX;
      active = false;
      locked = null;
      currentX = 0;
      updateVisual(0, false);

      if (wasH) {
        if (finalX >= 56 && cbRef.current.onSwipeRight) {
          cbRef.current.onSwipeRight();
        } else if (finalX <= -56 && cbRef.current.onSwipeLeft) {
          cbRef.current.onSwipeLeft();
        }
      }
    };

    const onTouchStart = (e: TouchEvent) => {
      const t = e.touches[0];
      if (t) start(t.clientX, t.clientY);
    };
    const onTouchMove = (e: TouchEvent) => {
      const t = e.touches[0];
      if (t) move(t.clientX, t.clientY, e);
    };
    const onTouchEnd = () => finish();

    const onMouseDown = (e: MouseEvent) => {
      if (e.button !== 0) return;
      start(e.clientX, e.clientY);
      window.addEventListener('mousemove', onMouseMove);
      window.addEventListener('mouseup', onMouseUp);
    };
    const onMouseMove = (e: MouseEvent) => move(e.clientX, e.clientY, e);
    const onMouseUp = () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      finish();
    };

    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd, { passive: true });
    el.addEventListener('touchcancel', onTouchEnd, { passive: true });
    el.addEventListener('mousedown', onMouseDown);

    return () => {
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchEnd);
      el.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, []);

  return (
    <div className="swipe-row-shell">
      {reveal === 'right' && (
        <div className="swipe-row-bg swipe-row-right" aria-hidden="true">
          <Check size={15} strokeWidth={2.2} />
          <span>{rightLabel}</span>
        </div>
      )}
      {reveal === 'left' && (
        <div className="swipe-row-bg swipe-row-left" aria-hidden="true">
          <span>{leftLabel}</span>
          <Trash2 size={15} strokeWidth={1.8} />
        </div>
      )}
      <div ref={contentRef} className="swipe-row-content">
        {children}
      </div>
    </div>
  );
};
