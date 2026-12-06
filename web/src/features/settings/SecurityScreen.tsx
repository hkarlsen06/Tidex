import { useUser } from "@clerk/react";
import { Check, KeyRound, WifiOff } from "lucide-react";
import { type ReactNode, useState } from "react";
import { AppleLogo, GoogleLogo } from "@/features/auth/components";
import { clerkMessage } from "@/features/auth/clerkErrors";
import { useOffline } from "@/data/connection";
import { t } from "@/i18n";
import { ErrorBanner } from "@/ui/Banner";
import { confirm } from "@/ui/Confirm";
import { ListRow, ListSection } from "@/ui/List";
import { Spinner } from "@/ui/Spinner";
import { PasswordSheet } from "./PasswordSheet";
import { SettingsPage } from "./SettingsPage";

type Provider = "google" | "apple";
const PROVIDERS: { id: Provider; strategy: "oauth_google" | "oauth_apple"; logo: ReactNode; title: "security.connections.google.title" | "security.connections.apple.title" }[] = [
  { id: "google", strategy: "oauth_google", logo: <GoogleLogo />, title: "security.connections.google.title" },
  { id: "apple", strategy: "oauth_apple", logo: <AppleLogo />, title: "security.connections.apple.title" },
];

/** SecuritySettingsView: the password and the connected Google and Apple accounts, all from Clerk. */
export function SecurityScreen() {
  const { user, isLoaded } = useUser();
  const offline = useOffline();
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [busy, setBusy] = useState<Provider | null>(null);
  const [error, setError] = useState<string | null>(null);

  const hasPassword = user?.passwordEnabled ?? false;
  const accountFor = (provider: Provider) =>
    user?.externalAccounts.find(
      (account) => String(account.provider).replace(/^oauth_/, "") === provider && account.verification?.status === "verified",
    );
  const connected = (provider: Provider) => accountFor(provider) !== undefined;
  const hasEmail = (user?.emailAddresses.length ?? 0) > 0;
  const methodCount = [hasPassword && hasEmail, connected("google"), connected("apple")].filter(Boolean).length;
  const lastMethod = methodCount <= 1;

  const connect = async (provider: (typeof PROVIDERS)[number]) => {
    if (!user) return;
    setBusy(provider.id);
    setError(null);
    try {
      const created = await user.createExternalAccount({
        strategy: provider.strategy,
        redirectUrl: `${window.location.origin}/settings/security`,
      });
      const redirect = created.verification?.externalVerificationRedirectURL;
      if (!redirect) throw new Error("no redirect");
      window.location.assign(redirect.href);
    } catch {
      setError(t("security.connections.errors.linkFailed"));
      setBusy(null);
    }
  };

  const disconnect = async (provider: (typeof PROVIDERS)[number]) => {
    const account = accountFor(provider.id);
    if (!account) return setError(t("security.connections.errors.notFound"));
    const ok = await confirm({
      title: t("security.connections.disconnect"),
      message: t(provider.title),
      confirmLabel: t("security.connections.disconnect"),
      destructive: true,
    });
    if (!ok) return;
    setBusy(provider.id);
    setError(null);
    try {
      await account.destroy();
    } catch {
      setError(t("security.connections.errors.unlinkFailed"));
    }
    setBusy(null);
  };

  return (
    <SettingsPage title={t("security.title")}>
      {error && (
        <ErrorBanner onDismiss={() => setError(null)} className="mb-4">
          {error}
        </ErrorBanner>
      )}

      {offline && (
        <p className="mb-6 flex items-center gap-2 px-4 text-footnote text-text-2" role="status">
          <WifiOff className="size-4 shrink-0 text-text-3" aria-hidden />
          {t("security.offline.manageUnavailable")}
        </p>
      )}

      <ListSection>
        <ListRow
          icon={KeyRound}
          title={t("security.password.title")}
          subtitle={t(hasPassword ? "security.password.hasPassword" : "security.password.noPassword")}
          value={hasPassword ? undefined : <span className="text-link">{t("security.password.set")}</span>}
          chevron
          disabled={!isLoaded || offline}
          onClick={() => setPasswordOpen(true)}
        />
      </ListSection>

      <ListSection
        header={t("security.connections.sectionTitle")}
        footer={
          <>
            {t("security.connections.sectionSubtitle")}
            {(connected("google") || connected("apple")) && lastMethod && (
              <span className="mt-1 block">{t("security.connections.addOtherMethod")}</span>
            )}
          </>
        }
      >
        {PROVIDERS.map((provider) => {
          const isConnected = connected(provider.id);
          const removable = isConnected && !lastMethod;
          const status = busy === provider.id ? (
            <Spinner />
          ) : isConnected ? (
            <Check className="size-5 text-success" aria-hidden />
          ) : (
            <span className="text-body text-link">{t("security.connections.connect")}</span>
          );
          return (
            <ListRow
              key={provider.id}
              // The logo takes the 20 px icon column and the subtitle starts under the title, as in the Password row.
              title={
                <span className="flex items-center gap-3">
                  <span className="grid size-5 shrink-0 place-items-center text-text">{provider.logo}</span>
                  {t(provider.title)}
                </span>
              }
              subtitle={
                <span className="block ps-8">
                  {t(
                    isConnected
                      ? (`security.connections.${provider.id}.connected` as const)
                      : (`security.connections.${provider.id}.notConnected` as const),
                  )}
                </span>
              }
              trailing={status}
              disabled={!isLoaded || offline || busy !== null || (isConnected && !removable)}
              onClick={isConnected ? () => void disconnect(provider) : () => void connect(provider)}
            />
          );
        })}
      </ListSection>

      <PasswordSheet open={passwordOpen} onOpenChange={setPasswordOpen} />
    </SettingsPage>
  );
}
