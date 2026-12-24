// Port of Services/Data/TariffVersionService.swift: the catalogue is cached in memory and
// localStorage for 24 hours. A copy from an earlier page load is shown only until a fresh one
// arrives, and a failed fetch falls back to it however old.
import { api } from "@convex/_generated/api";
import { useConvex } from "convex/react";
import { useCallback, useEffect, useSyncExternalStore } from "react";
import { currentLanguage, t } from "@/i18n";
import type { TariffCategory, TariffType, TariffVersion } from "../model/types";
import {
  CATALOGUE_REVISION,
  categoryText,
  coverageNoteOf,
  isNorwegianLanguage,
  type TariffLevel,
  levelsOf,
  typeDisplayName,
  versionForDate,
} from "./catalogueModel";

export * from "./catalogueModel";

const STORAGE_KEY = `tidex.tariffCatalogue.${CATALOGUE_REVISION}`;
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

/** Whether the app language is Norwegian (Locale.appLocale.isNorwegian). */
export const isNorwegian = () => isNorwegianLanguage(currentLanguage());

export const tariffTypeDisplayName = (type: TariffType) => typeDisplayName(type, isNorwegian());
export const categoryLabel = (category: TariffCategory) => categoryText(category, isNorwegian());
export const coverageNote = (version: TariffVersion) => coverageNoteOf(version, isNorwegian());
/** TariffLevel.displayName: the catalogue's category name, else "Level n". */
export const levelDisplayName = (level: TariffLevel) => level.label ?? t("onboarding.wage.level", level.level);
/** The version's pay categories with their rates, in catalogue order. */
export const tariffLevels = (version: TariffVersion) => levelsOf(version, isNorwegian());

type Entry<T> = { at: number; value: T };
type Cache = {
  types: Entry<TariffType[]> | null;
  versions: Record<string, Entry<TariffVersion[]>>;
  /** A fetch failed and no copy exists to show instead. */
  typesFailed: boolean;
  versionsFailed: Record<string, boolean>;
};

function readDisk(): Cache {
  const empty: Cache = { types: null, versions: {}, typesFailed: false, versionsFailed: {} };
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null") as Pick<Cache, "types" | "versions"> | null;
    if (!saved) return empty;
    // As on iOS, a saved copy counts as expired, so rates corrected since then are fetched.
    const expired = <T>(entry: Entry<T>): Entry<T> => ({ at: 0, value: entry.value });
    return {
      ...empty,
      types: saved.types ? expired(saved.types) : null,
      versions: Object.fromEntries(Object.entries(saved.versions ?? {}).map(([id, entry]) => [id, expired(entry)])),
    };
  } catch {
    return empty;
  }
}

let cache: Cache | undefined;
const listeners = new Set<() => void>();
const inFlight = new Map<string, Promise<void>>();

const current = () => (cache ??= readDisk());

function commit(next: Cache) {
  cache = next;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ types: next.types, versions: next.versions }));
  } catch {
    // Storage may be full or blocked. The memory copy still works.
  }
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

const isFresh = (entry: Entry<unknown> | null | undefined) => !!entry && Date.now() - entry.at < MAX_AGE_MS;

type Client = ReturnType<typeof useConvex>;

function fetchOnce(key: string, run: () => Promise<void>) {
  const pending = inFlight.get(key);
  if (pending) return pending;
  const promise = run().finally(() => inFlight.delete(key));
  inFlight.set(key, promise);
  return promise;
}

function loadTypes(client: Client, force = false) {
  if (!force && isFresh(current().types)) return Promise.resolve();
  return fetchOnce("types", async () => {
    try {
      const value = (await client.query(api.tariffs.types, { catalogue_revision: CATALOGUE_REVISION })) as unknown as TariffType[];
      commit({ ...current(), types: { at: Date.now(), value }, typesFailed: false });
    } catch {
      // Keep any saved copy, however old.
      const now = current();
      commit({ ...now, typesFailed: now.types === null });
    }
  });
}

function loadVersions(client: Client, typeId: string, force = false) {
  if (!force && isFresh(current().versions[typeId])) return Promise.resolve();
  return fetchOnce(`versions:${typeId}`, async () => {
    try {
      const value = (await client.query(api.tariffs.versions, {
        tariff_type: typeId,
        catalogue_revision: CATALOGUE_REVISION,
      })) as unknown as TariffVersion[];
      const now = current();
      commit({
        ...now,
        versions: { ...now.versions, [typeId]: { at: Date.now(), value } },
        versionsFailed: { ...now.versionsFailed, [typeId]: false },
      });
    } catch {
      const now = current();
      commit({ ...now, versionsFailed: { ...now.versionsFailed, [typeId]: !now.versions[typeId] } });
    }
  });
}

/** Drops every saved tariff list, like TariffVersionService.clearCache. Call on sign-out. */
export function clearTariffCache() {
  inFlight.clear();
  commit({ types: null, versions: {}, typesFailed: false, versionsFailed: {} });
}

/**
 * Every tariff type. `types` is undefined until the first copy arrives; `error` is true
 * only when the fetch failed and there is no saved copy to show.
 */
export function useTariffTypes(enabled = true): { types: TariffType[] | undefined; error: boolean; retry(): Promise<void> } {
  const client = useConvex();
  const state = useSyncExternalStore(subscribe, current);
  useEffect(() => {
    if (enabled) void loadTypes(client);
  }, [client, enabled]);
  return { types: state.types?.value, error: state.typesFailed, retry: () => loadTypes(client, true) };
}

/** All versions of one type, newest first. Pass null to skip. */
export function useTariffVersions(typeId: string | null): {
  versions: TariffVersion[] | undefined;
  error: boolean;
  retry(): void;
} {
  const client = useConvex();
  const state = useSyncExternalStore(subscribe, current);
  useEffect(() => {
    if (typeId) void loadVersions(client, typeId);
  }, [client, typeId]);
  const retry = useCallback(() => {
    if (typeId) void loadVersions(client, typeId, true);
  }, [client, typeId]);
  return {
    versions: typeId ? state.versions[typeId]?.value : undefined,
    error: typeId ? !!state.versionsFailed[typeId] : false,
    retry,
  };
}

/**
 * The version in force on `dateISO` (yyyy-MM-dd). `unavailable` means the list failed with
 * no saved copy, or no version covers the date, like the editor's "Tariff rates ... unavailable" state.
 */
export function useTariffVersionForDate(
  typeId: string | null,
  dateISO: string,
): { version: TariffVersion | null; loading: boolean; unavailable: boolean; retry(): void } {
  const { versions, error, retry } = useTariffVersions(typeId);
  if (!typeId) return { version: null, loading: false, unavailable: false, retry };
  if (!versions) return { version: null, loading: !error, unavailable: error, retry };
  const version = versionForDate(versions, dateISO);
  return { version, loading: false, unavailable: version === null, retry };
}
