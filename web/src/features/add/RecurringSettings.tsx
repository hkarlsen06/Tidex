import { Repeat } from "lucide-react";
import { useMemo, useState } from "react";
import { type RecurringShiftRow, useRecurringShifts } from "@/data/reads";
import { formatDate } from "@/features/shifts/dates";
import { formatTimeRange } from "@/features/shifts/format";
import { RecurringEditorSheet } from "@/features/shifts/RecurringEditorSheet";
import { exclusionsOf } from "@/features/shifts/recurringEdit";
import { clock } from "@/features/shifts/time";
import { t } from "@/i18n";
import { EmptyState, ListRow, ListSection, Page, PageHeader, SkeletonRows } from "@/ui";

const WEEKDAY_ORDER = ["1", "2", "3", "4", "5", "6", "0"] as const;
const anchors = (row: RecurringShiftRow) => Object.values((row.selected_days ?? {}) as Record<string, string>);

/** Earliest anchor, then start time, then id, as RecurringShiftsSettingsView sorts. */
const byAnchor = (a: RecurringShiftRow, b: RecurringShiftRow) => {
  const first = (row: RecurringShiftRow) => anchors(row).sort()[0] ?? "9999-12-31";
  return first(a).localeCompare(first(b)) || clock(a.start_time).localeCompare(clock(b.start_time)) || a.id.localeCompare(b.id);
};

/** "Mon, Wed • every 2 weeks • 1 excluded". */
function details(row: RecurringShiftRow): string {
  const days = (row.selected_days ?? {}) as Record<string, string>;
  const weekdays = WEEKDAY_ORDER.filter((key) => days[key]).map((key) => formatDate(days[key]!, { weekday: "short" }));
  const parts = [weekdays.join(", "), t("addShift.everyNWeeks", row.repeat_interval_weeks + 1)];
  const excluded = exclusionsOf(row).length;
  if (excluded > 0) parts.push(t("settings.recurringShifts.excludedCount", excluded));
  return parts.join(" • ");
}

/** Settings > Recurring shifts: every pattern, opened in the editor to change or delete it. */
export function RecurringSettings() {
  const rows = useRecurringShifts();
  const [editingId, setEditingId] = useState<string | null>(null);
  const patterns = useMemo(() => rows?.filter((row) => row.deleted_at == null).sort(byAnchor), [rows]);
  const editing = patterns?.find((row) => row.id === editingId) ?? null;

  return (
    <Page width="content">
      <PageHeader title={t("settings.recurringShifts.title")} back={{ to: "/settings" }} />
      {patterns === undefined ? (
        <SkeletonRows rows={3} />
      ) : patterns.length === 0 ? (
        <EmptyState icon={Repeat} title={t("settings.recurringShifts.emptyTitle")} message={t("settings.recurringShifts.emptyDescription")} />
      ) : (
        <ListSection footer={t("settings.recurringShifts.subtitle")}>
          {patterns.map((row) => (
            <ListRow
              key={row.id}
              title={<span className="font-medium tabular">{formatTimeRange(row.start_time, row.end_time)}</span>}
              subtitle={details(row)}
              chevron
              onClick={() => setEditingId(row.id)}
            />
          ))}
        </ListSection>
      )}
      <RecurringEditorSheet pattern={editing} open={editing !== null} onOpenChange={(open) => !open && setEditingId(null)} />
    </Page>
  );
}
