import { Pencil } from "lucide-react";
import { useState } from "react";
import { t } from "@/i18n";
import { cn } from "@/ui/cn";
import { TextField } from "@/ui";

const OPTIONS = [1, 10, 15, 20, 25, 31];

const dayText = (day: number) => (day === 31 ? t("onboarding.personalize.payday.lastDay") : String(day));

/** The payday choice in Add job: the common days in a grid and a field for any other day (AddJobPayDetailsCard.swift). */
export function AddJobPayDetailsCard({ payrollDay, onChange }: { payrollDay: number; onChange: (day: number) => void }) {
  const [typing, setTyping] = useState(false);
  const [text, setText] = useState("");
  const custom = !OPTIONS.includes(payrollDay);

  const apply = () => {
    const parsed = Number.parseInt(text, 10);
    if (Number.isFinite(parsed)) onChange(Math.min(Math.max(parsed, 1), 31));
    setTyping(false);
  };

  return (
    <div className="flex flex-col gap-2 rounded-lg bg-surface p-4">
      <h3 className="label-inset-lg text-subheadline font-medium text-text-2">{t("settings.pay.add_job.payroll_day")}</h3>
      <div role="group" aria-label={t("settings.pay.add_job.payroll_day")} className="grid grid-cols-3 gap-2">
        {OPTIONS.map((day) => {
          const selected = payrollDay === day && !typing;
          return (
            <button
              key={day}
              type="button"
              aria-pressed={selected}
              aria-label={t("settings.accessibility.paydayOption", dayText(day))}
              onClick={() => {
                setTyping(false);
                onChange(day);
              }}
              className={cn(
                "press-control min-h-11 min-w-0 rounded-lg px-2 py-1 text-body font-medium text-balance wrap-anywhere tabular-nums",
                selected ? "bg-brand text-on-brand" : "bg-surface-2 text-text-2 hover:bg-text/10 hover:text-text",
              )}
            >
              <span aria-hidden>{dayText(day)}</span>
            </button>
          );
        })}
      </div>
      {typing ? (
        <TextField
          autoFocus
          hideLabel
          label={t("settings.pay.add_job.payroll_day")}
          placeholder={t("settings.pay.add_job.payroll_day")}
          inputMode="numeric"
          autoComplete="off"
          value={text}
          onChange={(e) => setText(e.target.value.replace(/\D/g, "").slice(0, 2))}
          onBlur={apply}
          onKeyDown={(e) => e.key === "Enter" && apply()}
          className="tabular-nums [&_input]:text-center"
        />
      ) : (
        <button
          type="button"
          aria-pressed={custom}
          onClick={() => {
            setText(custom ? String(payrollDay) : "");
            setTyping(true);
          }}
          className={cn(
            "press-control inline-flex min-h-12 items-center justify-center gap-1 rounded-lg px-2 text-subheadline font-medium tabular-nums",
            custom ? "bg-brand text-on-brand" : "bg-surface-2 text-text-2 hover:bg-text/10 hover:text-text",
          )}
        >
          <Pencil className="size-3.5" aria-hidden />
          {custom ? t("onboarding.settings.payday.customValue", payrollDay) : t("onboarding.settings.payday.other")}
        </button>
      )}
    </div>
  );
}
