import { CalendarPlus, Infinity as InfinityIcon, Star, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useMemo, useState } from "react";
import { t } from "@/i18n";
import { cn, DateField, Select, Slider } from "@/ui";
import { Collapse } from "@/ui/Collapse";
import { fade, spring } from "@/ui/motion";
import { radioNavigation } from "@/ui/radioNavigation";
import { Swap } from "@/ui/Swap";
import { addDays, formatDate } from "./dates";
import { MultiDateCalendar, type MultiDateCalendarProps } from "./MultiDateCalendar";
import { type EndCondition, type PatternShape, projectMonth, type SelectedDays } from "./projection";

/** Monday first, as the chips and the calendar are. */
const WEEKDAY_ORDER = ["1", "2", "3", "4", "5", "6", "0"] as const;

/**
 * The bar of chosen anchor days. It keeps its height empty so the page does not jump, and glides
 * when the chips wrap to another line. A chip grows in or shrinks away while the others slide.
 */
export function WeekdayChipBar({ days, onRemove, className }: { days: SelectedDays; onRemove: (key: keyof SelectedDays) => void; className?: string }) {
  const keys = WEEKDAY_ORDER.filter((key) => days[key] !== undefined);
  return (
    <Swap id={keys.length === 0 ? "hint" : "chips"} className={className}>
      <div className="flex min-h-11 items-center">
        {keys.length === 0 ? (
          <p className="flex items-center gap-1 text-footnote text-text-3">
            <Star className="size-3.5" aria-hidden />
            {t("addShift.selectAnchorDates")}
          </p>
        ) : (
          <ul className="relative flex flex-wrap gap-2">
            <AnimatePresence initial={false} mode="popLayout">
              {keys.map((key) => {
                const date = days[key]!;
                const weekday = formatDate(date, { weekday: "short" });
                return (
                  <motion.li
                    key={key}
                    layout
                    initial={{ opacity: 0, scale: 0.8 }}
                    animate={{ opacity: 1, scale: 1, transition: { default: spring.page, opacity: fade.in } }}
                    exit={{ opacity: 0, scale: 0.8, transition: fade.out }}
                    transition={{ layout: spring.page }}
                    className="flex items-center gap-1 rounded-full bg-brand/10 ps-3 text-footnote"
                    data-testid="weekday-chip"
                  >
                    <span className="font-semibold text-link">{weekday}</span>
                    <span className="text-text-2">{formatDate(date, { day: "numeric", month: "short" })}</span>
                    <button
                      type="button"
                      onClick={() => onRemove(key)}
                      aria-label={t("shifts.accessibility.removeItem", weekday)}
                      className="press-control grid size-11 place-items-center rounded-full text-text-3 hover:bg-text/5 hover:text-text"
                    >
                      <X className="size-4" aria-hidden />
                    </button>
                  </motion.li>
                );
              })}
            </AnimatePresence>
          </ul>
        )}
      </div>
    </Swap>
  );
}

type AnchorCalendarProps = Pick<MultiDateCalendarProps, "year" | "month" | "today" | "conflicts" | "hours" | "amounts"> & {
  days: SelectedDays;
  interval: number;
  endCondition: EndCondition;
  onToggleAnchor: (date: string) => void;
};

/** The calendar for choosing one anchor date per weekday, with the days the pattern repeats on tinted. */
export function AnchorCalendar({ days, interval, endCondition, onToggleAnchor, year, month, ...rest }: AnchorCalendarProps) {
  const pattern: PatternShape = useMemo(() => ({ selectedDays: days, interval, endCondition }), [days, interval, endCondition]);
  const projected = useMemo(() => new Set(projectMonth(pattern, year, month)), [pattern, year, month]);
  const anchors = useMemo(() => new Set(Object.values(days)), [days]);
  return (
    <div className="flex flex-col gap-3">
      <MultiDateCalendar
        year={year}
        month={month}
        selected={anchors}
        projected={projected}
        onTapDate={onToggleAnchor}
        label={t("recurring.editor.daysSection")}
        checkmark={false}
        {...rest}
      />
      <Collapse open={anchors.size === 0} gap={12}>
        <div className="flex flex-col items-center gap-1.5 rounded-lg bg-surface-2 p-5 text-center text-balance">
          <CalendarPlus className="size-6 text-text-3" aria-hidden />
          <p className="text-subheadline text-text-2">{t("addShift.tapToSetAnchors")}</p>
          <p className="text-caption text-text-3">{t("addShift.oneAnchorPerWeekday")}</p>
        </div>
      </Collapse>
    </div>
  );
}

