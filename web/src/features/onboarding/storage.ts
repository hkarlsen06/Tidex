import { CURRENCIES, detectDefaultCurrency } from "@/ui/currency";

// The onboarding state iOS keeps in UserDefaults (OnboardingCurrencyCarryoverStore,
// OnboardingFirstShiftCarryoverStore, OnboardingData's draft), kept in localStorage under the
// same keys. Pre-auth values survive the sign-up redirect and a sign-out.

const read = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key: string, value: string | null) => {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {}
};

const PRE_AUTH_DONE = "hasCompletedPreAuthOnboarding";
/** The Welcome and demo pages have been passed once on this device. */
export const preAuth = {
  isDone: () => read(PRE_AUTH_DONE) === "true",
  complete: () => write(PRE_AUTH_DONE, "true"),
  /** The back chevron on Log in and Sign up (restartPreAuthOnboarding). */
  restart: () => write(PRE_AUTH_DONE, null),
};

// When Welcome last faded out towards Log in or Sign up, which then fade in instead of cutting in.
let leftWelcomeAt = Number.NEGATIVE_INFINITY;
export const welcomeHandoff = {
  mark: () => {
    leftWelcomeAt = performance.now();
  },
  /** True on the screen Welcome just faded out towards. */
  recent: () => performance.now() - leftWelcomeAt < 1000,
};

const CURRENCY = "preAuthPreferredCurrency";
export const preferredCurrency = {
  /** The saved symbol when it is one the app supports; an unsupported one is dropped. */
  read(): string | null {
    const symbol = read(CURRENCY);
    if (symbol === null) return null;
    if (CURRENCIES.some((c) => c.value === symbol)) return symbol;
    write(CURRENCY, null);
    return null;
  },
  write(symbol: string) {
    if (CURRENCIES.some((c) => c.value === symbol)) write(CURRENCY, symbol);
  },
  clear: () => write(CURRENCY, null),
};

/** The carried or saved currency, else the one the browser's region suggests. */
export const startingCurrency = () => preferredCurrency.read() ?? detectDefaultCurrency();

/** The shift built in the demo. Dates are sorted `yyyy-MM-dd`, times `HH:mm`. */
export type CarriedShift = { dates: string[]; startTime: string; endTime: string; /** Shift ids chosen at save, so a retry after a reload inserts the same rows. */ ids?: Record<string, string> };

const SHIFT = "preAuthSimulatorShift";
export const carriedShift = {
  write: (shift: CarriedShift) => write(SHIFT, JSON.stringify(shift)),
  /** Null when there is none, or it lacks dates or times. */
  read(): CarriedShift | null {
    const raw = read(SHIFT);
    if (raw === null) return null;
    try {
      const value = JSON.parse(raw) as Partial<CarriedShift>;
      if (Array.isArray(value.dates) && value.dates.length > 0 && value.startTime && value.endTime) {
        const ids = value.ids && typeof value.ids === "object" ? value.ids : undefined;
        return { dates: [...value.dates].sort(), startTime: value.startTime, endTime: value.endTime, ...(ids ? { ids } : {}) };
      }
    } catch {}
    return null;
  },
  clear: () => write(SHIFT, null),
};

export type OnboardingScreen = "purpose" | "jobBasics" | "wage";

/** What setup keeps between visits (OnboardingData.save), so a reload resumes where the person was. */
export type OnboardingDraft = {
  screen: OnboardingScreen;
  jobName: string;
  jobColor: string;
  currency: string;
  usePreset: boolean;
  wageLevel: number;
  customWage: number;
  /** The agreement wage above or below the level's table rate, 0 at the table rate. */
  wageAddition: number;
  tariffTypeId: string | null;
  /** True once the wage was set from the currency's tier, so it is not reset again. */
  wageInitialized: boolean;
};

const DRAFT = "onboarding_data_draft";
export const onboardingDraft = {
  save: (draft: OnboardingDraft) => write(DRAFT, JSON.stringify(draft)),
  read(): OnboardingDraft | null {
    const raw = read(DRAFT);
    if (raw === null) return null;
    try {
      const value = JSON.parse(raw) as Partial<OnboardingDraft>;
      // A draft from a removed step resumes at the wage step, the last one before the result.
      const screen: OnboardingScreen = value.screen === "purpose" || value.screen === "jobBasics" ? value.screen : "wage";
      return {
        screen,
        jobName: typeof value.jobName === "string" ? value.jobName : "",
        jobColor: typeof value.jobColor === "string" ? value.jobColor : "#3B82F6",
        currency: typeof value.currency === "string" ? value.currency : startingCurrency(),
        usePreset: value.usePreset === true,
        wageLevel: typeof value.wageLevel === "number" ? value.wageLevel : 1,
        customWage: typeof value.customWage === "number" ? value.customWage : 200,
        wageAddition: typeof value.wageAddition === "number" && Number.isFinite(value.wageAddition) ? value.wageAddition : 0,
        tariffTypeId: typeof value.tariffTypeId === "string" ? value.tariffTypeId : null,
        wageInitialized: value.wageInitialized === true,
      };
    } catch {
      return null;
    }
  },
  clear: () => write(DRAFT, null),
};
