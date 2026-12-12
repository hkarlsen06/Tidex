import { Check } from "lucide-react";
import { useState } from "react";
import { flushSync } from "react-dom";
import { type ThemePreference, setThemePreference, useTheme } from "@/app/theme";
import { useSettingsWrites, useUserSettings, type SettingsChanges } from "@/data/settings";
import { t } from "@/i18n";
import { cn } from "@/ui/cn";
import { ListSection, ToggleRow } from "@/ui/List";
import { radioNavigation } from "@/ui/radioNavigation";
import { Select, type SelectOption } from "@/ui/Select";
import { SegmentedControl } from "@/ui/SegmentedControl";
import { SettingsError, SettingsPage } from "./SettingsPage";

type CalendarColors = "workplace" | "monochrome";
type StartupTab = "home" | "shifts" | "stats" | "sharing";
const TABS: StartupTab[] = ["home", "shifts", "stats", "sharing"];
const TAB_LABEL = { home: "tabs.home", shifts: "tabs.shifts", stats: "tabs.stats", sharing: "tabs.sharing" } as const;

/** Switches the theme with the whole screen crossfading to the new colours, instead of every colour flipping in one frame. */
function switchTheme(next: ThemePreference) {
  const apply = () => flushSync(() => setThemePreference(next));
  if (!document.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches) apply();
  else document.startViewTransition(apply);
}

/**
 * One of a few texts in one place, such as a footer that describes the current choice. They lie on
 * top of each other, so the place keeps the height of the longest and nothing below it moves when
 * the choice changes, and the change crossfades.
 */
function OneOf({ texts, current }: { texts: readonly string[]; current: string }) {
  return (
    <span className="grid">
      {texts.map((text) => (
        <span
          key={text}
          className={cn(
            "col-start-1 row-start-1 transition-[opacity,visibility] duration-200",
            text === current ? "visible opacity-100" : "invisible opacity-0",
          )}
        >
          {text}
        </span>
      ))}
    </span>
  );
}

const THEMES: { value: ThemePreference; label: "appearance.theme.system" | "appearance.theme.light" | "appearance.theme.dark" }[] = [
  { value: "system", label: "appearance.theme.system" },
  { value: "light", label: "appearance.theme.light" },
  { value: "dark", label: "appearance.theme.dark" },
];

/** AppearanceSettingsView: every control saves as soon as it changes. */
export function AppearanceScreen() {
  const settings = useUserSettings();
  const writes = useSettingsWrites();
  const { preference, resolved } = useTheme();
  const [error, setError] = useState<string | null>(null);

  const save = async (changes: SettingsChanges, failure?: string) => {
    setError(null);
    const result = await writes.update(changes);
    if (result.status === "conflict") setError(t("common.error.conflict"));
    else if (result.status === "error") setError(failure ?? result.message);
  };

  const colors: CalendarColors = settings?.calendar_content_color_style === "monochrome" ? "monochrome" : "workplace";
  const startup: StartupTab = TABS.includes(settings?.default_startup_tab as StartupTab) ? (settings!.default_startup_tab as StartupTab) : "home";
  const clockButtons = settings?.show_dashboard_clock_buttons ?? true;
  const loading = settings === undefined;

  const themeFooters = [
    t("appearance.info.systemActive", t("appearance.info.light")),
    t("appearance.info.systemActive", t("appearance.info.dark")),
    t("appearance.info.lightActive"),
    t("appearance.info.darkActive"),
  ];
  const themeFooter =
    preference === "system"
      ? t("appearance.info.systemActive", t(resolved === "dark" ? "appearance.info.dark" : "appearance.info.light"))
      : t(preference === "dark" ? "appearance.info.darkActive" : "appearance.info.lightActive");
  const colorFooters = { workplace: t("appearance.calendarContentColor.workplaceDescription"), monochrome: t("appearance.calendarContentColor.monochromeDescription") };
  const tabOptions: SelectOption<StartupTab>[] = TABS.map((tab) => ({ value: tab, label: t(TAB_LABEL[tab]) }));

  return (
    <SettingsPage title={t("appearance.title")}>
      <SettingsError error={error} onDismiss={() => setError(null)} />

      {/* On a card like the iOS Section, so the Dark preview doesn't sink into a dark page. */}
      <ListSection header={t("appearance.theme.sectionTitle")} footer={<OneOf texts={themeFooters} current={themeFooter} />}>
        <div role="radiogroup" aria-label={t("appearance.theme.sectionTitle")} onKeyDown={radioNavigation} className="grid grid-cols-3 gap-3 p-3">
          {THEMES.map((theme) => (
            <ThemeTile
              key={theme.value}
              theme={theme.value}
              label={t(theme.label)}
              selected={preference === theme.value}
              disabled={loading}
              onSelect={() => {
                switchTheme(theme.value);
                void save({ theme: theme.value });
              }}
            />
          ))}
        </div>
      </ListSection>

      <ListSection
        header={t("appearance.calendarContentColor.sectionTitle")}
        footer={<OneOf texts={Object.values(colorFooters)} current={colorFooters[colors]} />}
      >
        <div className="p-3">
          <SegmentedControl<CalendarColors>
            aria-label={t("appearance.calendarContentColor.sectionTitle")}
            value={colors}
            onValueChange={(next) => void save({ calendar_content_color_style: next }, t("appearance.calendarContentColor.saveError"))}
            options={[
              { value: "workplace", label: t("appearance.calendarContentColor.workplace") },
              { value: "monochrome", label: t("appearance.calendarContentColor.monochrome") },
            ]}
          />
        </div>
      </ListSection>

      <ListSection header={t("appearance.dashboard.sectionTitle")} footer={t("appearance.dashboard.clockButtons.description")}>
        <ToggleRow
          title={t("appearance.dashboard.clockButtons.title")}
          checked={clockButtons}
          disabled={loading}
          onCheckedChange={(next) => void save({ show_dashboard_clock_buttons: next })}
        />
      </ListSection>

      <ListSection footer={t("appearance.startupTab.sectionDescription")}>
        {/* A menu Picker row: the label at the start, the choice at the end. */}
        <div className="flex min-h-12 items-center gap-3 py-1.5 ps-4 pe-3">
          <span className="min-w-0 flex-1 text-body text-text" aria-hidden>
            {t("appearance.startupTab.sectionTitle")}
          </span>
          <Select<StartupTab>
            label={t("appearance.startupTab.sectionTitle")}
            hideLabel
            look="compact"
            className="max-w-[55%] shrink-0"
            value={startup}
            options={tabOptions}
            disabled={loading}
            onValueChange={(next) => void save({ default_startup_tab: next })}
          />
        </div>
      </ListSection>
    </SettingsPage>
  );
}

