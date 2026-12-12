import { payoutTotalsByCurrency, zonedISODate } from "@payroll";
import { Menu, MenuContent, MenuContextTrigger, MenuItem, MenuItemIcon } from "@ui-sdk/react/menu";
import { Banknote, Circle, CircleCheck, Diff, PartyPopper } from "lucide-react";
import type { ReactNode } from "react";
import { t } from "@/i18n";
import { cn, formatMoney, Money } from "@/ui";
import { FittedNumber } from "@/ui/FittedNumber";
import { WorkplaceHeading } from "@/ui/JobColor";
import { DateLine, FadeKey, PAYOUT_SLOT, PlaceholderBar, ProgressBar, ShiftCardLayout } from "./CardParts";
import { dateParts, relativeText } from "./format";
import { type HomePayout, midnight, type PayoutContext, payoutAmount, relativeCountdown } from "./model";
import { popupPanel } from "@/ui/popup";

export const LABELS = {
  nextPayout: "dashboard.nextPayout",
  previousPayout: "dashboard.previousPayout",
  earlierPayout: "dashboard.earlierPayout",
  futurePayout: "dashboard.futurePayout",
  payroll: "dashboard.payroll",
} as const;

const menuItem =
  "flex min-h-11 cursor-default items-center gap-3 rounded-md px-3 text-body text-text outline-none data-highlighted:bg-text/6";

/**
 * The next payout (PayrollCard): who pays, when, how much, and a countdown. On payday it can be
 * marked received; a long press or right click offers the same until payday ends.
 */
