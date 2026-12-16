// Ports of Components/AddJobSheet.swift and Components/JobPaySetupSheet.swift. Both walk the same
// pay steps the iOS onboarding screens do: wage, supplements (custom wage only), deductions.
import { Building2, Check, ChevronLeft } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { type ReactNode, useCallback, useMemo, useState } from "react";
import type { JobRow } from "@/data/reads";
import { CurrencyField } from "@/features/onboarding/parts";
import { t } from "@/i18n";
import { Button, DEFAULT_JOB_COLOR, ErrorBanner, JOB_COLORS, ListRow, ListSection, Sheet, TextField, ToggleRow } from "@/ui";
import { Collapse } from "@/ui/Collapse";
import { contrastText } from "@/ui/JobColor";
import { fade, spring } from "@/ui/motion";
import { radioNavigation } from "@/ui/radioNavigation";
import { Swap } from "@/ui/Swap";
import { type BaselineInput, useJobActions } from "../data/useJobActions";
import { todayISO as todayISOForFlow, usePayData } from "../data/usePayData";
import { canSaveDraft, createDraft, draftSettings, offersAgreements, type WageDraft } from "../model/draft";
import { DISABLED_OVERTIME } from "../model/overtime";
import { AddJobPayDetailsCard, DayOfMonthGrid } from "../payout";
import { HalfTaxMonthPicker, SupplementsEditorSection, TaxDeductionSection } from "../sections";
import { useOpenGeneration } from "../sections/controls";
import { WageEditorWageSection } from "../editor/WageEditorWageSection";

type Step = "details" | "schedule" | "wage" | "supplements" | "deductions";

/** OnboardingData's pay answers: a wage draft plus the two deduction switches. */
function newPayDraft(currency: string): WageDraft {
  // OnboardingData starts tax at 22 % for when the user turns it on.
  return { ...createDraft(null, offersAgreements(currency, null)), taxPercentage: 22 };
}

/** `OnboardingData.baselineSnapshotInput`. */
export function baselineInput(draft: WageDraft): BaselineInput {
  const settings = draftSettings(draft, null);
  const onAgreement = draft.canUseTariff && draft.usePreset;
  return {
    ...settings,
    overtime: onAgreement ? settings.overtime : DISABLED_OVERTIME,
    breakMethod: "proportional",
    breakThresholdHours: 5.5,
    breakDeductionMinutes: 30,
    breakOffsetMinutes: null,
  };
}

/** A tariff job is paid in kroner whatever the user picked (JobsRepository.usesTariffRates). */
const resolvedCurrency = (draft: WageDraft, currency: string) => (draft.canUseTariff && draft.usePreset ? "kr" : currency);

