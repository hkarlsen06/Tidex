/**
 * The days hk_retail has rules for, written out so that code on every sync call can recognise those
 * rules without loading the catalogue. When the catalogue's lists change, change these too and add
 * the old lists to `retailDateLists`, because saved entries still hold them.
 */

/** Christmas Eve, New Year's Eve and Whit Eve. */
export const retailEves = [
  "2026-12-24", "2026-12-31", "2026-05-23", "2027-12-24", "2027-12-31", "2027-05-15", "2028-12-24",
  "2028-12-31", "2028-06-03",
];

/** The red days that pay the Sunday rate. */
export const retailRedDays = [
  "2026-01-01", "2026-04-02", "2026-04-03", "2026-04-05", "2026-04-06", "2026-05-01", "2026-05-17",
  "2026-05-24", "2026-12-25", "2026-12-26", "2027-01-01", "2027-03-25", "2027-03-26", "2027-03-28",
  "2027-03-29", "2027-05-01", "2027-05-16", "2027-05-17", "2027-05-17", "2027-12-25", "2027-12-26",
  "2028-01-01", "2028-04-13", "2028-04-14", "2028-04-16", "2028-04-17", "2028-05-01", "2028-05-17",
  "2028-06-04", "2028-12-25", "2028-12-26",
];

/** Every list retail's rules have had. */
export const retailDateLists = [retailEves, retailRedDays];
