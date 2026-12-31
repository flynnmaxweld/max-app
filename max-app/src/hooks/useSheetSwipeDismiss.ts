import { useEffect, useRef } from 'react';

/**
 * Reusable 60fps swipe-down-to-dismiss hook for bottom sheets/modals.
 * Uses native { passive: false } touchmove + direct DOM transform + mouse fallback.
 */
export function useSheetSwipeDismiss<Handle extends HTMLElement, Sheet extends HTMLElement>(
  active: boolean,
  onDismiss: () => void,
  threshold = 72,
) {
  const handleRef = useRef<Handle | null>(null);
  const sheetRef = useRef<Sheet | null>(null);
  const dismissRef = useRef(onDismiss);
  dismissRef.current = onDismiss;

  useEffect(() => {
    if (!active) return;
    const handle = handleRef.current;
    const sheet = sheetRef.current;
    if (!handle || !sheet) return;

    let startY = 0;
    let dragging = false;
    let currentY = 0;

    const applyY = (y: number, live: boolean) => {
      sheet.style.transition = live ? 'none' : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)';
      sheet.style.transform = y > 0 ? `translate3d(0, ${y}px, 0)` : '';
    };

    const start = (y: number) => {
      startY = y;
      dragging = true;
      currentY = 0;
    };

    const move = (y: number, e?: Event) => {
      if (!dragging) return;
      const dy = y - startY;
      if (dy <= 0) {
        currentY = 0;
        applyY(0, true);
        return;
      }
      if (e && e.cancelable) e.preventDefault();
      currentY = dy;
      applyY(dy, true);
    };

    const finish = () => {
      if (!dragging) return;
      const finalY = currentY;
      dragging = false;
      currentY = 0;
      if (finalY >= threshold) {
        applyY(window.innerHeight, false);
        window.setTimeout(() => dismissRef.current(), 120);
      } else {
        applyY(0, false);
      }
    };

    const onTouchStart = (e: TouchEvent) => {
      const t = e.touches[0];
      if (t) start(t.clientY);
    };
    const onTouchMove = (e: TouchEvent) => {
      const t = e.touches[0];
      if (t) move(t.clientY, e);
    };
    const onTouchEnd = () => finish();

    const onMouseDown = (e: MouseEvent) => {
      if (e.button !== 0) return;
      start(e.clientY);
      window.addEventListener('mousemove', onMouseMove);
      window.addEventListener('mouseup', onMouseUp);
    };
    const onMouseMove = (e: MouseEvent) => move(e.clientY, e);
    const onMouseUp = () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      finish();
    };

    handle.addEventListener('touchstart', onTouchStart, { passive: true });
    handle.addEventListener('touchmove', onTouchMove, { passive: false });
    handle.addEventListener('touchend', onTouchEnd, { passive: true });
    handle.addEventListener('touchcancel', onTouchEnd, { passive: true });
    handle.addEventListener('mousedown', onMouseDown);

    return () => {
      handle.removeEventListener('touchstart', onTouchStart);
      handle.removeEventListener('touchmove', onTouchMove);
      handle.removeEventListener('touchend', onTouchEnd);
      handle.removeEventListener('touchcancel', onTouchEnd);
      handle.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, [active, threshold]);

  return { handleRef, sheetRef };
}
