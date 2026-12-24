import { earningsTotals, partitionConflicts } from "@payroll";
import { useReducedMotion } from "motion/react";
import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { useQueuedWrites } from "@/data/connection";
import { useJobs } from "@/data/reads";
import { useViewer } from "@/data/viewer";
import { t } from "@/i18n";
import { Button } from "@/ui/Button";
import { cn } from "@/ui/cn";
import { FittedNumber } from "@/ui/FittedNumber";
import { Money } from "@/ui/Money";
import { Stagger, StaggerItem } from "@/ui/Reveal";
import { Sheet } from "@/ui/Sheet";
import { FeaturedShiftCard } from "@/features/home/FeaturedCards";
import { browserTimeZone, todayIn, usePayrollRows, usePricedMonth } from "@/features/home/data";
import { Confetti } from "./Confetti";
import { resetCelebrations } from "./highlight";
import {
  type CelebrationData,
  type CelebrationMessage,
  celebrationDisplayValue,
  celebrationStateKey,
  evaluateCelebration,
  initialCountUpValue,
  nextShiftEnd,
  parseCelebrationState,
  recheckDelayMs,
} from "./evaluator";
import {
  applyCelebrationResult,
  beginDismissCelebration,
  finishDismissCelebration,
  isCelebrationBusy,
  onCelebrationDismissed,
  readCelebrationState,
  resetCelebrationPresentation,
  useCelebrationPresentation,
} from "./store";

const COUNT_UP_DELAY_MS = 500;
const DETAILS_DELAY_MS = 1500;
const CLOSE_FALLBACK_MS = 1000;
const MAX_TIMEOUT_MS = 2 ** 31 - 1;

/** Whether the last input was a key press, so a sheet that opens on its own knows to ring its button. */
let keyboardLast = false;

type Celebration = { data: CelebrationData; id: number };

const MESSAGE_KEYS = {
  firstShiftThisMonth: "celebration.message.firstShift",
  bestShiftThisMonth: "celebration.message.bestShift",
  greatJob: "celebration.greatJob",
  niceWork: "celebration.message.niceWork",
  wellEarned: "celebration.message.wellEarned",
  keepItUp: "celebration.message.keepItUp",
  payday: "celebration.payday.message",
} as const satisfies Record<CelebrationMessage, string>;

/**
 * ShiftCompletionCelebrationManager's host: checks the current month when data changes, the window
 * regains focus, the next shift ends or a sheet closes, and shows the sheet and first-shift confetti.
 */
export function CelebrationOverlay() {
  useCelebrationChecks();
  const presentation = useCelebrationPresentation();
  const closing = presentation.phase === "dismissing";

  // Normally onOpenChangeComplete finishes the dismissal right as the sheet leaves; this fallback
  // guarantees the store can never stay stuck in "dismissing" if an unmount interrupts the exit.
  useEffect(() => {
    if (!closing) return;
    const timer = window.setTimeout(finishDismissCelebration, CLOSE_FALLBACK_MS);
    return () => window.clearTimeout(timer);
  }, [closing]);

  // The sheet stays rendered between celebrations, so it slides in when one starts and all the way
  // out after the store goes idle, even when a slow swipe outlasts CLOSE_MS.
  const last = useRef<Celebration | null>(null);
  if (presentation.phase !== "idle" && last.current?.data !== presentation.data) {
    last.current = { data: presentation.data, id: (last.current?.id ?? 0) + 1 };
  }

  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (!event.metaKey && !event.ctrlKey && !event.altKey) keyboardLast = true;
    };
    const pointer = () => {
      keyboardLast = false;
    };
    window.addEventListener("keydown", key, true);
    window.addEventListener("pointerdown", pointer, true);
    return () => {
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("pointerdown", pointer, true);
    };
  }, []);

  // A sign-out or a different user drops any sheet, highlight or confetti left from the last one.
  const userId = useViewer().id;
  useEffect(
    () => () => {
      resetCelebrationPresentation();
      resetCelebrations();
    },
    [userId],
  );

  return (
    <>
      <Confetti />
      <CelebrationSheet celebration={last.current} open={presentation.phase === "showing"} />
    </>
  );
}

