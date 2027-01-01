import { type ReactNode, useCallback, useRef, useState } from "react";
import { t } from "@/i18n";
import { Button } from "@/ui/Button";
import { Sheet } from "@/ui/Sheet";
import type { IdTable, Row, WriteResult } from "./writes";

export type ConflictField = { label: ReactNode; yours: ReactNode; saved: ReactNode };

export type ConflictRequest<T extends IdTable> = {
  /** The server's row from the conflict reply, null when it was deleted. */
  saved: Row<T> | null;
  /** What to compare, as label + both values. Shows the generic text when empty. */
  fields?: (saved: Row<T>) => ConflictField[];
  /** Saves the person's change again against the server's revision; `saved` is the server's row. */
  retry: (revision: number, saved: Row<T>) => Promise<WriteResult<T>>;
};

export type ConflictOutcome<T extends IdTable> =
  /** The retry ran. Its result can still be an error (or, rarely, another conflict). */
  | { choice: "yours"; result: WriteResult<T> }
  /** The person kept the saved version; `row` is null when it was deleted. */
  | { choice: "saved"; row: Row<T> | null };

type Pending<T extends IdTable> = ConflictRequest<T> & { resolve: (outcome: ConflictOutcome<T>) => void };

/**
 * Shows a save conflict and lets the person keep their version (saved again over the
 * server's) or take the saved one. Never overwrites silently.
 *
 *   const conflicts = useConflictSheet<"jobs">()
 *   const result = await writes.update(job, set)
 *   if (result.status === "conflict") {
 *     const outcome = await conflicts.resolve({ saved: result.row, retry: (revision) => writes.update({ id: job.id, revision }, set) })
 *   }
 *   return <>{conflicts.sheet}...</>
 */
export function useConflictSheet<T extends IdTable>() {
  const [pending, setPending] = useState<Pending<T> | null>(null);
  const [busy, setBusy] = useState(false);
  const pendingRef = useRef(pending);
  pendingRef.current = pending;

  const resolve = useCallback(
    (request: ConflictRequest<T>) =>
      new Promise<ConflictOutcome<T>>((done) => {
        pendingRef.current?.resolve({ choice: "saved", row: pendingRef.current.saved });
        setPending({ ...request, resolve: done });
      }),
    [],
  );

  const finish = (outcome: ConflictOutcome<T>) => {
    pending?.resolve(outcome);
    setPending(null);
  };

  const keepYours = async () => {
    if (!pending?.saved) return;
    setBusy(true);
    const result = await pending.retry(pending.saved.revision, pending.saved);
    setBusy(false);
    if (result.status === "conflict") {
      setPending({ ...pending, saved: result.row });
      return;
    }
    finish({ choice: "yours", result });
  };

  const saved = pending?.saved ?? null;
  const fields = saved && pending?.fields ? pending.fields(saved) : [];

  const sheet = (
    <Sheet
      open={pending !== null}
      dismissible={!busy}
      hideClose={busy}
      onOpenChange={(open) => !open && finish({ choice: "saved", row: saved })}
      title={t("web.conflict.title")}
      description={saved ? t("syncConflicts.intro") : t("web.conflict.deleted")}
      footer={
        saved ? (
          <>
            <Button block loading={busy} onClick={keepYours}>
              {t("syncConflicts.keepMine")}
            </Button>
            <Button block variant="secondary" disabled={busy} onClick={() => finish({ choice: "saved", row: saved })}>
              {t("syncConflicts.useOther")}
            </Button>
          </>
        ) : (
          <Button block variant="secondary" onClick={() => finish({ choice: "saved", row: null })}>
            {t("syncConflicts.discard")}
          </Button>
        )
      }
    >
      {fields.length > 0 && (
        <div className="grid grid-cols-2 gap-3" data-testid="conflict-fields">
          <p className="label-inset-lg text-footnote font-semibold text-text-2">{t("web.conflict.yours")}</p>
          <p className="text-footnote font-semibold text-text-2">{t("web.conflict.saved")}</p>
          {fields.map((f, i) => (
            <div key={i} className="col-span-2 grid grid-cols-2 gap-3 rounded-lg bg-surface p-3">
              <p className="col-span-2 text-footnote text-text-3">{f.label}</p>
              <p className="text-body break-words text-text">{f.yours}</p>
              <p className="text-body break-words text-text">{f.saved}</p>
            </div>
          ))}
        </div>
      )}
    </Sheet>
  );

  return { resolve, sheet };
}
