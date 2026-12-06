import { type DemoLine, zonedISODate } from "@payroll";
import { motion, useReducedMotion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { MultiDateCalendar } from "@/features/shifts/MultiDateCalendar";
import { TimeRangeInput } from "@/features/shifts/TimeRangeInput";
import { currentLocale, t } from "@/i18n";
import { defaultHourlyWage, formatMoney, Money } from "@/ui";
import { DEMO_PRESETS, demoPay, demoShift, suggestedDate } from "./demoPay";
import { BackButton, CurrencyCapsule, OnboardingButton } from "./parts";
import type { CarriedShift } from "./storage";

const percentText = (percent: number) => new Intl.NumberFormat(currentLocale(), { style: "percent", maximumFractionDigits: 0 }).format(percent / 100);
const numberText = (value: number) => new Intl.NumberFormat(currentLocale(), { maximumFractionDigits: 2 }).format(value);

function lineLabel(line: DemoLine, currency: string): string {
  switch (line.kind) {
    case "hours":
      return t("onboarding.addSimulator.line.hours", numberText(line.hours), formatMoney(line.rate, currency));
    case "supplement":
      return t(`onboarding.addSimulator.line.${line.supplement}`, percentText(line.percent));
    case "unpaidBreak":
      return t("onboarding.addSimulator.line.unpaidBreak", line.minutes);
    case "tax":
      return t("onboarding.addSimulator.line.tax", percentText(line.percent));
  }
}

/** PreAuthDemoPaySummary: what the shift pays after tax, large, with the calculation under it. */
function PaySummary({ lines, net, rate, currency }: { lines: DemoLine[]; net: number; rate: number; currency: string }) {
  return (
    <div className="flex w-full flex-col gap-2">
      <div data-testid="onboarding.demo.pay">
        <Money amount={net} currency={currency} className="text-amount font-semibold text-text" />
        <p className="text-footnote text-text-2">{t("onboarding.addSimulator.afterTax")}</p>
      </div>
      <ul className="flex flex-col gap-0.5">
        {lines.map((line) => (
          <li key={`${line.kind}-${"supplement" in line ? line.supplement : ""}`} className="flex items-baseline justify-between gap-3 text-subheadline">
            <span className="text-text-2">{lineLabel(line, currency)}</span>
            <span className="tabular text-text">
              {line.amount < 0 ? "−" : ""}
              {formatMoney(Math.abs(line.amount), currency)}
            </span>
          </li>
        ))}
      </ul>
      <p className="text-footnote text-text-3">{t("onboarding.addSimulator.exampleRate", formatMoney(rate, currency))}</p>
    </div>
  );
}

/** PreAuthAddShiftSimulatorScreen: pick days and times on the Add calendar and see what it pays. Nothing is saved. */
export function DemoScreen({
  currency,
  onCurrency,
  onBack,
  onSkip,
  onSave,
}: {
  currency: string;
  onCurrency(currency: string): void;
  onBack(): void;
  onSkip(): void;
  onSave(shift: CarriedShift): void;
}) {
  const reduced = useReducedMotion();
  const today = useMemo(() => zonedISODate(new Date(), Intl.DateTimeFormat().resolvedOptions().timeZone), []);
  const [selected, setSelected] = useState<Set<string>>(() => new Set([suggestedDate(today)]));
  const [times, setTimes] = useState<{ start: string | null; end: string | null }>({ start: null, end: null });
  const timesRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLElement>(null);

  const shift = useMemo(() => demoShift(selected, times.start, times.end), [selected, times]);
  const pay = useMemo(() => (shift ? demoPay(shift, currency) : null), [shift, currency]);
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  const monthName = new Intl.DateTimeFormat(currentLocale(), { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(year, month - 1, 1)));
  const showsPay = pay !== null;

  // On a phone the pay panel is pinned over the bottom of the page; once it has grown, the times are scrolled clear of it.
  useEffect(() => {
    if (!showsPay) return;
    const timer = window.setTimeout(() => {
      const times = timesRef.current;
      const panel = panelRef.current;
      if (!times || !panel) return;
      const covered = times.getBoundingClientRect().bottom - panel.getBoundingClientRect().top;
      if (covered > 0) window.scrollBy({ top: covered, behavior: reduced ? "auto" : "smooth" });
    }, 500);
    return () => window.clearTimeout(timer);
  }, [showsPay, reduced]);

  const toggle = (date: string) =>
    setSelected((current) => {
      const next = new Set(current);
      if (!next.delete(date)) next.add(date);
      return next;
    });

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-[860px] flex-col min-[700px]:grid min-[700px]:min-h-0 min-[700px]:grid-cols-[minmax(0,400px)_minmax(0,360px)] min-[700px]:grid-rows-[auto_auto_1fr] min-[700px]:content-start min-[700px]:justify-center min-[700px]:gap-x-8">
      <header className="sticky top-0 z-10 grid grid-cols-[1fr_auto_1fr] items-center bg-background px-3 pt-[max(0.5rem,env(safe-area-inset-top))] pb-2 min-[700px]:col-span-full min-[700px]:px-0">
        <div className="justify-self-start">
          <BackButton onClick={onBack} />
        </div>
        <CurrencyCapsule value={currency} onChange={onCurrency} />
        <button type="button" onClick={onSkip} data-testid="onboarding.demo.skip" className="-me-3 min-h-11 justify-self-end rounded-full px-3 text-subheadline font-semibold text-link">
          {t("onboarding.skip")}
        </button>
      </header>

      <main id="main" className="contents">
        <div className="flex flex-col gap-2 px-3 pb-4 min-[700px]:row-span-2 min-[700px]:px-0">
          <h1 className="text-headline text-text first-letter:uppercase">{monthName}</h1>
          <MultiDateCalendar
            year={year}
            month={month}
            today={today}
            selected={selected}
            onTapDate={toggle}
            onDragSelect={setSelected}
            amounts={pay?.dailyNet}
            label={t("addShift.modeSingle")}
          />
        </div>
        <div ref={timesRef} className="px-3 pb-4 min-[700px]:px-0 min-[700px]:pt-8">
          <TimeRangeInput start={times.start} end={times.end} onChange={setTimes} chips={DEMO_PRESETS} />
        </div>
      </main>

      <motion.section
        ref={panelRef}
        layout={!reduced}
        transition={{ duration: 0.25 }}
        className="sticky bottom-0 z-10 mt-auto bg-background px-3 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] min-[700px]:static min-[700px]:mt-0 min-[700px]:px-0 min-[700px]:pt-0"
        aria-live="polite"
      >
        <div className="mx-auto flex w-full max-w-[460px] flex-col items-center gap-3 min-[700px]:max-w-none min-[700px]:items-stretch">
          {pay && shift ? (
            <motion.div key="pay" className="w-full" initial={reduced ? { opacity: 0 } : { opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }}>
              <PaySummary lines={pay.lines} net={pay.net} rate={defaultHourlyWage(currency)} currency={currency} />
            </motion.div>
          ) : (
            <p className="text-center text-body font-medium text-text-2 min-[700px]:text-start">{t("onboarding.addSimulator.instruction")}</p>
          )}
          <OnboardingButton disabled={!shift} onClick={() => shift && onSave(shift)} data-testid="onboarding.demo.save">
            {selected.size > 1 ? t("onboarding.addSimulator.save.many") : t("onboarding.addSimulator.save.one")}
          </OnboardingButton>
        </div>
      </motion.section>
    </div>
  );
}
