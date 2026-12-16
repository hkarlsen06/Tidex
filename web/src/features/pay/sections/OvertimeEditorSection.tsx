import { ChevronDown, Plus, TriangleAlert } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import { overtimeHourlyPay, overtimePremiumBase, PAY_LIMITS } from "@payroll";
import { currentLanguage, currentLocale, t } from "@/i18n";
import { cn } from "@/ui/cn";
import { Collapse } from "@/ui/Collapse";
import { parseDecimal } from "@/ui/Field";
import { ListRow, Toggle, ToggleRow } from "@/ui/List";
import { useRowMotion } from "@/ui/rowMotion";
import { PaySettingsSection } from "../settings/PaySettingsSection";
import {
  DAY_MINUTES,
  firstOvertimeGap,
  hasOvertimeOverlap,
  isCalendarRule,
  isRateValid,
  ONE_RATE_RULES,
  DEFAULT_WEEKLY_THRESHOLD_HOURS,
  isDailyThresholdInEditorRange,
  isValidRule,
  overtimeRows,
  overtimeRuleDraftFromRule,
  overtimeRuleFromDraft,
  replaceOvertimeRow,
  sameRate,
  timeToMinutes,
  weekRate,
  withDailyThreshold,
  ALL_DAYS,
  type OvertimeRate,
  type OvertimeRow,
  rowId,
} from "../model/overtime";
import type { OvertimeDraft, OvertimeRuleDraft } from "../model/types";
import { weekdayName } from "../model/weekdays";
import { perHour } from "./controls";
import { DailyOvertimeLimit } from "./DailyOvertimeLimit";
import { OvertimeRateSheet } from "./OvertimeRateSheet";
import { overtimeDays, overtimePercent, overtimeRateSubtitle, overtimeRateTitle, overtimeTimes } from "./overtimeText";

export type OvertimeEditorSectionProps = {
  value: OvertimeDraft;
  onChange: (next: OvertimeDraft) => void;
  currency: string;
  /** The hourly wage the rates are taken from. Without it the rows show no hourly pay. */
  hourlyWage?: number;
};

/** A starting point for a rule whose times payroll can't read. */
function fallbackRate(rule: OvertimeRuleDraft): OvertimeRate {
  return {
    days: weekRate(rule.days.length > 0 ? rule.days : ALL_DAYS, rule.appliesOnHolidays),
    start: 0,
    end: DAY_MINUTES,
    percent: rule.percent > 0 ? rule.percent : 50,
  };
}

