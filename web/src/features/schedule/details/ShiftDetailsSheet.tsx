import type { PricedShift } from "@/features/shifts/pricing";

// Interface stub: replaced by the ShiftDetailsSheet port.

/**
 * Details, edit, supplements and pause windows for one stored shift or recurring occurrence.
 * The parent looks `shift` up by id on each render and closes the sheet when it disappears.
 * Copy and Move run on the schedule grid, so the sheet hands them back.
 */
export function ShiftDetailsSheet(_props: {
  shift: PricedShift | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCopy: (shift: PricedShift) => void;
  onMove: (shift: PricedShift) => void;
}) {
  return null;
}
