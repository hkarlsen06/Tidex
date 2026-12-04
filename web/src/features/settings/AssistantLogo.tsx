import type { Assistant } from "./assistants";

const centered = "absolute start-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rtl:translate-x-1/2";

/** The assistant's own mark, unchanged, at the same visual size for both. */
export function AssistantLogo({ assistant, size }: { assistant: Assistant; size: number }) {
  const drawn = size / assistant.logoFill;
  const style = { width: drawn, height: drawn, maxWidth: "none" } as const;
  return (
    <span className="relative inline-block shrink-0 overflow-hidden" style={{ width: size, height: size }} aria-hidden>
      <img src={assistant.logo.light} alt="" style={style} className={`${centered} dark:hidden`} />
      <img src={assistant.logo.dark} alt="" style={style} className={`${centered} hidden dark:block`} />
    </span>
  );
}
