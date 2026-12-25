import { Link, type LinkProps } from "@tanstack/react-router";
import { Switch, SwitchThumb } from "@ui-sdk/react/switch";
import { ChevronRight } from "lucide-react";
import { type ComponentType, type ReactNode, useId } from "react";
import { cn, withDefaults } from "./cn";

/** A caller's vertical margin replaces the section's 24 px gap below, e.g. `mb-0` in a flex column with `gap-*`. */
const MARGIN = [/^m[by]?-/];

/** An inset grouped list section, like an iOS Form/List section. */
export function ListSection({
  header,
  footer,
  children,
  className,
}: {
  header?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={withDefaults("mb-6", className, MARGIN)}>
      {header && <h2 className="mb-2 px-4 text-footnote font-medium tracking-[0.035em] text-text-2 uppercase">{header}</h2>}
      {/* Rows take the section's corners so an inset focus ring follows them. */}
      <div className="grouped-separators overflow-hidden rounded-lg bg-surface shadow-subtle *:first:rounded-t-lg *:last:rounded-b-lg">
        {children}
      </div>
      {footer && <div className="mt-2 px-4 text-footnote leading-snug wrap-anywhere text-text-3">{footer}</div>}
    </section>
  );
}

type RowContentProps = {
  title: ReactNode;
  subtitle?: ReactNode;
  /** A 20 px glyph: a Lucide icon, or a brand logo component that takes a className. */
  icon?: ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  /** Tint for the leading icon tile; defaults to the blue text color. */
  iconClassName?: string;
  /** Trailing text, such as the current value of a setting. */
  value?: ReactNode;
  trailing?: ReactNode;
  destructive?: boolean;
  chevron?: boolean;
};

const rowBase = "flex min-h-12 w-full items-center gap-3 px-4 py-2.5 text-start";
/** Where a row's text starts when it has a leading icon: padding, the 20 px icon and the gap. */
const iconInset = "[--row-text-inset:3rem]";
const rowInteractive = "row-interactive disabled:opacity-50 aria-disabled:opacity-50";

function RowContent({ title, subtitle, icon: Icon, iconClassName, value, trailing, destructive, chevron }: RowContentProps) {
  return (
    <>
      {/* A grid, so the icon centres on the title's line and a subtitle starts under the title. */}
      <span className={cn("grid min-w-0 flex-1 items-center gap-x-3", Icon ? "grid-cols-[auto_minmax(0,1fr)]" : "grid-cols-[minmax(0,1fr)]")}>
        {Icon && <Icon className={cn("size-5", destructive ? "text-danger" : (iconClassName ?? "text-link"))} aria-hidden />}
        <span className={cn("block text-body wrap-anywhere", destructive ? "text-danger" : "text-text")}>{title}</span>
        {subtitle && <span className={cn("mt-0.5 block text-footnote wrap-anywhere text-text-2", Icon && "col-start-2")}>{subtitle}</span>}
      </span>
      {value !== undefined && <span className="tabular-nums min-w-0 max-w-[55%] text-end text-body wrap-anywhere text-text-2">{value}</span>}
      {trailing}
      {chevron && <RowChevron />}
    </>
  );
}

/**
 * A row's trailing chevron. Lucide draws it 5 px in from the end of its 16 px box, so the box
 * hangs 6 px past the row's padding and the ink ends on the line where trailing values end.
 */
export function RowChevron() {
  return <ChevronRight className="-me-1.5 size-4 shrink-0 text-text-3 rtl:-scale-x-100" aria-hidden />;
}

/** A tappable row. Give it `to` to navigate (with a chevron) or `onClick` for an action. */
export function ListRow({
  to,
  params,
  search,
  onClick,
  disabled,
  chevron,
  ...content
}: RowContentProps & {
  to?: LinkProps["to"];
  params?: LinkProps["params"];
  search?: LinkProps["search"];
  onClick?: () => void;
  disabled?: boolean;
}) {
  if (to) {
    return (
      <Link to={to} params={params} search={search} className={cn(rowBase, content.icon && iconInset, rowInteractive)} disabled={disabled}>
        <RowContent {...content} chevron={chevron ?? true} />
      </Link>
    );
  }
  if (onClick) {
    return (
      <button type="button" onClick={onClick} disabled={disabled} className={cn(rowBase, content.icon && iconInset, rowInteractive)}>
        <RowContent {...content} chevron={chevron} />
      </button>
    );
  }
  return (
    <div className={cn(rowBase, content.icon && iconInset)}>
      <RowContent {...content} chevron={chevron} />
    </div>
  );
}

/** A row with a switch. The whole row toggles it. */
export function ToggleRow({
  title,
  subtitle,
  icon,
  checked,
  onCheckedChange,
  disabled,
}: Pick<RowContentProps, "title" | "subtitle" | "icon"> & {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    // group/switch: pressing anywhere on the row stretches the switch's thumb, as pressing the switch does.
    <label htmlFor={id} className={cn(rowBase, icon && iconInset, disabled ? "cursor-not-allowed" : "row-interactive group/switch cursor-pointer")}>
      <RowContent title={title} subtitle={subtitle} icon={icon} />
      <Toggle id={id} checked={checked} onCheckedChange={onCheckedChange} disabled={disabled} />
    </label>
  );
}

/** The iOS switch: 51 x 31, green when on. */
export function Toggle({
  checked,
  onCheckedChange,
  disabled,
  id,
  "aria-label": ariaLabel,
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  id?: string;
  "aria-label"?: string;
}) {
  return (
    <Switch
      id={id}
      checked={checked}
      onCheckedChange={(next) => onCheckedChange(next)}
      disabled={disabled}
      aria-label={ariaLabel}
      className="group/switch relative inline-flex h-[31px] w-[51px] shrink-0 items-center rounded-full border-0 bg-text/18 p-0.5 transition-[background-color,opacity] duration-200 dark:bg-text/22 contrast-more:ring-1 contrast-more:ring-border contrast-more:ring-inset data-checked:bg-success data-checked:ring-transparent disabled:opacity-50"
    >
      {/* A press stretches the thumb towards the middle, as UISwitch does, and the release springs it back. */}
      <SwitchThumb className="block h-[27px] w-[27px] rounded-full bg-white data-checked:ms-0 shadow-[0_2px_4px_rgb(0_0_0/0.2)] transition-[translate,width] duration-200 ease-spring in-data-checked:translate-x-5 group-active/switch:not-data-disabled:w-[33px] in-data-checked:group-active/switch:not-data-disabled:translate-x-[14px] rtl:in-data-checked:-translate-x-5 rtl:in-data-checked:group-active/switch:not-data-disabled:-translate-x-[14px]" />
    </Switch>
  );
}
