import { useNavigate } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { celebrateDates } from "@/features/celebration";
import { sharedMonth } from "@/features/month/store";
import type { ScheduleLink } from "./linkSearch";
import type { ScheduleData } from "./useScheduleData";

/** How long a linked shift stays lit (ShiftsView.showDeepLinkHighlights). */
const LINK_HIGHLIGHT_MS = 8000;

/**
 * Opens Schedule on the month of a link's first date, then lights its shifts for eight seconds
 * or, without `action=highlight`, opens the shift (the day's sheet when several match), as
 * ShiftsView.handleDeepLink does. The link is spent once the month's shifts have loaded.
 */
export function useScheduleLink(
  link: ScheduleLink,
  data: ScheduleData | null | undefined,
  year: number,
  month: number,
  open: { shift: (id: string) => void; day: (date: string) => void },
) {
  const navigate = useNavigate();
  const date = link.dates?.[0];
  const dateKey = link.dates?.join(",");
  // `data` is rebuilt as the clock ticks and celebrateDates re-renders this screen, so a link is acted on once.
  const spent = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (date) sharedMonth.goTo(Number(date.slice(0, 4)), Number(date.slice(5, 7)));
  }, [date, dateKey]);

  useEffect(() => {
    // Once the link is gone from the URL, the same link can come again, as a second reminder for the shift brings it.
    if (!date) spent.current = undefined;
    if (!date || !link.dates || !data) return;
    // Wait for the linked month; the effect above is moving there.
    if (!date.startsWith(`${year}-${String(month).padStart(2, "0")}`) || spent.current === dateKey) return;
    spent.current = dateKey;
    const wanted = new Set(link.shiftIds);
    const matching = (data.byDate.get(date) ?? []).flatMap((item) => (item.kind === "shift" && (wanted.size === 0 || wanted.has(item.shift.shift.id)) ? [item.shift.shift.id] : []));
    if (link.action === "highlight") celebrateDates(link.dates, LINK_HIGHLIGHT_MS);
    else if (matching.length === 1) open.shift(matching[0]!);
    else if (matching.length > 1) open.day(date);
    void navigate({ to: ".", search: {}, replace: true });
    // Only the loaded month matters; `open` is rebuilt on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, year, month, dateKey]);
}
