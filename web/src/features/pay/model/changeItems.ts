// Port of Models/PayChangeItem.swift: the parts of a job's pay that a dated change can edit.
import type { WageSnapshotRow } from "@/data/reads";
import type { MessageKey } from "@/i18n";
import { offersAgreements } from "./draft";
import type { SnapshotSection } from "./types";

/** An agreement job picks a pay grade, which sets the wage and the supplements, so one item covers both. */
export type PayChangeItem = "wage" | "payGrade" | "supplements" | "overtime" | "tax" | "breaks" | "payday" | "payPeriod";

/** The items the "What changed?" checklist offers. Two-weekly pay has its own paydays. */
export function changeItems(usesAgreement: boolean, paidBiweekly = false): PayChangeItem[] {
  const pay: PayChangeItem[] = usesAgreement ? ["payGrade", "overtime", "tax", "breaks"] : ["wage", "supplements", "overtime", "tax", "breaks"];
  return [...pay, ...(paidBiweekly ? (["payPeriod"] as const) : (["payday", "payPeriod"] as const))];
}

export const usesAgreement = (snapshot: Pick<WageSnapshotRow, "wage_level"> | null | undefined, currency: string): boolean => {
  const level = snapshot?.wage_level;
  return level != null && offersAgreements(currency, level);
};

/** The item a change to this part edits. On an agreement the pay grade sets the wage and the supplements, and two-weekly pay sets its paydays with the period. */
export function changing(item: PayChangeItem, agreement: boolean, paidBiweekly: boolean): PayChangeItem {
  switch (item) {
    case "wage":
    case "supplements":
      return agreement ? "payGrade" : item;
    case "payday":
      return paidBiweekly ? "payPeriod" : item;
    default:
      return item;
  }
}

const SECTIONS: Record<PayChangeItem, SnapshotSection[]> = {
  wage: ["wage"],
  payGrade: ["wage", "supplements", "localSupplements"],
  supplements: ["supplements", "localSupplements"],
  overtime: ["overtime"],
  tax: ["tax"],
  breaks: ["breaks"],
  payday: [],
  payPeriod: [],
};

/** The editor sections an item edits. */
export const sectionsOf = (item: PayChangeItem): ReadonlySet<SnapshotSection> => new Set(SECTIONS[item]);

/** The editor sections every item in the set edits. */
export const sectionsOfAll = (items: Iterable<PayChangeItem>): Set<SnapshotSection> => new Set([...items].flatMap((item) => SECTIONS[item]));

export const changesPayout = (item: PayChangeItem) => item === "payday" || item === "payPeriod";

export const itemTitleKey = {
  wage: "settings.pay.review.hourlyWage",
  payGrade: "settings.pay.change.payGrade",
  supplements: "settings.pay.editor.supplementsTitle",
  overtime: "settings.pay.editor.overtime.title",
  tax: "settings.pay.editor.taxTitle",
  breaks: "settings.pay.editor.breakTitle",
  payday: "settings.pay.current.payday",
  payPeriod: "settings.pay.period.title",
} as const satisfies Record<PayChangeItem, MessageKey>;

/** Test ids and URL fragments (PayChangeItem.accessibilityID). */
export const itemAccessibilityId: Record<PayChangeItem, string> = {
  wage: "wage",
  payGrade: "pay-grade",
  supplements: "supplements",
  overtime: "overtime",
  tax: "tax",
  breaks: "breaks",
  payday: "payday",
  payPeriod: "pay-period",
};
