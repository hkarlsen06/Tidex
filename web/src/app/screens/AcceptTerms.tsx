import { api } from "@convex/_generated/api";
import { useMutation } from "convex/react";
import { FileText, Shield } from "lucide-react";
import { useState } from "react";
import { currentLanguage, t } from "@/i18n";
import { errorMessage } from "@/data/errors";
import { ErrorBanner } from "@/ui/Banner";
import { Button } from "@/ui/Button";
import { Collapse } from "@/ui/Collapse";
import { RowChevron } from "@/ui/List";
import { useSignOut } from "../session";
import { legalUrl } from "../terms";

/** AcceptTermsView: first acceptance, or again after the legal manifest moved past it. */
export function AcceptTerms({ isUpdate }: { isUpdate: boolean }) {
  const acceptTerms = useMutation(api.users.acceptTerms);
  const signOut = useSignOut();
  const [busy, setBusy] = useState<"accept" | "decline" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const language = currentLanguage();

  const accept = async () => {
    setBusy("accept");
    setError(null);
    try {
      await acceptTerms({});
    } catch (e) {
      setError(errorMessage(e, "acceptTerms.errors.updateFailed"));
      setBusy(null);
    }
  };

  const links = [
    { href: legalUrl("terms", language), label: t("acceptTerms.viewTerms"), icon: FileText },
    { href: legalUrl("privacy", language), label: t("acceptTerms.viewPrivacy"), icon: Shield },
  ];

  return (
    <main id="main" className="min-h-dvh bg-background px-5 pt-[max(3rem,env(safe-area-inset-top))] pb-12 sm:grid sm:place-items-center sm:py-12">
      <div className="mx-auto flex w-full max-w-[420px] flex-col items-center text-center">
        <div className="grid size-20 place-items-center rounded-full bg-brand/12">
          <FileText className="size-9 text-link" aria-hidden />
        </div>
        <p className="mt-3 text-headline font-semibold text-text-2">Tidex</p>
        <h1 className="mt-6 text-title3 font-semibold text-text">
          {t(isUpdate ? "acceptTerms.updated.title" : "acceptTerms.title")}
        </h1>
        <p className="mt-2 text-body text-text-2">
          {t(isUpdate ? "acceptTerms.updated.description" : "acceptTerms.description")}
        </p>
        <p className="mt-4 text-subheadline text-text-2">
          {t(isUpdate ? "acceptTerms.updated.explanation" : "acceptTerms.explanation")}
        </p>

        <Collapse open={error !== null} className="w-full">
          {error && (
            <ErrorBanner className="mt-6 w-full text-start" onDismiss={() => setError(null)}>
              {error}
            </ErrorBanner>
          )}
        </Collapse>

        <div className="grouped-separators mt-6 w-full overflow-hidden rounded-lg bg-surface text-start">
          {links.map(({ href, label, icon: Icon }) => (
            <a
              key={href}
              href={href}
              target="_blank"
              rel="noreferrer"
              aria-disabled={busy !== null || undefined}
              className="flex min-h-12 items-center gap-3 px-4 py-3 [--row-text-inset:3rem] transition-[background-color,opacity] hover:bg-surface-2/60 active:bg-surface-2 aria-disabled:pointer-events-none aria-disabled:opacity-50"
            >
              <Icon className="size-5 text-link" aria-hidden />
              <span className="flex-1 text-body text-text">{label}</span>
              <RowChevron />
            </a>
          ))}
        </div>

        <div className="mt-8 flex w-full flex-col gap-2">
          <Button block loading={busy === "accept"} disabled={busy !== null} onClick={accept}>
            {t("acceptTerms.acceptButton")}
          </Button>
          <Button
            block
            variant="plain"
            loading={busy === "decline"}
            disabled={busy !== null}
            onClick={() => {
              setBusy("decline");
              void signOut().catch(() => setBusy(null));
            }}
          >
            {t("acceptTerms.declineButton")}
          </Button>
        </div>
      </div>
    </main>
  );
}
