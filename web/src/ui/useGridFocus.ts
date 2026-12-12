import { type KeyboardEvent, useState } from "react";

/** One tab stop per grid. Arrows move focus while Enter and Space keep the button's own action. */
export function useGridFocus<T extends string | number>(
  items: readonly T[],
  { columns, firstColumn = 0, preferred }: { columns: number; firstColumn?: number; preferred?: T },
) {
  const [focused, setFocused] = useState<T>();
  const current = focused !== undefined && items.includes(focused) ? focused
    : preferred !== undefined && items.includes(preferred) ? preferred : items[0];

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    const { currentTarget, target, key, ctrlKey } = event;
    if (event.defaultPrevented || event.altKey || event.metaKey || event.shiftKey || !(target instanceof HTMLButtonElement)) return;
    if (ctrlKey && key !== "Home" && key !== "End") return;
    const cells = [...currentTarget.querySelectorAll<HTMLButtonElement>("button[data-grid-item]:enabled")];
    const index = cells.indexOf(target);
    if (index < 0) return;
    const rowStart = index - (firstColumn + index) % columns;
    const across = currentTarget.matches(":dir(rtl)") ? -1 : 1;
    let next: number;
    switch (key) {
      case "ArrowRight": next = index + across; break;
      case "ArrowLeft": next = index - across; break;
      case "ArrowUp": next = index - columns; break;
      case "ArrowDown": next = index + columns; break;
      case "Home": next = ctrlKey ? 0 : Math.max(0, rowStart); break;
      case "End": next = ctrlKey ? cells.length - 1 : Math.min(rowStart + columns - 1, cells.length - 1); break;
      default: return;
    }
    event.preventDefault();
    cells[next]?.focus();
  }

  function item(value: T) {
    return {
      "data-grid-item": "",
      tabIndex: value === current ? 0 : -1,
      onFocus: () => setFocused(value),
    };
  }

  return { item, onKeyDown };
}

export type GridFocusItem<T extends string | number> = ReturnType<typeof useGridFocus<T>>["item"];
