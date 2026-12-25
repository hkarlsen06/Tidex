import { sampleMonthlyNet } from "@payroll/samplePay";
import { defaultHourlyWage } from "@/ui/currency";
import { formatMoney } from "@/ui/format";
import { Swap } from "@/ui/Swap";

/** The same sample payslip appears on Welcome, Log in and Create account. */
export function PaycheckPreview({ currency }: { currency: string }) {
  const amount = formatMoney(sampleMonthlyNet(defaultHourlyWage(currency)), currency);
  return (
    <div aria-hidden className="@container w-full max-w-[280px] space-y-3 rounded-card border border-separator bg-surface px-6 py-5 shadow-card">
      <div className="mx-auto h-2 w-20 rounded-full bg-text-3/20" />
      <Swap id={currency} resize={false}>
        <p className="text-center text-amount font-semibold tabular-nums wrap-anywhere text-link @max-[14rem]:text-title">{amount}</p>
      </Swap>
      <hr />
      <div className="space-y-2">
        {[[80, 55], [65, 50], [90, 60]].map(([left, right]) => (
          <div key={left} className="flex justify-between gap-3">
            <div className="h-1.5 rounded-full bg-text-3/20" style={{ width: left }} />
            <div className="h-1.5 rounded-full bg-text-3/20" style={{ width: right }} />
          </div>
        ))}
      </div>
    </div>
  );
}
