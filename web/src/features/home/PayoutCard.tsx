import { payoutTotalsByCurrency, zonedISODate } from "@payroll";
import { Menu, MenuContent, MenuContextTrigger, MenuItem, MenuItemIcon } from "@ui-sdk/react/menu";
import { Banknote, Circle, CircleCheck, Diff, PartyPopper } from "lucide-react";
import type { ReactNode } from "react";
import { t } from "@/i18n";
import { cn, formatMoney, Money } from "@/ui";
import { PAYOUT_SLOT, PlaceholderBar, ProgressBar, ShiftCardLayout, WorkplaceName } from "./CardParts";
import { dateParts, relativeText } from "./format";
import { type HomePayout, midnight, type PayoutContext, payoutAmount, relativeCountdown } from "./model";

export const LABELS = {
  nextPayout: "dashboard.nextPayout",
  previousPayout: "dashboard.previousPayout",
  earlierPayout: "dashboard.earlierPayout",
  futurePayout: "dashboard.futurePayout",
  payroll: "dashboard.payroll",
} as const;

const menuItem =
  "flex min-h-11 cursor-default items-center gap-3 rounded-md px-3 text-body text-text outline-none data-highlighted:bg-surface-2";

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
      <span className="flex min-w-0 flex-wrap gap-0.5">
        {badges.map((b) => (
          <WorkplaceName key={b.id} name={b.name} color={b.color} />
        ))}
      </span>
    ) : (
      <span className="truncate text-body font-medium text-text">{t(LABELS[context.label])}</span>
    );

  const dateLine = isToday ? (
    <span className="flex items-center gap-1.5 text-subheadline font-medium text-text-2">
      <Banknote className="size-4" aria-hidden />
      {t("dashboard.today")}
      <PartyPopper className="size-3.5" aria-hidden />
    </span>
  ) : (
    <span className="flex min-w-0 items-center gap-1 text-subheadline font-medium text-text-2">
      <Banknote className="size-4 shrink-0" aria-hidden />
      <span className="truncate">{weekday}</span>
      <span aria-hidden className="text-text-3">·</span>
      <span className="shrink-0 text-text-3">{dayMonth}</span>
    </span>
  );

  const amountNode = showPayout ? (
    <span className="flex items-baseline gap-1.5">
      <Money amount={amount} currency={primary.currency} className="text-title3 font-semibold text-text" />
      {otherCurrencies && <span className="text-footnote font-medium text-text-2 tabular-nums">{otherCurrencies}</span>}
      {payout.hasPayrollAdjustments && (
        <Diff className="size-3.5 self-center text-text-2" role="img" aria-label={t("dashboard.payrollCard.includesAdjustments")} />
      )}
    </span>
  ) : (
    <PlaceholderBar width={112} height={24} strong className="rounded-xs" />
  );

  let trailingBottom: ReactNode;
  if (!showPayout) trailingBottom = <PlaceholderBar width={84} height={17} />;
  else if (context.showsReceivedToggle) {
    trailingBottom = (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onSetReceived(!markedReceived);
        }}
        className={cn(
          "relative z-10 inline-flex min-h-8 items-center gap-1.5 rounded-full px-2 py-1.5 text-subheadline font-medium",
          markedReceived ? "bg-success/12 text-success" : "bg-brand/12 text-link",
        )}
      >
        {markedReceived ? <CircleCheck className="size-4" aria-hidden /> : <Circle className="size-4" aria-hidden />}
        {t(markedReceived ? "dashboard.payroll.markedReceived" : "dashboard.payroll.markReceived")}
      </button>
    );
  } else {
    const text = isToday
      ? t("common.today")
      : relativeText(relativeCountdown(midnight(payout.payoutDate, timeZone), now, timeZone));
    trailingBottom = <span className="text-subheadline text-text-3 tabular-nums">{text}</span>;
  }

  const card = (
    <div className="relative overflow-hidden rounded-card">
      <button
        type="button"
        onClick={onOpen}
        aria-description={t("dashboard.payrollDetails.title")}
        data-testid="home-payroll-card"
        className="absolute inset-0 z-0 rounded-card focus-visible:-outline-offset-2"
      >
        <span className="sr-only">
          {[
            badges.length ? badges.map((b) => b.name).join(", ") : t(LABELS[context.label]),
            isToday ? t("dashboard.today") : `${weekday} ${dayMonth}`,
            showPayout ? formatMoney(amount, primary.currency) : undefined,
            showPayout ? otherCurrencies : undefined,
          ]
            .filter(Boolean)
            .join(", ")}
        </span>
      </button>
      <div className="pointer-events-none relative [&_button]:pointer-events-auto">
        <ShiftCardLayout leadingTop={label} leadingBottom={dateLine} trailingTop={amountNode} trailingBottom={trailingBottom} />
      </div>
      {context.progress !== null && <ProgressBar value={context.progress} />}
    </div>
  );

  if (!context.canSetReceived) return <div className={PAYOUT_SLOT}>{card}</div>;
  return (
    <div className={PAYOUT_SLOT}>
      <Menu>
        <MenuContextTrigger>{card}</MenuContextTrigger>
        <MenuContent className="z-50 min-w-64 rounded-lg bg-surface p-1.5 shadow-floating">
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
    </div>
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
