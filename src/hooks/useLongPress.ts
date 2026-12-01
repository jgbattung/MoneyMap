import { useCallback, useEffect, useRef } from "react";

const LONG_PRESS_MS = 500;
const MOVE_TOLERANCE_PX = 10;

interface UseLongPressOptions {
  enabled: boolean;
  onLongPress: () => void;
}

// Pointer-based long-press. The timer is cancelled on release, cancel, or a
// move past the tolerance (a scroll). `consumeClick` swallows the click that
// the browser fires after a long-press finishes.
export function useLongPress({ enabled, onLongPress }: UseLongPressOptions) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const origin = useRef<{ x: number; y: number } | null>(null);
  const fired = useRef(false);
  const onLongPressRef = useRef(onLongPress);
  onLongPressRef.current = onLongPress;

  const cancel = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    origin.current = null;
  }, []);

  useEffect(() => cancel, [cancel]);

  const onPointerDown = useCallback(
    (e: React.PointerEvent) => {
      if (!enabled) return;
      fired.current = false;
      origin.current = { x: e.clientX, y: e.clientY };
      timer.current = setTimeout(() => {
        timer.current = null;
        fired.current = true;
        if (typeof navigator !== "undefined") navigator.vibrate?.(10);
        onLongPressRef.current();
      }, LONG_PRESS_MS);
    },
    [enabled]
  );

  const onPointerMove = useCallback(
    (e: React.PointerEvent) => {
      if (!origin.current) return;
      const dx = e.clientX - origin.current.x;
      const dy = e.clientY - origin.current.y;
      if (Math.hypot(dx, dy) > MOVE_TOLERANCE_PX) cancel();
    },
    [cancel]
  );

  const consumeClick = useCallback(() => {
    const wasFired = fired.current;
    fired.current = false;
    return wasFired;
  }, []);

  return {
    handlers: enabled
      ? {
          onPointerDown,
          onPointerMove,
          onPointerUp: cancel,
          onPointerCancel: cancel,
          onPointerLeave: cancel,
          onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
        }
      : {},
    consumeClick,
  };
}
