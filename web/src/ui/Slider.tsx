import type { CSSProperties, InputHTMLAttributes } from "react";
import { cn } from "./cn";

/*
 * Chrome draws a native range in its own light grey, which glares on the dark theme, so the track
 * and thumb are drawn here: a brand fill up to the value on a muted track, and a white thumb like
 * the iOS slider.
 */
const RANGE = [
  "h-11 w-full cursor-pointer appearance-none rounded-full bg-transparent disabled:cursor-not-allowed disabled:opacity-50",
  "[&::-webkit-slider-runnable-track]:h-1.5 [&::-webkit-slider-runnable-track]:rounded-full",
  "[&::-webkit-slider-runnable-track]:bg-[linear-gradient(to_right,var(--tx-brand)_var(--fill),var(--range-rest)_var(--fill))]",
  "rtl:[&::-webkit-slider-runnable-track]:bg-[linear-gradient(to_left,var(--tx-brand)_var(--fill),var(--range-rest)_var(--fill))]",
  "[&::-webkit-slider-thumb]:-mt-[9px] [&::-webkit-slider-thumb]:size-6 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-white [&::-webkit-slider-thumb]:shadow-[0_1px_4px_rgb(0_0_0/0.35)]",
  "[&::-moz-range-track]:h-1.5 [&::-moz-range-track]:rounded-full [&::-moz-range-track]:bg-(--range-rest)",
  "[&::-moz-range-progress]:h-1.5 [&::-moz-range-progress]:rounded-full [&::-moz-range-progress]:bg-brand",
  "[&::-moz-range-thumb]:size-6 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-white [&::-moz-range-thumb]:shadow-[0_1px_4px_rgb(0_0_0/0.35)]",
].join(" ");

export type SliderProps = Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "min" | "max" | "value"> & { min: number; max: number; value: number };

/** A range input drawn like the iOS slider. */
export function Slider({ min, max, value, className, style, ...input }: SliderProps) {
  const fill = max > min ? ((Math.min(Math.max(value, min), max) - min) / (max - min)) * 100 : 0;
  const vars = { "--fill": `${fill}%`, "--range-rest": "color-mix(in srgb, var(--tx-text-3) 30%, transparent)" } as CSSProperties;
  return <input {...input} type="range" min={min} max={max} value={value} style={{ ...vars, ...style }} className={cn(RANGE, className)} />;
}
