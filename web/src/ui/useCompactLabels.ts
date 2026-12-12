import { useLayoutEffect, useRef, useState } from "react";

/**
 * Switch the whole row to compact labels if one column is too narrow.
 * Keep the full label as each cell's first child so a resize can bring it back.
 */
export function useCompactLabels(gutter = 0) {
  const row = useRef<HTMLDivElement>(null);
  const [compact, setCompact] = useState(false);
  useLayoutEffect(() => {
    const header = row.current;
    if (!header) return;
    const cells = [...header.children];
    const fit = () => setCompact(cells.some((cell) => cell.firstElementChild!.scrollWidth + gutter > cell.clientWidth));
    fit();
    const resize = new ResizeObserver(fit);
    resize.observe(header);
    for (const cell of cells) resize.observe(cell.firstElementChild!);
    return () => resize.disconnect();
  }, [gutter]);
  return { row, compact };
}
