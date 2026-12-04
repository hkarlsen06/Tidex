import type { EventRow as EventData } from "@/data/reads";
import { formatLongDate } from "@/features/shifts/dates";
import type { PricedShift } from "@/features/shifts/pricing";
import { Sheet } from "@/ui";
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
  return (
    <Sheet open={date !== null} onOpenChange={onOpenChange} title={heading ?? (date ? formatLongDate(date) : "")} description={description}>
      <ul className="flex flex-col gap-2 pt-2" data-testid="day-sheet">
        {items.map((item) => (
          <li key={`${item.kind}-${item.id}`}>
            {item.kind === "shift" ? (
              <ShiftRow shift={item.shift} flags={shiftFlags(data, item.shift)} onOpen={() => onShift(item.shift)} />
            ) : (
              <EventRow event={item.event} date={item.date} today={item.date === data.clock.today} onOpen={() => onEvent(item.event)} />
            )}
          </li>
        ))}
      </ul>
    </Sheet>
  );
}
