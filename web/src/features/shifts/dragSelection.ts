// CalendarDragSelection: press a day and drag to select, or deselect when the first day was
// selected, every day between it and the pointer. Dragging back restores the days it leaves.

export type Drag = { anchor: string; hover: string; baseline: ReadonlySet<string>; selecting: boolean };

export const startDrag = (anchor: string, baseline: ReadonlySet<string>): Drag => ({
  anchor,
  hover: anchor,
  baseline,
  selecting: !baseline.has(anchor),
});

/** The baseline with every day from the anchor to the hovered day applied. `days` are the calendar's days in order. */
export function dragSelection(drag: Drag, days: readonly string[]): Set<string> {
  const from = days.indexOf(drag.anchor);
  const to = days.indexOf(drag.hover);
  if (from === -1 || to === -1) return new Set(drag.baseline);
  const range = days.slice(Math.min(from, to), Math.max(from, to) + 1);
  const next = new Set(drag.baseline);
  for (const day of range) {
    if (drag.selecting) next.add(day);
    else next.delete(day);
  }
  return next;
}