export function PayoutCard({
  payout,
  context,
  markedReceived,
  onSetReceived,
  onOpen,
  now,
  timeZone,
}: {
  payout: HomePayout | null;
  context: PayoutContext | null;
  markedReceived: boolean;
  onSetReceived: (received: boolean) => void;
  onOpen: () => void;
  now: number;
  timeZone: string;
}) {
  if (!payout || !context) return <PayoutCardSkeleton />;
  // Amounts in other currencies are never added in; the card names them after the amount.
  const totals = payoutTotalsByCurrency(payout);
  const [primary, ...others] = totals;
  const amount = payoutAmount(primary);
  const otherCurrencies =
    others.length === 0
      ? null
      : others.length === 1
        ? t("stats.hero.otherCurrency", formatMoney(payoutAmount(others[0]), others[0].currency))
        : t("stats.hero.otherCurrencies", others.length);
  const showAmount = payout.hasPayrollAdjustments || totals.some((total) => total.gross !== 0);
  const showPayout = totals.some((total) => total.gross > 0);
  const badges =
    payout.jobName !== null
      ? [{ id: payout.id, name: payout.jobName, color: payout.colorHex }]
      : payout.breakdowns.length > 1
        ? payout.breakdowns.map((b) => ({ id: b.jobId, name: b.jobName, color: b.colorHex }))
        : [];
  const today = zonedISODate(new Date(now), timeZone);
  const isToday = payout.payoutDate === today;
  const { weekday, dayMonth } = dateParts(payout.payoutDate);

  const label =
    badges.length > 0 ? (
      <span className="flex min-w-0 flex-wrap gap-x-3 gap-y-1 text-body font-medium">
        {badges.map((b) => (
          <WorkplaceHeading key={b.id} name={b.name} color={b.color} />
        ))}
      </span>
    ) : (
      <span className="text-body font-medium text-balance wrap-anywhere text-text">{t(LABELS[context.label])}</span>
    );

  const dateLine = isToday ? (
    <span className="flex items-center gap-1.5 text-subheadline font-medium text-text-2">
      <Banknote className="size-4" aria-hidden />
      {t("dashboard.today")}
      <PartyPopper className="size-3.5" aria-hidden />
    </span>
  ) : (
    <span className="flex min-w-0 flex-1 items-center gap-1 text-text-2">
      <Banknote className="size-4 shrink-0" aria-hidden />
      <DateLine date={payout.payoutDate} muted />
    </span>
  );

  const amountNode = showAmount ? (
    <span className="flex min-w-0 flex-wrap items-baseline justify-end gap-x-1.5 gap-y-1">
      <FittedNumber align="end" className="text-title3 font-semibold text-text">
        <Money amount={amount} currency={primary.currency} />
        {payout.hasPayrollAdjustments && (
          <Diff className="ms-1.5 size-3.5 self-center text-text-2" role="img" aria-label={t("dashboard.payrollCard.includesAdjustments")} />
        )}
      </FittedNumber>
      {otherCurrencies && <span className="text-footnote font-medium text-text-2 tabular-nums">{otherCurrencies}</span>}
    </span>
  ) : (
    <span aria-hidden className="text-title3 font-medium text-text-3">–</span>
  );

  let trailingBottom: ReactNode;
  if (!showPayout) trailingBottom = null;
  else if (context.showsReceivedToggle) {
    trailingBottom = (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onSetReceived(!markedReceived);
        }}
        className={cn(
          "press-control relative z-10 inline-flex min-h-8 items-center gap-1.5 rounded-full px-2 py-1.5 text-subheadline font-medium before:absolute before:inset-x-0 before:-inset-y-1.5 hover:underline hover:underline-offset-2",
          markedReceived ? "bg-success/12 text-success" : "bg-brand/12 text-link",
        )}
      >
        <FadeKey id={markedReceived ? "received" : "open"} inline className="flex">
          {markedReceived ? <CircleCheck className="size-4" aria-hidden /> : <Circle className="size-4" aria-hidden />}
        </FadeKey>
        {t(markedReceived ? "dashboard.payroll.markedReceived" : "dashboard.payroll.markReceived")}
      </button>
    );
  } else {
    const text = isToday
      ? t("common.today")
      : relativeText(relativeCountdown(midnight(payout.payoutDate, timeZone), now, timeZone));
    trailingBottom = <span className="text-subheadline text-text-3 tabular-nums">{text}</span>;
  }

  const trailingKind = !showPayout ? "placeholder" : context.showsReceivedToggle ? "toggle" : "countdown";
  const card = (
    // The card sinks while its own button is pressed, not while the received pill is.
    <div className="relative rounded-card transition-[scale] duration-250 ease-spring has-[>button:active]:scale-[0.98] has-[>button:active]:duration-100 has-[>button:active]:ease-out motion-reduce:has-[>button:active]:scale-100">
      <button
        type="button"
        onClick={onOpen}
        aria-description={t("dashboard.payrollDetails.title")}
        data-testid="home-payroll-card"
        className="absolute -inset-x-3 inset-y-0 z-0 rounded-xl transition-colors hover:bg-surface/80 focus-visible:bg-surface/80"
      >
        <span className="sr-only">
          {[
            badges.length ? badges.map((b) => b.name).join(", ") : t(LABELS[context.label]),
            isToday ? t("dashboard.today") : `${weekday} ${dayMonth}`,
            showAmount ? formatMoney(amount, primary.currency) : undefined,
            showAmount ? otherCurrencies : undefined,
            payout.hasPayrollAdjustments ? t("dashboard.payrollCard.includesAdjustments") : undefined,
          ]
            .filter(Boolean)
            .join(", ")}
        </span>
      </button>
      <div className="pointer-events-none relative [&_button]:pointer-events-auto">
        <ShiftCardLayout
          leadingTop={label}
          leadingBottom={dateLine}
          trailingTop={<FadeKey id={showAmount ? "amount" : "placeholder"}>{amountNode}</FadeKey>}
          trailingBottom={trailingBottom && <FadeKey id={trailingKind}>{trailingBottom}</FadeKey>}
        />
      </div>
      {/* As on iOS, a payout marked received or a month without progress empties the bar rather than dropping it. */}
      <ProgressBar value={context.progress ?? 0} />
    </div>
  );

  // Payday's card sits in a menu trigger, so the card is a new one when a month change crosses
  // payday, and it fades in like the other cards' parts.
  return (
    <FadeKey id={context.canSetReceived ? "payday" : "plain"} className={PAYOUT_SLOT}>
      {context.canSetReceived ? (
        <Menu>
          <MenuContextTrigger>{card}</MenuContextTrigger>
          <MenuContent className={cn(popupPanel, "min-w-64")}>
            <MenuItem className={menuItem} onSelect={() => onSetReceived(true)}>
              <MenuItemIcon>{markedReceived ? <CircleCheck className="size-5 text-link" aria-hidden /> : <Circle className="size-5 text-link" aria-hidden />}</MenuItemIcon>
              {t("dashboard.payroll.status.received")}
            </MenuItem>
            <MenuItem className={menuItem} onSelect={() => onSetReceived(false)}>
              <MenuItemIcon>{markedReceived ? <Circle className="size-5 text-link" aria-hidden /> : <CircleCheck className="size-5 text-link" aria-hidden />}</MenuItemIcon>
              {t("dashboard.payroll.status.notReceived")}
            </MenuItem>
          </MenuContent>
        </Menu>
      ) : (
        card
      )}
    </FadeKey>
  );
}

export function PayoutCardSkeleton() {
  return (
    <div className={PAYOUT_SLOT} aria-hidden>
      <ShiftCardLayout
        leadingTop={<span className="truncate text-body font-medium text-text">{t("dashboard.nextPayout")}</span>}
        leadingBottom={<PlaceholderBar width={100} height={17} />}
        trailingTop={<PlaceholderBar width={112} height={24} strong className="rounded-xs" />}
        trailingBottom={<PlaceholderBar width={84} height={17} />}
      />
    </div>
  );
}
