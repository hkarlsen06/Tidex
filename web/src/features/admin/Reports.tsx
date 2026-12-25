import { api } from "@convex/_generated/api";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { Bell, Flag, Trash2, UserRound, UserRoundX } from "lucide-react";
import { useEffect, useState } from "react";
import { Avatar } from "@/ui/Avatar";
import { Button } from "@/ui/Button";
import { Collapse } from "@/ui/Collapse";
import { confirm } from "@/ui/Confirm";
import { EmptyState } from "@/ui/EmptyState";
import { ListRow, ListSection } from "@/ui/List";
import { Select } from "@/ui/Select";
import { Swap } from "@/ui/Swap";
import { toast } from "@/ui/Toast";
import { cn } from "@/ui/cn";
import { adminError, type AdminReport, type AdminReportStatus, type AdminUser, blank, dateTimeText, ensureSuccess, humanize, relativeTime, userDisplayName, useRead } from "./api";
import { Badge, BackButton, type Column, CountLine, DataTable, Fact, FactGroup, LoadingRows, oneLine, Pane, Present, TextArea, type Tone } from "./components";
import { useLast } from "@/ui/useLast";
import { canToggleBan, useUserActions } from "./userActions";

const STATUSES: { value: AdminReportStatus; label: string; tone: Tone }[] = [
  { value: "open", label: "Open", tone: "warning" },
  { value: "in_review", label: "In review", tone: "brand" },
  { value: "actioned", label: "Actioned", tone: "success" },
  { value: "dismissed", label: "Dismissed", tone: "muted" },
];
const statusOf = (s: AdminReportStatus) => STATUSES.find((x) => x.value === s)!;
const reporterName = (r: AdminReport) => userDisplayName({ name: r.reporterName, email: r.reporterEmail, id: r.reporterUserId });
const reportedName = (r: AdminReport) => userDisplayName({ name: r.reportedName, email: r.reportedEmail, id: r.reportedUserId });

export function Reports() {
  const { reportId } = useSearch({ from: "/_app/settings/admin/reports" });
  const navigate = useNavigate();
  const [filter, setFilter] = useState<AdminReportStatus | "all">("all");
  const fresh = useQuery(api.admin.reports, { limit: 100, ...(filter === "all" ? {} : { status: filter }) });
  // Another status keeps the last list on screen, dimmed, until its own arrives.
  const shown = useLast(fresh && { page: fresh, filter });
  const page = shown?.page;
  const stale = fresh === undefined && shown !== undefined;
  const [selectedId, setSelectedId] = useState<string | null>(reportId ?? null);
  // A report linked by id opens once, also when its push is tapped with this tab already up; later
  // visits to the tab show the list. A status filter could leave the linked report out.
  useEffect(() => {
    if (!reportId) return;
    setSelectedId(reportId);
    setFilter("all");
    void navigate({ to: "/settings/admin/reports", search: {}, replace: true });
  }, [reportId, navigate]);
  const selected = page?.reports.find((r) => r.id === selectedId) ?? null;

  if (selected) {
    return (
      <Pane id={selected.id} depth={1}>
        <ReportDetail report={selected} onBack={() => setSelectedId(null)} />
      </Pane>
    );
  }

  const columns: Column<AdminReport>[] = [
    { id: "who", header: "Report", cell: (r) => <span className={cn(oneLine, "font-medium text-text")}>{reporterName(r)} → {reportedName(r)}</span> },
    { id: "reason", header: "Reason", cell: (r) => humanize(r.reason) },
    { id: "status", header: "Status", cell: (r) => <Badge tone={statusOf(r.status).tone}>{statusOf(r.status).label}</Badge> },
    { id: "note", header: "Note", wideOnly: true, cell: (r) => <span className={cn(oneLine, "text-text-2")}>{r.note ?? "–"}</span> },
    { id: "when", header: "Reported", cell: (r) => <span className="whitespace-nowrap text-text-2">{relativeTime(r.createdAt)}</span> },
  ];

  return (
    <Pane id="" depth={0}>
      <div className="mb-4 w-full sm:w-48">
        <Select<AdminReportStatus | "all">
          label="Status"
          hideLabel
          value={filter}
          onValueChange={setFilter}
          options={[{ value: "all", label: "All" }, ...STATUSES.map((s) => ({ value: s.value, label: s.label }))]}
        />
      </div>
      <CountLine>{shown ? `${shown.page.total} ${shown.filter === "all" ? "reports" : statusOf(shown.filter).label.toLowerCase()}` : ""}</CountLine>
      <div aria-busy={stale || undefined} className={cn("transition-opacity duration-200", stale && "opacity-60 delay-300")}>
        <Swap id={shown === undefined ? "loading" : shown.page.reports.length === 0 ? "empty" : shown.filter}>
          <Present>
            {page === undefined ? (
              <LoadingRows />
            ) : page.reports.length === 0 ? (
              <EmptyState icon={Flag} title="No reports" />
            ) : (
              <DataTable
                caption="Reports"
                rows={page.reports}
                rowKey={(r) => r.id}
                columns={columns}
                onOpen={(r) => setSelectedId(r.id)}
                mobile={(r) => (
                  <span className="block space-y-1">
                    <span className="flex items-center justify-between gap-2">
                      <span className="text-body font-medium text-text">{humanize(r.reason)}</span>
                      <Badge tone={statusOf(r.status).tone}>{statusOf(r.status).label}</Badge>
                    </span>
                    <span className="line-clamp-2 text-footnote text-text-2">{reporterName(r)} → {reportedName(r)}</span>
                    {r.note && <span className="line-clamp-2 text-footnote text-text-3">{r.note}</span>}
                    <span className="block text-caption text-text-3 tabular-nums">{relativeTime(r.createdAt)}</span>
                  </span>
                )}
              />
            )}
          </Present>
        </Swap>
      </div>
    </Pane>
  );
}

