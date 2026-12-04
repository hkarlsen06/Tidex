import { useEffect, useState } from "react";

/** Seconds left of a resend cooldown, ticking each second. */
export function useCooldown() {
  const [until, setUntil] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (until <= now) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [until, now]);
  return {
    secondsLeft: Math.max(0, Math.ceil((until - now) / 1000)),
    start: (seconds = 60) => {
      setNow(Date.now());
      setUntil(Date.now() + seconds * 1000);
    },
  };
}
