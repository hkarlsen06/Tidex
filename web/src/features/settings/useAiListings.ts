import { useEffect, useState } from "react";
import { type Listings, parseListings } from "./assistants";

let cached: Listings | null = null;

/** tidex.no/app-config.json's `aiListings`. Empty until it loads, and when it can't be read. */
export function useAiListings(): Listings {
  const [listings, setListings] = useState<Listings>(cached ?? {});
  useEffect(() => {
    if (cached) return;
    let alive = true;
    fetch("https://tidex.no/app-config.json", { cache: "no-store", signal: AbortSignal.timeout(10_000) })
      .then((response) => (response.ok ? response.json() : null))
      .then((config: { aiListings?: unknown } | null) => {
        cached = parseListings(config?.aiListings);
        if (alive) setListings(cached);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  return listings;
}
