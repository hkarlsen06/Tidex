import { clockMinutes } from "@payroll";
import { formatMinutes } from "@/features/shifts/time";
import { useState } from "react";
import { t } from "@/i18n";
import { Button } from "@/ui/Button";
import { Collapse } from "@/ui/Collapse";
import { TimeTextField } from "@/features/shifts/TimeTextField";
import { NumberField } from "@/ui/Field";
import { ListSection, ToggleRow } from "@/ui/List";
import { SegmentedControl } from "@/ui/SegmentedControl";
import { Sheet, SheetActions } from "@/ui/Sheet";
import { ALL_DAYS, DAY_MINUTES, isAllDay, isRateValid, NEW_RATE, type OvertimeRate, PUBLIC_HOLIDAYS, runsPastMidnight, weekRate } from "../model/overtime";
import { Chip, DayPicker, Group, useOpenGeneration } from "./controls";
import { overtimePercent } from "./overtimeText";

const QUICK_PERCENTAGES = [40, 50, 100];

export type OvertimeRateSheetProps = {
  open: boolean;
  /** The rate being changed; null adds one. */
  initial: OvertimeRate | null;
  /** What one overtime hour pays at a percentage, or null when the wage is unknown. */
  pay: (percent: number) => string | null;
  /** The rate the agreement takes the percentage of, when that isn't the hourly wage. */
  premiumBase: string | null;
  onSave: (rate: OvertimeRate) => void;
  onDelete?: () => void;
  onCancel: () => void;
};

/** Port of OvertimeRateSheet.swift: the percentage, days and hours of one overtime rate. */
export function OvertimeRateSheet(props: OvertimeRateSheetProps) {
  const generation = useOpenGeneration(props.open);
  return <Editor key={generation} {...props} />;
}

