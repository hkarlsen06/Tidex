import { Check, Search } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useId, useState } from "react";
import { t } from "@/i18n";
import { ListSection, Select, Sheet, TextField } from "@/ui";
import { Collapse } from "@/ui/Collapse";
import { useRowMotion } from "@/ui/rowMotion";
import type { TariffType } from "../model/types";
import { isNorwegian } from "./catalogue";
import { ChoiceField, matchesSearch } from "./ChoiceField";
import {
  createSelection,
  dimensionsOf,
  familyKind,
  familyName,
  familySearchTerms,
  optionLabel,
  resolvedTypeId,
  selectedFamily,
  selectFamily,
  selectOption,
  type TariffFamily,
  type TariffSelection,
} from "./selection";

type State = { selection: TariffSelection; lastResolved: string | null; types: readonly TariffType[]; selectedTypeId: string | null };

/**
 * The agreement picker and the questions that narrow one agreement to a tariff type.
 * `onSelect(id, previousId)` fires on every change: `id` is null until the answers resolve to
 * one type, and `previousId` is the last type they resolved to.
 */
export function TariffSetupSelector({
  types,
  selectedTypeId,
  onSelect,
}: {
  types: TariffType[];
  selectedTypeId: string | null;
  onSelect(id: string | null, previousId: string | null): void;
}) {
  const norwegian = isNorwegian();
  const [state, setState] = useState<State>(() => ({
    selection: createSelection(types, selectedTypeId),
    lastResolved: selectedTypeId || null,
    types,
    selectedTypeId,
  }));
  const [showAgreements, setShowAgreements] = useState(false);
  const rowMotion = useRowMotion();

  let current = state;
  if (state.types !== types) {
    // The catalogue changed under the selection.
    current = { ...state, types, selectedTypeId, selection: createSelection(types, selectedTypeId) };
    setState(current);
  } else if (state.selectedTypeId !== selectedTypeId) {
    // The parent picked another type. An echo of our own answer leaves the open questions alone.
    const incoming = selectedTypeId || null;
    current =
      incoming === resolvedTypeId(state.selection)
        ? { ...state, selectedTypeId }
        : { ...state, selectedTypeId, selection: createSelection(types, incoming), lastResolved: incoming };
    setState(current);
  }
  const { selection } = current;

  const publish = (next: TariffSelection) => {
    const id = resolvedTypeId(next);
    onSelect(id, current.lastResolved);
    setState({ ...current, selection: next, lastResolved: id ?? current.lastResolved });
  };

  const family = selectedFamily(selection);
  const agreementName = family ? familyName(family, norwegian) : t("tariff.chooseAgreement");

  // The questions come and go with the agreement. The space above each one is part of it, so it
  // opens and closes with the question.
  return (
    <div className="flex flex-col">
      <div className="flex flex-col gap-1.5">
        <ChoiceField label={t("tariff.agreement")} value={agreementName} onOpen={() => setShowAgreements(true)} testId="tariff.agreement" />
        <Collapse open={!!family && familyKind(family) === "statutory"} gap={6}>
          <p className="label-inset-lg text-footnote text-text-2">{t("tariff.statutoryMinimums")}</p>
        </Collapse>
      </div>
      <AnimatePresence initial={false}>
        {dimensionsOf(selection, norwegian).map((dimension) => {
          const chosen = dimension.options.find((o) => o.value === selection.selectedValues[dimension.id]);
          const [only] = dimension.options;
          return (
            <motion.div key={dimension.id} {...rowMotion}>
              {dimension.options.length === 1 ? (
                <div className="flex flex-col gap-1.5 pt-4" data-testid={`tariff.dimension.${dimension.id}`}>
                  <span className="label-inset-lg text-subheadline font-medium text-text-2">{dimension.label}</span>
                  <span className="label-inset-lg text-body font-medium text-text">{optionLabel(only, norwegian)}</span>
                  {dimension.help && dimension.isEnabled && <p className="label-inset-lg text-footnote text-text-2">{dimension.help}</p>}
                </div>
              ) : (
                <div className="pt-4" data-testid={`tariff.dimension.${dimension.id}`}>
                  <Select
                    look="choice"
                    label={dimension.label}
                    hint={dimension.isEnabled ? dimension.help : undefined}
                    value={chosen?.value ?? null}
                    placeholder={t("tariff.chooseOption")}
                    disabled={!dimension.isEnabled}
                    options={dimension.options.map((o) => ({ value: o.value, label: optionLabel(o, norwegian) }))}
                    onValueChange={(value) => publish(selectOption(selection, dimension.id, value))}
                  />
                </div>
              )}
            </motion.div>
          );
        })}
      </AnimatePresence>
      <TariffAgreementSheet
        open={showAgreements}
        onOpenChange={setShowAgreements}
        families={selection.families}
        selectedId={selection.selectedFamilyId}
        norwegian={norwegian}
        onSelect={(picked) => {
          if (picked.id !== selection.selectedFamilyId) publish(selectFamily(selection, picked.id));
        }}
      />
    </div>
  );
}

