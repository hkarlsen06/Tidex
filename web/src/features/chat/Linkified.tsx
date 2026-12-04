import { Fragment } from "react";

// FriendsChatMessageLinkifier: URLs with a scheme, tidex:// links and bare domains, with
// trailing punctuation trimmed. Bare domains after "@" are left alone, so emails stay text.

const PATTERN =
  /(?:\b(?:https?|tidex):\/\/[^\s<>()[\]{}"']+)|(?<![@\w.-])(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}(?:\/[^\s<>()[\]{}"']*)?/gi;
const TRAILING = /[.,!?;:)\]}]+$/;

function href(text: string): string {
  if (/^[a-z][a-z0-9+.-]*:/i.test(text)) return text.replace(/^http:/i, "https:");
  return `https://${text}`;
}

export function Linkified({ text, linkClassName }: { text: string; linkClassName?: string }) {
  const parts: React.ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(PATTERN)) {
    const raw = match[0].replace(TRAILING, "");
    if (!raw.includes(".") && !raw.includes("://")) continue;
    const start = match.index;
    parts.push(<Fragment key={`t${start}`}>{text.slice(last, start)}</Fragment>);
    const url = href(raw);
    const isApp = url.startsWith("tidex://");
    parts.push(
      <a
        key={`a${start}`}
        href={isApp ? undefined : url}
        target="_blank"
        rel="noopener noreferrer"
        className={linkClassName}
        onClick={(event) => event.stopPropagation()}
      >
        {raw}
      </a>,
    );
    last = start + raw.length;
  }
  parts.push(<Fragment key="end">{text.slice(last)}</Fragment>);
  return <>{parts}</>;
}
