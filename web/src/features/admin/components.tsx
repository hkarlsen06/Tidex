import { Link, type LinkProps } from "@tanstack/react-router";
import { ChevronLeft, ChevronRight, CircleX, type LucideIcon, RefreshCw, Search } from "lucide-react";
import { AnimatePresence, motion, type Transition, useIsPresent, useReducedMotion } from "motion/react";
import { AnimateNumber } from "motion-plus/react";
import { createContext, type Dispatch, type ReactNode, type SetStateAction, useCallback, useContext, useEffect, useId, useRef, useState } from "react";
import { cn } from "@/ui/cn";
import { Avatar } from "@/ui/Avatar";
import { Collapse } from "@/ui/Collapse";
import { FieldShell, inputBox, TextField } from "@/ui/Field";
import { ease, fade, spring } from "@/ui/motion";
import { Skeleton, SkeletonRows } from "@/ui/Skeleton";
import { Swap } from "@/ui/Swap";
import { useMediaQuery } from "@/ui/useMediaQuery";
import { type AdminUser, number, userContact, userDisplayName } from "./api";

export type Tone = "success" | "warning" | "danger" | "muted" | "brand" | "purple";

const tones: Record<Tone, string> = {
  success: "bg-success/15 text-success",
  warning: "bg-warning/15 text-warning",
  danger: "bg-danger/15 text-danger",
  muted: "bg-surface-2 text-text-2",
  brand: "bg-brand/15 text-link",
  purple: "bg-purple/15 text-purple",
};

/** AdminBadge: a small capsule for statuses and roles. */
export function Badge({ children, tone = "muted" }: { children: ReactNode; tone?: Tone }) {
  return (
    <span className={cn("inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-caption font-semibold whitespace-nowrap tabular", tones[tone])}>
      {children}
    </span>
  );
}

export function UserBadges({ user }: { user: Pick<AdminUser, "isSuperAdmin" | "isAdmin" | "isBanned"> }) {
  return (
    <>
      {user.isSuperAdmin ? <Badge tone="purple">Superadmin</Badge> : user.isAdmin ? <Badge tone="brand">Admin</Badge> : null}
      {user.isBanned && <Badge tone="danger">Banned</Badge>}
    </>
  );
}

/**
 * Keeps text to one line and cuts it with "…" only when there is no room. Unlike `truncate`, it
 * lets a table column get narrower than its text, down to 8rem, so columns share the table's width.
 */
export const oneLine = "line-clamp-1 min-w-32 whitespace-normal break-all";

/** Name with the email under it. */
export function UserLabel({ user, avatar = true }: { user: Pick<AdminUser, "id" | "name" | "email" | "avatarUrl">; avatar?: boolean }) {
  const contact = userContact(user);
  return (
    <span className="flex min-w-0 items-center gap-3">
      {avatar && <Avatar src={user.avatarUrl} name={userDisplayName(user)} size={36} decorative />}
      <span className="min-w-0">
        <span className={cn(oneLine, "text-body font-medium text-text")}>{userDisplayName(user)}</span>
        {contact && <span className={cn(oneLine, "text-footnote text-text-2")}>{contact}</span>}
      </span>
    </span>
  );
}

/**
 * AdminStatTile and AdminStatsTiles in one: an optional icon, a number with an optional accessory
 * such as a ring, a label and a caption. A link when `to` is given.
 */
