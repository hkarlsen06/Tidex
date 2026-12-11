import { addDays, CALENDAR_MONTH_PERIOD, daysBetween, isoWeekday } from "@payroll";
import { useState } from "react";
import { t } from "@/i18n";
import { DateField } from "@/ui";
import { Collapse } from "@/ui/Collapse";
import { adjustedPayout, canPayInEndMonth, samePeriod, type PayWindow, type StoredPayPeriod } from "../model/schedule";
import { PaySettingsSection } from "../settings/PaySettingsSection";
import { DayOfMonthGrid } from "./DayOfMonthGrid";
import { formatDayMonth, plainOrdinal, today as todayISO } from "./format";
import { PayChoiceGroup, PayChoiceRow } from "./PayChoiceRow";

type Kind = "calendarMonth" | "customMonthly" | "biweekly";

const KINDS: { kind: Kind; title: () => string }[] = [
  { kind: "calendarMonth", title: () => t("settings.pay.period.calendarMonth") },
  { kind: "customMonthly", title: () => t("settings.pay.period.customMonthly") },
  { kind: "biweekly", title: () => t("settings.pay.period.biweekly") },
];

const START_DAY_RANGE = { min: 2, max: 28 };
const MAX_DELAY_DAYS = 27;

/** Everything the controls show. The options that are not selected keep defaults for when the user switches. */
type Controls = { kind: Kind; startDay: number; payoutMonthOffset: 0 | 1; periodEnd: string; payoutDelayDays: number };

const mostRecentSunday = (today: string) => addDays(today, -(isoWeekday(today) % 7));

/** Sets the controls from the saved value: the 16th, and a period ending last Sunday paid that Friday (PayPeriodEditor.load). */
function load(period: StoredPayPeriod, today: string): Controls {
  const controls: Controls = { kind: "calendarMonth", startDay: 16, payoutMonthOffset: 0, periodEnd: mostRecentSunday(today), payoutDelayDays: 5 };
  if (period.type === "biweekly") {
    return { ...controls, kind: "biweekly", periodEnd: period.anchorEnd, payoutDelayDays: period.payoutDelayDays };
  }
  if (period.startDay === 1) return controls;
  return { ...controls, kind: "customMonthly", startDay: period.startDay, payoutMonthOffset: period.payoutMonthOffset };
}

function draftOf(c: Controls): StoredPayPeriod {
  switch (c.kind) {
    case "calendarMonth":
      return CALENDAR_MONTH_PERIOD;
    case "customMonthly":
      return { type: "monthly", startDay: c.startDay, payoutMonthOffset: c.payoutMonthOffset };
    case "biweekly":
      return { type: "biweekly", anchorEnd: c.periodEnd, payoutDelayDays: c.payoutDelayDays };
  }
}

/**
 * How a job groups worked days into payouts (PayPeriodEditor.swift). `payrollDay` is the payday the
 * payout month choice uses; `example` is a whole pay period under the new schedule, for the sentence below.
 */
export function PayPeriodEditor({
  value,
  onChange,
  payrollDay,
  example,
  today = todayISO(),
}: {
  value: StoredPayPeriod;
  onChange: (period: StoredPayPeriod) => void;
  payrollDay: number;
  example?: PayWindow;
  today?: string;
}) {
  const [controls, setControls] = useState(() => load(value, today));
  const [seen, setSeen] = useState(value);
  // A value that did not come from these controls replaces them, like onChange(of: period) on iOS.
  if (value !== seen) {
    setSeen(value);
    if (!samePeriod(value, draftOf(controls))) setControls(load(value, today));
  }

  const update = (patch: Partial<Controls>) => {
    const next = { ...controls, ...patch };
    setControls(next);
    onChange(draftOf(next));
  };

  const { kind, startDay, payoutMonthOffset, periodEnd, payoutDelayDays } = controls;
  const title = t("settings.pay.period.title");

  return (
    <div className="flex flex-col gap-6">
      <PaySettingsSection title={title}>
        <PayChoiceGroup label={title}>
          {KINDS.map((option) => (
            <PayChoiceRow key={option.kind} title={option.title()} selected={kind === option.kind} onSelect={() => update({ kind: option.kind })} />
          ))}
        </PayChoiceGroup>
      </PaySettingsSection>

      <Collapse open={kind === "customMonthly"} gap={24}>
        <div className="flex flex-col gap-6">
          <PaySettingsSection title={t("settings.pay.period.startDay")}>
            <DayOfMonthGrid
              value={startDay}
              onChange={(day) => update({ startDay: day })}
              {...START_DAY_RANGE}
              label={(day) => t("settings.pay.period.startDayOption", plainOrdinal(day))}
              aria-label={t("settings.pay.period.startDay")}
            />
          </PaySettingsSection>
          {/* A payday on or before the period's last day is always paid the month after. */}
          <Collapse open={canPayInEndMonth(startDay, payrollDay)} gap={24}>
            <PaySettingsSection title={t("settings.pay.period.payoutMonth")}>
              <PayChoiceGroup label={t("settings.pay.period.payoutMonth")}>
                <PayChoiceRow
                  title={t("settings.pay.period.payoutSameMonth")}
                  selected={payoutMonthOffset === 0}
                  onSelect={() => update({ payoutMonthOffset: 0 })}
                />
                <PayChoiceRow
                  title={t("settings.pay.period.payoutNextMonth")}
                  selected={payoutMonthOffset === 1}
                  onSelect={() => update({ payoutMonthOffset: 1 })}
                />
              </PayChoiceGroup>
            </PaySettingsSection>
          </Collapse>
        </div>
      </Collapse>

      <Collapse open={kind === "biweekly"} gap={24}>
        <PaySettingsSection>
          <div className="p-3">
            <DateField
              label={t("settings.pay.period.lastPeriodEnd")}
              value={periodEnd}
              onValueChange={(date) => date && update({ periodEnd: date })}
            />
          </div>
          <div className="p-3">
            <DateField
              label={t("settings.pay.period.payday")}
              value={addDays(periodEnd, payoutDelayDays)}
              min={periodEnd}
              max={addDays(periodEnd, MAX_DELAY_DAYS)}
              onValueChange={(date) =>
                date && update({ payoutDelayDays: Math.min(Math.max(daysBetween(periodEnd, date), 0), MAX_DELAY_DAYS) })
              }
            />
          </div>
        </PaySettingsSection>
      </Collapse>

      {example && (
        <p className="-mt-4.5 px-4 text-footnote text-text-2" data-testid="pay-period-example">
          {t("settings.pay.period.example", formatDayMonth(example.start), formatDayMonth(example.end), formatDayMonth(adjustedPayout(example)))}
        </p>
      )}
    </div>
  );
}
