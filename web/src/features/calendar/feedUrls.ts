const path = (rawToken: string) => `/calendar-feed/${rawToken}.ics`;

const site = () => new URL(import.meta.env.VITE_CONVEX_SITE_URL);

/** The feed's URL on the deployment's HTTP actions host. It is https in production, http against a local backend. */
export const feedUrl = (rawToken: string) => `${site().origin}${path(rawToken)}`;
/** The same feed as webcal://, which Apple Calendar and other apps open as a subscription. */
export const webcalFeedUrl = (rawToken: string) => `webcal://${site().host}${path(rawToken)}`;

/** Google Calendar's "add by URL" page for the feed. */
export const googleCalendarUrl = (rawToken: string) =>
  `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcalFeedUrl(rawToken))}`;

const outlookUrl = (host: string, rawToken: string) =>
  `https://${host}/calendar/0/addfromweb?url=${encodeURIComponent(feedUrl(rawToken))}&name=Tidex`;

/** Outlook.com (personal accounts). */
export const outlookComUrl = (rawToken: string) => outlookUrl("outlook.live.com", rawToken);
/** Outlook on the web for Microsoft 365 work or school accounts. */
export const outlookWorkUrl = (rawToken: string) => outlookUrl("outlook.office.com", rawToken);
