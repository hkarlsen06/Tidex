import { api } from "@convex/_generated/api";
import { useAction } from "convex/react";
import { ChevronLeft, CircleCheck } from "lucide-react";
import { type FormEvent, useEffect, useId, useState } from "react";
import { t } from "@/i18n";
import { askForNotifications } from "@/features/push";
import { useOffline } from "@/data/connection";
import { errorMessage } from "@/data/errors";
import { useViewer } from "@/data/viewer";
import { Avatar } from "@/ui/Avatar";
import { Button } from "@/ui/Button";
import { Collapse } from "@/ui/Collapse";
import { ListRow, ListSection, ToggleRow } from "@/ui/List";
import { Sheet } from "@/ui/Sheet";
import { Spinner } from "@/ui/Spinner";
import { Swap } from "@/ui/Swap";
import { useFriendWrites } from "./data";
import { useHiddenOutgoing } from "./localPrefs";
import { avatarUrl, type Bootstrap, contactInfo, displayName, type Friend, shareFailureMessage } from "./model";

const NAME_WAIT_MS = 4000;

/**
 * Adds a friend by email or username (AddFriendSheet). Adding shares the viewer's shifts at
 * once; there is no request to accept. Hidden and blocked people sit one step further in.
 */
export function AddFriendSheet({
  open,
  onOpenChange,
  bootstrap,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  bootstrap: Bootstrap | undefined;
}) {
  const [page, setPage] = useState<"add" | "hidden">("add");
  const [addedName, setAddedName] = useState<string | null>(null);

  const close = (next: boolean) => {
    onOpenChange(next);
    if (!next) {
      setPage("add");
      setAddedName(null);
    }
  };

  return (
    <Sheet
      open={open}
      onOpenChange={close}
      title={page === "hidden" ? t("sharing.hiddenAndBlocked") : t("sharing.addFriend")}
      size="sm"
      hideClose={addedName !== null}
    >
      {/* The steps crossfade while the sheet glides to each one's height. */}
      <Swap id={page === "hidden" ? "hidden" : addedName !== null ? "shared" : "add"} resize={false}>
        {page === "hidden" ? (
          <HiddenAndBlocked bootstrap={bootstrap} onBack={() => setPage("add")} />
        ) : addedName !== null ? (
          <SharingStarted name={addedName} onDone={() => close(false)} />
        ) : (
          <AddForm bootstrap={bootstrap} onAdded={setAddedName} onShowHidden={() => setPage("hidden")} />
        )}
      </Swap>
    </Sheet>
  );
}

function AddForm({
  bootstrap,
  onAdded,
  onShowHidden,
}: {
  bootstrap: Bootstrap | undefined;
  onAdded: (name: string) => void;
  onShowHidden: () => void;
}) {
  const viewer = useViewer();
  const createShare = useAction(api.sharing.createShare);
  const { hiddenIds } = useHiddenOutgoing(viewer.id);
  const [identifier, setIdentifier] = useState("");
  const [showEarnings, setShowEarnings] = useState(false);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Set once the server started the share, until the live list names the new friend. */
  const [started, setStarted] = useState<{ before: Set<string>; identifier: string } | null>(null);

  const offline = useOffline();
  const description = useId();
  const trimmed = identifier.trim();
  const hasHiddenOrBlocked =
    !!bootstrap &&
    (bootstrap.blockedFriends.length > 0 || bootstrap.friends.some((f) => isHiddenInList(f, hiddenIds)));

  // The confirmation names the person as the server knows them, like the reconcile on iOS.
  useEffect(() => {
    if (!started) return;
    const added = bootstrap?.friends.find((f) => f.iShareWith && !started.before.has(f.id));
    if (added) return onAdded(displayName(added));
    const timer = setTimeout(() => onAdded(started.identifier), NAME_WAIT_MS);
    return () => clearTimeout(timer);
  }, [started, bootstrap, onAdded]);

  async function add(event?: FormEvent) {
    event?.preventDefault();
    if (!trimmed || adding || offline) return;
    setAdding(true);
    setError(null);
    const before = new Set(bootstrap?.friends.filter((f) => f.iShareWith).map((f) => f.id));
    try {
      // Replies to the share arrive as pushes, so this is when iOS asks for permission. The click must still be fresh.
      askForNotifications();
      const result = await createShare({ identifier: trimmed, show_earnings: showEarnings });
      if (!result.success) {
        setError(shareFailureMessage(result.code));
        setAdding(false);
        return;
      }
      setStarted({ before, identifier: trimmed });
    } catch (e) {
      setError(errorMessage(e, "sharing.error.addFriend"));
      setAdding(false);
    }
  }

  return (
    <form onSubmit={add} className="pt-2">
      <ListSection className="mb-0">
        {/* A plain row like the iOS form's text field, not a boxed field inside the card. */}
        <input
          aria-label={t("sharing.emailOrUsername")}
          placeholder={t("sharing.emailOrUsername")}
          value={identifier}
          onChange={(e) => {
            setIdentifier(e.target.value);
            setError(null);
          }}
          autoCapitalize="none"
          autoCorrect="off"
          autoComplete="off"
          spellCheck={false}
          enterKeyHint="done"
          autoFocus
          disabled={adding || offline}
          aria-invalid={error ? true : undefined}
          aria-describedby={description}
          className="block min-h-12 w-full rounded-t-lg bg-transparent px-4 py-3 text-body text-text transition-[box-shadow,opacity] outline-hidden placeholder:text-text-3 focus:ring-2 focus:ring-focus focus:ring-inset disabled:opacity-60 aria-invalid:ring-2 aria-invalid:ring-danger aria-invalid:ring-inset"
        />
        <ToggleRow title={t("sharing.showEarnings")} checked={showEarnings} onCheckedChange={setShowEarnings} disabled={adding || offline} />
      </ListSection>
      {/* The section's footer, written out so the error above its note can open and close. */}
      <div id={description} className="mt-2 mb-6 px-4 text-footnote wrap-anywhere text-text-3">
        <Collapse open={error !== null}>
          <span className="block pb-1 text-danger" role="alert">
            {error}
          </span>
        </Collapse>
        <p>
          {offline
            ? t("sharing.offline.addFriendUnavailable")
            : t(showEarnings ? "sharing.addFriend.sharesRightAwayWithEarnings" : "sharing.addFriend.sharesRightAway")}
        </p>
      </div>

      <Collapse open={hasHiddenOrBlocked}>
        <ListSection>
          <ListRow title={t("sharing.hiddenAndBlocked")} onClick={onShowHidden} chevron />
        </ListSection>
      </Collapse>

      <Button type="submit" block loading={adding} disabled={!trimmed || offline}>
        {t("sharing.add")}
      </Button>
    </form>
  );
}