const PREVIEW = {
  light: { background: "#F5F5F3", card: "#FFFFFF", bar: "#D9DCE3" },
  dark: { background: "#070B12", card: "#151D2A", bar: "#2B3547" },
} as const;

/** A miniature screen: light, dark, or half of each for the system setting. */
function ThemeTile({
  theme,
  label,
  selected,
  disabled,
  onSelect,
}: {
  theme: ThemePreference;
  label: string;
  selected: boolean;
  disabled?: boolean;
  onSelect: () => void;
}) {
  const half = (mode: "light" | "dark", clip?: string) => (
    <span className="absolute inset-0 flex flex-col gap-1.5 p-2.5" style={{ background: PREVIEW[mode].background, clipPath: clip }}>
      <span className="h-1.5 w-1/2 rounded-full" style={{ background: PREVIEW[mode].bar }} />
      <span className="h-5 rounded-md" style={{ background: PREVIEW[mode].card }} />
      <span className="h-5 rounded-md" style={{ background: PREVIEW[mode].card }} />
    </span>
  );
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      tabIndex={selected ? 0 : -1}
      disabled={disabled}
      onClick={onSelect}
      className="group press-control flex min-h-11 min-w-0 flex-col items-center gap-2 rounded-md text-subheadline font-medium wrap-anywhere text-text disabled:opacity-50"
    >
      <span
        className={cn(
          "relative block h-20 w-full overflow-hidden rounded-md border-2 transition-colors",
          selected ? "border-link" : "border-separator group-enabled:group-hover:border-text-3",
        )}
        aria-hidden
      >
        {theme === "system" ? (
          <>
            {half("light")}
            {half("dark", "polygon(50% 0, 100% 0, 100% 100%, 50% 100%)")}
          </>
        ) : (
          half(theme)
        )}
      </span>
      <span>{label}</span>
      {/* The selection mark under the label, as on iOS: an empty ring, or the ring filled with a check. */}
      <span className="relative mt-auto grid size-5 place-items-center" aria-hidden>
        <span className={cn("absolute inset-0 rounded-full border-[1.5px] transition-colors", selected ? "border-link" : "border-text-3")} />
        <span
          className={cn(
            "grid size-5 place-items-center rounded-full bg-brand text-on-brand transition-[scale,opacity] duration-250 ease-spring",
            selected ? "scale-100 opacity-100" : "scale-50 opacity-0",
          )}
        >
          <Check className="size-3" strokeWidth={3.5} />
        </span>
      </span>
    </button>
  );
}
