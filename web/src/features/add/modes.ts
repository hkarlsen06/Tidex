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
