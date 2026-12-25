import { type DemoLine, zonedISODate } from "@payroll";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { type Ref, useLayoutEffect, useMemo, useRef, useState } from "react";
import { MultiDateCalendar } from "@/features/shifts/MultiDateCalendar";
import { TimeRangeInput } from "@/features/shifts/TimeRangeInput";
import { currentLocale, t } from "@/i18n";
import { defaultHourlyWage, formatMoney, Money } from "@/ui";
import { Swap } from "@/ui/Swap";
import { useRowMotion } from "@/ui/rowMotion";
import { DEMO_PRESETS, demoPay, demoShift, suggestedDate } from "./demoPay";
import { BackButton, CurrencyCapsule, linkButton, OnboardingButton } from "./parts";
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
function PaySummary({ lines, net, rate, currency, ref }: { lines: DemoLine[]; net: number; rate: number; currency: string; ref?: Ref<HTMLDivElement> }) {
  const rowMotion = useRowMotion();
  return (
    <div ref={ref} className="flex w-full flex-col gap-2">
      <div data-testid="onboarding.demo.pay">
        <Money amount={net} currency={currency} className="text-amount font-semibold text-text" />
        <p className="text-footnote text-text-2">{t("onboarding.addSimulator.afterTax")}</p>
      </div>
      {/* A supplement or break line that comes or goes opens or closes in place. */}
      <ul className="flex flex-col">
        <AnimatePresence initial={false}>
          {lines.map((line) => (
            <motion.li key={`${line.kind}-${"supplement" in line ? line.supplement : ""}`} {...rowMotion}>
              <div className="flex items-baseline justify-between gap-3 py-px text-subheadline">
                <span className="text-text-2 tabular">{lineLabel(line, currency)}</span>
                <span className="max-w-3/5 shrink-0 text-end tabular wrap-anywhere text-text">
                  {line.amount < 0 ? "−" : ""}
                  {formatMoney(Math.abs(line.amount), currency)}
                </span>
              </div>
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>
      <p className="text-footnote tabular text-text-3">{t("onboarding.addSimulator.exampleRate", formatMoney(rate, currency))}</p>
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
  const monthName = new Intl.DateTimeFormat(currentLocale(), { month: "long", year: "numeric", timeZone: "UTC", calendar: "gregory" }).format(new Date(Date.UTC(year, month - 1, 1)));
  const showsPay = pay !== null;

  // On a phone the pay panel is pinned over the bottom of the page, and grows upwards as the pay
  // replaces the instruction. Follow the panel's height glide so the times stay clear of its top
  // without clamping against the pre-growth scroll height.
  useLayoutEffect(() => {
    if (!showsPay) return;
    const times = timesRef.current;
    const panel = panelRef.current;
    if (!times || !panel) return;
    const keepClear = () => {
      const covered = times.getBoundingClientRect().bottom - panel.getBoundingClientRect().top;
      if (covered > 0.5) window.scrollBy({ top: covered });
    };
    keepClear();
    const observer = new ResizeObserver(keepClear);
    observer.observe(panel);
    const stop = window.setTimeout(() => observer.disconnect(), reduced ? 100 : 800);
    return () => {
      observer.disconnect();
      window.clearTimeout(stop);
    };
  }, [showsPay, reduced]);

  const toggle = (date: string) =>
    setSelected((current) => {
      const next = new Set(current);
      if (!next.delete(date)) next.add(date);
      return next;
    });

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-[860px] flex-col min-[700px]:grid min-[700px]:min-h-0 min-[700px]:grid-cols-[minmax(0,400px)_minmax(0,360px)] min-[700px]:grid-rows-[auto_auto_1fr] min-[700px]:content-start min-[700px]:justify-center min-[700px]:gap-x-8 min-[700px]:px-5">
      <header className="sticky top-0 z-10 grid grid-cols-[1fr_auto_1fr] items-center bg-background px-3 pt-[max(0.5rem,env(safe-area-inset-top))] pb-2 min-[700px]:col-span-full min-[700px]:px-0">
        <div className="justify-self-start">
          <BackButton onClick={onBack} />
        </div>
        <CurrencyCapsule value={currency} onChange={onCurrency} />
        <button type="button" onClick={onSkip} data-testid="onboarding.demo.skip" className={`${linkButton} -me-3 justify-self-end`}>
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

      <section
        ref={panelRef}
        className="sticky bottom-0 z-10 mt-auto border-t border-separator bg-background px-3 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] [@media(max-height:36rem)]:static min-[700px]:static min-[700px]:mt-0 min-[700px]:border-t-0 min-[700px]:px-0 min-[700px]:pt-0"
        aria-live="polite"
      >
        <div className="mx-auto flex w-full max-w-[460px] flex-col items-center gap-3 min-[700px]:max-w-none min-[700px]:items-stretch">
          {/* The pay crossfades with the instruction, and the panel glides up to its height; the button stays put. */}
          <div className="w-full">
            <Swap id={pay && shift ? "pay" : "instruction"}>
              {pay && shift ? (
                <PaySummary lines={pay.lines} net={pay.net} rate={defaultHourlyWage(currency)} currency={currency} />
              ) : (
                <p className="text-center text-body font-medium text-text-2 min-[700px]:text-start">{t("onboarding.addSimulator.instruction")}</p>
              )}
            </Swap>
          </div>
          <OnboardingButton disabled={!shift} onClick={() => shift && onSave(shift)} data-testid="onboarding.demo.save">
            {selected.size > 1 ? t("onboarding.addSimulator.save.many") : t("onboarding.addSimulator.save.one")}
          </OnboardingButton>
        </div>
      </section>
    </div>
  );
}
