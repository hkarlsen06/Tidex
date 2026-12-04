import type { PricedShift } from "@payroll";
import { useCallback, useState } from "react";
import { useViewer } from "@/data/viewer";
import { useJobLookup } from "@/features/shifts/jobs";
import { SendToChatSheet } from "./SendToChatSheet";
import { buildSnapshot } from "./snapshot";

/**
 * "Send to chat" for the viewer's own shift (ShiftDetailsSheet's share menu): `open(shift)`
 * shows the friend picker, `sheet` is what the caller renders. Picking a friend stages the
 * shift snapshot in that chat's composer and opens the chat.
 */
export function useSendShiftToChat(onStaged?: () => void) {
  const viewer = useViewer();
  const jobs = useJobLookup();
  const [shift, setShift] = useState<PricedShift | null>(null);
  const [open, setOpen] = useState(false);

  const show = useCallback((next: PricedShift) => {
    setShift(next);
    setOpen(true);
  }, []);

  const sheet = shift ? (
    <SendToChatSheet
      open={open}
      onOpenChange={setOpen}
      onStaged={onStaged}
      build={(recipient) => {
        const job = jobs.job(shift.jobId);
        return buildSnapshot(
          {
            shift,
            jobName: job?.name ?? null,
            jobColorHex: job?.color ?? null,
            currency: jobs.currency(shift.jobId),
            owner: { id: viewer.id, displayName: viewer.displayName, avatarUrl: viewer.avatar_url ?? null },
          },
          recipient.canSeeOwnerEarnings,
        );
      }}
    />
  ) : null;

  return { open: show, sheet };
}