/** Port of WageOvertimeEditorSection.swift, OvertimeRateRows.swift and the rate list rules in OvertimeRates.swift. */
export function OvertimeEditorSection({ value, onChange, currency, hourlyWage }: OvertimeEditorSectionProps) {
  const [sheet, setSheet] = useState<{ open: boolean; row: OvertimeRow | null }>({ open: false, row: null });
  const rowMotion = useRowMotion();
  const patch = (next: Partial<OvertimeDraft>) => onChange({ ...value, ...next });

  // The hours field keeps the person's text while typing, which the draft can only hold as 0 when empty.
  const formatThreshold = (n: number) =>
    new Intl.NumberFormat(currentLanguage(), { maximumFractionDigits: 2, useGrouping: false }).format(n);
  const [thresholdText, setThresholdText] = useState(() => formatThreshold(value.thresholdHours));
  useEffect(() => {
    setThresholdText((current) => ((parseDecimal(current) ?? 0) === value.thresholdHours ? current : formatThreshold(value.thresholdHours)));
  }, [value.thresholdHours]);

  /** Turning overtime on for the first time starts from one rate for every hour. */
  const setEnabled = (enabled: boolean) => {
    if (enabled && value.rules.length === 0) {
      const { dailyThresholdHours: _, dailyThresholdStart: _start, ...fresh } = value;
      onChange({ ...fresh, enabled, thresholdHours: DEFAULT_WEEKLY_THRESHOLD_HOURS, rules: ONE_RATE_RULES.map((rule) => overtimeRuleDraftFromRule(rule)) });
    } else {
      patch({ enabled });
    }
  };

  const rules = value.rules.map(overtimeRuleFromDraft);
  const hourlyPay = (percent: number): string | null =>
    hourlyWage === undefined ? null : perHour(overtimeHourlyPay(percent, hourlyWage, value), currency);
  const premiumBase = hourlyWage === undefined ? null : overtimePremiumBase(hourlyWage, value);

  /** Why the entry can't be saved yet, in the words of the setting to fix. */
  const problem = (): string | null => {
    if (!Number.isFinite(value.thresholdHours) || value.thresholdHours <= 0) return t("settings.pay.editor.overtime.thresholdMissing");
    if (value.dailyThresholdHours !== undefined && !isDailyThresholdInEditorRange(value.dailyThresholdHours)) {
      const { min, max } = PAY_LIMITS.dailyOvertimeHours;
      return t("settings.pay.editor.overtime.dailyThresholdInvalid", formatThreshold(min), formatThreshold(max));
    }
    if (!rules.every(isValidRule)) return t("settings.pay.editor.overtime.unreadable");
    const gap = firstOvertimeGap(rules);
    if (!gap) return null;
    if (gap.kind === "publicHolidays") return t("settings.pay.editor.overtime.holidayGap");
    const name = weekdayName(gap.day);
    return t("settings.pay.editor.overtime.gap", gap.start === 0 && gap.end === DAY_MINUTES ? name : `${name} ${overtimeTimes(gap.start, gap.end)}`);
  };
  const problemText = value.enabled ? problem() : null;

  const ratesFooter = [t("settings.pay.editor.overtime.ratesFooter"), hasOvertimeOverlap(rules) ? t("settings.pay.editor.overtime.overlapFooter") : null]
    .filter(Boolean)
    .join(" ");
  const rows = overtimeRows(value.rules);
  const calendarRules = value.rules.filter(isCalendarRule);
  const hoursPerWeek = t("settings.pay.editor.overtime.hoursPerWeek");

  return (
    <section className="flex flex-col gap-4">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-headline text-text">{t("settings.pay.editor.overtime.title")}</h2>
          <p className="mt-1 text-footnote text-text-2">{t("settings.pay.editor.overtime.description")}</p>
        </div>
        <Toggle checked={value.enabled} onCheckedChange={setEnabled} aria-label={t("settings.pay.editor.overtime.title")} />
      </div>

      <Collapse open={value.enabled} gap={16}>
        <div className="flex flex-col gap-6">
          <PaySettingsSection footer={t("settings.pay.editor.overtime.weekFooter")}>
            <div className="flex min-h-13 flex-wrap items-center justify-between gap-x-2 gap-y-1 px-4 py-1.5">
              <span className="text-body text-text" aria-hidden>
                {t("settings.pay.editor.overtime.after")}
              </span>
              <div className="ms-auto flex items-center gap-1.5">
                <input
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  aria-label={t("settings.pay.editor.overtime.after")}
                  value={thresholdText}
                  onChange={(e) => {
                    setThresholdText(e.target.value);
                    const parsed = parseDecimal(e.target.value);
                    patch({ thresholdHours: parsed === null ? 0 : Math.round(parsed * 100) / 100 });
                  }}
                  className="min-h-11 w-14 rounded-sm bg-surface-2 px-1.5 text-end text-body font-medium text-link tabular outline-hidden transition-[box-shadow] focus:shadow-[inset_0_0_0_2px_var(--tx-focus)]"
                />
                <span className="whitespace-nowrap text-subheadline text-text-2">{hoursPerWeek}</span>
              </div>
            </div>
          </PaySettingsSection>

          <DailyOvertimeLimit hours={value.dailyThresholdHours} onChange={(hours) => onChange(withDailyThreshold(value, hours))} />

          <div className="flex flex-col gap-2">
            <PaySettingsSection title={t("settings.pay.editor.overtime.ratesTitle")} footer={ratesFooter}>
              <AnimatePresence initial={false}>
                {rows.map((row) => (
                  <motion.div key={rowId(row)} {...rowMotion}>
                    <ListRow
                      title={row.rate ? overtimeRateTitle(row.rate) : overtimeDays(row.rule.days)}
                      subtitle={row.rate ? overtimeRateSubtitle(row.rate) : `${row.rule.from}–${row.rule.to}`}
                      trailing={<RateFigures percent={row.rule.percent} pay={hourlyPay(row.rule.percent)} />}
                      chevron
                      onClick={() => setSheet({ open: true, row })}
                    />
                  </motion.div>
                ))}
              </AnimatePresence>
              <ListRow icon={Plus} title={t("settings.pay.editor.overtime.addRate")} onClick={() => setSheet({ open: true, row: null })} />
            </PaySettingsSection>
            <Collapse open={problemText !== null} gap={8}>
              {problemText && (
                <p role="status" className="flex items-start gap-2 px-4 text-footnote text-warning">
                  <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                  {problemText}
                </p>
              )}
            </Collapse>
          </div>

          {value.retainedSupplements == null ? (
            <PaySettingsSection footer={t(value.retainSupplements ? "settings.pay.editor.overtime.keepSupplementsOn" : "settings.pay.editor.overtime.keepSupplementsOff")}>
              <ToggleRow
                title={t("settings.pay.editor.overtime.keepSupplements")}
                checked={value.retainSupplements}
                onCheckedChange={(retainSupplements) => patch({ retainSupplements })}
              />
            </PaySettingsSection>
          ) : (
            <p className="px-4 text-footnote text-text-2">{t("settings.pay.editor.overtime.agreementSupplements")}</p>
          )}

          <Collapse open={calendarRules.length > 0} gap={24}>
            <PaySettingsSection title={t("settings.pay.editor.overtime.agreementDates")} footer={t("settings.pay.editor.overtime.agreementDatesFooter")}>
              {calendarRules.map((rule) => (
                <CalendarRow key={rule.id} rule={rule} pay={hourlyPay(rule.percent)} />
              ))}
            </PaySettingsSection>
          </Collapse>
        </div>
      </Collapse>

      <OvertimeRateSheet
        open={sheet.open}
        initial={sheet.row ? (sheet.row.rate ?? fallbackRate(sheet.row.rule)) : null}
        pay={hourlyPay}
        premiumBase={premiumBase === null ? null : perHour(premiumBase, currency)}
        onCancel={() => setSheet((s) => ({ ...s, open: false }))}
        onDelete={
          sheet.row
            ? () => {
                patch({ rules: replaceOvertimeRow(sheet.row, null, value.rules) });
                setSheet((s) => ({ ...s, open: false }));
              }
            : undefined
        }
        onSave={(rate) => {
          const { row } = sheet;
          if (!isRateValid(rate)) return;
          if (!row || !row.rate || !sameRate(row.rate, rate)) patch({ rules: replaceOvertimeRow(row, rate, value.rules) });
          setSheet((s) => ({ ...s, open: false }));
        }}
      />
    </section>
  );
}

