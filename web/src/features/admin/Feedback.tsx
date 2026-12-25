import { api } from "@convex/_generated/api";
import { useMutation, useQuery } from "convex/react";
import { MessagesSquare } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { Avatar } from "@/ui/Avatar";
import { Button } from "@/ui/Button";
import { EmptyState } from "@/ui/EmptyState";
import { SegmentedControl } from "@/ui/SegmentedControl";
import { Swap } from "@/ui/Swap";
import { toast } from "@/ui/Toast";
import { useRowMotion } from "@/ui/rowMotion";
import { type AdminFeedback, adminError, blank, dateTimeText, ensureSuccess, relativeTime } from "./api";
import { Badge, BackButton, ErrorNote, fittedSegments, LoadingRows, Present, SplitView, TextArea } from "./components";

type Show = "unanswered" | "answered" | "all";

const sender = (f: AdminFeedback) => blank(f.userName) ?? f.userEmail;
const answered = (f: AdminFeedback) => blank(f.response) !== null;

/** AdminFeedbackView: the inbox, live, with a reply form. */
export function FeedbackInbox() {
  const page = useQuery(api.admin.feedback, { limit: 100 });
  const [show, setShow] = useState<Show>("unanswered");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const items = (page?.feedback ?? []).filter((f) => show === "all" || (show === "answered") === answered(f));
  const selected = page?.feedback.find((f) => f.id === selectedId) ?? null;
  const rowMotion = useRowMotion();

  const list = (
    <>
      <div className="mb-3">
        <SegmentedControl
          aria-label="Show"
          className={fittedSegments}
          value={show}
          onValueChange={setShow}
          options={[
            { value: "unanswered", label: "Unanswered" },
            { value: "answered", label: "Answered" },
            { value: "all", label: "All" },
          ]}
        />
      </div>
      {/* Another filter swaps the whole list; a reply that moves an item out of it slides that row away. */}
      <Swap id={page === undefined ? "loading" : items.length === 0 ? `empty-${show}` : show}>
        <Present>
          {page === undefined ? (
            <LoadingRows />
          ) : items.length === 0 ? (
            <EmptyState icon={MessagesSquare} title={show === "unanswered" ? "All caught up" : "No feedback"} />
          ) : (
            <ul aria-label="Feedback" className="grouped-separators overflow-hidden rounded-lg bg-surface shadow-subtle [--row-text-inset:4rem]">
              <AnimatePresence initial={false}>
                {items.map((f) => (
                  <motion.li key={f.id} {...rowMotion}>
                    <button
                      type="button"
                      onClick={() => setSelectedId(f.id)}
                      aria-current={f.id === selectedId || undefined}
                      className="row-interactive flex min-h-14 w-full items-start gap-3 px-4 py-3 text-start aria-[current]:bg-brand/10"
                    >
                      <Avatar src={f.userProfilePicture} name={sender(f)} size={36} decorative />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2">
                          <span className="min-w-0 flex-1 truncate text-body font-medium text-text">{sender(f)}</span>
                          {!answered(f) && <Badge tone="warning">New</Badge>}
                        </span>
                        <span className="mt-0.5 line-clamp-2 text-footnote wrap-anywhere text-text-2">{f.message}</span>
                        <span className="mt-1 block text-caption text-text-3 tabular-nums">{relativeTime(f.createdAt)}</span>
                      </span>
                    </button>
                  </motion.li>
                ))}
              </AnimatePresence>
            </ul>
          )}
        </Present>
      </Swap>
    </>
  );

  return (
    <SplitView
      list={list}
      detailKey={selected?.id ?? null}
      detail={
        selected ? (
          <FeedbackDetail key={selected.id} item={selected} onBack={() => setSelectedId(null)} />
        ) : items.length > 0 ? (
          <div className="hidden rounded-lg bg-surface shadow-subtle lg:block">
            <EmptyState icon={MessagesSquare} title="Pick a message" />
          </div>
        ) : null
      }
    />
  );
}

function FeedbackDetail({ item, onBack }: { item: AdminFeedback; onBack: () => void }) {
  const respond = useMutation(api.admin.respondFeedback);
  const [reply, setReply] = useState(item.response ?? "");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const replied = answered(item);

  const send = async () => {
    setSending(true);
    setError(null);
    try {
      await ensureSuccess(respond({ feedback_id: item.id, response: reply.trim() }));
      toast("Reply sent");
    } catch (e) {
      setError(adminError(e));
    } finally {
      setSending(false);
    }
  };

  return (
    <div>
      <BackButton narrowOnly onClick={onBack}>Feedback</BackButton>
      <div className="mb-4 rounded-lg bg-surface p-4 wrap-anywhere shadow-subtle">
        <div className="mb-3 flex items-center gap-3">
          <Avatar src={item.userProfilePicture} name={sender(item)} size={40} decorative />
          <div className="min-w-0">
            <p className="text-body font-semibold text-text">{sender(item)}</p>
            {sender(item) !== item.userEmail && <p className="text-footnote text-text-2">{item.userEmail}</p>}
          </div>
        </div>
        <p className="text-body whitespace-pre-wrap text-text">{item.message}</p>
        <p className="mt-3 text-caption text-text-3 tabular-nums">{dateTimeText(item.createdAt)}</p>
      </div>
      <div className="rounded-lg bg-surface p-4 shadow-subtle">
        <TextArea
          label="Write a reply"
          value={reply}
          onChange={setReply}
          rows={4}
          hint={
            replied
              ? `Replied ${relativeTime(item.respondedAt)}. Sending again replaces it without a new notification.`
              : "The user gets a push notification with your reply."
          }
        />
        <ErrorNote message={error} className="pt-3" />
        <Button className="mt-4" block loading={sending} disabled={reply.trim() === ""} onClick={send}>
          Send
        </Button>
      </div>
    </div>
  );
}
