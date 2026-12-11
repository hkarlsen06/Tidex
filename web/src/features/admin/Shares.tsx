import { api } from "@convex/_generated/api";
import { useSearch } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { Plus, Share2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/ui/Button";
import { cn } from "@/ui/cn";
import { confirm } from "@/ui/Confirm";
import { EmptyState } from "@/ui/EmptyState";
import { ToggleRow } from "@/ui/List";
import { Sheet, SheetActions } from "@/ui/Sheet";
import { Swap } from "@/ui/Swap";
import { toast } from "@/ui/Toast";
import { type AdminShare, type AdminUser, adminError, blank, ensureSuccess, number, relativeTime } from "./api";
import { Badge, type Column, CountLine, DataTable, ErrorNote, LoadingRows, oneLine, Present, SearchField, UserLabel, useLast, useResetOn, useSheet } from "./components";
import { UserSearch } from "./UserSearch";

const ownerName = (s: AdminShare) => blank(s.ownerName) ?? s.ownerEmail ?? s.ownerId.slice(0, 8);
const viewerName = (s: AdminShare) => blank(s.viewerName) ?? s.viewerEmail ?? s.viewerId.slice(0, 8);

function ShareBadges({ share }: { share: AdminShare }) {
  return (
    <span className="flex flex-wrap gap-1">
      {share.showEarnings && <Badge tone="success">Earnings</Badge>}
      {share.blocked && <Badge tone="danger">Hidden</Badge>}
      {share.muted && <Badge tone="warning">Muted</Badge>}
    </span>
  );
}

/** AdminSharesView: every shift share, searchable, with create, edit and delete. */
export function Shares() {
  const { q } = useSearch({ from: "/_app/settings/admin/shares" });
  const [search, setSearch] = useState(q ?? "");
  const [query, setQuery] = useState(q ?? "");
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);
  const fresh = useQuery(api.admin.shares, { page: 1, page_size: 100, ...(query ? { search: query } : {}) });
  // A new search keeps the last results on screen, dimmed, until its own arrive.
  const shown = useLast(fresh && { page: fresh, query });
  const page = shown?.page;
  const stale = fresh === undefined && shown !== undefined;
  // Both sheets stay mounted after they close, so they slide away with what they showed.
  const creating = useSheet<true>();
  const editing = useSheet<AdminShare>();

  const columns: Column<AdminShare>[] = [
    { id: "owner", header: "Owner", cell: (s) => <span className={cn(oneLine, "font-medium text-text")}>{ownerName(s)}</span> },
    { id: "viewer", header: "Viewer", cell: (s) => <span className={oneLine}>{viewerName(s)}</span> },
    { id: "flags", header: "Settings", cell: (s) => <ShareBadges share={s} /> },
    { id: "created", header: "Created", cell: (s) => <span className="whitespace-nowrap text-text-2">{relativeTime(s.createdAt)}</span> },
  ];

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1 basis-60">
          <SearchField label="Search shares" placeholder="Name, email or ID" value={search} onChange={setSearch} />
        </div>
        <Button onClick={() => creating.show(true)}>
          <Plus className="size-5" aria-hidden /> New share
        </Button>
      </div>
      <CountLine>{page ? `${number(page.totalCount)} shares` : ""}</CountLine>
      <div aria-busy={stale || undefined} className={cn("transition-opacity duration-200", stale && "opacity-60 delay-300")}>
        <Swap id={shown === undefined ? "loading" : (shown.page.shares ?? []).length === 0 ? "empty" : `list-${shown.query}`}>
          <Present>
            {page === undefined ? (
              <LoadingRows />
            ) : (page.shares ?? []).length === 0 ? (
              <EmptyState icon={Share2} title="No shares" />
            ) : (
              <DataTable
                caption="Shares"
                rows={page.shares ?? []}
                rowKey={(s) => s.id}
                columns={columns}
                onOpen={editing.show}
                mobile={(s) => (
                  <span className="block space-y-1.5">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="min-w-0 text-body text-text">
                        {ownerName(s)} <span aria-label="shares with" className="text-text-3">→</span> {viewerName(s)}
                      </span>
                      <span className="shrink-0 text-caption text-text-3">{relativeTime(s.createdAt)}</span>
                    </span>
                    {(s.showEarnings || s.blocked || s.muted) && <ShareBadges share={s} />}
                  </span>
                )}
              />
            )}
          </Present>
        </Swap>
      </div>
      <CreateShare open={creating.open} opens={creating.opens} onClose={creating.hide} />
      <EditShare open={editing.open} opens={editing.opens} share={(page?.shares ?? []).find((s) => s.id === editing.value?.id) ?? editing.value} onClose={editing.hide} />
    </>
  );
}