/** The percentage and, when the wage is known, what an overtime hour pays. */
function RateFigures({ percent, pay }: { percent: number; pay: string | null }) {
  return (
    <span className="flex max-w-[45%] shrink-0 flex-col items-end text-end wrap-anywhere tabular">
      <span className="text-body font-medium text-link">{overtimePercent(percent)}</span>
      {pay && <span className="text-footnote text-text-2">{pay}</span>}
    </span>
  );
}

const isoToday = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
};
const formatDate = (iso: string, withYear: boolean) =>
  new Intl.DateTimeFormat(currentLocale(), { day: "numeric", month: "short", ...(withYear ? { year: "numeric" } : {}), timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));

/** A rule from the agreement for set dates. It shows the next dates, and every date when opened. */
function CalendarRow({ rule, pay }: { rule: OvertimeRuleDraft; pay: string | null }) {
  const [expanded, setExpanded] = useState(false);
  const dates = [...new Set(rule.dates ?? rule.excludedDates ?? [])].filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
  const upcoming = dates.filter((d) => d >= isoToday());
  const shown = upcoming.length > 0 ? upcoming : dates;
  const time = overtimeTimes(timeToMinutes(rule.from) ?? 0, timeToMinutes(rule.to) ?? DAY_MINUTES);
  const title = rule.dates != null ? shown.slice(0, 3).map((d) => formatDate(d, false)).join(", ") + (shown.length > 3 ? " …" : "") : overtimeDays(rule.days);
  const subtitle = rule.dates != null ? time : t("settings.pay.editor.overtime.exceptDates", time);
  const list = shown.map((d) => formatDate(d, true)).join(", ");
  return (
    <div>
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((e) => !e)}
        className="row-interactive flex min-h-12 w-full items-center gap-3 px-4 py-2.5 text-start"
      >
        <span className="min-w-0 flex-1 wrap-anywhere tabular">
          <span className="block text-body text-text">{title}</span>
          <span className="mt-0.5 block text-footnote text-text-2">{subtitle}</span>
        </span>
        <RateFigures percent={rule.percent} pay={pay} />
        <ChevronDown className={cn("size-4 shrink-0 text-text-3 transition-transform", expanded && "rotate-180")} aria-hidden />
      </button>
      <Collapse open={expanded}>
        <p className="px-4 pb-2.5 text-footnote text-text-2 tabular">{rule.dates == null ? t("settings.pay.editor.overtime.notOn", list) : list}</p>
      </Collapse>
    </div>
  );
}
