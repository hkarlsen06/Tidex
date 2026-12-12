import { useEffect } from "react";
import { t } from "@/i18n";

/**
 * The first stop for Tab. It shows only after a Tab press: a dialog that closes after a tap can hand
 * focus to it by script, and Chrome then counts that as :focus-visible too.
 */
export function SkipLink() {
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.input = "pointer";
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Tab") root.dataset.input = "keyboard";
    };
    const onPointer = () => {
      root.dataset.input = "pointer";
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointerdown", onPointer, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pointerdown", onPointer, true);
      delete root.dataset.input;
    };
  }, []);

  return (
    <a
      href="#main"
      className="pointer-events-none fixed start-2 top-2 z-50 max-w-[calc(100%-1rem)] -translate-y-full rounded-full bg-brand px-4 py-2 text-subheadline font-semibold text-on-brand opacity-0 transition-[translate,opacity] duration-150 ease-out [html[data-input=keyboard]_&:focus-visible]:pointer-events-auto [html[data-input=keyboard]_&:focus-visible]:translate-y-0 [html[data-input=keyboard]_&:focus-visible]:opacity-100"
    >
      {t("web.a11y.skipToContent")}
    </a>
  );
}
