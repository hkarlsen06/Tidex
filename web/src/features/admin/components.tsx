import { Link, type LinkProps } from "@tanstack/react-router";
import { ChevronLeft, CircleX, type LucideIcon, RefreshCw, Search } from "lucide-react";
import { createContext, type ReactNode, useContext, useEffect, useId, useRef } from "react";
import { cn } from "@/ui/cn";
import { Avatar } from "@/ui/Avatar";
import { FieldShell, inputBox, TextField } from "@/ui/Field";
import { SkeletonRows } from "@/ui/Skeleton";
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
    <span className={cn("inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-caption font-semibold whitespace-nowrap", tones[tone])}>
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
  const body = (
    <>
      {Icon && <Icon className={cn("mb-1 size-4", tint)} aria-hidden />}
      <span className="flex items-center justify-between gap-2">
        <span className="truncate text-title3 font-semibold text-text tabular">{typeof value === "string" ? value : number(value)}</span>
        {accessory}
      </span>
      <span className="mt-0.5 block text-caption text-text-2">{label}</span>
      {caption && <span className="block text-caption text-text-3">{caption}</span>}
    </>
  );
  const box = "block min-w-0 rounded-lg bg-surface p-3 text-start";
  return to ? (
    <Link to={to} search={search} className={cn(box, "transition-colors hover:bg-surface-2/60")}>
      {body}
    </Link>
  ) : (
    <div className={box}>{body}</div>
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

/** Reloads data that is fetched once rather than kept live. Negative margins keep a header line at its text height. */
export function RefreshButton({ onClick, updated }: { onClick: () => void; updated?: string | null }) {
  return (
    <span className="flex items-center gap-1 text-footnote text-text-2">
      {updated}
      <button type="button" onClick={onClick} className="-my-3 -me-3 inline-flex min-h-11 items-center gap-1 rounded-full px-3 font-medium text-link hover:bg-surface">
        <RefreshCw className="size-3.5" aria-hidden /> Refresh
      </button>
    </span>
  );
}

/** A button shaped like the field box, for a toolbar where it sits beside fields and pickers. */
export const fieldButton =
  "inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-surface-2 px-4 text-body whitespace-nowrap text-text transition-colors hover:bg-surface aria-expanded:ring-2 aria-expanded:ring-brand aria-expanded:ring-inset disabled:opacity-50";

/** How many rows a list has, on the header line above it. */
export function CountLine({ children }: { children: ReactNode }) {
  return (
    <p className="mb-1.5 px-4 text-footnote font-medium text-text-2 uppercase" aria-live="polite">
      {children}
    </p>
  );
}

/** A search field. Its clear button replaces the browser's own, which has no dark style. */
export function SearchField({ value, onChange, label, placeholder }: { value: string; onChange: (value: string) => void; label: string; placeholder?: string }) {
  const input = useRef<HTMLInputElement>(null);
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
        value && (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => {
              onChange("");
              input.current?.focus();
            }}
            className="-me-2 grid size-10 shrink-0 place-items-center rounded-full text-text-3 hover:bg-surface"
          >
            <CircleX className="size-5" aria-hidden />
          </button>
        )
      }
    />
  );
}

export const LoadingRows = ({ rows = 5 }: { rows?: number }) => (
  <div role="status" aria-label="Loading">
    <SkeletonRows rows={rows} label={null} />
  </div>
);

export function ErrorNote({ message }: { message: string }) {
  return (
    <p role="alert" className="rounded-md bg-danger/10 px-4 py-3 text-subheadline text-danger">
      {message}
    </p>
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
  if (!wide) {
    return (
      <ul aria-label={caption} className="overflow-hidden rounded-lg bg-surface [&>li:not(:last-child)]:border-b [&>li:not(:last-child)]:border-separator">
        {rows.map((row) => (
          <li key={rowKey(row)}>
            {onOpen ? (
              <button type="button" onClick={() => onOpen(row)} className="block min-h-12 w-full px-4 py-3 text-start transition-colors hover:bg-surface-2/60 active:bg-surface-2">
                {mobile(row)}
              </button>
            ) : (
              <div className="px-4 py-3">{mobile(row)}</div>
            )}
          </li>
        ))}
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
          {rows.map((row) => (
            <tr
              key={rowKey(row)}
              onClick={onOpen ? () => onOpen(row) : undefined}
              className={cn("align-middle", onOpen && "cursor-pointer transition-colors hover:bg-surface-2/60")}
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
            </tr>
          ))}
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
      <dd className={cn("min-w-0 text-end text-body break-words text-text-2", mono && "font-mono text-footnote break-all")}>{children === null || children === undefined || children === "" ? "–" : children}</dd>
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

/** A master list and a detail pane side by side from 1024 px; one at a time below. The sidebar leaves a tablet too little width for two panes. */
export function SplitView({ list, detail, hasDetail }: { list: ReactNode; detail: ReactNode; hasDetail: boolean }) {
  const wide = useMediaQuery("(min-width: 64rem)");
  if (wide) {
    return (
      <div className="grid grid-cols-[minmax(0,26rem)_minmax(0,1fr)] items-start gap-6">
        <div>{list}</div>
        <div className="sticky top-[calc(var(--banner-h,0px)+1rem)]">{detail}</div>
      </div>
    );
  }
  return <>{hasDetail ? detail : list}</>;
}

/** Lets a detail pane take over the admin page's back link, which shows on a phone instead of the pane's own. */
export const DetailBack = createContext<(back: { onBack: () => void } | null) => void>(() => {});

/** Returns from a detail pane to its list. On a phone the page's back link does it, so there is one back link. */
export function BackButton({ onClick, children, narrowOnly }: { onClick: () => void; children: ReactNode; narrowOnly?: boolean }) {
  const register = useContext(DetailBack);
  const latest = useRef(onClick);
  useEffect(() => {
    latest.current = onClick;
  });
  useEffect(() => {
    register({ onBack: () => latest.current() });
    return () => register(null);
  }, [register]);
  return (
    <button type="button" onClick={onClick} className={cn("-ms-2 mb-2 hidden min-h-11 items-center gap-0.5 rounded-full pe-3 text-body text-link md:inline-flex", narrowOnly && "lg:hidden")}>
      <ChevronLeft className="size-6 rtl:-scale-x-100" aria-hidden />
      {children}
    </button>
  );
}
