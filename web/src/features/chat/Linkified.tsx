import { webRouteForDeepLink } from "@convex/lib/webRoutes";
import { useNavigate } from "@tanstack/react-router";
import { Fragment } from "react";

// FriendsChatMessageLinkifier: URLs with a scheme, tidex:// links and bare domains, with
// trailing punctuation trimmed. Bare domains after "@" are left alone, so emails stay text.
// A tidex:// link opens the matching screen here, as it does in the app; one the web has no
// screen for stays text.

const PATTERN =
  /(?:\b(?:https?|tidex):\/\/[^\s<>()[\]{}"']+)|(?<![@\w.-])(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}(?:\/[^\s<>()[\]{}"']*)?/gi;
const TRAILING = /[.,!?;:)\]}]+$/;

function href(text: string): string {
  if (/^[a-z][a-z0-9+.-]*:/i.test(text)) return text.replace(/^http:/i, "https:");
  return `https://${text}`;
}

export function Linkified({ text, linkClassName }: { text: string; linkClassName?: string }) {
  const navigate = useNavigate();
  const parts: React.ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(PATTERN)) {
    const raw = match[0].replace(TRAILING, "");
    if (!raw.includes(".") && !raw.includes("://")) continue;
    const url = href(raw);
    const inApp = /^tidex:/i.test(url);
    const route = inApp ? webRouteForDeepLink(url) : null;
    if (inApp && route === null) continue;
    const start = match.index;
    parts.push(<Fragment key={`t${start}`}>{text.slice(last, start)}</Fragment>);
    parts.push(
      route === null ? (
        <a key={`a${start}`} href={url} target="_blank" rel="noopener noreferrer" className={linkClassName} onClick={(event) => event.stopPropagation()}>
          {raw}
        </a>
      ) : (
        <a
          key={`a${start}`}
          href={route}
          className={linkClassName}
          onClick={(event) => {
            event.stopPropagation();
            // A modified click opens the screen in a new tab, as the browser would.
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            void navigate({ href: route });
          }}
        >
          {raw}
        </a>
      ),
    );
    last = start + raw.length;
  }
  parts.push(<Fragment key="end">{text.slice(last)}</Fragment>);
  return <>{parts}</>;
}
