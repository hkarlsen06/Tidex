import type { KeyboardEvent } from "react";

/** Pickers that dismiss on selection leave activation to Space or Enter. */
export function radioFocus(event: KeyboardEvent<HTMLElement>) {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const { key, currentTarget: group, target } = event;
  if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(key)) return;
  const radios = [...group.querySelectorAll<HTMLButtonElement>('button[role="radio"]:enabled:not([aria-disabled="true"])')];
  const index = radios.findIndex((item) => item === target);
  if (index === -1) return;

  event.preventDefault();
  const forward = key === "ArrowDown" || key === (group.matches(":dir(rtl)") ? "ArrowLeft" : "ArrowRight");
  const next = key === "Home" ? 0 : key === "End" ? radios.length - 1 : (index + (forward ? 1 : -1) + radios.length) % radios.length;
  radios[next]?.focus();
  return radios[next];
}

export function radioNavigation(event: KeyboardEvent<HTMLElement>) {
  const item = radioFocus(event);
  if (item && item.getAttribute("aria-checked") !== "true") item.click();
}
