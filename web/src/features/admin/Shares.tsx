import { api } from "@convex/_generated/api";
import { useSearch } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { Plus, Share2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/ui/Button";
import { cn } from "@/ui/cn";
import { confirm } from "@/ui/Confirm";
import { EmptyState } from "@/ui/EmptyState";
import { ToggleRow } from "@/ui/List";
import { Sheet, SheetActions } from "@/ui/Sheet";
import { toast } from "@/ui/Toast";
import { type AdminShare, type AdminUser, adminError, blank, ensureSuccess, number, relativeTime } from "./api";
import { Badge, type Column, CountLine, DataTable, ErrorNote, LoadingRows, oneLine, SearchField, UserLabel } from "./components";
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
  const page = useQuery(api.admin.shares, { page: 1, page_size: 100, ...(query ? { search: query } : {}) });
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<AdminShare | null>(null);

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
        <Button onClick={() => setCreating(true)}>
          <Plus className="size-5" aria-hidden /> New share
        </Button>
      </div>
      <CountLine>{page ? `${number(page.totalCount)} shares` : ""}</CountLine>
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
          onOpen={setEditing}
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
      {creating && <CreateShare onClose={() => setCreating(false)} />}
      {editing && <EditShare share={(page?.shares ?? []).find((s) => s.id === editing.id) ?? editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function PickedUser({ title, hint, user, other, onPick }: { title: string; hint: string; user: AdminUser | null; other: AdminUser | null; onPick: (user: AdminUser | null) => void }) {
  return (
    <div className="mb-5">
      <h3 className="mb-1.5 text-footnote font-medium text-text-2 uppercase">{title}</h3>
      {user ? (
        <div className="flex items-center justify-between gap-3 rounded-lg bg-surface-2 px-3 py-2">
          <UserLabel user={user} />
          <button type="button" aria-label={`Change ${title.toLowerCase()}`} onClick={() => onPick(null)} className="grid size-11 shrink-0 place-items-center rounded-full text-text-3 hover:bg-surface">
            <X className="size-5" aria-hidden />
          </button>
        </div>
      ) : (
        <UserSearch label={`Search ${title.toLowerCase()}`} excluding={other ? [other.id] : []} onSelect={onPick} />
      )}
      <p className="mt-1.5 text-footnote text-text-3">{hint}</p>
    </div>
  );
}

function CreateShare({ onClose }: { onClose: () => void }) {
  const create = useMutation(api.admin.createShare);
  const [owner, setOwner] = useState<AdminUser | null>(null);
  const [viewer, setViewer] = useState<AdminUser | null>(null);
  const [showEarnings, setShowEarnings] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
      open
      onOpenChange={(open) => !open && onClose()}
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
      {error && <ErrorNote message={error} />}
    </Sheet>
  );
}

function EditShare({ share, onClose }: { share: AdminShare; onClose: () => void }) {
  const update = useMutation(api.admin.updateShare);
  const remove = useMutation(api.admin.deleteShare);
  const [showEarnings, setShowEarnings] = useState(share.showEarnings);
  const [blocked, setBlocked] = useState(share.blocked);
  const [muted, setMuted] = useState(share.muted);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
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
      open
      onOpenChange={(open) => !open && onClose()}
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
      {error && (
        <div className="mt-3">
          <ErrorNote message={error} />
        </div>
      )}
    </Sheet>
  );
}

