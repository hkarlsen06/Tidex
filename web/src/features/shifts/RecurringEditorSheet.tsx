import { ChevronLeft, ChevronRight, Trash2 } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { RecurringShiftRow } from "@/data/reads";
import { MonthYearPicker } from "@/features/month/MonthPager";
import { currentLocale, t, textDirection } from "@/i18n";
import { Button, confirm, Sheet, SheetActions } from "@/ui";
import { useRowMotion } from "@/ui/rowMotion";
import { Swap } from "@/ui/Swap";
import { formatDate } from "./dates";
import { AnchorCalendar, EndConditionPicker, RepeatIntervalPicker, WeekdayChipBar } from "./RecurringPatternControls";
import { type PatternForm, formFromPattern, patternChanges, rebasePatternChanges } from "./recurringEdit";
import { toggleAnchor } from "./projection";
import { TimeRangeInput } from "./TimeRangeInput";
import { useClock } from "./pricing";
import { useShiftWrites } from "./useShiftWrites";

const monthOf = (date: string | undefined, fallback: string) => {
  const [year, month] = (date ?? fallback).split("-").map(Number);
  return { year: year!, month: month! };
};

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h3 className="text-footnote font-semibold tracking-wide text-text-3 uppercase">{title}</h3>
      {children}
    </section>
  );
}

function MonthHeader({ year, month, onStep, onGoTo }: { year: number; month: number; onStep: (by: -1 | 1) => void; onGoTo: (year: number, month: number) => void }) {
  const [picking, setPicking] = useState(false);
  const rtl = textDirection() === "rtl";
  const [Back, Forward] = rtl ? [ChevronRight, ChevronLeft] : [ChevronLeft, ChevronRight];
  const title = new Intl.DateTimeFormat(currentLocale(), { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(year, month - 1, 1)));
  return (
    <div className="flex items-center justify-between">
      <Button variant="icon" aria-label={t("common.previousMonth")} onClick={() => onStep(-1)}>
        <Back className="size-5 text-link" aria-hidden />
      </Button>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => setPicking(true)}
        className="pressable min-h-11 rounded-md px-3 text-callout font-semibold text-text capitalize hover:bg-surface-2"
      >
        {title}
      </button>
      <MonthYearPicker open={picking} onOpenChange={setPicking} year={year} month={month} onChoose={onGoTo} />
      <Button variant="icon" aria-label={t("common.nextMonth")} onClick={() => onStep(1)}>
        <Forward className="size-5 text-link" aria-hidden />
      </Button>
    </div>
  );
}

