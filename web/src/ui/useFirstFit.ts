import { type RefObject, useLayoutEffect, useState } from "react";

/** Measures the alternatives at their natural width. Keep the last one if none fits. */
export function useFirstFit(
  container: RefObject<HTMLElement | null>,
  meter: RefObject<HTMLElement | null>,
  key: string,
  gutter = 0,
) {
  const [index, setIndex] = useState(0);
  useLayoutEffect(() => {
    const box = container.current;
    const labels = meter.current;
    if (!box || !labels) return;
    const choose = () => {
      const widths = [...labels.children].map((label) => (label as HTMLElement).offsetWidth);
      const fit = widths.findIndex((width) => width <= box.clientWidth - gutter);
      setIndex(fit === -1 ? widths.length - 1 : fit);
    };
    choose();
    const observer = new ResizeObserver(choose);
    observer.observe(box);
    for (const label of labels.children) observer.observe(label);
    return () => observer.disconnect();
  }, [container, meter, key, gutter]);
  return index;
}
