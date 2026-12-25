import { cn } from "@/ui/cn";
import { Avatar } from "@/ui/Avatar";
import { ShiftRow } from "@/features/friends/FriendSchedule";
import type { FriendShift } from "@/features/friends/schedule";
import { chatInitials, firstName } from "./format";
import type { ShiftSnapshot } from "./snapshot";

/** The snapshot as the friend list's shift row draws it (FriendShiftSnapshot.renderableShift). */
function asShift(snapshot: ShiftSnapshot): FriendShift {
  const gross = snapshot.gross_pay ?? snapshot.net_pay ?? 0;
  const net = snapshot.net_pay ?? gross;
  const taxEnabled = snapshot.includes_earnings && snapshot.tax_enabled;
  return {
    id: snapshot.shift_id,
    shiftDate: snapshot.shift_date,
    startTime: snapshot.start_time,
    endTime: snapshot.end_time,
    jobId: null,
    recurringId: null,
    pay: snapshot.includes_earnings ? { gross, net, taxEnabled, tax: taxEnabled ? Math.max(0, gross - net) : 0 } : null,
  };
}

/**
 * A shift in a chat bubble (ChatShiftSnapshotCard): the owner's name above, then the shift row
 * with its pay when the sender let this reader see earnings.
 */
export function SnapshotCard({
  snapshot,
  mine,
  showsOwner,
  onOpen,
  className,
}: {
  snapshot: ShiftSnapshot;
  mine: boolean;
  /** The owner is not the sender, as when a friend's shift is forwarded. */
  showsOwner: boolean;
  onOpen?: () => void;
  className?: string;
}) {
  const owner = firstName(snapshot.owner_display_name) || "?";
  const shift = asShift(snapshot);
  const row = (
    <ul className="pointer-events-none">
      <ShiftRow
        shift={shift}
        showEarnings={snapshot.includes_earnings}
        currency={snapshot.currency}
        job={snapshot.job_name ? { name: snapshot.job_name, color: snapshot.job_color_hex } : null}
      />
    </ul>
  );
  return (
    <div className={cn("flex w-[min(300px,100%)] min-w-0 flex-col gap-1", mine ? "items-end" : "items-start", className)} data-testid="shift-snapshot">
      {showsOwner && (
        <span className={cn("flex max-w-full items-center gap-1.5 px-1 text-caption font-semibold text-text-3", mine && "flex-row-reverse")}>
          <Avatar src={snapshot.owner_avatar_url} fallback={chatInitials(snapshot.owner_display_name)} size={20} decorative className="text-[9px]" />
          <span dir="auto" className="truncate">{owner}</span>
        </span>
      )}
      {onOpen ? (
        <button type="button" onClick={onOpen} className="pressable block w-full rounded-card text-start hover:shadow-subtle focus-visible:outline-offset-2">
          {row}
        </button>
      ) : (
        <div className="w-full">
          {row}
        </div>
      )}
    </div>
  );
}