/** Edit-all editor for one recurring pattern (times, weekdays and anchors, interval, end, excluded dates). */
export function RecurringEditorSheet({
  pattern,
  open,
  onOpenChange,
}: {
  pattern: RecurringShiftRow | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const writes = useShiftWrites();
  const { today } = useClock();
  const [form, setForm] = useState<PatternForm | null>(null);
  const exclusionMotion = useRowMotion(8);
  // The pattern as it was when the editor opened. Changes are taken against it, so a save keeps
  // what another device changed meanwhile.
  const [opened, setOpened] = useState<RecurringShiftRow | null>(null);
  const [view, setView] = useState({ year: 0, month: 0 });
  const [saving, setSaving] = useState(false);
  const patternId = pattern?.id;
  // Which showing of the editor a write was started from: one that ends after the editor was closed,
  // or opened on another pattern, must not close what is on screen by then.
  const showing = useRef(0);
  // The Duration picker keeps its own state, so each seeding of the form mounts a new one.
  const [seeding, setSeeding] = useState(0);

  // The form starts from the saved pattern each time the editor opens, and a saved edit does not reset it.
  useEffect(() => {
    showing.current += 1;
    setSaving(false);
    if (!open || !pattern) return;
    const next = formFromPattern(pattern);
    setOpened(pattern);
    setForm(next);
    setSeeding((n) => n + 1);
    setView(monthOf(Object.values(next.days).sort()[0], today));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, patternId]);

  const changes = useMemo(() => (opened && form ? patternChanges(opened, form) : null), [opened, form]);
  if (!pattern || !opened || !form) return <>{writes.sheets}</>;

  const update = (patch: Partial<PatternForm>) => setForm({ ...form, ...patch });
  const stepMonth = (by: -1 | 1) => {
    const index = view.year * 12 + view.month - 1 + by;
    setView({ year: Math.floor(index / 12), month: (index % 12) + 1 });
  };
  const savedExclusions = formFromPattern(opened).exclusions;

  const save = async () => {
    if (!changes || saving) return;
    const here = showing.current;
    setSaving(true);
    const ok = await writes.updateRecurring(opened, changes.set, changes.clear, (saved) => rebasePatternChanges(changes, opened, saved));
    if (showing.current !== here) return;
    setSaving(false);
    if (ok) onOpenChange(false);
  };

  const remove = async () => {
    const sure = await confirm({
      title: t("recurring.deleteConfirmTitle"),
      message: t("recurring.deleteConfirmMessage"),
      confirmLabel: t("recurring.deleteConfirmButton"),
      destructive: true,
    });
    const here = showing.current;
    if (sure && (await writes.deletePattern(pattern)) && showing.current === here) onOpenChange(false);
  };

  return (
    <>
      <Sheet
        open={open}
        onOpenChange={onOpenChange}
        size="lg"
        title={t("recurring.editTitle")}
        // An emptied time can't be saved, but it is still an edit a swipe must not throw away.
        dismissible={changes === null && form.start !== null && form.end !== null}
        footer={
          <SheetActions onCancel={() => onOpenChange(false)} cancelDisabled={saving}>
            <Button onClick={save} disabled={changes === null} loading={saving}>
              {t("common.save")}
            </Button>
          </SheetActions>
        }
      >
        <div className="flex flex-col gap-8 pt-2">
          <Section title={t("shifts.timeSection")}>
            <TimeRangeInput start={form.start} end={form.end} onChange={({ start, end }) => update({ start, end })} />
          </Section>

          <Section title={t("recurring.editor.daysSection")}>
            <RepeatIntervalPicker interval={form.interval} onChange={(interval) => update({ interval })} />
            <WeekdayChipBar
              days={form.days}
              onRemove={(key) => {
                // The last weekday cannot go: a pattern needs one.
                if (Object.keys(form.days).length > 1) update({ days: toggleAnchor(form.days, form.days[key]!, true) });
              }}
            />
            <MonthHeader year={view.year} month={view.month} onStep={stepMonth} onGoTo={(year, month) => setView({ year, month })} />
            <AnchorCalendar
              year={view.year}
              month={view.month}
              today={today}
              days={form.days}
              interval={form.interval}
              endCondition={form.endCondition}
              onToggleAnchor={(date) => update({ days: toggleAnchor(form.days, date, true) })}
            />
          </Section>

          <EndConditionPicker key={seeding} value={form.endCondition} today={today} onChange={(endCondition) => update({ endCondition })} />

          {savedExclusions.length > 0 && (
            <Section title={t("recurring.exclusions.title")}>
              {/* A restored date closes its place, and the last one gives way to the note that none are left. */}
              <Swap id={form.exclusions.length === 0 ? "none" : "dates"}>
                {form.exclusions.length === 0 ? (
                  <p className="text-footnote text-text-3">{t("recurring.exclusions.none")}</p>
                ) : (
                  <ul className="flex flex-col gap-2">
                    <AnimatePresence initial={false}>
                      {form.exclusions.map((date) => {
                        const label = formatDate(date, { weekday: "short", day: "numeric", month: "short", year: "numeric" });
                        return (
                          <motion.li
                            key={date}
                            {...exclusionMotion}
                          >
                            <div className="flex items-center gap-3 rounded-md bg-surface-2 py-1 ps-3 pe-1 text-subheadline text-text" data-testid="exclusion">
                              <span className="flex-1">{label}</span>
                              <Button
                                variant="plain"
                                aria-label={t("shifts.accessibility.restoreItem", label)}
                                onClick={() => update({ exclusions: form.exclusions.filter((d) => d !== date) })}
                              >
                                {t("recurring.restoreDateButton")}
                              </Button>
                            </div>
                          </motion.li>
                        );
                      })}
                    </AnimatePresence>
                  </ul>
                )}
              </Swap>
              <p className="text-footnote text-text-2">{t("recurring.exclusions.description")}</p>
            </Section>
          )}

          <Button variant="secondary" className="text-danger" onClick={remove}>
            <Trash2 className="size-4" aria-hidden />
            {t("recurring.editor.deleteButton")}
          </Button>
        </div>
      </Sheet>
      {writes.sheets}
    </>
  );
}
