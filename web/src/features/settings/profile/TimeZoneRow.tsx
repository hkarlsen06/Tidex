import { api } from "@convex/_generated/api";
import { useMutation, useQuery } from "convex/react";
import { Check, Search } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useMemo, useState } from "react";
import { useAfter, useOffline } from "@/data/connection";
import { errorMessage } from "@/data/errors";
import { useViewer } from "@/data/viewer";
import { t } from "@/i18n";
import { AutoHeight } from "@/ui/AutoHeight";
import { TextField } from "@/ui/Field";
import { ErrorBanner } from "@/ui/Banner";
import { Collapse } from "@/ui/Collapse";
import { ListRow, ListSection } from "@/ui/List";
import { Sheet } from "@/ui/Sheet";
import { Spinner } from "@/ui/Spinner";
import { useRowMotion } from "@/ui/rowMotion";
import { deviceZone, offsetsDiffer, scheduleZones, zoneLabel } from "../timeZones";

/** The zone is read over the live connection, which has no error to report, so a long wait stands for one. */
const LOAD_FAILED_MS = 10_000;

/** ScheduleTimeZoneSection: the zone friends see the viewer's shifts in. */
export function TimeZoneSection() {
  const viewer = useViewer();
  const zone = useQuery(api.scheduleTimeZone.mine, {});
  const setZone = useMutation(api.scheduleTimeZone.setMine);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const offline = useOffline();
  const loadFailed = useAfter(zone === undefined, LOAD_FAILED_MS);
  const editable = !viewer.is_impersonating && !offline;
  const device = deviceZone();
  const rowMotion = useRowMotion();

  const choose = async (next: string) => {
    setSaving(true);
    setError(null);
    try {
      await setZone({ time_zone: next, expected_user_id: viewer.id });
      setOpen(false);
    } catch (failure) {
      setError(errorMessage(failure));
    }
    setSaving(false);
  };

  const differs = zone != null && offsetsDiffer(zone, Intl.DateTimeFormat().resolvedOptions().timeZone);
  const showDevice = editable && device !== null && (zone === null || (zone !== undefined && zone !== device));

  return (
    <>
      <ListSection
        footer={
          <>
            {t("profile.scheduleTimeZone.description")}
            {viewer.is_impersonating && <span className="mt-1 block">{t("web.settings.impersonating")}</span>}
            {loadFailed && <span className="mt-1 block text-danger">{t("common.error.loadFailed")}</span>}
            {differs && <span className="mt-1 block">{t("web.settings.profile.timeZoneDifferent")}</span>}
          </>
        }
      >
        {/* On a phone the title can wrap once the zone's name loads, so the row glides to its height. */}
        <AutoHeight>
          <ListRow
            title={t("profile.scheduleTimeZone.title")}
            value={zone === undefined ? <Spinner className="size-4" label={t("common.loading")} /> : zone === null ? t("profile.scheduleTimeZone.notSet") : zoneLabel(zone)}
            chevron
            onClick={() => setOpen(true)}
            disabled={!editable || zone === undefined}
          />
        </AutoHeight>
        {/* Mounted once the zone loads, so a row that loads with the page doesn't slide in. */}
        {zone !== undefined && (
          <AnimatePresence initial={false}>
            {showDevice && (
              <motion.div key="device" {...rowMotion}>
                <ListRow title={<span className="text-link">{t("profile.scheduleTimeZone.useDevice")}</span>} onClick={() => void choose(device)} disabled={saving} />
              </motion.div>
            )}
          </AnimatePresence>
        )}
      </ListSection>
      <Collapse open={error !== null && !open}>
        <div className="pb-6">
          <ErrorBanner onDismiss={() => setError(null)}>{error}</ErrorBanner>
        </div>
      </Collapse>
      <ZoneSheet open={open} onOpenChange={setOpen} current={zone ?? null} saving={saving} error={error} onChoose={choose} />
    </>
  );
}

function ZoneSheet({
  open,
  onOpenChange,
  current,
  saving,
  error,
  onChoose,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  current: string | null;
  saving: boolean;
  error: string | null;
  onChoose: (zone: string) => void;
}) {
  // An unset zone starts the list at the browser's, which "Use this device's time zone" would pick.
  const zones = useMemo(() => {
    const all = scheduleZones();
    const device = current === null ? deviceZone() : null;
    return device ? [device, ...all.filter((zone) => zone !== device)] : all;
  }, [current]);
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  const shown = needle ? zones.filter((zone) => zoneLabel(zone).toLowerCase().includes(needle)) : zones;
  return (
    <Sheet open={open} onOpenChange={onOpenChange} onOpenChangeComplete={(shown) => !shown && setQuery("")} title={t("profile.scheduleTimeZone.title")} size="md">
      <div className="flex flex-col gap-3 pt-1">
        <Collapse open={error !== null} gap={12}>
          <ErrorBanner>{error}</ErrorBanner>
        </Collapse>
        <TextField
          type="search"
          label={t("profile.scheduleTimeZone.search")}
          hideLabel
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t("profile.scheduleTimeZone.search")}
          autoComplete="off"
          leading={saving ? <Spinner label={t("common.loading")} className="size-4 text-text-3" /> : <Search className="size-4 shrink-0 text-text-3" aria-hidden />}
        />
        <ul className="grouped-separators max-h-[50dvh] overflow-y-auto rounded-lg bg-surface shadow-subtle" aria-busy={saving}>
          {shown.length === 0 && <li className="p-4 text-center text-subheadline text-text-2"><span role="status">{t("web.search.noResults")}</span></li>}
          {shown.map((zone) => (
            <li key={zone}>
              <button
                type="button"
                disabled={saving}
                aria-current={zone === current || undefined}
                onClick={() => onChoose(zone)}
                className="row-interactive flex min-h-12 w-full items-center justify-between gap-2 px-4 py-2 text-start text-body wrap-anywhere text-text aria-[current]:bg-brand/8 disabled:opacity-50"
              >
                <span>{zoneLabel(zone)}</span>
                {zone === current && <Check className="size-5 shrink-0 text-link" aria-hidden />}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </Sheet>
  );
}