function useCelebrationChecks() {
  const userId = useViewer().id;
  const rows = usePayrollRows();
  const timeZone = browserTimeZone();
  const [tick, setTick] = useState(() => Date.now());
  // A timer checks the month whose shift just ended, even when that end fell in the next month
  // (a shift on the 30th ending at 02:00), as iOS scheduleCheck does.
  const [pinned, setPinned] = useState<{ year: number; month: number } | null>(null);
  const recheck = useCallback(() => {
    setPinned(null);
    setTick(Date.now());
  }, []);
  const { year, month } = pinned ?? todayIn(timeZone, tick);
  const shifts = usePricedMonth(rows, year, month, timeZone);
  // Shifts added together are saved one by one. A check between two of them would celebrate with
  // only some of the month's pay, so it waits for the last one.
  const writing = useQueuedWrites() > 0;

  useEffect(() => {
    // A check skipped while a sheet was up runs again for the same month once it closes.
    onCelebrationDismissed(() => setTick(Date.now()));
    window.addEventListener("focus", recheck);
    return () => {
      onCelebrationDismissed(null);
      window.removeEventListener("focus", recheck);
    };
  }, [recheck]);

  useEffect(() => {
    if (!rows || !shifts || userId === "" || writing) return;
    const now = new Date();
    const next = nextShiftEnd(shifts, now, timeZone);
    // setTimeout fires at once for delays past 2^31-1 ms (about 24.8 days), so cap it.
    const timer = next
      ? window.setTimeout(
          () => {
            setPinned({ year, month });
            setTick(Date.now());
          },
          Math.min(recheckDelayMs(next, now), MAX_TIMEOUT_MS),
        )
      : undefined;
    const busy = isCelebrationBusy();
    if (!busy) {
      const key = celebrationStateKey(userId, year, month);
      const totals = earningsTotals(
        [{ month, shifts: partitionConflicts(shifts).includedShifts }],
        rows.jobs,
        rows.settings?.currency ?? "kr",
        rows.settings?.half_tax_month ?? null,
        now,
        timeZone,
      );
      const primary = totals.aggregate.primary;
      const taxEnabled = primary.hasTaxEnabled;
      applyCelebrationResult(
        evaluateCelebration({
          shifts,
          previous: parseCelebrationState(readCelebrationState(key)),
          displayValue: celebrationDisplayValue(totals.totals, taxEnabled),
          displayTaxEnabled: taxEnabled,
          // The display value is the primary currency's total, so it carries that currency.
          currency: primary.currency,
          now,
          timeZone,
        }),
        key,
      );
    }
    // After the pinned month has had its check, go back to watching the current one.
    if (pinned && !busy) setPinned(null);
    return () => window.clearTimeout(timer);
  }, [rows, shifts, userId, year, month, timeZone, tick, pinned, writing]);
}

function CelebrationSheet({ celebration, open }: { celebration: Celebration | null; open: boolean }) {
  const payday = celebration?.data.message === "payday";
  const continueButton = useRef<HTMLButtonElement>(null);
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => !next && beginDismissCelebration()}
      onOpenChangeComplete={(next) => !next && finishDismissCelebration()}
      title={t(payday ? "celebration.payday.title" : "celebration.youEarned")}
      size="sm"
      initialFocus={continueButton}
      footer={celebration && <ContinueButton key={celebration.id} ref={continueButton} />}
    >
      {/* Each celebration mounts its own body, which starts the count-up afresh. */}
      {celebration && <CelebrationBody key={celebration.id} data={celebration.data} />}
    </Sheet>
  );
}

function ContinueButton({ ref }: { ref: RefObject<HTMLButtonElement | null> }) {
  // Continue takes focus as the sheet opens on its own, often on a page nobody has touched yet,
  // where browsers ring it. The ring waits for a key press unless the last input was one.
  const [quietFocus, setQuietFocus] = useState(() => !keyboardLast);
  useEffect(() => {
    if (!quietFocus) return;
    const ring = () => setQuietFocus(false);
    window.addEventListener("keydown", ring, true);
    return () => window.removeEventListener("keydown", ring, true);
  }, [quietFocus]);
  return (
    <Button ref={ref} block className={cn(quietFocus && "focus-visible:outline-none")} onClick={beginDismissCelebration}>
      {t("celebration.continue")}
    </Button>
  );
}

function CelebrationBody({ data }: { data: CelebrationData }) {
  const reduce = useReducedMotion() ?? false;
  const [counted, setCounted] = useState(reduce);
  const [details, setDetails] = useState(reduce);
  const payday = data.message === "payday";

  useEffect(() => {
    if (reduce) return;
    const count = window.setTimeout(() => setCounted(true), COUNT_UP_DELAY_MS);
    const reveal = window.setTimeout(() => setDetails(true), DETAILS_DELAY_MS);
    return () => {
      window.clearTimeout(count);
      window.clearTimeout(reveal);
    };
  }, [reduce]);

  const amount = counted ? data.newDisplayValue : initialCountUpValue(data);
  const featured = data.featuredShift;
  // The card is one shift, so it takes its job's currency, as Home's does. The amount above it is the month's.
  const jobs = useJobs();
  const featuredCurrency = jobs?.find((job) => job.id === featured?.jobId)?.currency ?? data.currency;

  return (
    <div data-testid="celebration-sheet" className="flex flex-col items-center text-center">
      <FittedNumber className="h-[1.3em] text-amount-display font-semibold text-link">
        <Money amount={amount} currency={data.currency} animate={!reduce} className="[--mask-height:0.3em]" />
      </FittedNumber>
      <p className="mt-2 text-subheadline text-text-2">{t(payday ? "celebration.payday.subtitle" : "celebration.soFarThisMonth")}</p>
      {/* As on iOS, the details rise in after the count-up while the sheet glides taller to fit them. */}
      {details && (
        <Stagger gap={0.08} className="mt-6 flex w-full flex-col items-center gap-4">
          {featured && (
            <StaggerItem className="w-full text-start">
              <FeaturedShiftCard
                shift={featured}
                currency={featuredCurrency}
                footer={data.message === "bestShiftThisMonth" ? { kind: "best" } : null}
                highlight
              />
            </StaggerItem>
          )}
          <StaggerItem>
            <p className="text-headline text-text">{t(MESSAGE_KEYS[data.message])}</p>
          </StaggerItem>
        </Stagger>
      )}
    </div>
  );
}
