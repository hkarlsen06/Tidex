import { Plus } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useId } from "react";
import type { WageSnapshotRow } from "@/data/reads";
import { t } from "@/i18n";
import { Button } from "@/ui/Button";
import { cn } from "@/ui/cn";
import { RowChevron } from "@/ui/List";
import { fade } from "@/ui/motion";
import type { PaydayTimelineChange } from "../model/schedule";
import { isBaseline, otherChangesOf, wageChangeOf, type EntryType, type PayHistoryItem, type WageTimelineEntry } from "../model/timeline";
import { formatDate, paydayText } from "../payout/format";
import { useRowMotion } from "../rowMotion";
import { PaySettingsSection } from "./PaySettingsSection";
import { paySettingsSummary } from "./PaySettingsSummary";

/** The button under the history that starts a dated pay change (AddPayChangeButton). */
export function AddPayChangeButton({ onClick }: { onClick: () => void }) {
  const hintId = useId();
  return (
    <>
      <Button block onClick={onClick} aria-describedby={hintId} data-testid="pay-history.add-change">
        <Plus className="size-5" aria-hidden />
        {t("settings.pay.timeline.addChange")}
      </Button>
      <span id={hintId} className="sr-only">
        {t("settings.pay.timeline.addChangeHint")}
      </span>
    </>
  );
}

export type WageHistoryTimelineProps = {
  items: PayHistoryItem[];
  currency: string;
  onSelect: (snapshot: WageSnapshotRow) => void;
  onSelectPayday: (change: PaydayTimelineChange) => void;
};

/** The wage entries and payday changes of a job, newest first (WageHistoryTimelineView.swift). */
export function WageHistoryTimeline({ items, currency, onSelect, onSelectPayday }: WageHistoryTimelineProps) {
  const summary = paySettingsSummary(currency);
  const rowMotion = useRowMotion();

  const wageRow = (entry: WageTimelineEntry) => {
    const wageChange = wageChangeOf(entry);
    const others = otherChangesOf(entry);
    const headline = wageChange ?? (isBaseline(entry.snapshot) ? summary.hourlyWage(entry.snapshot) : (others[0] ?? t("settings.pay.history.noChanges")));
    const details = wageChange === null && !isBaseline(entry.snapshot) ? others.slice(1) : others;
    return <HistoryRow id={entry.id} title={entry.title} headline={headline} details={details} type={entry.type} onClick={() => onSelect(entry.snapshot)} />;
  };

  return (
    <PaySettingsSection title={t("settings.pay.timeline.title")} footer={t("settings.pay.timeline.infoTip")}>
      {items.length === 0 ? (
        <p className="p-6 text-center text-subheadline text-text-2">{t("settings.pay.timeline.empty")}</p>
      ) : (
        // A saved or deleted change opens or closes its row.
        <AnimatePresence initial={false}>
          {items.map((item) => (
            <motion.div key={item.id} {...rowMotion}>
              {item.kind === "wage" ? (
                wageRow(item.entry)
              ) : (
                <HistoryRow
                  id={item.id}
                  title={t("settings.pay.history.paydayFrom", formatDate(item.change.firstWindowStart))}
                  headline={t("settings.pay.history.paydayChange", paydayText(item.change.oldDay), paydayText(item.change.newDay))}
                  details={[]}
                  type={item.type}
                  onClick={() => onSelectPayday(item.change)}
                />
              )}
            </motion.div>
          ))}
        </AnimatePresence>
      )}
    </PaySettingsSection>
  );
}

function HistoryRow({
  id,
  title,
  headline,
  details,
  type,
  onClick,
}: {
  id: string;
  title: string;
  headline: string;
  details: string[];
  type: EntryType;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid={`pay-history.period.${id}`}
      className="flex min-h-13 w-full items-center gap-3 px-4 py-3 text-start transition-colors hover:bg-surface-2/60 active:bg-surface-2 focus-visible:-outline-offset-2"
    >
      <span className="min-w-0 flex-1">
        <span className="block text-footnote font-medium text-text-2">{title}</span>
        <span className={cn("block text-text tabular", type === "past" ? "text-body font-medium" : "text-headline")}>{headline}</span>
        {details.length > 0 && <span className="block text-footnote text-text-2">{details.join(" · ")}</span>}
      </span>
      {/* A row that becomes the current one, or stops being it, fades its marker. */}
      <AnimatePresence initial={false}>
        {type === "current" && (
          <Marker key="current" className="bg-brand/10 text-link">
            {t("settings.pay.history.current")}
          </Marker>
        )}
        {type === "future" && (
          <Marker key="future" className="bg-text-2/10 text-text-2">
            {t("settings.pay.history.scheduled")}
          </Marker>
        )}
      </AnimatePresence>
      <RowChevron />
    </button>
  );
}

function Marker({ className, children }: { className: string; children: string }) {
  const reduce = useReducedMotion();
  return (
    <motion.span
      initial={{ opacity: 0 }}
      animate={{ opacity: 1, transition: reduce ? { duration: 0 } : fade.in }}
      exit={{ opacity: 0, transition: reduce ? { duration: 0 } : fade.out }}
      className={cn("shrink-0 rounded-full px-2 py-0.5 text-footnote font-semibold", className)}
    >
      {children}
    </motion.span>
  );
}
