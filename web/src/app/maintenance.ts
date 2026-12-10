// AppGate.swift's maintenance half: tidex.no/app-config.json says whether Tidex is down.

const TIMEOUT_MS = 10_000;

/** The operator's maintenance text in English and Norwegian Bokmål. Other languages get the English text. */
export type MaintenanceMessage = { en?: string; nb?: string };

/** `null` while Tidex is open, else the operator's message, which may have no text. */
export type Maintenance = MaintenanceMessage | null;

const words = (value: unknown) => (typeof value === "string" && value.trim() !== "" ? value.trim() : undefined);

/** A malformed `maintenanceMessage` still shows maintenance, with the standard text. */
export function parseMaintenance(config: unknown): Maintenance {
  if (typeof config !== "object" || config === null) return null;
  const { maintenance, maintenanceMessage } = config as Record<string, unknown>;
  if (maintenance !== true) return null;
  const texts =
    typeof maintenanceMessage === "object" && maintenanceMessage !== null
      ? (maintenanceMessage as Record<string, unknown>)
      : {};
  return { en: words(texts.en), nb: words(texts.nb) };
}

/** The text in the app's language, else the other one, else null for the standard text. Nynorsk reads Bokmål. */
export function maintenanceText(message: MaintenanceMessage, language: string): string | null {
  const norwegian = ["nb", "nn", "no"].includes(language);
  return (norwegian ? (message.nb ?? message.en) : (message.en ?? message.nb)) ?? null;
}

/** The maintenance state, or `undefined` when app-config.json can't be read. */
export async function fetchMaintenance(): Promise<Maintenance | undefined> {
  try {
    const response = await fetch("https://tidex.no/app-config.json", {
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.status !== 200) return undefined;
    return parseMaintenance(await response.json());
  } catch {
    return undefined;
  }
}
