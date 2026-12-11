import { api } from "@convex/_generated/api";
import { useConvex, useMutation } from "convex/react";
import { CircleCheck, CircleHelp, Link2, TriangleAlert, WifiOff, type LucideIcon } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { t } from "@/i18n";
import { askForNotifications } from "@/features/push";
import { errorMessage } from "@/data/errors";
import { Avatar } from "@/ui/Avatar";
import { Button } from "@/ui/Button";
import { Collapse } from "@/ui/Collapse";
import { Toggle } from "@/ui/List";
import { Sheet } from "@/ui/Sheet";
import { Spinner } from "@/ui/Spinner";
import { Swap } from "@/ui/Swap";
import { shareInvite } from "./invite";
import { avatarUrl, contactInfo, displayName, type InvitePreview, shareFailureMessage } from "./model";

type Attempt = { state: "idle" } | { state: "sharing" } | { state: "failed"; message: string };

/** InviteConfirmationModel.Phase. */
type Phase =
  | { kind: "loading" }
  | { kind: "loadFailed" }
  | { kind: "ownLink" }
  | { kind: "unavailable" }
  | { kind: "alreadySharing"; preview: InvitePreview }
  | { kind: "confirm"; preview: InvitePreview; attempt: Attempt }
  | { kind: "shared"; preview: InvitePreview };

/** How long the sheet waits for the inviter before it opens on the loading state. */
const LOADING_GRACE_MS = 300;

const hasName = (p: InvitePreview) => !!p.firstName || !!p.username;
const inviterName = (p: InvitePreview) => (hasName(p) ? displayName(p) : t("sharing.invite.unnamed"));

/**
 * Asks before sharing the viewer's shifts with whoever sent an invite link. Nothing is shared
 * until the server has said who that is and the viewer presses Share (InviteConfirmationSheet).
 */
