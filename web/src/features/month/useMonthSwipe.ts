import { useCallback, useRef } from "react";
import { textDirection } from "@/i18n";
import { sharedMonth } from "./store";

/**
 * A horizontal swipe of 30 px or more over the cards or the calendar steps the month (DragGesture minimumDistance
 * 30), reversed in right-to-left languages. The click that ends a swipe is swallowed. `pinch-zoom` keeps page zoom,
 * which descendants cannot turn back on once this wrapper leaves it out.
 */
export function useMonthSwipe() {
  const start = useRef<{ x: number; y: number } | null>(null);
  const swallowClick = useRef(false);
  const onPointerDown = useCallback((e: React.PointerEvent) => {
    start.current = { x: e.clientX, y: e.clientY };
    swallowClick.current = false;
  }, []);
  const onPointerUp = useCallback((e: React.PointerEvent) => {
    const from = start.current;
    start.current = null;
    if (!from) return;
    const dx = e.clientX - from.x;
    const dy = e.clientY - from.y;
    if (Math.abs(dx) < 30 || Math.abs(dx) <= Math.abs(dy)) return;
    swallowClick.current = true;
    const forward = textDirection() === "rtl" ? dx > 0 : dx < 0;
    if (forward) sharedMonth.goToNext();
    else sharedMonth.goToPrevious();
  }, []);
  const onClickCapture = useCallback((e: React.MouseEvent) => {
    if (!swallowClick.current) return;
    swallowClick.current = false;
    e.preventDefault();
    e.stopPropagation();
  }, []);
  return { onPointerDown, onPointerUp, onClickCapture, style: { touchAction: "pan-y pinch-zoom" } as const };
}
