import { useRef } from "react";

/** The last value that was set, so a closing sheet or a page being refreshed keeps showing what it had. */
export function useLast<T>(value: T): T {
  const last = useRef(value);
  if (value != null) last.current = value;
  return last.current;
}