export function StatTile({
  label,
  value,
  caption,
  icon: Icon,
  tint = "text-link",
  accessory,
  to,
  search,
}: {
  label: string;
  value: number | string | null | undefined;
  caption?: string | null;
  icon?: LucideIcon;
  tint?: string;
  accessory?: ReactNode;
  to?: LinkProps["to"];
  search?: LinkProps["search"];
}) {
  const missing = value === null || value === undefined;
  const body = (
    <>
      {Icon && <Icon className={cn("mb-1 size-4", tint)} aria-hidden />}
      <span className="flex items-center justify-between gap-2">
        <InlineSwap id={missing ? "missing" : "value"} className="min-w-0 text-title3 font-semibold text-text tabular">
          {typeof value === "number" ? <RollingNumber value={value} /> : missing ? number(value) : value}
        </InlineSwap>
        {accessory}
      </span>
      <span className="mt-0.5 block text-caption text-text-2">{label}</span>
      {caption && <span className="block text-caption text-text-3">{caption}</span>}
    </>
  );
  const box = "block min-w-0 rounded-lg bg-surface p-3 text-start";
  return to ? (
    <Link to={to} search={search} className={cn(box, "pressable hover:bg-surface-2/60 active:bg-surface-2")}>
      {body}
    </Link>
  ) : (
    <div className={box}>{body}</div>
  );
}

/** A count that rolls to its new value, as a refresh changes it. Screen readers get the plain number. */
export function RollingNumber({ value }: { value: number }) {
  return (
    <span role="text" aria-label={number(value)} className="inline-flex tabular">
      <AnimateNumber aria-hidden locales="en" transition={{ y: spring.size }}>
        {value}
      </AnimateNumber>
    </span>
  );
}

/**
 * Crossfades a short inline value when `id` changes, such as a dash that becomes a number once it
 * loads. Both sit in one grid cell while they fade, so nothing around them moves. The first render
 * shows its value at once. The old value drops away fast from the start, because two glyphs drawn
 * over each other read as one garbled one.
 */
export function InlineSwap({ id, children, className }: { id: string; children: ReactNode; className?: string }) {
  return (
    <span className={cn("inline-grid", className)}>
      <AnimatePresence initial={false}>
        <motion.span
          key={id}
          className="col-start-1 row-start-1 min-w-0 truncate"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1, transition: fade.in }}
          exit={{ opacity: 0, transition: { duration: fade.out.duration, ease: ease.out } }}
        >
          {children}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

/** Two tiles to a row for two or four tiles, otherwise up to three, as on iOS. */
export function TileRow({ count, children, className }: { count: number; children: ReactNode; className?: string }) {
  const columns = count === 2 || count === 4 ? "grid-cols-2" : count === 1 ? "grid-cols-1" : "grid-cols-3";
  return <div className={cn("grid gap-2", columns, className)}>{children}</div>;
}

/** The uppercase line above a group, with an optional control at its end. */
export function GroupHeader({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-1.5 flex items-center justify-between gap-3 px-4">
      <h2 className="text-footnote font-medium text-text-2 uppercase">{children}</h2>
      {action}
    </div>
  );
}

/**
 * Reloads data that is fetched once rather than kept live. Negative margins keep a header line at its
 * text height. While `loading`, the icon turns and the button waits; a turn always finishes, so a
 * quick answer still reads as one clean spin.
 */
export function RefreshButton({ onClick, updated, loading = false }: { onClick: () => void; updated?: string | null; loading?: boolean }) {
  const [spinning, setSpinning] = useState(false);
  if (loading && !spinning) setSpinning(true);
  const settle = () => {
    if (!loading) setSpinning(false);
  };
  return (
    <span className="flex items-center gap-1 text-footnote text-text-2">
      <span className="tabular">{updated}</span>
      <button
        type="button"
        // aria-disabled rather than disabled, so a keyboard user keeps focus on it while it works.
        onClick={() => !loading && onClick()}
        aria-disabled={loading || undefined}
        aria-busy={loading || undefined}
        className="pressable -my-3 -me-3 inline-flex min-h-11 items-center gap-1 rounded-full px-3 font-medium text-link hover:bg-surface active:bg-surface"
      >
        <RefreshCw className={cn("size-3.5", spinning && "animate-spin")} onAnimationIteration={settle} onAnimationEnd={settle} aria-hidden /> Refresh
      </button>
    </span>
  );
}

/** A button shaped like the field box, for a toolbar where it sits beside fields and pickers. */
export const fieldButton =
  "pressable inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-surface-2 px-4 text-body whitespace-nowrap text-text hover:bg-surface aria-expanded:ring-2 aria-expanded:ring-brand aria-expanded:ring-inset disabled:opacity-50";

