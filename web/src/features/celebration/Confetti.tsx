import { useReducedMotion } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { consumeFirstShiftCelebration, useFirstShiftPending } from "./highlight";

// FirstShiftConfetti: a burst falling from above the top edge, played once per first shift.

const DELAY_MS = 300;
const EMIT_MS = 600;
const LIFE_MS = 3000;
/** Each piece fades out over the end of its life, so none is still showing when the canvas goes. */
const FADE_MS = 500;
const COUNT = 144;
const GRAVITY = 160;
const TOKENS = ["brand", "purple", "success", "warning", "danger"] as const;

type Particle = {
  x: number;
  start: number;
  speed: number;
  angle: number;
  spin: number;
  rotation: number;
  scale: number;
  color: string;
  strip: boolean;
};

const between = (min: number, max: number) => min + Math.random() * (max - min);

function makeParticles(width: number, colors: string[]): Particle[] {
  return Array.from({ length: COUNT }, (_, i) => ({
    x: Math.random() * width,
    start: Math.random() * EMIT_MS,
    speed: 170 + between(-100, 100),
    angle: between(-Math.PI / 5, Math.PI / 5),
    spin: between(-4, 4) + between(-4, 4),
    rotation: Math.random() * Math.PI * 2,
    scale: between(0.6, 1),
    color: colors[i % colors.length]!,
    strip: i % 2 === 0,
  }));
}

function draw(ctx: CanvasRenderingContext2D, particles: Particle[], elapsed: number) {
  for (const p of particles) {
    const age = (elapsed - p.start) / 1000;
    if (age < 0 || age * 1000 > LIFE_MS) continue;
    const x = p.x + p.speed * Math.sin(p.angle) * age;
    const y = -12 + p.speed * Math.cos(p.angle) * age + 0.5 * GRAVITY * age * age;
    ctx.save();
    ctx.globalAlpha = Math.max(0, 1 - 0.15 * age) * Math.min(1, (LIFE_MS - age * 1000) / FADE_MS);
    ctx.translate(x, y);
    ctx.rotate(p.rotation + p.spin * age);
    ctx.scale(p.scale, p.scale);
    ctx.fillStyle = p.color;
    ctx.beginPath();
    if (p.strip) ctx.roundRect(-5, -3, 10, 6, 1.5);
    else ctx.ellipse(0, 0, 3.5, 3.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

/**
 * Plays once when the first-shift flag is set. Reduced motion clears the flag and plays nothing. The
 * canvas is mounted only while the burst plays: Safari fills its toolbar with the page colour while a
 * fixed layer covers the page, which would hide the page scrolling under it.
 */
export function Confetti() {
  const pending = useFirstShiftPending();
  const reduce = useReducedMotion();
  const [playing, setPlaying] = useState(false);
  const stop = useCallback(() => setPlaying(false), []);

  useEffect(() => {
    if (!pending) return;
    if (!consumeFirstShiftCelebration() || reduce) return;
    setPlaying(true);
  }, [pending, reduce]);

  return playing ? <Burst onEnd={stop} /> : null;
}

function Burst({ onEnd }: { onEnd: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx) return;

    const ratio = window.devicePixelRatio || 1;
    const width = window.innerWidth;
    const height = window.innerHeight;
    el.width = width * ratio;
    el.height = height * ratio;
    const style = getComputedStyle(document.documentElement);
    const colors = TOKENS.map((token) => style.getPropertyValue(`--color-${token}`).trim() || "#0a84ff");
    const particles = makeParticles(width, colors);

    let begin = 0;
    let frame = 0;
    const tick = (time: number) => {
      begin ||= time;
      const elapsed = time - begin;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0, 0, width, height);
      draw(ctx, particles, elapsed);
      if (elapsed < EMIT_MS + LIFE_MS) frame = requestAnimationFrame(tick);
      else onEnd();
    };
    const timer = window.setTimeout(() => {
      frame = requestAnimationFrame(tick);
    }, DELAY_MS);
    return () => {
      window.clearTimeout(timer);
      cancelAnimationFrame(frame);
    };
  }, [onEnd]);

  return <canvas ref={canvas} aria-hidden className="pointer-events-none fixed inset-0 z-[100] size-full" />;
}