function Editor({ open, initial, pay, premiumBase, onSave, onDelete, onCancel }: OvertimeRateSheetProps) {
  const [rate, setRate] = useState<OvertimeRate>(initial ?? NEW_RATE);
  // Empty while the person types a new number, which a rate cannot hold.
  const [percent, setPercent] = useState<number | null>(rate.percent);
  // The days to return to when the rate switches back from public holidays.
  const [weekDays, setWeekDays] = useState<number[]>(rate.days.kind === "week" ? rate.days.days : [...ALL_DAYS]);
  // A field that holds no time, while the rate keeps the last one it held. Done waits for it.
  const [noTime, setNoTime] = useState({ start: false, end: false });
  const current: OvertimeRate = { ...rate, percent: percent ?? 0 };
  const isHoliday = rate.days.kind === "publicHolidays";
  const allDay = isAllDay(rate);

  const payLine = percent !== null && percent > 0 ? pay(percent) : null;
  const percentFooter = [payLine ? t("settings.pay.editor.overtime.rate.pays", payLine) : null, premiumBase ? t("settings.pay.editor.overtime.rate.premiumBase", premiumBase) : null]
    .filter(Boolean)
    .join(" ");
  const whenFooter =
    rate.days.kind === "week" && rate.days.days.length === 0
      ? t("settings.pay.editor.overtime.rate.pickDay")
      : isHoliday
        ? t(runsPastMidnight(rate) ? "settings.pay.editor.overtime.rate.holidayMidnight" : "settings.pay.editor.overtime.rate.holidays")
        : runsPastMidnight(rate)
          ? t("settings.pay.editor.overtime.rate.nextDay")
          : null;

  const setDays = (days: number[]) => {
    setWeekDays(days);
    if (rate.days.kind === "week") setRate({ ...rate, days: weekRate(days, rate.days.alsoOnHolidays) });
  };
  // An end at midnight is the end of the day, like the iOS picker.
  const timeValue = (minutes: number) => formatMinutes(minutes % DAY_MINUTES);
  const setStart = (time: string | null) => {
    const minutes = time === null ? null : clockMinutes(time);
    setNoTime((held) => ({ ...held, start: minutes === null }));
    if (minutes !== null) setRate((r) => ({ ...r, start: minutes }));
  };
  const setEnd = (time: string | null) => {
    const minutes = time === null ? null : clockMinutes(time);
    setNoTime((held) => ({ ...held, end: minutes === null }));
    if (minutes !== null) setRate((r) => ({ ...r, end: minutes === 0 ? DAY_MINUTES : minutes }));
  };

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => !next && onCancel()}
      title={t(initial ? "settings.pay.editor.overtime.rate.editTitle" : "settings.pay.editor.overtime.rate.newTitle")}
      footer={
        <SheetActions onCancel={onCancel}>
          <Button disabled={noTime.start || noTime.end || !isRateValid(current)} onClick={() => onSave(current)}>
            {t("common.done")}
          </Button>
        </SheetActions>
      }
    >
      <div className="flex flex-col gap-6 pt-2">
        <Group footer={percentFooter || undefined}>
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-lg bg-surface px-4 py-2">
            <span className="text-body text-text" aria-hidden>
              {t("settings.pay.editor.overtime.rate.extra")}
            </span>
            <NumberField
              label={t("settings.pay.editor.overtime.rate.extra")}
              hideLabel
              value={percent}
              onValueChange={setPercent}
              className="ms-auto w-36 tabular-nums"
              leading={<span className="shrink-0 text-text-2" aria-hidden>+</span>}
              trailing={<span className="shrink-0 text-text-2" aria-hidden>%</span>}
            />
          </div>
          <div className="flex gap-2">
            {QUICK_PERCENTAGES.map((value) => (
              <Chip key={value} selected={percent === value} onClick={() => setPercent(value)} className="flex-1">
                {overtimePercent(value)}
              </Chip>
            ))}
          </div>
        </Group>

        <Group title={t("settings.pay.editor.overtime.rate.when")} footer={whenFooter ?? undefined}>
          <SegmentedControl
            aria-label={t("settings.pay.editor.overtime.rate.when")}
            value={isHoliday ? "holidays" : "week"}
            onValueChange={(kind) => setRate({ ...rate, days: kind === "holidays" ? PUBLIC_HOLIDAYS : weekRate(weekDays, false) })}
            options={[
              { value: "week", label: t("settings.pay.editor.overtime.rate.daysAndTimes") },
              { value: "holidays", label: t("settings.pay.editor.overtime.publicHolidays") },
            ]}
          />
          <Collapse open={rate.days.kind === "week"} gap={8}>
            {rate.days.kind === "week" && <DayPicker days={rate.days.days} onChange={setDays} />}
          </Collapse>
          <ListSection className="mb-0">
            <ToggleRow
              title={t("settings.pay.editor.overtime.allDay")}
              checked={allDay}
              onCheckedChange={(on) => {
                setNoTime({ start: false, end: false });
                setRate({ ...rate, start: on ? 0 : 18 * 60, end: DAY_MINUTES });
              }}
            />
            <Collapse open={!allDay}>
              <div className="px-4 py-3">
                {/* The boxes stand out so their labels share a line with the rows' titles. */}
                <div className="container-outset-lg time-field-pair">
                  <TimeTextField field="start" label={t("common.start")} value={noTime.start ? null : timeValue(rate.start)} onValueChange={setStart} />
                  <TimeTextField field="end" label={t("common.end")} value={noTime.end ? null : timeValue(rate.end)} onValueChange={setEnd} />
                </div>
              </div>
            </Collapse>
            <Collapse open={rate.days.kind === "week" && rate.days.days.length !== ALL_DAYS.length}>
              {rate.days.kind === "week" && (
                <ToggleRow
                  title={t("settings.pay.editor.overtime.rate.alsoHolidays")}
                  checked={rate.days.alsoOnHolidays}
                  onCheckedChange={(on) => rate.days.kind === "week" && setRate({ ...rate, days: weekRate(rate.days.days, on) })}
                />
              )}
            </Collapse>
          </ListSection>
        </Group>

        {onDelete && (
          <ListSection className="mb-0">
            <button type="button" onClick={onDelete} className="flex min-h-12 w-full items-center px-4 text-start text-body text-danger row-interactive">
              {t("settings.pay.editor.overtime.rate.delete")}
            </button>
          </ListSection>
        )}
      </div>
    </Sheet>
  );
}
