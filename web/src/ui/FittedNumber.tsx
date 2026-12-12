import { type ReactNode, useLayoutEffect, useRef } from "react";
import { cn } from "./cn";

/** Keeps a total on one line and reserves the same height as the digits change. */
export function FittedNumber({
  children,
  className,
  align = "center",
}: {
  children: ReactNode;
  className?: string;
  align?: "center" | "end";
}) {
  const slot = useRef<HTMLSpanElement>(null);
  const number = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const box = slot.current;
    const value = number.current;
    if (!box || !value) return;
    // Both widths ignore transforms, including the scale set here and a dialog's entrance.
    const fit = () => {
      const width = box.clientWidth;
      const natural = value.offsetWidth;
      value.style.scale = width > 0 && natural > width ? String(width / natural) : "";
    };
    fit();
    const resize = new ResizeObserver(fit);
    resize.observe(box);
    resize.observe(value);
    return () => resize.disconnect();
  }, []);

  return (
    <span ref={slot} className={cn("flex w-full min-w-0 items-center overflow-clip", align === "end" ? "justify-end" : "justify-center", className)}>
      <span ref={number} className={cn("inline-flex w-max shrink-0 items-baseline whitespace-nowrap", align === "end" && "origin-right rtl:origin-left")}>{children}</span>
    </span>
  );
}
