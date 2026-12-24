import { useUser } from "@clerk/react";
import { api } from "@convex/_generated/api";
import { useQuery } from "convex/react";
import { Lock, UserLock } from "lucide-react";
import { useState } from "react";
import { useUserSettings } from "@/data/settings";
import { useOffline } from "@/data/connection";
import { useViewer } from "@/data/viewer";
import { t } from "@/i18n";
import { Collapse } from "@/ui/Collapse";
import { ListRow, ListSection } from "@/ui/List";
import { AvatarEditor } from "./profile/AvatarEditor";
import { DeleteAccountSection } from "./profile/DeleteAccount";
import { SessionsSection } from "./profile/SessionsSection";
import { EmailChangeSheet } from "./profile/EmailChangeSheet";
import { TextEditSheet } from "./profile/TextEditSheet";
import { TimeZoneSection } from "./profile/TimeZoneRow";
import { useProfileSaves } from "./profile/useProfileSaves";
import { SettingsError, SettingsPage } from "./SettingsPage";
import { sanitizeUsernameInput } from "./username";

type Editing = "name" | "username" | "email" | null;

/** ProfileSettingsView: picture, name, username, email, schedule time zone, security and delete. */
export function ProfileScreen() {
  const viewer = useViewer();
  const settings = useUserSettings();
  const { user } = useUser();
  const username = useQuery(api.sharing.myUsername, {});
  const saves = useProfileSaves();
  const offline = useOffline();
  const [editing, setEditing] = useState<Editing>(null);
  const [error, setError] = useState<string | null>(null);

  const name = viewer.name?.trim() ?? "";
  // While an admin acts as someone else, Clerk's user is still the admin. A name or email saved
  // through Clerk would change the admin's own account, so both rows show the other person's and lock.
  const acting = viewer.is_impersonating;
  const email = (acting ? null : user?.primaryEmailAddress?.emailAddress) ?? viewer.email ?? "";
  const oauthOnly = user && !acting ? !user.passwordEnabled && user.verifiedExternalAccounts.length > 0 : false;
  const canChangeEmail = !!user && !acting && user.passwordEnabled && !oauthOnly;
  const avatar = settings?.profile_picture_url ?? viewer.avatar_url;
  const close = (open: boolean) => !open && setEditing(null);

  return (
    <SettingsPage title={t("profile.title")}>
      <SettingsError error={error} onDismiss={() => setError(null)} />

      <div className="mb-6 flex flex-col items-center gap-2 pt-2 text-center wrap-anywhere">
        <AvatarEditor src={avatar} removable={!!settings?.profile_picture_url} name={name || viewer.displayName} onError={setError} disabled={offline} />
        <p className="max-w-full text-title2 font-semibold text-balance text-text">{name || t("profile.personalInfo.namePlaceholder")}</p>
        {/* The line is held while the username loads, so it fades in without moving the page, and closes if there is none. */}
        <Collapse open={username !== null} gap={8}>
          <p className="min-h-[1lh] text-subheadline text-text-2">{username && <span className="animate-fade-in">@{username}</span>}</p>
        </Collapse>
      </div>

      <ListSection
        header={t("profile.personalInfo.title")}
        footer={
          offline
            ? t("profile.offline.editingUnavailable")
            : acting
              ? t("web.settings.impersonating")
              : oauthOnly
              ? t("profile.emailChange.oauthOnlyHint")
              : canChangeEmail
                ? undefined
                : t("profile.personalInfo.emailHint")
        }
      >
        <ListRow
          title={t("profile.personalInfo.nameLabel")}
          value={name || t("profile.personalInfo.namePlaceholder")}
          chevron
          disabled={offline || acting}
          onClick={() => setEditing("name")}
        />
        <ListRow
          title={t("profile.personalInfo.username.label")}
          // Blank while it loads, not the placeholder, which would flash for anyone who has a username.
          value={username === undefined ? "" : username ? `@${username}` : t("profile.personalInfo.username.placeholder")}
          chevron
          disabled={username === undefined || offline}
          onClick={() => setEditing("username")}
        />
        <ListRow
          title={
            <span className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
              <span>{t("profile.personalInfo.emailLabel")}</span>
              <bdi dir="ltr" className="min-w-0 text-balance break-all text-text-2">{email}</bdi>
            </span>
          }
          chevron={canChangeEmail}
          disabled={offline}
          trailing={canChangeEmail ? undefined : <Lock className="size-4 shrink-0 text-text-3" aria-hidden />}
          onClick={canChangeEmail ? () => setEditing("email") : undefined}
        />
      </ListSection>

      <TimeZoneSection />

      <ListSection>
        <ListRow to="/settings/security" icon={UserLock} title={t("settings.menu.security.label")} />
      </ListSection>

      <SessionsSection />

      <DeleteAccountSection />

      <TextEditSheet
        open={editing === "name"}
        onOpenChange={close}
        title={t("profile.personalInfo.nameLabel")}
        label={t("profile.personalInfo.nameLabel")}
        placeholder={t("profile.personalInfo.namePlaceholder")}
        initial={name}
        save={(value) => saves.saveName(value, name)}
        inputProps={{ autoComplete: "name" }}
      />
      <TextEditSheet
        open={editing === "username"}
        onOpenChange={close}
        title={t("profile.personalInfo.username.label")}
        label={t("profile.personalInfo.username.label")}
        placeholder={t("profile.personalInfo.username.placeholder")}
        initial={username ?? ""}
        sanitize={sanitizeUsernameInput}
        save={(value) => saves.saveUsername(value, username ?? "")}
        inputProps={{ autoCapitalize: "none", autoCorrect: "off", spellCheck: false, autoComplete: "off" }}
      />
      <EmailChangeSheet open={editing === "email"} onOpenChange={close} />
    </SettingsPage>
  );
}
