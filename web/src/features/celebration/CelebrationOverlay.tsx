import { earningsTotals } from "@payroll";
import { useReducedMotion } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useViewer } from "@/data/viewer";
import { t } from "@/i18n";
import { Button } from "@/ui/Button";
import { Money } from "@/ui/Money";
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
const CLOSE_MS = 250;
const MAX_TIMEOUT_MS = 2 ** 31 - 1;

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

  useEffect(() => {
    if (!closing) return;
    const timer = window.setTimeout(finishDismissCelebration, CLOSE_MS);
    return () => window.clearTimeout(timer);
  }, [closing]);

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
      {presentation.phase !== "idle" && <CelebrationSheet data={presentation.data} open={presentation.phase === "showing"} />}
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
    if (!rows || !shifts || userId === "") return;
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
        [{ month, shifts }],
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
  }, [rows, shifts, userId, year, month, timeZone, tick, pinned]);
}

function CelebrationSheet({ data, open }: { data: CelebrationData; open: boolean }) {
  const reduce = useReducedMotion() ?? false;
  const [counted, setCounted] = useState(reduce);
  const [details, setDetails] = useState(reduce);
  const payday = data.message === "payday";
  const continueButton = useRef<HTMLButtonElement>(null);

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

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => !next && beginDismissCelebration()}
      title={t(payday ? "celebration.payday.title" : "celebration.youEarned")}
      size="sm"
      initialFocus={continueButton}
      footer={
        <Button ref={continueButton} block onClick={beginDismissCelebration}>
          {t("celebration.continue")}
        </Button>
      }
    >
      <div data-testid="celebration-sheet" className="flex flex-col items-center gap-4 text-center">
        <Money amount={amount} currency={data.currency} animate={!reduce} className="text-large-title font-bold text-text" />
        <p className="text-subheadline text-text-2">{t(payday ? "celebration.payday.subtitle" : "celebration.soFarThisMonth")}</p>
        {details && (
          <div className="flex w-full flex-col items-center gap-4">
            {featured && (
              <div className="w-full text-start">
                <FeaturedShiftCard
                  shift={featured}
                  currency={data.currency}
                  footer={data.message === "bestShiftThisMonth" ? { kind: "best" } : null}
                  highlight
                />
              </div>
            )}
            <p className="text-body font-semibold text-text">{t(MESSAGE_KEYS[data.message])}</p>
          </div>
        )}
      </div>
    </Sheet>
  );
}
