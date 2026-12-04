// Port of EditWorkplaceSheet in Features/Settings/Pay/PaySettingsWorkplaceSheets.swift.
import { useState } from "react";
import type { JobRow } from "@/data/reads";
import { t } from "@/i18n";
import { Button, ErrorBanner, ListRow, ListSection, Sheet, TextField } from "@/ui";
import { ColorGrid } from "./JobSetupFlow";

/**
 * Name and colour. The currency shows without a picker: the server keeps a job's first currency
 * (`currency_immutable`), which iOS also enforces for jobs on agreement rates.
 */
export function EditJobSheet({
  job,
  open,
  usesTariff,
  onSave,
  onClose,
}: {
  job: JobRow;
  open: boolean;
  usesTariff: boolean;
  /** Only the fields the person changed here, so a value another device saved meanwhile stays. */
  onSave(changes: { name?: string; color?: string }): Promise<string | null>;
  onClose(): void;
}) {
  const [opening] = useState(() => ({ name: job.name, color: job.color ?? "#3B82F6" }));
  const [name, setName] = useState(opening.name);
  const [color, setColor] = useState(opening.color);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function save() {
    if (!name.trim()) {
      setError(t("settings.pay.add_job.error_name"));
      return;
    }
    const changes = { ...(name.trim() !== opening.name ? { name } : {}), ...(color !== opening.color ? { color } : {}) };
    setSaving(true);
    const failed = Object.keys(changes).length > 0 ? await onSave(changes) : null;
    setSaving(false);
    if (failed) setError(failed);
    else onClose();
  }

  return (
    <Sheet
      open={open}
      onOpenChange={(o) => !o && !saving && onClose()}
      title={t("settings.pay.edit_job.title")}
      footer={
        <div className="flex gap-2">
          <Button variant="secondary" className="flex-1" disabled={saving} onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button className="flex-1" disabled={saving || !name.trim()} onClick={() => void save()}>
            {t("common.save")}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4 pt-2">
        <TextField label={t("settings.pay.add_job.name")} value={name} maxLength={100} onChange={(e) => setName(e.target.value)} />
        <div className="flex flex-col gap-2">
          <span className="text-subheadline font-medium text-text-2">{t("settings.pay.add_job.color_label")}</span>
          <ColorGrid value={color} onChange={setColor} />
        </div>
        <ListSection footer={usesTariff ? t("settings.pay.currencyTariffWarning") : undefined} className="mb-0">
          <ListRow title={t("settings.pay.global.currency")} value={job.currency} />
        </ListSection>
        {error && <ErrorBanner>{error}</ErrorBanner>}
      </div>
    </Sheet>
  );
}
