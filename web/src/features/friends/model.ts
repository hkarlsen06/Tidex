import type { api } from "@convex/_generated/api";
import type { FunctionReturnType } from "convex/server";
import { type MessageKey, t } from "@/i18n";

export type Bootstrap = FunctionReturnType<typeof api.sharing.friendsBootstrap>;
export type Friend = Bootstrap["friends"][number];
export type Sharer = Bootstrap["sharers"][number];
export type PreviewPayload = Bootstrap["previewPayloads"][number];
export type InvitePreview = NonNullable<FunctionReturnType<typeof api.sharing.invitePreview>>;

/** The name fields Friend, SharedUser and InvitePreview share on iOS. */
export type Person = {
  firstName: string | null;
  username: string | null;
  email?: string | null;
  profilePictureUrl: string | null;
  oauthAvatarUrl: string | null;
};

/** Which way shifts flow between the viewer and a friend (FriendSectionType). */
export type Connection = "mutual" | "outgoing" | "incoming";

export function connectionOf(friend: Friend): Connection {
  if (friend.sharesWithMe && friend.iShareWith) return "mutual";
  return friend.iShareWith ? "outgoing" : "incoming";
}

/** Whether the viewer lets this friend see their pay (ShareRecipient.canSeeOwnerEarnings). Someone who isn't a friend doesn't. */
export const seesMyEarnings = (friend: Friend | undefined) => friend?.iShareWith?.showEarningsToThem === true;

/** `@name`, or null for a blank username. */
export function formattedUsername(person: Person): string | null {
  const username = person.username?.trim();
  if (!username) return null;
  return username.startsWith("@") ? username : `@${username}`;
}

/** firstName, then @username, then the email's local part (Friend.displayName). */
export function displayName(person: Person): string {
  if (person.firstName) return person.firstName;
  const username = formattedUsername(person);
  if (username) return username;
  if (person.email) return person.email.split("@")[0] || person.email;
  return t("share.recipient.unknown");
}

/** The first word of the display name, for toggles that name the friend. */
export const firstNameOnly = (person: Person) => displayName(person).split(" ")[0] || displayName(person);

/** The second line under the name: the username or email, never a repeat of the name. */
export function contactInfo(person: Person): string | null {
  const username = formattedUsername(person);
  if (username) return person.firstName ? username : null;
  if (person.email && person.firstName) return person.email;
  return null;
}

export const avatarUrl = (person: Person) => person.profilePictureUrl ?? person.oauthAvatarUrl;
/** The name an avatar without a picture takes its initials from. */
export const avatarName = (friend: Friend) => friend.firstName ?? friend.username ?? friend.email;

/** Whether the friend is kept out of the list: server-hidden incoming, or locally hidden outgoing. */
export function isHiddenInList(friend: Friend, hiddenOutgoing: readonly string[]) {
  return friend.sharesWithMe ? friend.sharesWithMe.hidden : hiddenOutgoing.includes(friend.id);
}

/** The earlier of the two shares' start dates (FriendProfileView.friendshipStartDate). */
export function friendsSince(friend: Friend): Date | null {
  const dates = [friend.sharesWithMe?.sharedAt, friend.iShareWith?.sharedAt]
    .filter((d): d is string => !!d)
    .map((d) => new Date(d))
    .filter((d) => !Number.isNaN(d.getTime()));
  return dates.length ? new Date(Math.min(...dates.map((d) => d.getTime()))) : null;
}

/** sharing:createShare and sharing:shareBack refusals, with the iOS copy (ShareFailure.message). */
const SHARE_FAILURES: Record<string, MessageKey> = {
  no_identifier: "sharing.error.noIdentifier",
  not_found: "sharing.error.notFound",
  self: "sharing.error.self",
  blocked: "sharing.error.blocked",
  exists: "sharing.error.exists",
};

/** The copy for a refused share. A code this build does not know gets the generic message. */
export const shareFailureMessage = (code: string | undefined) =>
  t(SHARE_FAILURES[code ?? ""] ?? "common.error.generic");

/** The link iOS shares and opens: the Tidex user id, nothing else. */
export const inviteLink = (userId: string) => `https://tidex.no/invite/${userId}`;
