import type { PricedShift } from "@payroll";
import { useCallback, useState } from "react";
import { useViewer } from "@/data/viewer";
import { useJobLookup } from "@/features/shifts/jobs";
import { SendToChatSheet } from "./SendToChatSheet";
import { buildSnapshot, type ShiftSnapshot, type SnapshotSource } from "./snapshot";
import { stagedSnapshots } from "./staged";

/** A friend's shift (SharedShiftSnapshotBuilder): the job, currency and owner come from their schedule, not the viewer's. */
export type SharedShiftContext = Pick<SnapshotSource, "jobName" | "jobColorHex" | "currency" | "owner">;

/** OwnShiftSnapshotBuilder: the viewer's own shift with its job, carrying pay only when `includesEarnings`. */
export function useOwnShiftSnapshot(): (shift: PricedShift, includesEarnings: boolean) => Promise<ShiftSnapshot> {
  const viewer = useViewer();
  const jobs = useJobLookup();
  return useCallback(
    (shift, includesEarnings) => {
      const job = jobs.job(shift.jobId);
      return buildSnapshot(
        {
          shift,
          jobName: job?.name ?? null,
          jobColorHex: job?.color ?? null,
          currency: jobs.currency(shift.jobId),
          owner: { id: viewer.id, displayName: viewer.displayName, avatarUrl: viewer.avatar_url ?? null },
        },
        includesEarnings,
      );
    },
    [viewer, jobs],
  );
}

/**
 * "Send to chat" for a shift (ShiftDetailsSheet's share menu): `open(shift)` shows the friend
 * picker, `sheet` is what the caller renders. Picking a friend stages the shift snapshot in
 * that chat's composer and opens the chat. A friend's shift passes its `shared` context and
 * never carries pay.
 */
export function useSendShiftToChat(onStaged?: () => void) {
  const viewer = useViewer();
  const ownSnapshot = useOwnShiftSnapshot();
  const [target, setTarget] = useState<{ shift: PricedShift; shared?: SharedShiftContext } | null>(null);
  const [open, setOpen] = useState(false);

  const show = useCallback((shift: PricedShift, shared?: SharedShiftContext) => {
    setTarget({ shift, shared });
    setOpen(true);
  }, []);

  const sheet = target ? (
    <SendToChatSheet
      open={open}
      onOpenChange={setOpen}
      onStaged={onStaged}
      stage={async (recipient, threadId) => {
        const { shift, shared } = target;
        const snapshot = shared ? await buildSnapshot({ shift, ...shared }, false) : await ownSnapshot(shift, recipient.canSeeOwnerEarnings);
        stagedSnapshots.set(viewer.id, threadId, snapshot);
      }}
    />
  ) : null;

  return { open: show, sheet };
}