export function ColorGrid({ value, onChange }: { value: string; onChange(hex: string): void }) {
  const selected = JOB_COLORS.findIndex((color) => color.hex === value.toUpperCase());
  return (
    <div className="@container">
      <div
        role="radiogroup"
        aria-label={t("settings.pay.add_job.color_label")}
        onKeyDown={radioNavigation}
        className="grid grid-cols-4 justify-items-center gap-y-1 @[16.5rem]:grid-cols-6 @[22rem]:grid-cols-8"
      >
        {JOB_COLORS.map((color, index) => (
          <button
            key={color.hex}
            type="button"
            role="radio"
            aria-checked={selected === index}
            aria-label={t(color.name)}
            tabIndex={index === Math.max(0, selected) ? 0 : -1}
            onClick={() => onChange(color.hex)}
            className="press-control group grid size-11 place-items-center rounded-full hover:bg-text/8 focus-visible:outline-offset-0 active:bg-text/12"
          >
            <span
              className="grid size-8 place-items-center rounded-full ring-current ring-offset-2 ring-offset-background transition-shadow group-aria-checked:ring-2"
              style={{ background: color.hex, color: color.hex }}
            >
              <Check className="size-5 opacity-0 transition-opacity group-aria-checked:opacity-100" strokeWidth={3} color={contrastText(color.hex)} aria-hidden />
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

function Card({ title, children }: { title?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2 rounded-lg bg-surface p-4">
      {title && <h3 className="text-subheadline font-medium text-text-2">{title}</h3>}
      {children}
    </div>
  );
}

/** The wage, supplements and deductions steps both flows share. */
function PaySteps({ step, draft, setDraft, currency, today }: { step: Step; draft: WageDraft; setDraft(update: (d: WageDraft) => WageDraft): void; currency: string; today: string }) {
  if (step === "wage") {
    return <WageEditorWageSection draft={draft} onChange={setDraft} date={today} currency={currency} />;
  }
  if (step === "supplements") {
    return (
      <SupplementsEditorSection
        usePreset={false}
        presetRules={[]}
        supplements={draft.supplements}
        onChange={(supplements) => setDraft((d) => ({ ...d, supplements }))}
        currency={currency}
      />
    );
  }
  return (
    <div className="flex flex-col gap-4">
      <ListSection footer={draft.breakEnabled ? t("onboarding.settings.break.default") : t("onboarding.settings.break.hint")} className="mb-0">
        <ToggleRow title={t("onboarding.settings.break.enable")} checked={draft.breakEnabled} onCheckedChange={(breakEnabled) => setDraft((d) => ({ ...d, breakEnabled }))} />
      </ListSection>
      <TaxDeductionSection
        enabled={draft.taxEnabled}
        percentage={draft.taxPercentage}
        onChange={(patch) => setDraft((d) => ({ ...d, taxEnabled: patch.enabled ?? d.taxEnabled, taxPercentage: patch.percentage ?? d.taxPercentage }))}
      />
    </div>
  );
}

/** The step's title. A new step's title fades in with its content; the one the sheet opens on doesn't. */
function StepTitle({ step }: { step: Step }) {
  const [opening] = useState(step);
  const [moved, setMoved] = useState(false);
  if (step !== opening && !moved) setMoved(true);
  return (
    <span key={step} className={moved ? "block animate-fade-in" : undefined}>
      {stepTitle(step)}
    </span>
  );
}

const stepTitle = (step: Step): string => {
  switch (step) {
    case "details":
      return t("settings.pay.add_job.title");
    case "schedule":
      return t("settings.pay.setup.scheduleTitle");
    case "wage":
      return t("onboarding.wage.title");
    case "supplements":
      return t("onboarding.supplements.title");
    case "deductions":
      return t("onboarding.settings.title");
  }
};

function useFlow(initialCurrency: string) {
  const [draft, setDraftState] = useState<WageDraft>(() => newPayDraft(initialCurrency));
  const setDraft = useCallback((update: (d: WageDraft) => WageDraft) => setDraftState(update), []);
  return { draft, setDraft, setDraftState };
}

const nextPayStep = (step: Step, draft: WageDraft): Step | null => {
  if (step === "wage") return draft.canUseTariff && draft.usePreset ? "deductions" : "supplements";
  if (step === "supplements") return "deductions";
  return null;
};
const previousPayStep = (step: Step, draft: WageDraft, first: Step): Step => {
  if (step === "deductions") return draft.canUseTariff && draft.usePreset ? "wage" : "supplements";
  if (step === "supplements") return "wage";
  return first;
};

function FlowFooter({ step, first, canContinue, saving, last, onBack, onContinue }: { step: Step; first: Step; canContinue: boolean; saving: boolean; last: boolean; onBack(): void; onContinue(): void }) {
  const size = useReducedMotion() ? { duration: 0 } : spring.size;
  // Closed, Back takes back the row's gap, so Continue grows into the whole row as Back narrows away.
  const closed = { width: 0, marginInlineEnd: -8, opacity: 0, overflow: "hidden" };
  return (
    <div className="flex gap-2">
      <AnimatePresence initial={false}>
        {step !== first && (
          <motion.div
            key="back"
            className="shrink-0"
            initial={closed}
            animate={{ width: "auto", marginInlineEnd: 0, opacity: 1, transition: { default: size, opacity: fade.in }, transitionEnd: { overflow: "visible" } }}
            exit={{ ...closed, transition: { default: size, opacity: fade.out } }}
          >
            <Button variant="secondary" disabled={saving} onClick={onBack}>
              <ChevronLeft className="size-4 rtl:-scale-x-100" aria-hidden />
              {t("common.back")}
            </Button>
          </motion.div>
        )}
      </AnimatePresence>
      <Button className="flex-1" disabled={!canContinue} loading={saving} onClick={onContinue}>
        {last ? t("common.save") : t("common.continue")}
      </Button>
    </div>
  );
}

/**
 * Add job (AddJobSheet). The job's basics are saved when the user leaves the first step, so the
 * job exists even if the pay setup is abandoned; it then shows as "Setup required".
 */
export function AddJobSheet({ open, onOpenChange, onDone }: { open: boolean; onOpenChange(open: boolean): void; onDone?(jobId: string): void }) {
  const data = usePayData();
  // The flow stays rendered while it closes, and each opening starts it over.
  const generation = useOpenGeneration(open);
  if (!data || (generation === 0 && !open)) return null;
  return <AddJobFlow key={generation} open={open} onOpenChange={onOpenChange} onDone={onDone} initial={data.newJob} activeJobs={data.activeJobs} />;
}

function AddJobFlow({ open, onOpenChange, onDone, initial, activeJobs }: { open: boolean; onOpenChange(open: boolean): void; onDone?(jobId: string): void; initial: { currency: string; payrollDay: number }; activeJobs: JobRow[] }) {
  const actions = useJobActions();
  const today = useMemo(() => todayISOForFlow(), []);
  const [step, setStep] = useState<Step>("details");
  const [name, setName] = useState("");
  const [color, setColor] = useState(DEFAULT_JOB_COLOR);
  const [payrollDay, setPayrollDay] = useState(initial.payrollDay);
  const [currency, setCurrency] = useState(initial.currency);
  const [job, setJob] = useState<JobRow | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const { draft, setDraft, setDraftState } = useFlow(currency);

  // Agreements exist only for kroner, so the draft restarts with the currency; the job takes it for good when it is created.
  const chooseCurrency = (next: string) => {
    setCurrency(next);
    setDraftState(newPayDraft(next));
  };

  async function next() {
    setError(null);
    if (step === "details") {
      const trimmed = name.trim();
      if (!trimmed) {
        setError(t("settings.pay.add_job.error_name"));
        return;
      }
      if (job === null) {
        setSaving(true);
        const created = await actions.createJob({ name: trimmed, color, currency: resolvedCurrency(draft, currency), payrollDay, halfTaxMonth: null }, activeJobs);
        setSaving(false);
        if ("error" in created) {
          setError(created.error);
          return;
        }
        setJob(created.job);
      } else if (trimmed !== job.name || color !== job.color || payrollDay !== job.payroll_day) {
        // The user came back to the details after the job was made; keep its row in step.
        const failed = await actions.updateMetadata(job, { name: trimmed, color, payrollDay });
        if (failed) {
          setError(failed);
          return;
        }
        setJob({ ...job, name: trimmed, color, payroll_day: payrollDay });
      }
      setStep("wage");
      return;
    }
    const following = nextPayStep(step, draft);
    if (following) {
      setStep(following);
      return;
    }
    if (!job) return;
    setSaving(true);
    const failed = await actions.insertBaseline(job.id, baselineInput(draft));
    setSaving(false);
    if (failed) {
      setError(failed);
      return;
    }
    onOpenChange(false);
    onDone?.(job.id);
  }

  const canContinue = step === "details" ? name.trim().length > 0 : step === "wage" ? canSaveDraft(draft) : true;

  return (
    <Sheet
      open={open}
      onOpenChange={(o) => !saving && onOpenChange(o)}
      dismissible={!saving}
      title={<StepTitle step={step} />}
      size="lg"
      footer={
        <FlowFooter
          step={step}
          first="details"
          canContinue={canContinue}
          saving={saving}
          last={step === "deductions"}
          onBack={() => setStep(previousPayStep(step, draft, "details"))}
          onContinue={() => void next()}
        />
      }
    >
      <div className="flex flex-col gap-4 pt-2">
        <Swap id={step} resize={false}>
          {step === "details" ? (
            <div className="flex flex-col gap-4">
              <div className="grid size-14 place-items-center self-center rounded-full transition-colors duration-200" style={{ background: `${color}22`, color }}>
                <Building2 className="size-7" aria-hidden />
              </div>
              <Card>
                <TextField
                  label={t("settings.pay.add_job.name")}
                  placeholder={t("onboarding.jobBasics.namePlaceholder")}
                  value={name}
                  maxLength={100}
                  autoCapitalize="words"
                  onChange={(e) => setName(e.target.value)}
                />
              </Card>
              <Card title={t("settings.pay.add_job.color_label")}>
                <ColorGrid value={color} onChange={setColor} />
              </Card>
              <AddJobPayDetailsCard payrollDay={payrollDay} onChange={setPayrollDay} />
              {job === null && (
                <Card>
                  <CurrencyField value={currency} onChange={chooseCurrency} />
                </Card>
              )}
            </div>
          ) : (
            <PaySteps step={step} draft={draft} setDraft={setDraft} currency={resolvedCurrency(draft, currency)} today={today} />
          )}
        </Swap>
        <Collapse open={!!error} gap={16}>
          {error && <ErrorBanner>{error}</ErrorBanner>}
        </Collapse>
      </div>
    </Sheet>
  );
}

/**
 * The sheet a job without a baseline wage opens (JobPaySetupSheet on iOS): payday, half-tax
 * month and currency, then the wage steps. Home, Add and Onboarding open it too.
 */
export function JobPaySetupSheet({ jobId, open, onOpenChange, onDone }: { jobId: string; open: boolean; onOpenChange(open: boolean): void; onDone?(): void }) {
  const data = usePayData();
  const job = data?.jobs.find((j) => j.id === jobId);
  // The flow stays rendered while it closes, and each opening starts it over.
  const generation = useOpenGeneration(open);
  if (!data || !job || (generation === 0 && !open)) return null;
  return (
    <PaySetupFlow
      key={generation}
      job={job}
      hasBaseline={data.isConfigured(job.id)}
      initialCurrency={job.currency || data.defaultCurrency}
      open={open}
      onOpenChange={onOpenChange}
      onDone={onDone}
    />
  );
}

function PaySetupFlow({ job, hasBaseline, initialCurrency, open, onOpenChange, onDone }: { job: JobRow; hasBaseline: boolean; initialCurrency: string; open: boolean; onOpenChange(open: boolean): void; onDone?(): void }) {
  const actions = useJobActions();
  const today = useMemo(() => todayISOForFlow(), []);
  const [step, setStep] = useState<Step>("schedule");
  const [payrollDay, setPayrollDay] = useState(job.payroll_day ?? 15);
  const [halfTaxMonth, setHalfTaxMonth] = useState<number | null>(job.half_tax_month ?? null);
  // Saving sends only the payday and half-tax month that differ from the job as the setup opened.
  const [opening] = useState(job);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // The server keeps a job's first currency, so the setup shows it without offering a change.
  const currency = initialCurrency;
  const { draft, setDraft } = useFlow(currency);

  async function next() {
    setError(null);
    if (step === "schedule") {
      setStep("wage");
      return;
    }
    const following = nextPayStep(step, draft);
    if (following) {
      setStep(following);
      return;
    }
    if (!canSaveDraft(draft)) {
      setError(t("tariff.unavailable"));
      return;
    }
    setSaving(true);
    const failed = await actions.completePaySetup(opening, { payrollDay, halfTaxMonth, baseline: baselineInput(draft) }, hasBaseline);
    setSaving(false);
    if (failed) {
      setError(failed);
      return;
    }
    onOpenChange(false);
    onDone?.();
  }

  return (
    <Sheet
      open={open}
      onOpenChange={(o) => !saving && onOpenChange(o)}
      dismissible={!saving}
      title={<StepTitle step={step} />}
      description={step === "schedule" ? job.name : undefined}
      size="lg"
      footer={
        <FlowFooter
          step={step}
          first="schedule"
          canContinue={step === "wage" ? canSaveDraft(draft) : true}
          saving={saving}
          last={step === "deductions"}
          onBack={() => setStep(previousPayStep(step, draft, "schedule"))}
          onContinue={() => void next()}
        />
      }
    >
      <div className="flex flex-col gap-4 pt-2">
        <Swap id={step} resize={false}>
          {step === "schedule" ? (
            <div className="flex flex-col gap-4">
              <Card title={t("settings.pay.add_job.payroll_day")}>
                <DayOfMonthGrid value={payrollDay} onChange={setPayrollDay} />
              </Card>
              <Card>
                <HalfTaxMonthPicker value={halfTaxMonth} onChange={setHalfTaxMonth} />
              </Card>
              <ListSection className="mb-0">
                <ListRow title={t("settings.pay.global.currency")} value={currency} />
              </ListSection>
            </div>
          ) : (
            <PaySteps step={step} draft={draft} setDraft={setDraft} currency={resolvedCurrency(draft, currency)} today={today} />
          )}
        </Swap>
        <Collapse open={!!error} gap={16}>
          {error && <ErrorBanner>{error}</ErrorBanner>}
        </Collapse>
      </div>
    </Sheet>
  );
}

