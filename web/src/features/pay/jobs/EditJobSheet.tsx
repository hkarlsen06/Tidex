// Port of EditWorkplaceSheet in Features/Settings/Pay/PaySettingsWorkplaceSheets.swift.
import { useState } from "react";
import type { JobRow } from "@/data/reads";
import { t } from "@/i18n";
import { Button, ErrorBanner, ListRow, ListSection, Sheet, SheetActions, TextField } from "@/ui";
import { Collapse } from "@/ui/Collapse";
import { useOpenGeneration } from "../sections/controls";
import { ColorGrid } from "./JobSetupFlow";

type EditJobSheetProps = {
  job: JobRow;
  open: boolean;
  usesTariff: boolean;
  /** Only the fields the person changed here, so a value another device saved meanwhile stays. */
  onSave(changes: { name?: string; color?: string }): Promise<string | null>;
  onClose(): void;
};

/**
 * Name and colour. The currency shows without a picker: the server keeps a job's first currency
 * (`currency_immutable`), which iOS also enforces for jobs on agreement rates.
 */
export function EditJobSheet(props: EditJobSheetProps) {
  // Each opening starts from the job as it is then.
  const generation = useOpenGeneration(props.open);
  return <EditJob key={generation} {...props} />;
}

function EditJob({ job, open, usesTariff, onSave, onClose }: EditJobSheetProps) {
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
        <SheetActions onCancel={onClose} cancelDisabled={saving}>
          <Button disabled={!name.trim()} loading={saving} onClick={() => void save()}>
            {t("common.save")}
          </Button>
        </SheetActions>
      }
    >
      <div className="flex flex-col gap-4 pt-2">
        <TextField label={t("settings.pay.add_job.name")} value={name} maxLength={100} onChange={(e) => setName(e.target.value)} />
        <div className="flex flex-col gap-2">
          <span className="label-inset-lg text-subheadline font-medium text-text-2">{t("settings.pay.add_job.color_label")}</span>
          <ColorGrid value={color} onChange={setColor} />
        </div>
        <ListSection footer={usesTariff ? t("settings.pay.currencyTariffWarning") : undefined} className="mb-0">
          <ListRow title={t("settings.pay.global.currency")} value={job.currency} />
        </ListSection>
        <Collapse open={!!error} gap={16}>
          {error && <ErrorBanner>{error}</ErrorBanner>}
        </Collapse>
      </div>
    </Sheet>
  );
}