function PickedUser({ title, hint, user, other, onPick }: { title: string; hint: string; user: AdminUser | null; other: AdminUser | null; onPick: (user: AdminUser | null) => void }) {
  // The control just used leaves with the crossfade, so focus moves to what takes its place.
  const box = useRef<HTMLDivElement>(null);
  const refocus = useRef(false);
  const pick = (next: AdminUser | null) => {
    refocus.current = true;
    onPick(next);
  };
  useEffect(() => {
    if (!refocus.current) return;
    refocus.current = false;
    const live = [...(box.current?.querySelectorAll<HTMLElement>(user ? "button" : "input") ?? [])].find((el) => !el.closest("[inert]"));
    live?.focus();
  }, [user]);
  return (
    <div ref={box} className="mb-5">
      <h3 className="mb-1.5 text-footnote font-medium text-text-2 uppercase">{title}</h3>
      {/* Picking someone crossfades the search into their card, and the sheet glides to the new height. */}
      <Swap id={user ? "picked" : "search"}>
        <Present>
          {user ? (
            <div className="flex items-center justify-between gap-3 rounded-lg bg-surface-2 px-3 py-2">
              <UserLabel user={user} />
              <button
                type="button"
                aria-label={`Change ${title.toLowerCase()}`}
                onClick={() => pick(null)}
                className="pressable grid size-11 shrink-0 place-items-center rounded-full text-text-3 hover:bg-surface active:bg-surface"
              >
                <X className="size-5" aria-hidden />
              </button>
            </div>
          ) : (
            <UserSearch label={`Search ${title.toLowerCase()}`} excluding={other ? [other.id] : []} onSelect={pick} />
          )}
        </Present>
      </Swap>
      <p className="mt-1.5 text-footnote text-text-3">{hint}</p>
    </div>
  );
}

function CreateShare({ open, opens, onClose }: { open: boolean; opens: number; onClose: () => void }) {
  const create = useMutation(api.admin.createShare);
  const [owner, setOwner] = useState<AdminUser | null>(null);
  const [viewer, setViewer] = useState<AdminUser | null>(null);
  const [showEarnings, setShowEarnings] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useResetOn(opens, () => {
    setOwner(null);
    setViewer(null);
    setShowEarnings(true);
    setSaving(false);
    setError(null);
  });

  const submit = async () => {
    if (!owner || !viewer) return;
    setSaving(true);
    setError(null);
    try {
      await ensureSuccess(create({ owner_id: owner.id, viewer_id: viewer.id, show_earnings: showEarnings }));
      toast("Share created");
      onClose();
    } catch (e) {
      setError(adminError(e));
      setSaving(false);
    }
  };

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title="New share"
      footer={
        <SheetActions onCancel={onClose} cancelDisabled={saving}>
          <Button loading={saving} disabled={!owner || !viewer} onClick={submit}>
            Create
          </Button>
        </SheetActions>
      }
    >
      <PickedUser title="Owner" hint="The person whose shifts are shared." user={owner} other={viewer} onPick={setOwner} />
      <PickedUser title="Viewer" hint="The person who sees the owner's shifts." user={viewer} other={owner} onPick={setViewer} />
      <div className="overflow-hidden rounded-lg bg-surface">
        <ToggleRow title="Show earnings" checked={showEarnings} onCheckedChange={setShowEarnings} />
      </div>
      <ErrorNote message={error} className="pt-3" />
    </Sheet>
  );
}

function EditShare({ share, open, opens, onClose }: { share: AdminShare | null; open: boolean; opens: number; onClose: () => void }) {
  const update = useMutation(api.admin.updateShare);
  const remove = useMutation(api.admin.deleteShare);
  const [showEarnings, setShowEarnings] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [muted, setMuted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useResetOn(opens, () => {
    setShowEarnings(share?.showEarnings ?? false);
    setBlocked(share?.blocked ?? false);
    setMuted(share?.muted ?? false);
    setSaving(false);
    setError(null);
  });
  // The same Sheet closed until the first share is picked, so that opening slides in like the rest.
  if (!share) return <Sheet open={false} onOpenChange={onClose} title="Edit share" />;
  const changed = showEarnings !== share.showEarnings || blocked !== share.blocked || muted !== share.muted;

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await ensureSuccess(update({ share_id: share.id, show_earnings: showEarnings, blocked, muted }));
      toast("Share saved");
      onClose();
    } catch (e) {
      setError(adminError(e));
      setSaving(false);
    }
  };

  const del = async () => {
    const ok = await confirm({
      title: "Delete this share?",
      message: `${viewerName(share)} will no longer see ${ownerName(share)}'s shifts.`,
      confirmLabel: "Delete",
      destructive: true,
    });
    if (!ok) return;
    try {
      await ensureSuccess(remove({ share_id: share.id }));
      onClose();
    } catch (e) {
      setError(adminError(e));
    }
  };

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title="Edit share"
      footer={
        <>
          <SheetActions onCancel={onClose} cancelDisabled={saving}>
            <Button loading={saving} disabled={!changed} onClick={save}>
              Save
            </Button>
          </SheetActions>
          <Button block variant="destructive" onClick={del}>
            Delete share
          </Button>
        </>
      }
    >
      <dl className="mb-1 overflow-hidden rounded-lg bg-surface [&>div:not(:last-child)]:border-b [&>div:not(:last-child)]:border-separator">
        <div className="flex justify-between gap-4 px-4 py-3">
          <dt className="text-body text-text">Owner</dt>
          <dd className="min-w-0 truncate text-body text-text-2">{ownerName(share)}</dd>
        </div>
        <div className="flex justify-between gap-4 px-4 py-3">
          <dt className="text-body text-text">Viewer</dt>
          <dd className="min-w-0 truncate text-body text-text-2">{viewerName(share)}</dd>
        </div>
      </dl>
      <p className="mb-5 px-1 text-footnote text-text-3">To change who is in the share, delete it and create a new one.</p>
      <div className="overflow-hidden rounded-lg bg-surface [&>*:not(:last-child)]:border-b [&>*:not(:last-child)]:border-separator">
        <ToggleRow title="Show earnings" checked={showEarnings} onCheckedChange={setShowEarnings} />
        <ToggleRow title="Hidden" checked={blocked} onCheckedChange={setBlocked} />
        <ToggleRow title="Muted" checked={muted} onCheckedChange={setMuted} />
      </div>
      <ErrorNote message={error} className="pt-3" />
    </Sheet>
  );
}

