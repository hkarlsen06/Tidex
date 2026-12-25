import type { Page } from "@playwright/test";

export const now = new Date();
/** The month the app opens on, as "YYYY-MM". */
export const MONTH = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
/** Day `d` of that month. */
export const day = (d: number) => `${MONTH}-${String(d).padStart(2, "0")}`;
/** The calendar cell for a date. */
export const cell = (page: Page, date: string) => page.locator(`[data-date="${date}"]`);
