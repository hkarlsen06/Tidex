import { Check, Search } from "lucide-react";
import { useId, useState } from "react";
import { t } from "@/i18n";
import { formatMoney, ListSection, Sheet, TextField } from "@/ui";
import type { TariffVersion } from "../model/types";
import { levelDisplayName, type TariffLevel, tariffLevels } from "./catalogue";
import { ChoiceField, matchesSearch } from "./ChoiceField";

/** "184,54 kr/hr". Agreement rates are kroner whatever the display currency, so `currency` defaults to kr. */
export const formatTariffRate = (rate: number, currency = "kr") => `${formatMoney(rate, currency, { decimals: true })}${t("common.perHour.short")}`;

/**
 * The pay category picker: a button showing the chosen category and its rate, and a searchable
 * sheet of every category. Categories come from `version`, or from `levels` when the caller
 * supplies its own (a saved rate with no loaded version).
 */
export function TariffCategorySelector({
  version,
  levels: given,
  level,
  onChange,
  currency = "kr",
}: {
  version: TariffVersion | null;
  levels?: TariffLevel[];
  level: number;
  onChange(level: number): void;
  currency?: string;
}) {
  const levels = given ?? (version ? tariffLevels(version) : []);
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const selected = levels.find((l) => l.level === level);
  const shown = levels.filter((l) => matchesSearch(levelDisplayName(l), search));

  return (
    <>
      <ChoiceField
        label={t("tariff.payCategory")}
        value={selected ? levelDisplayName(selected) : t("tariff.chooseOption")}
        onOpen={() => setOpen(true)}
        testId="tariff.category-picker"
      >
        {selected && (
          <span className="tabular block text-subheadline font-semibold text-link" data-testid="pay-settings.hourly-wage">
            {formatTariffRate(selected.rate, currency)}
          </span>
        )}
      </ChoiceField>
      <Sheet
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setSearch("");
        }}
        title={t("tariff.payCategory")}
      >
        <TextField
          type="search"
          label={t("tariff.payCategory")}
          hideLabel
          placeholder={t("tariff.payCategory")}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          leading={<Search className="size-4 shrink-0 text-text-3" aria-hidden />}
          autoComplete="off"
          className="mb-4"
        />
        <ListSection>
          {shown.length === 0 && <p role="status" className="px-4 py-4 text-center text-subheadline text-text-2">{t("web.search.noResults")}</p>}
          {shown.map((l) => (
            <CategoryRow
              key={l.level}
              level={l}
              rate={formatTariffRate(l.rate, currency)}
              selected={l.level === level}
              onPick={() => {
                onChange(l.level);
                setOpen(false);
                setSearch("");
              }}
            />
          ))}
        </ListSection>
      </Sheet>
    </>
  );
}

function CategoryRow({ level, rate, selected, onPick }: { level: TariffLevel; rate: string; selected: boolean; onPick: () => void }) {
  const nameId = useId();
  const rateId = useId();
  return (
    <button
      type="button"
      onClick={onPick}
      aria-labelledby={nameId}
      aria-describedby={rateId}
      aria-current={selected ? "true" : undefined}
      data-testid={`tariff.category.${level.level}`}
      className="row-interactive flex min-h-12 w-full items-center gap-2 px-4 py-2 text-start wrap-anywhere aria-[current]:bg-brand/8"
    >
      <span className="min-w-0 flex-1">
        <span id={nameId} className="block text-body font-medium text-text">
          {levelDisplayName(level)}
        </span>
        <span id={rateId} className="tabular block text-subheadline text-text-2">
          {rate}
        </span>
      </span>
      {selected && <Check className="size-4 shrink-0 text-link" aria-hidden />}
    </button>
  );
}
