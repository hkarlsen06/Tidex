import { sampleShiftPay } from "@payroll";
import type { ReactNode } from "react";
import { formatTimeRange } from "@/features/shifts/format";
import { currentLocale, t } from "@/i18n";
import { Avatar, defaultHourlyWage, ErrorBanner, formatMoney } from "@/ui";
import { Collapse } from "@/ui/Collapse";
import { OnboardingButton, ScreenHeader } from "./parts";

/** The sample shift of the pay preview: 8 hours tomorrow, with supplements at 14 % of the base. */
function PayPreview({ currency }: { currency: string }) {
  const pay = sampleShiftPay(defaultHourlyWage(currency));
  const tomorrow = new Date(Date.now() + 86_400_000);
  const day = new Intl.DateTimeFormat(currentLocale(), { weekday: "long", day: "numeric", month: "long" }).format(tomorrow);
  return (
    <div className="flex w-full items-center justify-between gap-3 rounded-2xl border border-separator bg-surface p-4 text-start">
      <div className="min-w-0">
        <p className="truncate text-subheadline font-semibold text-text first-letter:uppercase">{day}</p>
        <p className="text-footnote text-text-2 tabular-nums">{formatTimeRange("08:00", "16:00")}</p>
      </div>
      <div className="max-w-3/5 shrink-0 text-end wrap-anywhere">
        <p className="text-title3 font-semibold text-text tabular-nums">{formatMoney(pay.gross, currency)}</p>
        <p className="text-footnote text-text-3 tabular-nums">+{formatMoney(pay.supplementPay, currency)}</p>
      </div>
    </div>
  );
}

function FriendsPreview() {
  const ago = new Intl.RelativeTimeFormat(currentLocale(), { numeric: "auto", style: "narrow" }).format(-15, "minute");
  return (
    <div className="flex w-full items-center gap-3 rounded-2xl border border-separator bg-surface p-4 text-start">
      <Avatar name="Ella" size={44} decorative />
      <div className="min-w-0 flex-1">
        <p className="text-subheadline font-semibold text-text">Ella</p>
        <p className="line-clamp-2 text-footnote text-pretty text-text-2">{t("onboarding.postAuth.purpose.friendsPreviewMessage")}</p>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">
        <span className="text-caption tabular-nums text-text-3">{ago}</span>
        <span aria-hidden className="size-2.5 rounded-full bg-brand" />
      </div>
    </div>
  );
}

function PreviewSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-center text-body font-medium text-text">{title}</h2>
      {/* zoom, not scale, so the smaller card also takes less room. */}
      <div aria-hidden className="mx-auto w-full max-w-[340px] [zoom:0.9]">
        {children}
      </div>
    </section>
  );
}

/** PurposeScreen: calculate pay (full setup) or just see friends' shifts (skips setup). */
export function PurposeScreen({
  currency,
  friendsSaving,
  friendsError,
  onPay,
  onFriends,
}: {
  currency: string;
  friendsSaving: boolean;
  friendsError: string | null;
  onPay(): void;
  onFriends(): void;
}) {
  return (
    <div className="flex flex-1 flex-col gap-6">
      <ScreenHeader title={t("onboarding.post_auth.purpose.title")} subtitle={t("onboarding.post_auth.purpose.subtitle")} />
      <div className="flex flex-col gap-4 border-y border-separator py-5 max-md:my-auto">
        <PreviewSection title={t("onboarding.postAuth.purpose.payPreviewTitle")}>
          <PayPreview currency={currency} />
        </PreviewSection>
        <PreviewSection title={t("onboarding.postAuth.purpose.friendsPreviewTitle")}>
          <FriendsPreview />
        </PreviewSection>
      </div>
      <Collapse open={friendsError !== null} gap={24}>
        <ErrorBanner>{friendsError}</ErrorBanner>
      </Collapse>
      <div className="flex flex-col gap-3">
        <OnboardingButton onClick={onPay} disabled={friendsSaving} data-testid="onboarding.purpose.pay">
          {t("onboarding.post_auth.purpose.pay_option.title")}
        </OnboardingButton>
        <OnboardingButton variant="secondary" onClick={onFriends} loading={friendsSaving} data-testid="onboarding.purpose.friends" className="font-medium">
          {t("onboarding.post_auth.purpose.friends_option.title")}
        </OnboardingButton>
      </div>
    </div>
  );
}
