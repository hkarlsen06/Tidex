/** Joins class names, skipping falsy ones. */
export function cn(...classes: (string | false | null | undefined)[]): string {
  return classes.filter(Boolean).join(" ");
}

/**
 * A primitive's default classes followed by a caller's, where a caller class drops every default in
 * the same group. Tailwind orders utilities by its own rules, not by class order, so without this a
 * caller's `min-h-11` loses to a default `min-h-12`. Only unprefixed classes are grouped.
 */
export function withDefaults(defaults: string, className: string | undefined, groups: readonly RegExp[]): string {
  if (!className) return defaults;
  const own = className.split(/\s+/);
  const replaced = groups.filter((group) => own.some((c) => group.test(c)));
  if (replaced.length === 0) return cn(defaults, className);
  return cn(defaults.split(/\s+/).filter((c) => !replaced.some((group) => group.test(c))).join(" "), className);
}

/** The Apple text styles in app.css. */
export const TEXT_SIZE = /^text-(large-title|title|title2|title3|body|headline|callout|subheadline|footnote|caption|caption2|amount|amount-display|stat|hero)$/;

/** Text colour classes, told apart from text sizes by the colour names in app.css. */
export const TEXT_COLOR =
  /^text-(background|surface|surface-2|text|text-2|text-3|text-reversed|brand|link|focus|on-brand|border|separator|success|on-success|warning|on-warning|danger|on-danger|purple|employment|scrim|white|black|current|transparent)(\/\d+)?$/;