/** How many rows a list has, on the header line above it. It keeps its line while the count loads. */
export function CountLine({ children }: { children: ReactNode }) {
  return (
    <p className="mb-1.5 min-h-[1lh] px-4 text-footnote font-medium text-text-2 uppercase tabular" aria-live="polite">
      {children}
    </p>
  );
}

/** A search field. Its clear button replaces the browser's own, which has no dark style. */
export function SearchField({ value, onChange, label, placeholder }: { value: string; onChange: (value: string) => void; label: string; placeholder?: string }) {
  const input = useRef<HTMLInputElement>(null);
  const pop = usePop(0.6, spring.page);
  return (
    <TextField
      ref={input}
      hideLabel
      label={label}
      type="search"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder ?? label}
      autoComplete="off"
      autoCapitalize="none"
      spellCheck={false}
      className="[&_input::-webkit-search-cancel-button]:appearance-none"
      leading={<Search className="size-4 shrink-0 text-text-3" aria-hidden />}
      trailing={
        <AnimatePresence initial={false}>
          {value && (
            <motion.button
              key="clear"
              type="button"
              aria-label="Clear search"
              onClick={() => {
                onChange("");
                input.current?.focus();
              }}
              {...pop}
              className="-me-2 grid size-10 shrink-0 place-items-center rounded-full text-text-3 transition-colors hover:bg-surface active:bg-surface"
            >
              <CircleX className="size-5" aria-hidden />
            </motion.button>
          )}
        </AnimatePresence>
      }
    />
  );
}

export const LoadingRows = ({ rows = 5 }: { rows?: number }) => (
  <div role="status" aria-label="Loading">
    <SkeletonRows rows={rows} label={null} />
  </div>
);

