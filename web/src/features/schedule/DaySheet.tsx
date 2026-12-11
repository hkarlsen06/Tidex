import { AnimatePresence, motion } from "motion/react";
import type { EventRow as EventData } from "@/data/reads";
import { formatLongDate } from "@/features/shifts/dates";
import type { PricedShift } from "@/features/shifts/pricing";
import { Sheet } from "@/ui";
import { useRowMotion } from "@/features/shifts/rowMotion";
import type { DayItem } from "./model";
import { EventRow, ShiftRow } from "./rows";
import { type ScheduleData, shiftFlags } from "./useScheduleData";

/** DayShiftsSheet and MixedDaySheet: the shifts and events of one date. `heading` replaces the date when a day action is choosing a shift. */
export function DaySheet({
  date,
  items,
  data,
  heading,
  description,
  onShift,
  onEvent,
  onOpenChange,
}: {
  date: string | null;
  items: readonly DayItem[];
  data: ScheduleData;
  heading?: string;
  description?: string;
  onShift: (shift: PricedShift) => void;
  onEvent: (event: EventData) => void;
  onOpenChange: (open: boolean) => void;
}) {
  const rowMotion = useRowMotion();
  return (
    <Sheet open={date !== null} onOpenChange={onOpenChange} title={heading ?? (date ? formatLongDate(date) : "")} description={description}>
      {/* Rows that come or go while the sheet is open, as a sync lands, open or close their place. The gap
          is each row's top padding, so a closing row takes its gap with it. */}
      <ul className="flex flex-col" data-testid="day-sheet">
        <AnimatePresence initial={false}>
          {items.map((item) => (
            <motion.li
              key={`${item.kind}-${item.id}`}
              {...rowMotion}
            >
              <div className="pt-2">
                {item.kind === "shift" ? (
                  <ShiftRow shift={item.shift} flags={shiftFlags(data, item.shift)} onOpen={() => onShift(item.shift)} />
                ) : (
                  <EventRow event={item.event} date={item.date} today={item.date === data.clock.today} onOpen={() => onEvent(item.event)} />
                )}
              </div>
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>
    </Sheet>
  );
}
