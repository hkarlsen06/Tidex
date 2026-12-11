import { Repeat, Share } from "lucide-react";
import { useState } from "react";
import { currentLocale, t } from "@/i18n";
import { formatDate } from "@/features/shifts/dates";
import { formatTimeRange } from "@/features/shifts/format";
import { shiftBreakdown } from "@/features/schedule/details/breakdown";
import { ShiftEarnings } from "@/features/schedule/details/ShiftEarnings";
import { useSendShiftToChat } from "@/features/chat/useSendShiftToChat";
import { ShareDestinationOptions } from "@/features/schedule/details/ShareDestinationSheet";
import { ShareShiftOptions } from "@/features/schedule/details/ShareShiftSheet";
import { Button, JobBadge, Money, Sheet } from "@/ui";
import { Collapse } from "@/ui/Collapse";
import { Swap } from "@/ui/Swap";
import { clockIn, dateIn, differs, endClock, type FriendShift, intervalOf, viewerZone } from "./schedule";

export type SheetJob = { name: string; color?: string | null; currency?: string | null };
export type TimeDisplay = "viewer" | "schedule";

type Props = {
  shift: FriendShift | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  ownerZone: string | null;
  display: TimeDisplay;
  friendName: string;
  showEarnings: boolean;
  currency: string;
  job: SheetJob | null;
  owner: { id: string; displayName: string; avatarUrl: string | null };
};

type Panel = null | "destination" | "image";

/** A friend's shift, read only (ShiftDetailsSheet with the shared snapshot context): times, hours and, when they share earnings, the pay. */
export function FriendShiftSheet({ shift, open, onOpenChange, ownerZone, display, friendName, showEarnings, currency, job, owner }: Props) {
  // Keeps the last shift on screen while the sheet animates closed.
  const [shown, setShown] = useState(shift);
  if (shift && shift !== shown) setShown(shift);
  const [panel, setPanel] = useState<Panel>(null);
  const [wasOpen, setWasOpen] = useState(open);
  const sendToChat = useSendShiftToChat(() => onOpenChange(false));
  if (open !== wasOpen) {
    setWasOpen(open);
    setPanel(null);
  }
  if (!shown) return null;

  const zone = viewerZone();
  const interval = intervalOf(shown, ownerZone);
  const split = interval && differs(interval, zone) ? interval : null;
  const clocks = (z: string) => (interval ? formatTimeRange(clockIn(interval.start, z), endClock(interval, z)) : "");
  const shownZone = split && display === "schedule" ? split.zone : zone;
  const otherZone = split && display === "schedule" ? zone : split?.zone;
  const date = split ? dateIn(split.start, shownZone) : shown.shiftDate;
  const range = split ? clocks(shownZone) : formatTimeRange(shown.startTime, shown.endTime);
  const otherDate = split && otherZone ? dateIn(split.start, otherZone) : null;
  const otherRange = split && otherZone ? `${otherDate !== date ? `${formatDate(otherDate!, { day: "numeric", month: "short" })}, ` : ""}${clocks(otherZone)}` : null;
  const trimmed = friendName.trim();
  const otherLabel = display === "viewer" ? (trimmed ? t("sharing.time.friendTime", trimmed) : t("sharing.time.theirTime")) : t("sharing.time.yourTime");

  const priced = shown.priced;
  const breakdown = showEarnings && priced ? shiftBreakdown(priced) : null;
  const hours = priced ? new Intl.NumberFormat(currentLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(priced.computed.paidHours) : null;

  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange} title={t("shifts.detailsTitle")} size="md">
        <div className="flex flex-col gap-6 pb-2">
          {/* These wait for the pay engine; they open in place rather than pushing the times down at once. */}
          <Collapse open={!!priced} gap={24}>
            <div className="-ms-3 flex items-center gap-1">
              <Button variant="icon" aria-label={t("shifts.shareTitle")} onClick={() => setPanel("destination")}>
                <Share className="size-5" aria-hidden />
              </Button>
            </div>
          </Collapse>
          <div className="flex flex-col gap-3 rounded-lg bg-surface p-4" data-testid="friend-shift-header">
            <div className="flex items-baseline justify-between gap-2">
              <p className="text-subheadline text-text-2 first-letter:uppercase">{formatDate(date, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</p>
              {job?.name && <JobBadge color={job.color ?? null}>{job.name}</JobBadge>}
            </div>
            <p className="text-title font-semibold text-text tabular" dir="ltr">
              {range}
            </p>
            <p className="flex items-center gap-3 text-footnote text-text-2">
              {hours && (
                <span>
                  {hours} {t("common.hours")}
                </span>
              )}
              {shown.recurringId && (
                <span className="flex items-center gap-1">
                  <Repeat className="size-3.5" aria-hidden />
                  {t("shifts.recurringShift")}
                </span>
              )}
            </p>
            {otherRange && (
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 border-t border-separator pt-3 text-footnote">
                <span className="text-text-2">{otherLabel}</span>
                <span className="tabular text-text" dir="ltr">
                  {otherRange}
                </span>
              </div>
            )}
            <Collapse open={breakdown !== null} gap={12}>
              {breakdown && (
                <div className="flex items-baseline justify-between border-t border-separator pt-3">
                  <span className="text-subheadline text-text-2">{breakdown.headline.net ? t("shifts.netPay") : t("shifts.grossPay")}</span>
                  <Money amount={breakdown.headline.amount} currency={currency} className="text-large-title font-bold text-text" />
                </div>
              )}
            </Collapse>
          </div>
          <Collapse open={showEarnings && !!priced} gap={24}>
            {showEarnings && priced && <ShiftEarnings priced={priced} currency={currency} customized={priced.shift.custom_supplements != null} />}
          </Collapse>
        </div>
      </Sheet>
      {priced && (
        <Sheet open={open && (panel === "destination" || panel === "image")} onOpenChange={(next) => !next && setPanel(null)} size="sm" title={t("shifts.shareTitle")}>
          <Swap id={panel === "image" ? "image" : "destination"} resize={false}>
            {panel === "image" ? (
              <ShareShiftOptions shift={priced} currency={currency} withEarnings={showEarnings} onShared={() => setPanel(null)} />
            ) : (
              <ShareDestinationOptions
                onShareAsImage={() => setPanel("image")}
                onSendToChat={() => {
                  setPanel(null);
                  sendToChat.open(priced, { owner, jobName: job?.name ?? null, jobColorHex: job?.color ?? null, currency });
                }}
              />
            )}
          </Swap>
        </Sheet>
      )}
      {sendToChat.sheet}
    </>
  );
}