/** Whether the friend is kept out of the list: server-hidden incoming, or locally hidden outgoing. */
export function isHiddenInList(friend: Friend, hiddenOutgoing: readonly string[]) {
  return friend.sharesWithMe ? friend.sharesWithMe.hidden : hiddenOutgoing.includes(friend.id);
}

function SharingStarted({ name, onDone }: { name: string; onDone: () => void }) {
  return (
    <div className="flex flex-col items-center gap-2 pt-4 text-center" role="status">
      <CircleCheck className="size-10 animate-pop-in text-success" aria-hidden />
      <p className="text-headline font-semibold text-text">{t("sharing.sharedWith", name)}</p>
      <p className="text-subheadline text-text-2">{t("sharing.askedToShareBack")}</p>
      <Button className="mt-6" block onClick={onDone}>
        {t("common.done")}
      </Button>
    </div>
  );
}

function HiddenAndBlocked({ bootstrap, onBack }: { bootstrap: Bootstrap | undefined; onBack: () => void }) {
  const viewer = useViewer();
  const writes = useFriendWrites();
  const { hiddenIds, setHidden } = useHiddenOutgoing(viewer.id);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const collator = new Intl.Collator(undefined, { sensitivity: "base" });
  const hidden = (bootstrap?.friends ?? [])
    .filter((f) => isHiddenInList(f, hiddenIds))
    .sort((a, b) => collator.compare(displayName(a), displayName(b)));
  const blocked = bootstrap?.blockedFriends ?? [];

  async function run(friendId: string, action: () => Promise<unknown>) {
    setBusy(friendId);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(errorMessage(e, "sharing.error.updateSettings"));
    } finally {
      setBusy(null);
    }
  }

  // Like iOS, the page closes itself once nobody is left on it.
  const empty = !!bootstrap && hidden.length === 0 && blocked.length === 0;
  useEffect(() => {
    if (empty) onBack();
  }, [empty, onBack]);

  const show = (friend: Friend) =>
    friend.sharesWithMe ? run(friend.id, () => writes.setHidden(friend.id, false)) : setHidden(friend.id, false);

  return (
    <div className="pt-1">
      <button type="button" onClick={onBack} className="-ms-2 mb-2 inline-flex min-h-11 items-center gap-0.5 rounded-full pe-3 text-body text-link transition-opacity active:opacity-60">
        <ChevronLeft className="size-6 rtl:-scale-x-100" aria-hidden />
        {t("sharing.addFriend")}
      </button>
      <Collapse open={error !== null}>
        <p className="pb-3 text-footnote text-danger" role="alert">
          {error}
        </p>
      </Collapse>
      {hidden.length > 0 && (
        <ListSection header={t("sharing.hidden")} footer={t("sharing.hidden.description")}>
          {hidden.map((friend) => (
            <PersonRow key={friend.id} friend={friend} action={t("sharing.hidden.show")} busy={busy === friend.id} disabled={busy !== null} onAction={() => show(friend)} />
          ))}
        </ListSection>
      )}
      {blocked.length > 0 && (
        <ListSection header={t("sharing.blockedUsers.title")} footer={t("sharing.blockedUsers.description")}>
          {blocked.map((friend) => (
            <PersonRow
              key={friend.id}
              friend={friend}
              action={t("sharing.unblock")}
              busy={busy === friend.id}
              disabled={busy !== null}
              onAction={() => run(friend.id, () => writes.unblock(friend.id))}
            />
          ))}
        </ListSection>
      )}
    </div>
  );
}

function PersonRow({
  friend,
  action,
  busy,
  disabled,
  onAction,
}: {
  friend: Friend;
  action: string;
  busy: boolean;
  disabled: boolean;
  onAction: () => void;
}) {
  const name = displayName(friend);
  const contact = contactInfo(friend);
  return (
    <div className="flex min-h-14 items-center gap-3 px-4 py-2">
      <Avatar src={avatarUrl(friend)} name={friend.firstName ?? friend.username ?? friend.email} size={40} decorative />
      <div className="min-w-0 flex-1">
        <p className="user-label truncate text-body font-medium text-text">{name}</p>
        {contact && <p className="user-label truncate text-footnote text-text-3">{contact}</p>}
      </div>
      {busy ? (
        <span className="grid min-h-11 animate-fade-in place-items-center px-3">
          <Spinner />
        </span>
      ) : (
        <button
          type="button"
          onClick={onAction}
          disabled={disabled}
          aria-label={`${action}, ${name}`}
          className="min-h-11 rounded-full px-3 text-callout font-semibold text-link transition-opacity enabled:active:opacity-60 disabled:opacity-50"
        >
          {action}
        </button>
      )}
    </div>
  );
}