export function InviteSheet({
  inviterId,
  viewerId,
  onClose,
  onShared,
}: {
  inviterId: string;
  viewerId: string;
  /** Runs once the sheet closes, however it closes. */
  onClose: () => void;
  /** Runs after a share started and the person pressed Done. */
  onShared: () => void;
}) {
  const convex = useConvex();
  const shareBack = useMutation(api.sharing.shareBack);
  const [open, setOpen] = useState(true);
  const [phase, setPhase] = useState<Phase>(() => (inviterId === viewerId ? { kind: "ownLink" } : { kind: "loading" }));
  const [showEarnings, setShowEarnings] = useState(false);

  const load = useCallback(async () => {
    if (inviterId === viewerId) return setPhase({ kind: "ownLink" });
    setPhase({ kind: "loading" });
    try {
      const preview = await convex.query(api.sharing.invitePreview, { user_id: inviterId });
      if (!preview) setPhase({ kind: "unavailable" });
      else setPhase(preview.alreadySharing ? { kind: "alreadySharing", preview } : { kind: "confirm", preview, attempt: { state: "idle" } });
    } catch {
      setPhase({ kind: "loadFailed" });
    }
  }, [convex, inviterId, viewerId]);

  useEffect(() => {
    void load();
  }, [load]);

  // A quick answer opens the sheet on it, at its own height. Only a slow one shows the loading state first.
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setWaited(true), LOADING_GRACE_MS);
    return () => window.clearTimeout(timer);
  }, []);

  const close = (after?: () => void) => {
    setOpen(false);
    onClose();
    after?.();
  };

  async function share() {
    if (phase.kind !== "confirm" || phase.attempt.state === "sharing") return;
    const { preview } = phase;
    setPhase({ kind: "confirm", preview, attempt: { state: "sharing" } });
    try {
      askForNotifications();
      const result = await shareBack({ recipient_id: inviterId, show_earnings: showEarnings });
      if (result.success) setPhase({ kind: "shared", preview });
      else if (result.code === "exists") setPhase({ kind: "alreadySharing", preview });
      else setPhase({ kind: "confirm", preview, attempt: { state: "failed", message: shareFailureMessage(result.code) } });
    } catch (error) {
      setPhase({ kind: "confirm", preview, attempt: { state: "failed", message: errorMessage(error, "sharing.invite.shareFailed") } });
    }
  }

  const notNow = (disabled = false) => (
    <Button variant="plain" block onClick={() => close()} disabled={disabled}>
      {t("sharing.invite.notNow")}
    </Button>
  );
  const done = (after?: () => void) => (
    <Button block onClick={() => close(after)}>
      {t("common.done")}
    </Button>
  );

  let content: ReactNode;
  let actions: ReactNode;
  switch (phase.kind) {
    case "loading":
      content = (
        <div className="flex flex-col items-center gap-3 pt-10 text-subheadline text-text-2">
          <Spinner className="size-6" />
          {t("common.loading")}
        </div>
      );
      actions = notNow();
      break;
    case "loadFailed":
      content = <Message icon={WifiOff} title={t("sharing.invite.loadFailed.title")} body={t("sharing.invite.loadFailed.body")} />;
      actions = (
        <>
          <Button block onClick={() => void load()}>
            {t("common.retry")}
          </Button>
          {notNow()}
        </>
      );
      break;
    case "ownLink":
      content = <Message icon={Link2} title={t("sharing.invite.ownLink.title")} body={t("sharing.invite.ownLink.body")} />;
      actions = (
        <>
          <Button block onClick={() => close(() => void shareInvite(viewerId))}>
            {t("sharing.invite.action")}
          </Button>
          {notNow()}
        </>
      );
      break;
    case "unavailable":
      content = <Message icon={CircleHelp} title={t("sharing.invite.unavailable.title")} body={t("sharing.invite.unavailable.body")} />;
      actions = done();
      break;
    case "alreadySharing":
      content = (
        <div className="flex flex-col items-center gap-4">
          <Identity preview={phase.preview} />
          <p className="text-body text-text-2">{t("sharing.invite.alreadySharing", inviterName(phase.preview))}</p>
        </div>
      );
      actions = done();
      break;
    case "confirm": {
      const { preview, attempt } = phase;
      const sharing = attempt.state === "sharing";
      content = (
        <div className="flex flex-col items-center gap-6">
          <Identity preview={preview} />
          <div className="flex flex-col items-center gap-3">
            <h3 className="text-title font-bold text-text text-balance">{t("sharing.invite.confirm.title", inviterName(preview))}</h3>
            <p className="text-body text-text-2">{t("sharing.invite.whatIsShared")}</p>
            {!hasName(preview) && (
              <p className="flex items-start gap-2 text-start text-subheadline text-text">
                <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
                {t("sharing.invite.noName")}
              </p>
            )}
          </div>
          <div className="w-full rounded-card bg-surface p-4 text-start">
            <label className="flex items-center justify-between gap-3">
              <span className="text-body text-text">{t("sharing.showEarnings")}</span>
              <Toggle checked={showEarnings} onCheckedChange={setShowEarnings} disabled={sharing} aria-label={t("sharing.showEarnings")} />
            </label>
            <p className="mt-1 text-footnote text-text-3">{t(showEarnings ? "sharing.invite.earningsShown" : "sharing.invite.earningsHidden")}</p>
          </div>
          <Collapse open={attempt.state === "failed"} gap={24} className="w-full">
            {attempt.state === "failed" && (
              <p className="text-subheadline text-danger" role="alert">
                {attempt.message}
              </p>
            )}
          </Collapse>
        </div>
      );
      actions = (
        <>
          <Button block loading={sharing} onClick={() => void share()}>
            {t("sharing.invite.share")}
          </Button>
          {notNow(sharing)}
        </>
      );
      break;
    }
    case "shared":
      content = (
        <div className="flex flex-col items-center gap-4" role="status">
          <Identity preview={phase.preview} />
          <p className="flex items-center gap-2 text-headline text-text">
            <CircleCheck className="size-5 shrink-0 animate-pop-in text-success" aria-hidden />
            {t("sharing.sharedWith", inviterName(phase.preview))}
          </p>
          <p className="text-body text-text-2">{t("sharing.askedToShareBack")}</p>
        </div>
      );
      actions = done(onShared);
      break;
  }

  return (
    <Sheet
      open={open && (waited || phase.kind !== "loading")}
      onOpenChange={(next) => !next && close()}
      title={t("sharing.invite.title")}
      size="sm"
      hideClose
      dismissible={!(phase.kind === "confirm" && phase.attempt.state === "sharing")}
      footer={
        // The footer sits outside the sheet's gliding body, so it glides between one and two buttons itself.
        <Swap id={phase.kind}>
          <div className="flex flex-col gap-2">{actions}</div>
        </Swap>
      }
    >
      {/* Each phase crossfades into the next while the sheet glides to its height. */}
      <Swap id={phase.kind} resize={false}>
        <div className="mx-auto max-w-[500px] py-4 text-center">{content}</div>
      </Swap>
    </Sheet>
  );
}

function Identity({ preview }: { preview: InvitePreview }) {
  const contact = contactInfo(preview);
  return (
    <div className="flex flex-col items-center gap-2">
      <Avatar src={avatarUrl(preview)} name={hasName(preview) ? (preview.firstName ?? preview.username) : "?"} size={72} decorative />
      <p className="text-headline text-text">{inviterName(preview)}</p>
      {contact && <p className="text-subheadline text-text-3">{contact}</p>}
    </div>
  );
}

function Message({ icon: Icon, title, body }: { icon: LucideIcon; title: string; body: string }) {
  return (
    <div className="flex flex-col items-center gap-3 pt-6">
      <Icon className="size-10 text-text-3" aria-hidden />
      <h3 className="text-title font-bold text-text">{title}</h3>
      <p className="text-body text-text-2">{body}</p>
    </div>
  );
}
