import { api } from "@convex/_generated/api";
import type { FunctionReturnType } from "convex/server";
import { createContext, useContext } from "react";
import { t } from "@/i18n";

export type CurrentUser = NonNullable<FunctionReturnType<typeof api.users.current>>;

/** The signed-in Tidex user, ready once sign-in, terms and onboarding gates have passed. */
export type Viewer = CurrentUser & {
  /** name, else the email's local part (AppCoordinator.displayName). */
  displayName: string;
  /** First word of the display name, for the Profile tab. */
  firstName: string;
};

export function toViewer(user: CurrentUser): Viewer {
  const displayName = user.name?.trim() || user.email?.split("@")[0] || "";
  return { ...user, displayName, firstName: displayName.split(/\s+/)[0] || t("tabs.profile") };
}

export const ViewerContext = createContext<Viewer | null>(null);

/** The signed-in user. Only screens inside the signed-in app can call it. */
export function useViewer(): Viewer {
  const viewer = useContext(ViewerContext);
  if (viewer === null) throw new Error("useViewer() outside the signed-in app");
  return viewer;
}

/** The signed-in user, or null on screens shown before sign-in finishes. */
export const useOptionalViewer = () => useContext(ViewerContext);
