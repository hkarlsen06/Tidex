import { useRef } from "react";

/** The last value that was not null, so a sheet that closes as its value clears keeps showing it. */
export function useLastNonNull<T>(value: T | null): T | null {
  const last = useRef(value);
  if (value !== null) last.current = value;
  return last.current;
}
