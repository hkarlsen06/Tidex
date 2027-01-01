import { type CustomPauseWindows, type CustomSupplementsData, normalizeCustomPauseWindows, type PricedShift } from "@payroll";
import { Menu, MenuContent, MenuItem, MenuItemIcon, MenuTrigger } from "@ui-sdk/react/menu";
import { CalendarMinus, CircleMinus, Copy, Ellipsis, ImageUp, MessageCircle, Move, NotebookText, Pause, Pencil, Repeat, Settings, Share, SlidersHorizontal, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { useRecurringShifts, useShifts } from "@/data/reads";
import { useSendShiftToChat } from "@/features/chat/useSendShiftToChat";
import { currentLocale, t } from "@/i18n";
import { Button, confirm, JobBadge, ListRow, ListSection, Money, Sheet, SheetActions, toast } from "@/ui";
import { formatDate } from "@/features/shifts/dates";
import { formatTimeRange } from "@/features/shifts/format";
import { endTimeText } from "@/features/shifts/time";
import { useJobLookup, useShiftJobs } from "@/features/shifts/jobs";
import { notesOf } from "@/features/shifts/occurrences";
import { RecurringEditorSheet } from "@/features/shifts/RecurringEditorSheet";
import { useShiftWrites } from "@/features/shifts/useShiftWrites";
import { shiftBreakdown } from "./breakdown";
import { CalendarSubscriptionRow, useCalendarSubscriptionOffer } from "./CalendarSubscriptionRow";
import { PauseWindowsEditorSheet } from "./PauseWindowsEditorSheet";
import { ShareDestinationOptions } from "./ShareDestinationSheet";
import { ShareShiftOptions } from "./ShareShiftSheet";
import { ShiftEarnings } from "./ShiftEarnings";
import { type EditDraft, draftChanged, draftChanges, draftFrom, draftSchedule } from "./editDraft";
import { ShiftEditForm } from "./ShiftEditForm";
import { ShiftTimestamps } from "./ShiftTimestamps";
import { SupplementsEditorSheet } from "./SupplementsEditorSheet";
import { cn } from "@/ui/cn";
import { Collapse } from "@/ui/Collapse";
import { popupPanel } from "@/ui/popup";
import { Swap } from "@/ui/Swap";

type Panel = null | "supplements" | "pauses" | "recurring" | "share" | "destination";

const menuItem = "flex min-h-11 cursor-default items-center gap-3 rounded-md px-3 text-body text-text outline-none transition-colors duration-100 data-highlighted:bg-text/6 active:bg-text/10";

/**
 * Details, edit, supplements and pause windows for one stored shift or recurring occurrence.
 * The parent looks `shift` up by id on each render and closes the sheet when it disappears.
 * Copy and Move run on the schedule grid, so the sheet hands them back.
 */
export function ShiftDetailsSheet({
  shift,
  open,
  onOpenChange,
  onCopy,
  onMove,
  startInEditMode = false,
}: {
  shift: PricedShift | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Copy and Move run on the schedule grid; a screen without one (Home) leaves them out and gets a plain share button (ShiftDetailsSheet without onStartShiftOperation). */
  onCopy?: (shift: PricedShift) => void;
  onMove?: (shift: PricedShift) => void;
  /** Opens on the edit form, as the day bar's and the list's Edit do. */
  startInEditMode?: boolean;
}) {
  // Keeps the last shift on screen while the sheet animates closed.
  const [shown, setShown] = useState(shift);
  if (shift && shift !== shown) setShown(shift);
  const [draft, setDraft] = useState<EditDraft | null>(null);
  const [panel, setPanel] = useState<Panel>(null);
  const [saving, setSaving] = useState(false);
  const [wasOpen, setWasOpen] = useState(open);
  const stored = useShifts();
  const patterns = useRecurringShifts();
  const jobs = useJobLookup();
  const shiftJobs = useShiftJobs(shown?.jobId ?? null);
  const writes = useShiftWrites();
  const sendToChat = useSendShiftToChat(() => onOpenChange(false));
  // iOS offers it from the details sheet, not from the one a row's Edit opens.
  const calendarOffer = useCalendarSubscriptionOffer();
  const noteOf = (priced: PricedShift) => {
    const row = priced.shift;
    if (!row.recurring_id) return stored?.find((s) => s.id === row.id)?.note ?? null;
    const pattern = patterns?.find((p) => p.id === row.recurring_id);
    return (pattern ? notesOf(pattern)[row.shift_date] : null) ?? null;
  };
  // Which showing of the sheet a write was started from. A write that ends after the sheet was closed,
  // or opened on another shift, must not close or reset what is on screen by then.
  const showing = useRef(0);
  if (open !== wasOpen) {
    showing.current += 1;
    setWasOpen(open);
    setPanel(null);
    setSaving(false);
    setDraft(open && startInEditMode && shift ? draftFrom(shift.shift, noteOf(shift)) : null);
  }
  const shownId = useRef<string | null>(null);
  shownId.current = shown?.shift.id ?? null;
  if (!shown) return writes.sheets;

  const row = shown.shift;
  const isOccurrence = Boolean(row.recurring_id);
  const storedRow = isOccurrence ? null : (stored?.find((s) => s.id === row.id) ?? null);
  const pattern = isOccurrence ? (patterns?.find((p) => p.id === row.recurring_id) ?? null) : null;
  const note = noteOf(shown);
  const currency = jobs.currency(shown.jobId);
  const job = jobs.showsJobBadge ? jobs.job(shown.jobId) : null;
  const pauseWindows = normalizeCustomPauseWindows(row.custom_pause_windows);
  const breakdown = shiftBreakdown(shown);
  const close = () => onOpenChange(false);
  const editing = draft !== null;
  const startedHere = () => {
    const key = `${showing.current}:${row.id}`;
    return () => key === `${showing.current}:${shownId.current}`;
  };

  const currentSupplements = draft?.supplements.kind === "changed" ? draft.supplements.value : (row.custom_supplements ?? null);

  async function save(next: EditDraft) {
    const schedule = draftSchedule(next);
    if (!schedule) {
      toast.error(t("shifts.save.error.invalidDate"));
      return;
    }
    const trimmed = next.note.trim() || null;
    const supplements = next.supplements.kind === "changed" ? next.supplements.value : undefined;
    const noteOnly = !draftChanged({ ...next, noteEdited: false, supplements: { kind: "unchanged" } }) && next.supplements.kind === "unchanged";

    // A second save while the first is on its way would resend the occurrence's row id, and the server
    // answers that it already has that row without taking the new values.
    if (saving) return;
    const stillHere = startedHere();
    setSaving(true);
    const ok = await writes.editShift(
      row,
      next.base,
      {
        ...schedule,
        note: trimmed,
        noteEdited: next.noteEdited,
        supplements,
        jobId: next.jobId !== next.base.jobId ? (next.jobId ?? undefined) : undefined,
      },
      draftChanges(next),
    );
    if (!stillHere()) return;
    setSaving(false);
    if (!ok) return;
    if (noteOnly && next.noteEdited) setDraft(null);
    else close();
  }

  async function saveSupplements(value: CustomSupplementsData | null) {
    setPanel(null);
    if (draft) {
      setDraft({ ...draft, supplements: { kind: "changed", value } });
      return;
    }
    await save({ ...draftFrom(row, note), supplements: { kind: "changed", value } });
  }

  async function savePauses(windows: CustomPauseWindows | null) {
    setPanel(null);
    const stillHere = startedHere();
    if ((await writes.setPauseWindows(row, windows)) && stillHere()) close();
  }

  async function remove() {
    const ok = await confirm(
      isOccurrence
        ? { title: t("shifts.excludeConfirmTitle"), message: t("shifts.excludeConfirmMessage"), confirmLabel: t("shifts.excludeButton"), destructive: true }
        : { title: t("shifts.deleteConfirmTitle"), message: t("shifts.deleteConfirmMessage"), confirmLabel: t("common.delete"), destructive: true },
    );
    const stillHere = startedHere();
    if (ok && (await writes.deleteShifts([row])) && stillHere()) close();
  }

  async function stopAfter() {
    const date = formatDate(row.shift_date, { dateStyle: "long" });
    const ok = await confirm({
      title: t("shifts.recurring.stopAfterDateConfirmTitle"),
      message: t("shifts.recurring.stopAfterDateConfirmMessage", date),
      confirmLabel: t("shifts.recurring.stopAfterDateButton"),
      destructive: true,
    });
    const stillHere = startedHere();
    if (ok && row.recurring_id && (await writes.stopAfter(row.recurring_id, row.shift_date)) && stillHere()) close();
  }

  const header = (
    <div className="flex flex-col gap-2.5 rounded-2xl bg-surface p-4 shadow-subtle" data-testid="shift-details-header">
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5">
        <p className="text-subheadline text-pretty text-text-2">
          {formatDate(row.shift_date, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
        </p>
        {job && (
          <JobBadge color={job.color ?? null} size="small" className="max-w-full wrap-anywhere">
            {job.name}
          </JobBadge>
        )}
      </div>
      <p className="text-title font-semibold tracking-tight tabular-nums text-text" dir="ltr">
        {formatTimeRange(row.start_time, row.end_time)}
      </p>
      <p className="tabular-nums flex flex-wrap items-center gap-x-3 gap-y-1 text-footnote text-text-2">
        <span>
          {new Intl.NumberFormat(currentLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(shown.computed.paidHours)}{" "}
          {t("common.hours")}
        </span>
        {isOccurrence && (
          <span className="flex items-center gap-1">
            <Repeat className="size-3.5" aria-hidden />
            {t("shifts.recurringShift")}
          </span>
        )}
      </p>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-t border-separator pt-3">
        <span className="text-subheadline text-text-2">{t(breakdown.headline.net ? "shifts.netPay" : "shifts.grossPay")}</span>
        <Money amount={breakdown.headline.amount} currency={currency} className="ms-auto text-large-title font-bold tracking-tight text-text" />
      </div>
    </div>
  );

  // Pulled in by half an icon button's padding, so the first icon sits under the sheet's title.
  const toolbar = (
    <div className="label-inset-lg -ms-3 -me-3 -mb-3 flex items-center gap-1">
      <Button variant="icon" aria-label={t("shifts.editButton")} onClick={() => setDraft(draftFrom(row, note))}>
        <Pencil className="size-5" aria-hidden />
      </Button>
      {!(onCopy || onMove) && (
        <Button variant="icon" aria-label={t("shifts.shareTitle")} onClick={() => setPanel("destination")}>
          <Share className="size-5" aria-hidden />
        </Button>
      )}
      {(onCopy || onMove) && (
      <Menu>
        <MenuTrigger
          aria-label={t("shifts.details.more")}
          className="press-control grid size-11 place-items-center rounded-full text-text-2 hover:bg-surface-2 data-open:bg-surface-2"
        >
          <Ellipsis className="size-5" aria-hidden />
        </MenuTrigger>
        <MenuContent align="start" className={cn(popupPanel, "min-w-56")}>
          <MenuItem className={menuItem} onSelect={() => setPanel("share")}>
            <MenuItemIcon>
              <ImageUp className="size-5 text-text-2" aria-hidden />
            </MenuItemIcon>
            {t("shifts.share_as_image")}
          </MenuItem>
          {onCopy && (
            <MenuItem className={menuItem} onSelect={() => onCopy(shown)}>
              <MenuItemIcon>
                <Copy className="size-5 text-text-2" aria-hidden />
              </MenuItemIcon>
              {t("common.copy")}
            </MenuItem>
          )}
          <MenuItem className={menuItem} onSelect={() => sendToChat.open(shown)}>
            <MenuItemIcon>
              <MessageCircle className="size-5 text-text-2" aria-hidden />
            </MenuItemIcon>
            {t("friends.chat.send_to_chat")}
          </MenuItem>
          {onMove && !isOccurrence && (
            <MenuItem className={menuItem} onSelect={() => onMove(shown)}>
              <MenuItemIcon>
                <Move className="size-5 text-text-2" aria-hidden />
              </MenuItemIcon>
              {t("shifts.move")}
            </MenuItem>
          )}
        </MenuContent>
      </Menu>
      )}
      <Button variant="icon" className="ms-auto text-danger hover:bg-danger/10" aria-label={isOccurrence ? t("shifts.excludeButton") : t("shifts.deleteButton")} onClick={remove}>
        {isOccurrence ? <CircleMinus className="size-5" aria-hidden /> : <Trash2 className="size-5" aria-hidden />}
      </Button>
    </div>
  );

  const deductedMinutes = Math.round(shown.computed.breakAudit.deductedHours * 60);
  const appliedWindows =
    shown.computed.breakAudit.source === "custom_pause_windows" && shown.computed.breakAudit.appliedPauseWindows?.length
      ? shown.computed.breakAudit.appliedPauseWindows
      : (pauseWindows?.windows ?? []);

  const view = (
    <div className="flex flex-col gap-6">
      {toolbar}
      {header}
      <ListSection className="mb-0">
        <ListRow
          icon={NotebookText}
          iconClassName="text-text-2"
          title={note ?? <span className="text-text-2">{t("shifts.details.note.placeholder")}</span>}
          onClick={() => setDraft(draftFrom(row, note))}
          chevron
        />
      </ListSection>
      <ShiftEarnings priced={shown} currency={currency} customized={row.custom_supplements != null} />
      <ListSection className="mb-0">
        <ListRow
          icon={Pause}
          iconClassName="text-text-2"
          title={t("shifts.details.breakRow")}
          subtitle={
            appliedWindows.length > 0
              ? new Intl.ListFormat(currentLocale(), { type: "conjunction", style: "narrow" }).format(appliedWindows.map((w) => `${w.start} – ${endTimeText(w.end)}`))
              : pauseWindows
                ? t("shifts.pause.section.editWindows")
                : t("shifts.pause.section.addExactWindows")
          }
          value={deductedMinutes > 0 ? `${deductedMinutes} ${t("common.min.short")}` : undefined}
          onClick={() => setPanel("pauses")}
          disabled={saving}
          chevron
        />
        <ListRow
          icon={SlidersHorizontal}
          iconClassName="text-text-2"
          title={t("settings.pay.editor.supplementsTitle")}
          onClick={() => setPanel("supplements")}
          disabled={saving}
          chevron
        />
        {shown.jobId && (
          <ListRow icon={Settings} iconClassName="text-text-2" title={t("settings.pay.review.open")} to="/settings/jobs/$jobId" params={{ jobId: shown.jobId }} search={{ date: row.shift_date }} />
        )}
        {pattern && (
          <ListRow icon={Repeat} iconClassName="text-text-2" title={t("shifts.recurring.manageButton")} onClick={() => setPanel("recurring")} chevron />
        )}
        <Collapse open={calendarOffer !== null && !startInEditMode}>{calendarOffer && <CalendarSubscriptionRow offer={calendarOffer} />}</Collapse>
      </ListSection>
      {pattern && (
        <Button variant="secondary" block onClick={stopAfter}>
          <CalendarMinus className="size-5" aria-hidden />
          {t("shifts.recurring.stopAfterDateButton")}
        </Button>
      )}
      {storedRow && <ShiftTimestamps createdAt={storedRow.created_at ?? null} updatedAt={storedRow.updated_at} />}
    </div>
  );

  const canSave = draft !== null && draftSchedule(draft) !== null && draftChanged(draft) && !saving;

  return (
    <>
      <Sheet
        open={open}
        onOpenChange={onOpenChange}
        title={editing ? t("shifts.editTitle") : t("shifts.detailsTitle")}
        dismissible={!(draft && draftChanged(draft))}
        size="md"
        footer={
          editing ? (
            <SheetActions onCancel={() => setDraft(null)} cancelDisabled={saving}>
              <Button disabled={!canSave} loading={saving} onClick={() => draft && save(draft)}>
                {t("common.save")}
              </Button>
            </SheetActions>
          ) : undefined
        }
      >
        {/* The sheet glides to the new height while the details and the form crossfade. */}
        <Swap id={editing ? "edit" : "view"} resize={false}>
          {draft ? (
            <ShiftEditForm
              draft={draft}
              onChange={setDraft}
              jobs={shiftJobs}
              jobId={shown.jobId ?? null}
              hasOwnSupplements={!isOccurrence && row.custom_supplements != null}
              isOccurrence={isOccurrence}
              hasPauseWindows={pauseWindows !== null}
              onEditSupplements={() => setPanel("supplements")}
              onEditPauses={() => setPanel("pauses")}
            />
          ) : (
            view
          )}
        </Swap>
      </Sheet>
      <SupplementsEditorSheet
        open={open && panel === "supplements"}
        onOpenChange={(next) => !next && setPanel(null)}
        priced={shown}
        schedule={draft ? draftSchedule(draft) : null}
        currency={currency}
        current={currentSupplements}
        onSave={saveSupplements}
      />
      <PauseWindowsEditorSheet
        open={open && panel === "pauses"}
        onOpenChange={(next) => !next && setPanel(null)}
        shift={{ start: row.start_time, end: row.end_time }}
        current={row.custom_pause_windows}
        onSave={savePauses}
      />
      {/* Where the shift goes and the image options are one sheet whose content crossfades. */}
      <Sheet open={open && (panel === "destination" || panel === "share")} onOpenChange={(next) => !next && setPanel(null)} size="sm" title={t("shifts.shareTitle")}>
        <Swap id={panel === "share" ? "image" : "destination"} resize={false}>
          {panel === "share" ? (
            <ShareShiftOptions shift={shown} currency={currency} onShared={() => setPanel(null)} />
          ) : (
            <ShareDestinationOptions
              onShareAsImage={() => setPanel("share")}
              onSendToChat={() => {
                setPanel(null);
                sendToChat.open(shown);
              }}
            />
          )}
        </Swap>
      </Sheet>
      <RecurringEditorSheet pattern={pattern} open={open && panel === "recurring"} onOpenChange={(next) => !next && setPanel(null)} />
      {sendToChat.sheet}
      {writes.sheets}
    </>
  );
}