/** Placeholder FactGroups, one per entry in `groups` with that many rows, the size of the facts they stand for. */
export function LoadingFacts({ groups }: { groups: number[] }) {
  return (
    <div role="status" aria-label="Loading">
      {groups.map((rows, g) => (
        <div key={g} aria-hidden className="mb-6">
          <Skeleton className="ms-4 mb-3 h-3 w-24" />
          <div className="overflow-hidden rounded-lg bg-surface [&>*:not(:last-child)]:border-b [&>*:not(:last-child)]:border-separator">
            {Array.from({ length: rows }, (_, i) => (
              <div key={i} className="flex min-h-11 items-center justify-between gap-4 px-4 py-2">
                <Skeleton className="h-3.5 w-28" />
                <Skeleton className="h-3.5 w-16" />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * An error that opens in place and pushes what is below it down, and closes the same way once
 * `message` is null. `className` spaces it from its neighbours, inside the part that collapses.
 */
export function ErrorNote({ message, className }: { message: string | null; className?: string }) {
  return (
    <Collapse open={message !== null}>
      {message !== null && (
        <div className={className}>
          <p role="alert" className="rounded-md bg-danger/10 px-4 py-3 text-subheadline text-danger">
            {message}
          </p>
        </div>
      )}
    </Collapse>
  );
}

export type Column<T> = {
  id: string;
  header: string;
  cell: (row: T) => ReactNode;
  align?: "end";
  /** Hidden below 1280 px, where the table is narrow. */
  wideOnly?: boolean;
};

/**
 * A table from 1024 px, a list of cards below. The first cell opens the row; `mobile` is the
 * compact card. Cells stay on one line. When the table runs out of width, only `oneLine` text is cut.
 */
export function DataTable<T>({
  rows,
  rowKey,
  columns,
  mobile,
  onOpen,
  caption,
}: {
  rows: readonly T[];
  rowKey: (row: T) => string;
  columns: readonly Column<T>[];
  mobile: (row: T) => ReactNode;
  onOpen?: (row: T) => void;
  caption: string;
}) {
  const wide = useMediaQuery("(min-width: 64rem)");
  const large = useMediaQuery("(min-width: 80rem)");
  const rowMotion = useRowMotion();
  if (!wide) {
    return (
      <ul aria-label={caption} className="overflow-hidden rounded-lg bg-surface [&>li:not(:last-child)]:border-b [&>li:not(:last-child)]:border-separator">
        <AnimatePresence initial={false}>
          {rows.map((row) => (
            <motion.li key={rowKey(row)} {...rowMotion}>
              {onOpen ? (
                <button type="button" onClick={() => onOpen(row)} className={cn("block min-h-12 w-full px-4 py-3 text-start", rowPress)}>
                  {mobile(row)}
                </button>
              ) : (
                <div className="px-4 py-3">{mobile(row)}</div>
              )}
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>
    );
  }
  const visible = columns.filter((c) => !c.wideOnly || large);
  return (
    <div className="overflow-x-auto rounded-lg bg-surface">
      <table className="w-full border-collapse text-start text-subheadline">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-separator text-footnote text-text-2">
            {visible.map((c) => (
              <th key={c.id} scope="col" className={cn("px-4 py-3 font-medium whitespace-nowrap", c.align === "end" ? "text-end" : "text-start")}>
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="[&>tr:not(:last-child)]:border-b [&>tr:not(:last-child)]:border-separator">
          {/* A table row can't animate its height, so a new one fades in where it lands and a removed one goes at once. */}
          <AnimatePresence initial={false}>
            {rows.map((row) => (
            <motion.tr
              key={rowKey(row)}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1, transition: fade.in }}
              onClick={onOpen ? () => onOpen(row) : undefined}
              className={cn("align-middle", onOpen && "cursor-pointer transition-colors hover:bg-surface-2/60 active:bg-surface-2 has-[button:focus-visible]:bg-surface-2/60")}
            >
              {visible.map((c, i) => (
                <td key={c.id} className={cn("px-4 py-2.5 whitespace-nowrap", c.align === "end" ? "text-end tabular" : "text-start")}>
                  {i === 0 && onOpen ? (
                    <button type="button" onClick={(e) => (e.stopPropagation(), onOpen(row))} className="block text-start">
                      {c.cell(row)}
                    </button>
                  ) : (
                    c.cell(row)
                  )}
                </td>
              ))}
            </motion.tr>
            ))}
          </AnimatePresence>
        </tbody>
      </table>
    </div>
  );
}

/** A label and a value on one line, wrapping on a phone. */
export function Fact({ label, children, mono }: { label: string; children: ReactNode; mono?: boolean }) {
  return (
    <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-0.5 px-4 py-2">
      <dt className="text-body text-text">{label}</dt>
      <dd className={cn("min-w-0 text-end text-body break-words text-text-2 tabular", mono && "font-mono text-footnote break-all")}>{children === null || children === undefined || children === "" ? "–" : children}</dd>
    </div>
  );
}

/** Facts in a grouped section, with a header and footer. */
export function FactGroup({ title, footer, children }: { title?: ReactNode; footer?: ReactNode; children: ReactNode }) {
  return (
    <section className="mb-6">
      {title && <h2 className="mb-1.5 px-4 text-footnote font-medium text-text-2 uppercase">{title}</h2>}
      <dl className="overflow-hidden rounded-lg bg-surface [&>*:not(:last-child)]:border-b [&>*:not(:last-child)]:border-separator">{children}</dl>
      {footer && <p className="mt-1.5 px-4 text-footnote text-text-3">{footer}</p>}
    </section>
  );
}

/** A multi-line text field with the kit's input box. */
export function TextArea({
  label,
  value,
  onChange,
  rows = 3,
  hint,
  placeholder,
  maxLength,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  rows?: number;
  hint?: ReactNode;
  placeholder?: string;
  maxLength?: number;
}) {
  const id = useId();
  return (
    <FieldShell id={id} label={label} hint={hint}>
      {(aria) => (
        <div className={cn(inputBox, "items-start")}>
          <textarea
            {...aria}
            value={value}
            rows={rows}
            maxLength={maxLength}
            placeholder={placeholder}
            onChange={(e) => onChange(e.target.value)}
            className="min-w-0 flex-1 resize-y bg-transparent py-3 outline-none placeholder:text-text-3"
          />
        </div>
      )}
    </FieldShell>
  );
}

/**
 * A master list and a detail pane side by side from 1024 px; one at a time below. The sidebar leaves
 * a tablet too little width for two panes. `detailKey` names the open item, or null for none: a new
 * one crossfades into the pane, and on a phone the detail slides over the list like a pushed screen.
 */
export function SplitView({ list, detail, detailKey }: { list: ReactNode; detail: ReactNode; detailKey: string | null }) {
  const wide = useMediaQuery("(min-width: 64rem)");
  if (wide) {
    return (
      <div className="grid grid-cols-[minmax(0,26rem)_minmax(0,1fr)] items-start gap-6">
        <div>{list}</div>
        <div className="sticky top-[calc(var(--banner-h,0px)+1rem)]">
          <Swap id={detailKey ?? ""}>{detail}</Swap>
        </div>
      </div>
    );
  }
  return (
    <Pane id={detailKey ?? ""} depth={detailKey === null ? 0 : 1}>
      {detailKey === null ? list : detail}
    </Pane>
  );
}

/** How far a pane slides as it comes in or goes, in px. */
const PANE_SHIFT = 24;
const pane = {
  enter: (direction: number) => ({ opacity: 0, x: direction * PANE_SHIFT }),
  center: { opacity: 1, x: 0, transition: { x: spring.page, opacity: fade.in } },
  exit: (direction: number) => ({ opacity: 0, x: -direction * PANE_SHIFT, transition: { duration: fade.out.duration, ease: ease.in } }),
};

/**
 * A list or one of its items' detail in one place, swapped like a navigation push: a deeper `depth`
 * slides in from the end while the list leaves toward the start, and Back runs it the other way.
 * The first render shows at once. Reduced motion keeps only the fades.
 */
export function Pane({ id, depth, children }: { id: string; depth: number; children: ReactNode }) {
  const [shown, setShown] = useState({ id, depth, direction: 1 });
  let direction = shown.direction;
  if (shown.id !== id) {
    direction = depth >= shown.depth ? 1 : -1;
    setShown({ id, depth, direction });
  }
  const reduce = useReducedMotion();
  const rtl = typeof document !== "undefined" && document.documentElement.dir === "rtl";
  // Reduced motion passes 0, so neither pane moves sideways.
  const signed = reduce ? 0 : rtl ? -direction : direction;
  return (
    // popLayout lifts the leaving pane out of the flow, positioned against this box.
    <div className="relative">
      <AnimatePresence initial={false} mode="popLayout" custom={signed}>
        <motion.div key={id} custom={signed} variants={pane} initial="enter" animate="center" exit="exit">
          <Present>{children}</Present>
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

/**
 * Content inside a Swap or Pane. A copy that is fading out stops taking clicks, focus and screen
 * readers at once, so a press lands on the content coming in rather than the one going. It also
 * drops most of its opacity in the first frames of the crossfade, because two layouts of text over
 * each other read as one garbled one.
 */
export function Present({ children, className }: { children: ReactNode; className?: string }) {
  const present = useIsPresent();
  return (
    <div inert={!present} className={cn("transition-opacity duration-150 ease-out", !present && "opacity-0", className)}>
      {children}
    </div>
  );
}

/**
 * A row that opens to show more under it, like iOS's DisclosureGroup: the content slides open below
 * and the chevron turns. `summary` is the row's own content, before the chevron.
 */
export function Disclosure({ summary, children, className }: { summary: ReactNode; children: ReactNode; className?: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen((o) => !o)}
        className={cn("group flex w-full items-center gap-3 text-start transition-colors hover:bg-surface-2/60 active:bg-surface-2 focus-visible:-outline-offset-2", className)}
      >
        {summary}
        <ChevronRight className="size-4 shrink-0 text-text-3 transition-transform duration-200 group-aria-expanded:rotate-90 rtl:-scale-x-100" aria-hidden />
      </button>
      <Collapse open={open}>
        <div id={id}>{children}</div>
      </Collapse>
    </div>
  );
}

/** The press and keyboard focus of a full-width row in a rounded list, whose clipping would cut an outer ring. */
export const rowPress = "transition-colors hover:bg-surface-2/60 active:bg-surface-2 focus-visible:-outline-offset-2";

/**
 * Motion for a row that is really added to or removed from a list: it grows in and fades, or
 * shrinks away, so the rows below it slide. Render the rows in `<AnimatePresence initial={false}>`
 * so the rows already there when the list first shows don't animate.
 */
export function useRowMotion() {
  const reduce = useReducedMotion();
  const closed = { opacity: 0, height: 0, overflow: "hidden" };
  return {
    initial: closed,
    animate: {
      opacity: 1,
      height: "auto",
      transition: reduce ? { duration: 0 } : { default: spring.size, opacity: fade.in },
      transitionEnd: { overflow: "visible" },
    },
    exit: { ...closed, transition: reduce ? { duration: 0 } : { default: spring.size, opacity: fade.out } },
  };
}

/** Motion for a small badge or button that pops in from `scale` and fades out. Reduced motion keeps only the fade. */
export function usePop(scale: number, settle: Transition = spring.emphasis) {
  const from = useReducedMotion() ? 1 : scale;
  return {
    initial: { opacity: 0, scale: from },
    animate: { opacity: 1, scale: 1, transition: { scale: settle, opacity: fade.in } },
    exit: { opacity: 0, scale: from, transition: fade.out },
  };
}

/** The last value that was not undefined, such as a page of results kept on screen while the next one loads. */
export function useLast<T>(value: T | undefined): T | undefined {
  const last = useRef(value);
  if (value !== undefined) last.current = value;
  return value !== undefined ? value : last.current;
}

/**
 * What a sheet shows, kept after it closes so the sheet plays its exit with its content. Render the
 * sheet always, with `open`: one that mounts already open skips its slide-in. `opens` counts the
 * openings, so a form in the sheet can start fresh on each (`useResetOn`).
 */
export function useSheet<T>() {
  const [state, setState] = useState<{ value: T | null; open: boolean; opens: number }>({ value: null, open: false, opens: 0 });
  const show = useCallback((value: T) => setState((s) => ({ value, open: true, opens: s.opens + 1 })), []);
  const hide = useCallback(() => setState((s) => ({ ...s, open: false })), []);
  return { ...state, show, hide };
}

/** Runs `reset` during the render in which `key` changes, before anything shows, such as a sheet's form on each opening. */
export function useResetOn(key: number, reset: () => void) {
  const [seen, setSeen] = useState(key);
  if (seen !== key) {
    setSeen(key);
    reset();
  }
}

/** Lets a detail pane take over the admin page's back link, which shows on a phone instead of the pane's own. */
export const DetailBack = createContext<Dispatch<SetStateAction<DetailBackLink | null>>>(() => {});
export type DetailBackLink = { onBack: () => void };

/** Returns from a detail pane to its list. On a phone the page's back link does it, so there is one back link. */
export function BackButton({ onClick, children, narrowOnly }: { onClick: () => void; children: ReactNode; narrowOnly?: boolean }) {
  const register = useContext(DetailBack);
  const latest = useRef(onClick);
  useEffect(() => {
    latest.current = onClick;
  });
  useEffect(() => {
    const mine = { onBack: () => latest.current() };
    register(mine);
    // A pane that leaves after the next one arrived must not take that one's back link with it.
    return () => register((current) => (current === mine ? null : current));
  }, [register]);
  return (
    <button type="button" onClick={onClick} className={cn("-ms-2 mb-2 hidden min-h-11 items-center gap-0.5 rounded-full pe-3 text-body text-link md:inline-flex", narrowOnly && "lg:hidden")}>
      <ChevronLeft className="size-6 rtl:-scale-x-100" aria-hidden />
      {children}
    </button>
  );
}
