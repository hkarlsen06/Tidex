import { currentLocale, t } from "@/i18n";

const DAY = 86_400_000;

/** Within a week as "3 days ago", older as a medium date, as ShiftDetailsSheet.formattedShiftTimestamp. */
function stamp(iso: string, now: number): string {
  const time = Date.parse(iso);
  const diff = time - now;
  if (Math.abs(diff) < 7 * DAY) {
    const rtf = new Intl.RelativeTimeFormat(currentLocale(), { numeric: "auto" });
    const units: [Intl.RelativeTimeFormatUnit, number][] = [
      ["day", DAY],
      ["hour", 3_600_000],
      ["minute", 60_000],
    ];
    for (const [unit, size] of units) if (Math.abs(diff) >= size) return rtf.format(Math.round(diff / size), unit);
    return rtf.format(Math.round(diff / 1000), "second");
  }
  return new Intl.DateTimeFormat(currentLocale(), { dateStyle: "medium" }).format(new Date(time));
}

export function ShiftTimestamps({ createdAt, updatedAt }: { createdAt: string | null; updatedAt: string | null }) {
  const now = Date.now();
  const edited = updatedAt && (!createdAt || Math.abs(Date.parse(updatedAt) - Date.parse(createdAt)) >= 1000);
  if (!createdAt && !updatedAt) return null;
  return (
    <div className="flex flex-col items-center gap-0.5 pt-1 text-caption1 text-text-3" data-testid="shift-timestamps">
      {createdAt && <p>{`${t("shifts.added")} ${stamp(createdAt, now)}`}</p>}
      {edited && <p>{`${t("shifts.lastEdited")} ${stamp(updatedAt, now)}`}</p>}
    </div>
  );
}
