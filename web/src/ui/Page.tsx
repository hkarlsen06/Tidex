import type { ReactNode } from "react";
import { cn } from "./cn";

/** View+AdaptiveLayout widths: form 480, content 560, card 520, tab 500; wide for desktop layouts. */
const widths = {
  form: "max-w-[480px]",
  tab: "max-w-[500px]",
  card: "max-w-[520px]",
  content: "max-w-[560px]",
  onboarding: "max-w-[600px]",
  wide: "max-w-[1100px]",
} as const;

export function Page({
  width = "wide",
  children,
  className,
}: {
  width?: keyof typeof widths;
  children: ReactNode;
  className?: string;
}) {
  return <div className={cn("mx-auto w-full min-w-0 px-4 pb-8 md:px-6 lg:px-8", widths[width], className)}>{children}</div>;
}
