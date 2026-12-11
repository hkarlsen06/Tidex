import type { PricedShift } from "@payroll";
import { CalendarMinus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { MonthPager } from "@/features/month/MonthPager";
import { createMonthStore, monthBounds, useSharedMonth } from "@/features/month/store";
import { ShiftRow } from "@/features/schedule/rows";
import { shiftFlags, useScheduleData } from "@/features/schedule/useScheduleData";
import { t } from "@/i18n";
import { cn } from "@/ui/cn";
import { EmptyState } from "@/ui/EmptyState";
import { Sheet } from "@/ui/Sheet";
import { Spinner } from "@/ui/Spinner";

/**
 * FriendsComposerShiftCalendarPicker: one month of the person's shifts, one of which goes into the
 * message. The sheet closes once `onSelect` settles, whether or not it worked.
 */
export function ShiftPickerSheet({
  open,
  onOpenChange,
  onSelect,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (shift: PricedShift) => Promise<void>;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={t("friends.chat.composer.shift_picker.title")} size="sm">
      <ShiftPicker onSelect={(shift) => onSelect(shift).finally(() => onOpenChange(false))} />
    </Sheet>
  );
}

/** Mounted only while the sheet is open, so each opening starts at this month and the Schedule tab's month stays put. */
function ShiftPicker({ onSelect }: { onSelect: (shift: PricedShift) => Promise<void> }) {
  const [store] = useState(createMonthStore);
  const { year, month, isCurrent } = useSharedMonth(store);
  const data = useScheduleData(year, month);
  const [selecting, setSelecting] = useState<string | null>(null);
  const target = useRef<HTMLLIElement>(null);

  const { start, end } = monthBounds(year, month);
  const shifts = data?.priced.shifts.filter((s) => s.shift.shift_date >= start && s.shift.shift_date <= end) ?? [];
  // In this month, start at the next shift, the one most often shared.
  const targetId = isCurrent && data ? (shifts.find((s) => s.shift.shift_date >= data.clock.today)?.shift.id ?? null) : null;
  useEffect(() => {
    target.current?.scrollIntoView({ block: "start" });
  }, [targetId]);

  const select = (shift: PricedShift) => {
    if (selecting) return;
    setSelecting(shift.shift.id);
    void onSelect(shift);
  };

  return (
    <div className="flex min-h-[min(60dvh,32rem)] flex-col">
      <div className="flex-1">
        {!data ? (
          <div className="grid place-items-center py-16">
            <Spinner className="size-6" />
          </div>
        ) : shifts.length === 0 ? (
          // Fades in over the spinner's place. No crossfade: a spinner left fading in the sheet would keep it animating.
          <EmptyState key={`${year}-${month}`} icon={CalendarMinus} title={t("shifts.empty.noShiftsThisMonth")} className="animate-fade-in" />
        ) : (
          <ul key={`${year}-${month}`} className="flex animate-fade-in flex-col gap-2">
            {shifts.map((shift) => {
              const id = shift.shift.id;
              return (
                <li
                  key={id}
                  ref={id === targetId ? target : undefined}
                  className={cn("scroll-mt-2 transition-opacity", selecting && "pointer-events-none", selecting && selecting !== id && "opacity-50")}
                >
                  <ShiftRow shift={shift} flags={shiftFlags(data, shift)} onOpen={() => select(shift)} actions={selecting === id ? <Spinner className="me-4 self-center" /> : undefined} />
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <div className="sticky bottom-0 bg-background pt-3">
        <MonthPager flat store={store} className="mx-auto w-full" />
      </div>
    </div>
  );
}
