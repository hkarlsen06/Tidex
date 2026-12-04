/**
 * Text a spreadsheet would read as a formula (`=`, `+`, `-`, `@`, tab or carriage return first)
 * gets a leading `'`, so a job named `=HYPERLINK(...)` stays text; a plain number such as
 * `-12.50` stays a number. A value with `;`, a quote or a line break is then quoted, with `"`
 * doubled. iOS skips the formula guard.
 */
export function escapeCell(value: string): string {
  const formula = /^[=+\-@\t\r]/.test(value) && !/^-?\d+(\.\d+)?$/.test(value);
  const text = formula ? `'${value}` : value;
  return /[;"\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}
