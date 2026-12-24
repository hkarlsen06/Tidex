import { useUser } from "@clerk/react";
import { Check, KeyRound, Lock, WifiOff } from "lucide-react";
import { type ComponentType, useState } from "react";
import { AppleLogo, GoogleLogo } from "@/features/auth/components";
import { useOffline } from "@/data/connection";
import { useViewer } from "@/data/viewer";
import { t } from "@/i18n";
import { Collapse } from "@/ui/Collapse";
import { confirm } from "@/ui/Confirm";
import { ListRow, ListSection } from "@/ui/List";
import { SkeletonRows } from "@/ui/Skeleton";
import { Spinner } from "@/ui/Spinner";
import { Swap } from "@/ui/Swap";
import { PasswordSheet } from "./PasswordSheet";
import { SettingsError, SettingsPage } from "./SettingsPage";

type Provider = "google" | "apple";
const PROVIDERS: { id: Provider; strategy: "oauth_google" | "oauth_apple"; icon: ComponentType<{ className?: string }>; title: "security.connections.google.title" | "security.connections.apple.title" }[] = [
  { id: "google", strategy: "oauth_google", icon: GoogleLogo, title: "security.connections.google.title" },
  { id: "apple", strategy: "oauth_apple", icon: AppleLogo, title: "security.connections.apple.title" },
];

/** SecuritySettingsView: the password and the connected Google and Apple accounts, all from Clerk. */
export function SecurityScreen() {
  const { user, isLoaded } = useUser();
  // While an admin acts as someone else, Clerk's user is still the admin. The password and the
  // connected accounts here are the admin's own, so the page says nothing about them and locks.
  const acting = useViewer().is_impersonating;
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

  if (!isLoaded && !offline) {
    return (
      <SettingsPage title={t("security.title")}>
        <SkeletonRows rows={1} />
        <div className="mt-12"><SkeletonRows rows={2} label={null} /></div>
      </SettingsPage>
    );
  }

  return (
    <SettingsPage title={t("security.title")}>
      <SettingsError error={error} onDismiss={() => setError(null)} />

      <Collapse open={offline}>
        <p className="flex items-center gap-2 px-4 pb-6 text-footnote text-text-2" role="status">
          <WifiOff className="size-4 shrink-0 text-text-3" aria-hidden />
          {t("security.offline.manageUnavailable")}
        </p>
      </Collapse>
      {acting && (
        <p className="flex items-center gap-2 px-4 pb-6 text-footnote text-text-2" role="status">
          <Lock className="size-4 shrink-0 text-text-3" aria-hidden />
          {t("web.settings.impersonating")}
        </p>
      )}

      <ListSection>
        <ListRow
          icon={KeyRound}
          title={t("security.password.title")}
          subtitle={acting ? undefined : t(hasPassword ? "security.password.hasPassword" : "security.password.noPassword")}
          value={hasPassword || acting ? undefined : <span className="text-link">{t("security.password.set")}</span>}
          chevron
          disabled={!isLoaded || offline || acting}
          onClick={() => setPasswordOpen(true)}
        />
      </ListSection>

      <ListSection
        header={t("security.connections.sectionTitle")}
        footer={
          <>
            {t("security.connections.sectionSubtitle")}
            {!acting && (connected("google") || connected("apple")) && lastMethod && (
              <span className="mt-1 block">{t("security.connections.addOtherMethod")}</span>
            )}
          </>
        }
      >
        {PROVIDERS.map((provider) => {
          const isConnected = connected(provider.id);
          const removable = isConnected && !lastMethod;
          const state = busy === provider.id ? "busy" : isConnected ? "connected" : "connect";
          // A slot as wide as Connect, so the title keeps its width while the three crossfade.
          const status = (
            <Swap id={state} resize={false} className="flex min-w-16 max-w-[45%] shrink-0 justify-end text-end wrap-anywhere">
              {state === "busy" ? (
                <Spinner label={t("common.loading")} />
              ) : state === "connected" ? (
                <Check className="size-5 text-success" aria-hidden />
              ) : (
                <span className="text-body text-link">{t("security.connections.connect")}</span>
              )}
            </Swap>
          );
          return (
            <ListRow
              key={provider.id}
              icon={provider.icon}
              iconClassName="text-text"
              title={t(provider.title)}
              subtitle={
                acting
                  ? undefined
                  : t(
                      isConnected
                        ? (`security.connections.${provider.id}.connected` as const)
                        : (`security.connections.${provider.id}.notConnected` as const),
                    )
              }
              trailing={acting ? undefined : status}
              disabled={!isLoaded || offline || acting || busy !== null || (isConnected && !removable)}
              onClick={isConnected ? () => void disconnect(provider) : () => void connect(provider)}
            />
          );
        })}
      </ListSection>

      <PasswordSheet open={passwordOpen} onOpenChange={setPasswordOpen} />
    </SettingsPage>
  );
}