/** "Repeat [every 2 weeks]", 0 to 8 weeks between shifts. */
export function RepeatIntervalPicker({ interval, onChange }: { interval: number; onChange: (interval: number) => void }) {
  const options = Array.from({ length: 9 }, (_, n) => ({ value: String(n), label: t("addShift.everyNWeeks", n + 1) }));
  return (
    <div className="flex items-center gap-3">
      <span className="text-body text-text">{t("addShift.repeat")}</span>
      <Select
        look="compact"
        label={t("addShift.repeat")}
        hideLabel
        value={String(interval)}
        onValueChange={(value) => onChange(Number(value))}
        options={options}
      />
    </div>
  );
}

type DurationType = "indefinite" | "months" | "years" | "end_date";
const DURATIONS: readonly { type: DurationType; label: () => string }[] = [
  { type: "indefinite", label: () => t("addShift.duration.indefinite") },
  { type: "months", label: () => t("addShift.duration.months") },
  { type: "years", label: () => t("addShift.duration.years") },
  { type: "end_date", label: () => t("addShift.duration.endDate") },
];

/** DurationPicker: when the pattern stops. Mount it with a `key` to start it from another value. */
export function EndConditionPicker({
  value,
  onChange,
  today,
}: {
  value: EndCondition;
  onChange: (value: EndCondition) => void;
  today: string;
}) {
  const [type, setType] = useState<DurationType>(value?.type ?? "indefinite");
  const [months, setMonths] = useState(value?.type === "months" ? value.value : 6);
  const [years, setYears] = useState(value?.type === "years" ? value.value : 1);
  const [endDate, setEndDate] = useState(value?.type === "end_date" ? ("date" in value ? value.date : value.value) : addDays(today, 180));

  const emit = (next: DurationType, values = { months, years, endDate }) => {
    onChange(
      next === "indefinite"
        ? null
        : next === "months"
          ? { type: "months", value: values.months }
          : next === "years"
            ? { type: "years", value: values.years }
            : { type: "end_date", date: values.endDate },
    );
  };

  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-2 text-footnote font-semibold tracking-wide text-text-3 uppercase">{t("addShift.duration")}</legend>
      <div className="flex flex-wrap gap-2" role="radiogroup" onKeyDown={radioNavigation} aria-label={t("addShift.duration")}>
        {DURATIONS.map((option) => (
          <button
            key={option.type}
            type="button"
            role="radio"
            aria-checked={type === option.type}
            tabIndex={type === option.type ? 0 : -1}
            onClick={() => {
              setType(option.type);
              emit(option.type);
            }}
            className={cn(
              "press-control min-h-11 max-w-full rounded-full px-4 py-2 text-subheadline wrap-anywhere",
              type === option.type ? "bg-brand font-semibold text-on-brand" : "bg-surface-2 text-text-2 hover:bg-text/10",
            )}
          >
            {option.label()}
          </button>
        ))}
      </div>
      {/* Each kind's panel crossfades into the next, and what is under the picker slides to the new height. */}
      <Swap id={type}>
        {type === "indefinite" && (
          <p className="flex items-center gap-3 rounded-lg bg-surface-2 p-4 text-subheadline text-text-2">
            <InfinityIcon className="size-5 shrink-0 text-link" aria-hidden />
            {t("addShift.indefiniteHint")}
          </p>
        )}
        {type === "months" && (
          <LabelledSlider
            label={t("addShift.duration.months")}
            text={t("addShift.monthPlural", months)}
            min={1}
            max={24}
            value={months}
            onChange={(next) => {
              setMonths(next);
              emit("months", { months: next, years, endDate });
            }}
          />
        )}
        {type === "years" && (
          <LabelledSlider
            label={t("addShift.duration.years")}
            text={t("addShift.yearPlural", years)}
            min={1}
            max={5}
            value={years}
            onChange={(next) => {
              setYears(next);
              emit("years", { months, years: next, endDate });
            }}
          />
        )}
        {type === "end_date" && (
          <DateField
            label={t("addShift.duration.endDate")}
            value={endDate}
            min={today}
            onValueChange={(next) => {
              if (!next) return;
              setEndDate(next);
              emit("end_date", { months, years, endDate: next });
            }}
          />
        )}
      </Swap>
    </fieldset>
  );
}

function LabelledSlider({ label, text, min, max, value, onChange }: { label: string; text: string; min: number; max: number; value: number; onChange: (value: number) => void }) {
  return (
    <div className="flex flex-col gap-2 rounded-lg bg-surface-2 p-4">
      <p className="tabular text-callout font-semibold text-text" aria-live="polite">
        {text}
      </p>
      <Slider
        aria-label={label}
        aria-valuetext={text}
        min={min}
        max={max}
        step={1}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </div>
  );
}