function ReportDetail({ report, onBack }: { report: AdminReport; onBack: () => void }) {
  const messages = useQuery(api.admin.reportMessages, { report_id: report.id });
  const updateStatus = useMutation(api.admin.updateReportStatus);
  const deleteMessage = useMutation(api.admin.deleteMessage);
  const actions = useUserActions();
  const [status, setStatus] = useState(report.status);
  const [notes, setNotes] = useState(report.reviewerNotes ?? "");
  const [saving, setSaving] = useState(false);
  const [reported, setReported] = useState<AdminUser | null>(null);
  const lookup = useRead(api.admin.listUsers, { page: 1, per_page: 1, search: report.reportedUserId });
  const reportedUser = reported ?? lookup.data?.users.find((u) => u.id === report.reportedUserId) ?? null;
  const changed = status !== report.status || notes.trim() !== (report.reviewerNotes ?? "");
  const reportedMessage = messages?.messages.find((m) => m.id === report.messageId);

  const save = async () => {
    setSaving(true);
    try {
      await ensureSuccess(updateStatus({ report_id: report.id, status, ...(notes.trim() ? { reviewer_notes: notes.trim() } : {}) }));
      toast("Report saved");
    } catch (e) {
      toast.error(adminError(e));
    } finally {
      setSaving(false);
    }
  };

  const removeMessage = async () => {
    if (!report.messageId) return;
    const ok = await confirm({
      title: "Delete this message?",
      message: "It disappears for both users. It stays visible here, dimmed.",
      confirmLabel: "Delete message",
      destructive: true,
    });
    if (!ok) return;
    try {
      await ensureSuccess(deleteMessage({ message_id: report.messageId }));
    } catch (e) {
      toast.error(adminError(e));
    }
  };

  const avatar = messages && "reportedAvatarUrl" in messages ? messages.reportedAvatarUrl : null;
  const tone = statusOf(report.status).tone;

  return (
    <div>
      <BackButton onClick={onBack}>Reports</BackButton>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-title2 font-bold text-text">Report</h2>
        <Button loading={saving} disabled={!changed} onClick={save}>
          Save
        </Button>
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-x-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <div>
          <FactGroup title="Summary">
            <Fact label="Reason">{humanize(report.reason)}</Fact>
            <Fact label="Status"><Badge tone={tone}>{statusOf(report.status).label}</Badge></Fact>
            <Fact label="Reporter">{reporterName(report)}</Fact>
            <Fact label="Reported">{reportedName(report)}</Fact>
            <Fact label="Reported at">{dateTimeText(report.createdAt)}</Fact>
            {report.reviewedAt && <Fact label="Reviewed">{dateTimeText(report.reviewedAt)}</Fact>}
          </FactGroup>

          <section className="mb-6">
            <h3 className="mb-1.5 px-4 text-footnote font-medium text-text-2 uppercase">Conversation</h3>
            <Swap id={messages === undefined ? "loading" : "loaded"} className="rounded-lg bg-surface shadow-subtle">
              <Present className="p-4">
                {messages === undefined ? (
                  <LoadingRows rows={2} />
                ) : messages.messages.length === 0 ? (
                  <p className="text-text-3">No messages</p>
                ) : (
                  <ol className="flex flex-col gap-1.5">
                    {messages.messages.map((m) => {
                      const mine = m.sender_user_id === report.reporterUserId;
                      return (
                        <li key={m.id} className={cn("flex items-end gap-2", mine ? "justify-end" : "justify-start", m.id === report.messageId && "rounded-lg bg-danger/10 p-1 ring-1 ring-danger/30 ring-inset")}>
                          {!mine && <Avatar src={avatar} name={reportedName(report)} size={28} decorative />}
                          <div className={cn(
                            "max-w-[80%] rounded-bubble px-3.5 py-2 text-subheadline wrap-anywhere transition-colors",
                            m.deleted_at ? "bg-surface-2 text-text-2" : mine ? "bg-brand text-on-brand" : "bg-surface-2 text-text",
                          )}>
                            <p className="whitespace-pre-wrap">{m.body ?? `[${humanize(m.message_type)}]`}</p>
                            {m.attachments.length > 0 && <p className="mt-1 text-caption tabular-nums">{m.attachments.length} attachment{m.attachments.length > 1 ? "s" : ""}</p>}
                            <p className={cn("mt-1 text-caption2 tabular-nums", !mine && "text-text-2")}>{dateTimeText(m.created_at)}{m.deleted_at ? " · deleted" : ""}</p>
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                )}
              </Present>
            </Swap>
          </section>

          {blank(report.note) && (
            <section className="mb-6">
              <h3 className="mb-1.5 px-4 text-footnote font-medium text-text-2 uppercase">Reporter's note</h3>
              <p className="rounded-lg bg-surface p-4 text-body whitespace-pre-wrap wrap-anywhere text-text shadow-subtle">{report.note}</p>
            </section>
          )}
        </div>

        <div>
          <ListSection header="Actions">
            {/* Offered while the conversation loads, and closes away once the message is deleted. */}
            {report.messageId && (
              <Collapse open={messages === undefined || !reportedMessage?.deleted_at} className="[--row-text-inset:3rem]">
                <ListRow title="Delete message" icon={Trash2} destructive disabled={messages === undefined} onClick={removeMessage} />
              </Collapse>
            )}
            <ListRow to="/settings/admin/broadcast" search={{ to: report.reportedUserId }} title="Send notification" icon={Bell} />
            {reportedUser && canToggleBan(reportedUser) && (
              <ListRow
                title={`${reportedUser.isBanned ? "Unban" : "Ban"} ${reportedName(report)}`}
                icon={UserRoundX}
                destructive={!reportedUser.isBanned}
                onClick={async () => setReported((await actions.toggleBan(reportedUser)) ?? reportedUser)}
              />
            )}
          </ListSection>

          <ListSection header="People">
            <ListRow to="/settings/admin/users" search={{ user: report.reportedUserId }} title={`Reported user: ${reportedName(report)}`} icon={UserRound} iconClassName="text-purple" />
            <ListRow to="/settings/admin/users" search={{ user: report.reporterUserId }} title={`Reporter: ${reporterName(report)}`} icon={UserRound} iconClassName="text-purple" />
          </ListSection>

          <section className="mb-6">
            <h3 className="mb-1.5 px-4 text-footnote font-medium text-text-2 uppercase">Review</h3>
            <div className="space-y-4 rounded-lg bg-surface p-4 shadow-subtle">
              <Select<AdminReportStatus> label="Status" value={status} onValueChange={setStatus} options={STATUSES.map((s) => ({ value: s.value, label: s.label }))} />
              <TextArea label="Reviewer notes" value={notes} onChange={setNotes} rows={4} />
            </div>
          </section>

          <FactGroup title="IDs">
            <Fact label="Reporter" mono>{report.reporterUserId}</Fact>
            <Fact label="Reported" mono>{report.reportedUserId}</Fact>
            <Fact label="Thread" mono>{report.threadId}</Fact>
            {report.messageId && <Fact label="Message" mono>{report.messageId}</Fact>}
          </FactGroup>
        </div>
      </div>
    </div>
  );
}
