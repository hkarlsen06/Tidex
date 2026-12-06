import { useNavigate } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { useRecurringShifts, useShifts } from "@/data/reads";
import { celebrateDates } from "@/features/celebration";
import { sharedMonth } from "@/features/month/store";
import { linkedDays, type ScheduleLink } from "./linkSearch";
import type { ScheduleData } from "./useScheduleData";

/** How long a linked shift stays lit (ShiftsView.showDeepLinkHighlights). */
const LINK_HIGHLIGHT_MS = 8000;

/**
 * Opens Schedule on the month of a link's first day, then lights its shifts for eight seconds
 * or, without `action=highlight`, opens the shift (the day's sheet when several match), as
 * ShiftsView.handleDeepLink does. A link that names only shifts takes its days from them. The
 * link is spent once the month's shifts have loaded.
 */
export function useScheduleLink(
  link: ScheduleLink,
  data: ScheduleData | null | undefined,
  year: number,
  month: number,
  open: { shift: (id: string) => void; day: (date: string) => void },
) {
  const navigate = useNavigate();
  const days = linkedDays(link, useShifts(), useRecurringShifts());
  const date = days?.[0];
  const key = date ? `${days!.join(",")}|${link.shiftIds?.join(",") ?? ""}` : undefined;
  // Shifts the viewer doesn't have: there is no day to open, so the link is dropped.
  const unknown = days?.length === 0 && link.shiftIds !== undefined;
  // `data` is rebuilt as the clock ticks and celebrateDates re-renders this screen, so a link is acted on once.
  const spent = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (date) sharedMonth.goTo(Number(date.slice(0, 4)), Number(date.slice(5, 7)));
  }, [date, key]);

  useEffect(() => {
    if (unknown) void navigate({ to: ".", search: {}, replace: true, resetScroll: false });
  }, [unknown, navigate]);

  useEffect(() => {
    // Once the link is gone from the URL, the same link can come again, as a second reminder for the shift brings it.
    if (!key) spent.current = undefined;
    if (!date || !days || !data) return;
    // Wait for the linked month; the effect above is moving there.
    if (!date.startsWith(`${year}-${String(month).padStart(2, "0")}`) || spent.current === key) return;
    spent.current = key;
    const wanted = new Set(link.shiftIds);
    const matching = (data.byDate.get(date) ?? []).flatMap((item) => (item.kind === "shift" && (wanted.size === 0 || wanted.has(item.shift.shift.id)) ? [item.shift.shift.id] : []));
    if (link.action === "highlight") celebrateDates(days, LINK_HIGHLIGHT_MS, wanted);
    else if (matching.length === 1) open.shift(matching[0]!);
    else if (matching.length > 1) open.day(date);
    // Dropping the link from the URL leaves the list where it scrolled to show the day.
    void navigate({ to: ".", search: {}, replace: true, resetScroll: false });
    // Only the loaded month matters; `open` is rebuilt on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, year, month, key]);
}
