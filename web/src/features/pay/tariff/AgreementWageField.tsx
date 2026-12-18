import { roundToCents } from "@payroll";
import { t } from "@/i18n";
import { Button, formatMoney, MoneyField } from "@/ui";
import { Collapse } from "@/ui/Collapse";

/**
 * The hourly wage on an agreement, prefilled with the level's table rate. People with a trade
 * certificate supplement or local pay raise it here and keep the agreement's supplements and
 * overtime. A wage below the table is allowed.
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
        label={t("settings.pay.review.hourlyWage")}
        currency="kr"
        value={wage}
        onValueChange={(value) => {
          if (value !== null && value > 0) onChange(value);
        }}
        hint={t("web.pay.agreementWage.hint")}
        data-testid="wage.agreement-wage"
      />
      <Collapse open={difference !== 0} gap={8}>
        <div className="flex flex-col items-start">
          <p className="text-footnote text-text-2" aria-live="polite">
            {difference > 0
              ? t("web.pay.agreementWage.above", money(difference), money(tableRate))
              : t("web.pay.agreementWage.below", money(-difference), money(tableRate))}
          </p>
          <Button variant="plain" className="-ms-3" onClick={onReset}>
            {t("web.pay.agreementWage.reset")}
          </Button>
        </div>
      </Collapse>
    </div>
  );
}
