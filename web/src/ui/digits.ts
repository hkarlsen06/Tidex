/** Writes the decimal digits of any script (Arabic, Persian and so on) as 0-9. */
export const asciiDigits = (text: string) => text.replace(/\p{Nd}/gu, digitValue);

/** Unicode keeps each script's 0 to 9 in order. */
function digitValue(digit: string): string {
  const code = digit.codePointAt(0)!;
  let zero = code;
  while (/\p{Nd}/u.test(String.fromCodePoint(zero - 1))) zero--;
  return String((code - zero) % 10);
}
