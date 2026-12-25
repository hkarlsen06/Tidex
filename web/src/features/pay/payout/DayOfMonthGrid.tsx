import { t } from "@/i18n";
import { cn } from "@/ui/cn";
import { useGridFocus } from "@/ui/useGridFocus";
import { everyMonth } from "./format";

const COLUMNS = 7;

/**
 * The days of the month in a seven-column grid, as Reminders shows a monthly repeat (DayOfMonthGrid in
 * PayChoiceControls.swift). Day 31 stands for the last day of every month, so it gets a wide cell.
 */
export function DayOfMonthGrid({
  value,
  onChange,
  min = 1,
  max = 31,
  label = everyMonth,
  "aria-label": ariaLabel,
}: {
  value: number;
  onChange: (day: number) => void;
  min?: number;
  max?: number;
  /** What a screen reader says for a day, such as "12th of each month". */
  label?: (day: number) => string;
  "aria-label"?: string;
}) {
  const numbered = Array.from({ length: Math.min(max, 30) }, (_, i) => i + 1);
  const focus = useGridFocus(Array.from({ length: max - min + 1 }, (_, i) => i + min), {
    columns: COLUMNS, firstColumn: (min - 1) % COLUMNS, preferred: value,
  });
  const offersLastDay = max >= 31;
  const lastRowCells = numbered.length % COLUMNS || COLUMNS;

  const cell = (day: number, title: string, span?: number) => {
    const selected = value === day;
    return (
      <button
        key={day}
        type="button"
        {...focus.item(day)}
        aria-pressed={selected}
        aria-label={label(day)}
        disabled={day < min || day > max}
        onClick={() => onChange(day)}
        style={span ? { gridColumn: `span ${span}` } : undefined}
        className={cn(
          "press-control grid min-h-11 min-w-0 place-items-center rounded-lg px-1 py-1 text-body tabular-nums focus-visible:outline-offset-0 disabled:cursor-not-allowed disabled:opacity-40",
          selected ? "bg-brand font-semibold text-on-brand" : "text-text enabled:hover:bg-surface-2",
        )}
      >
        <span aria-hidden className="max-w-full text-balance">
          {title}
        </span>
      </button>
    );
  };

  return (
    <div role="group" aria-label={ariaLabel} onKeyDown={focus.onKeyDown} className="grid grid-cols-7 gap-0.5 p-3">
      {numbered.map((day) => cell(day, String(day)))}
      {offersLastDay && cell(31, t("settings.pay.payday.lastDayCell"), COLUMNS - lastRowCells)}
    </div>
  );
}