function TariffAgreementSheet({
  open,
  onOpenChange,
  families,
  selectedId,
  norwegian,
  onSelect,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  families: TariffFamily[];
  selectedId: string | null;
  norwegian: boolean;
  onSelect: (family: TariffFamily) => void;
}) {
  const [search, setSearch] = useState("");
  const collator = new Intl.Collator(norwegian ? "nb" : "en", { numeric: true, sensitivity: "base" });
  const filtered = families
    .filter((f) => matchesSearch([familyName(f, norwegian), ...familySearchTerms(f, norwegian)].join("\n"), search))
    .toSorted((a, b) => collator.compare(familyName(a, norwegian), familyName(b, norwegian)));
  const sections = [
    { header: t("tariff.collectiveAgreements"), families: filtered.filter((f) => familyKind(f) === "agreement") },
    { header: t("tariff.statutoryMinimums"), families: filtered.filter((f) => familyKind(f) === "statutory") },
    { header: t("tariff.agreement"), families: filtered.filter((f) => familyKind(f) === null) },
  ].filter((section) => section.families.length > 0);

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) setSearch("");
        onOpenChange(next);
      }}
      title={t("tariff.chooseAgreement")}
    >
      <TextField
        type="search"
        label={t("tariff.searchAgreements")}
        hideLabel
        placeholder={t("tariff.searchAgreements")}
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        leading={<Search className="size-4 shrink-0 text-text-3" aria-hidden />}
        autoComplete="off"
        className="mb-4"
      />
      {filtered.length === 0 && <p role="status" className="rounded-lg bg-surface p-4 text-center text-subheadline text-text-2">{t("tariff.noAgreements")}</p>}
      {sections.map((section) => (
        <ListSection key={section.header} header={section.header}>
          {section.families.map((family) => (
            <AgreementRow
              key={family.id}
              family={family}
              name={familyName(family, norwegian)}
              selected={family.id === selectedId}
              onPick={() => {
                onSelect(family);
                onOpenChange(false);
                setSearch("");
              }}
            />
          ))}
        </ListSection>
      ))}
    </Sheet>
  );
}

function AgreementRow({ family, name, selected, onPick }: { family: TariffFamily; name: string; selected: boolean; onPick: () => void }) {
  const nameId = useId();
  return (
    <button
      type="button"
      onClick={onPick}
      aria-labelledby={nameId}
      aria-current={selected ? "true" : undefined}
      data-testid={`tariff.family.${family.id}`}
      className="row-interactive flex min-h-12 w-full items-center gap-2 px-4 py-2 text-start wrap-anywhere aria-[current]:bg-brand/8"
    >
      <span id={nameId} className="min-w-0 flex-1 text-body text-text">
        {name}
      </span>
      {selected && <Check className="size-4 shrink-0 text-link" aria-hidden />}
    </button>
  );
}
