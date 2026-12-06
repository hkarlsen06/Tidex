import type { Dispatch } from "react";
import type { AddDraft, FormAction } from "./model";
import type { AddData, AddPricing } from "./useAddData";

/** What a mode's form needs from the screen. */
export type ModeProps = {
  draft: AddDraft;
  dispatch: Dispatch<FormAction>;
  data: AddData;
  pricing: AddPricing | undefined;
  year: number;
  month: number;
  today: string;
  currency: string;
};

/** Each mode's form: one column, then from lg the calendar and the editor side by side, 50rem across. */
export const MODE_GRID = "grid grid-cols-[minmax(0,1fr)] gap-x-8 lg:grid-cols-[minmax(0,26rem)_minmax(0,22rem)] lg:justify-center";
/** The mode switch, the error banner and the Add bar: 520 px, then the form's 50rem, so their edges run down the form's. */
export const MODE_WIDTH = "mx-auto max-w-[520px] lg:max-w-[50rem]";
