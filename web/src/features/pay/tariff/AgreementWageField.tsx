import { roundToCents } from "@payroll";
import { t } from "@/i18n";
import { Button, formatMoney, MoneyField } from "@/ui";
import { Collapse } from "@/ui/Collapse";

/**
 * The hourly wage on an agreement, prefilled with the level's table rate. People with a trade
 * certificate supplement or local pay type either the supplement per hour or their whole wage, and
 * keep the agreement's supplements and overtime. Both fields set the same addition, which pay shows
 * as «Fast tillegg». A wage below the table is allowed.
 */
export function AgreementWageField({
  wage,
  tableRate,
  onChange,
  onReset,
}: {
  wage: number;
  tableRate: number;
  onChange(wage: number): void;
  onReset(): void;
}) {
  const difference = roundToCents(wage - tableRate);
  const money = (amount: number) => formatMoney(amount, "kr", { decimals: true });
  return (
    <div className="flex flex-col gap-2">
      <MoneyField
        label={t("settings.pay.agreementWage.additionLabel")}
        currency="kr"
        value={Math.max(0, difference)}
        onValueChange={(value) => {
          if (value !== null && value >= 0) onChange(roundToCents(tableRate + value));
        }}
        data-testid="wage.agreement-wage-addition"
      />
      <MoneyField
        label={t("settings.pay.review.hourlyWage")}
        currency="kr"
        value={wage}
        onValueChange={(value) => {
          if (value !== null && value > 0) onChange(value);
        }}
        hint={t("settings.pay.agreementWage.hintEither")}
        data-testid="wage.agreement-wage"
      />
      {/* A wage over the table already reads as the supplement above; one under it says so here. */}
      <Collapse open={difference < 0} gap={8}>
        <div className="label-inset-lg flex flex-col items-start">
          <p className="text-footnote text-text-2" aria-live="polite">
            {t("web.pay.agreementWage.below", money(-difference), money(tableRate))}
          </p>
          <Button variant="plain" className="-ms-3" onClick={onReset}>
            {t("settings.pay.agreementWage.reset")}
          </Button>
        </div>
      </Collapse>
    </div>
  );
}
