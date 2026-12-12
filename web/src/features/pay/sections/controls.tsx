import { Minus, Plus } from "lucide-react";
import { type ReactNode, useState } from "react";
import { t } from "@/i18n";
import { cn } from "@/ui/cn";
import { Collapse } from "@/ui/Collapse";
import { formatMoney } from "@/ui/format";
import { weekdayInitial, weekdayName } from "../model/weekdays";

/**
 * A key for a sheet that starts over each time it opens. The sheet keeps its closing animation
 * because the key changes on open, not on close.
 */
export function useOpenGeneration(open: boolean): number {
  const [wasOpen, setWasOpen] = useState(open);
  const [generation, setGeneration] = useState(0);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setGeneration((g) => g + 1);
  }
  return generation;
}

/** "kr 276/hr" the way PaySettingsSummary.perHour writes it. */
export const perHour = (amount: number, currency: string) => formatMoney(amount, currency, { decimals: true }) + t("common.perHour.short");

/** A pill that toggles on and off: quick values and day choices. */
export function Chip({
  selected,
  onClick,
  children,
  className,
  ...aria
}: {
  selected: boolean;
  onClick: () => void;
  children: ReactNode;
  className?: string;
  "aria-label"?: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      {...aria}
      className={cn(
        "press-control inline-flex min-h-11 items-center justify-center gap-1 rounded-full px-2 text-subheadline font-medium tabular",
        selected ? "bg-brand text-on-brand" : "bg-surface-2 text-text-2 hover:bg-text/10 hover:text-text",
        className,
      )}
    >
      {children}
    </button>
  );
}

/** The seven weekday buttons. Day 1 is Monday, 7 is Sunday. */
export function DayPicker({ days, onChange }: { days: readonly number[]; onChange: (next: number[]) => void }) {
  return (
    <div role="group" aria-label={t("onboarding.supplements.daysLabel")} className="grid grid-cols-7">
      {[1, 2, 3, 4, 5, 6, 7].map((day) => {
        const selected = days.includes(day);
        return (
          <button
            key={day}
            type="button"
            aria-label={weekdayName(day)}
            aria-pressed={selected}
            onClick={() => onChange(selected ? days.filter((d) => d !== day) : [...days, day].sort((a, b) => a - b))}
            className="group press-control grid min-h-11 w-full max-w-11 place-items-center justify-self-center rounded-full focus-visible:outline-offset-0"
          >
            <span
              aria-hidden
              className={cn(
                "grid aspect-square w-[calc(100%-4px)] max-w-10 place-items-center rounded-full text-subheadline font-medium transition-colors",
                selected ? "bg-brand text-on-brand" : "bg-surface-2 text-text-2 group-hover:bg-text/10 group-hover:text-text",
              )}
            >
              {weekdayInitial(day)}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** A minus and plus pair like the iOS Stepper. The value shows next to it, so the buttons only change it. */
export function Stepper({
  value,
  min,
  max,
  step,
  onChange,
  decrementLabel,
  incrementLabel,
}: {
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (next: number) => void;
  decrementLabel: string;
  incrementLabel: string;
}) {
  const clamp = (n: number) => Math.min(max, Math.max(min, Math.round(n / step) * step));
  const button = "grid size-11 place-items-center text-text transition-colors enabled:hover:bg-text/5 enabled:active:bg-text/15 focus-visible:-outline-offset-2 disabled:cursor-not-allowed disabled:text-text-3";
  return (
    <div className="inline-flex shrink-0 divide-x divide-separator overflow-hidden rounded-lg bg-surface">
      <button type="button" aria-label={decrementLabel} disabled={value <= min} onClick={() => onChange(clamp(value - step))} className={button}>
        <Minus className="size-5" aria-hidden />
      </button>
      <button type="button" aria-label={incrementLabel} disabled={value >= max} onClick={() => onChange(clamp(value + step))} className={button}>
        <Plus className="size-5" aria-hidden />
      </button>
    </div>
  );
}

/** A grouped block with a small caption, like the Pay settings sections in the editor. */
export function Group({ title, footer, children }: { title?: ReactNode; footer?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      {title && <h3 className="text-subheadline font-medium text-text-2">{title}</h3>}
      {children}
      <Collapse open={!!footer} gap={8}>
        {footer && <p className="text-footnote text-text-2">{footer}</p>}
      </Collapse>
    </section>
  );
}
