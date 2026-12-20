import { useEffect, useRef } from "react";

/**
 * The live bar's voice: a row of bars along its foot that moves with whoever
 * has the floor.
 *
 * Each moment has its own motion, so the bar says whose turn it is before a
 * word is read:
 *
 *   idle      a slow ripple: listening, nobody talking
 *   voice     bars that jump with the level of the voice talking now (the
 *             microphone while the person talks, Autora's own voice while it
 *             answers), loudest in the middle
 *   thinking  a bright comet running along the row: working on it
 *   flat      a still line: the microphone is starting, or is not open
 *
 * `early` lays a faint comet under the voice while the person is still
 * talking and their words have already gone ahead (the early start in
 * LiveChat): it is working while they talk.
 *
 * One canvas, drawn at most once a frame (every other frame under a finger),
 * nothing while the tab is hidden, and a single still picture when the device
 * asks for reduced motion. The colour is the bar's own --voice, so it changes
 * with the moment and with the theme, and it eases from one colour to the next
 * rather than snapping.
 */
export type WaveMode = "idle" | "voice" | "thinking" | "flat";

/** Bars in the row: enough to read as a wave, few enough to stay cheap. */
const BARS = 36;

/**
 * Where each bar wants to be, 0..1, at time `t` seconds. Pure, so the shapes
 * can be checked without a canvas.
 */
export function waveAt(mode: WaveMode, level: number, t: number, n = BARS, out = new Float32Array(n)): Float32Array {
  const loud = Math.max(0, Math.min(1, level));
  for (let i = 0; i < n; i += 1) {
    const x = n > 1 ? i / (n - 1) : 0.5;
    let h: number;
    if (mode === "voice") {
      /* Loudest in the middle, falling off to the ends; each bar flickers on
         its own beat so the row reads as a voice, not a bar chart. */
      const envelope = Math.exp(-(((x - 0.5) / 0.3) ** 2));
      const flicker = 0.5 + 0.5 * Math.abs(Math.sin(t * 7.3 + i * 1.7) * Math.sin(t * 3.1 + i * 0.9));
      h = 0.07 + loud * (0.25 + 0.75 * envelope) * flicker;
    } else if (mode === "thinking") {
      h = 0.07 + 0.5 * comet(x, t);
    } else if (mode === "idle") {
      h = 0.08 + 0.06 * (0.5 + 0.5 * Math.sin(t * 1.3 - i * 0.38));
    } else {
      h = 0.04;
    }
    out[i] = Math.max(0.03, Math.min(1, h));
  }
  return out;
}

/** A soft bump running left to right, about once every two and a half seconds. */
function comet(x: number, t: number): number {
  const head = ((t * 0.45) % 1.3) - 0.15;
  const d = x - head;
  /* A short lead and a long tail behind it. */
  return d > 0 ? Math.exp(-((d / 0.05) ** 2)) : Math.exp(-((d / 0.16) ** 2));
}

type Rgb = [number, number, number];

/** A CSS colour the page gave us (#rgb, #rrggbb or rgb()), or null. */
export function parseColor(raw: string): Rgb | null {
  const s = raw.trim();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s);
  if (hex) {
    const h = hex[1].length === 3 ? hex[1].split("").map((c) => c + c).join("") : hex[1];
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  const rgb = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i.exec(s);
  return rgb ? [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])] : null;
}

export function LiveWave({ mode, level, early = false }: { mode: WaveMode; level: number; early?: boolean }) {
  const canvas = useRef<HTMLCanvasElement | null>(null);
  /* Read every frame, written every render: the loop is never restarted for a
     new level, which arrives many times a second. */
  const live = useRef({ mode, level, early });
  live.current = { mode, level, early };

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx) return;
    const host = el.closest(".live-bar") as HTMLElement | null;
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    const touch = window.matchMedia?.("(pointer: coarse)").matches ?? false;
    const shown = new Float32Array(BARS);
    const goal = new Float32Array(BARS);
    const under = new Float32Array(BARS);
    let color: Rgb = [200, 200, 200];
    let warm: Rgb = [220, 160, 90];
    let frame = 0;
    let raf = 0;
    let width = 0;
    let height = 0;

    const size = () => {
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      width = el.clientWidth;
      height = el.clientHeight;
      el.width = Math.max(1, Math.round(width * ratio));
      el.height = Math.max(1, Math.round(height * ratio));
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    };
    size();
    const resized = typeof ResizeObserver === "function" ? new ResizeObserver(size) : null;
    resized?.observe(el);

    /** The bar's colour for this moment, read from the stylesheet. */
    const target = (): Rgb => {
      const css = host ? getComputedStyle(host) : null;
      return parseColor(css?.getPropertyValue("--voice") ?? "") ?? color;
    };
    color = target();
    warm = parseColor(getComputedStyle(document.documentElement).getPropertyValue("--warn")) ?? warm;

    const draw = (t: number) => {
      const { mode: m, level: l, early: e } = live.current;
      waveAt(m, l, t, BARS, goal);
      if (e && m === "voice") waveAt("thinking", 0, t, BARS, under);
      const want = target();
      for (let c = 0; c < 3; c += 1) color[c] += (want[c] - color[c]) * (still ? 1 : 0.12);
      ctx.clearRect(0, 0, width, height);
      const gap = width / BARS;
      const bar = Math.max(2, gap * 0.42);
      const paint = (values: Float32Array, rgb: Rgb, alpha: number) => {
        ctx.fillStyle = `rgba(${rgb[0] | 0}, ${rgb[1] | 0}, ${rgb[2] | 0}, ${alpha})`;
        for (let i = 0; i < BARS; i += 1) {
          const h = Math.max(2, values[i] * height);
          const x = i * gap + (gap - bar) / 2;
          ctx.beginPath();
          if (typeof ctx.roundRect === "function") ctx.roundRect(x, height - h, bar, h, bar / 2);
          else ctx.rect(x, height - h, bar, h);
          ctx.fill();
        }
      };
      if (e && m === "voice") paint(under, warm, 0.35);
      for (let i = 0; i < BARS; i += 1) {
        /* Up fast, down slowly: a syllable arrives at once and fades. */
        const k = still ? 1 : goal[i] > shown[i] ? 0.45 : 0.14;
        shown[i] += (goal[i] - shown[i]) * k;
      }
      paint(shown, color, 0.7);
    };

    if (still) {
      /* Reduced motion: the shape of the moment, held still, redrawn only when the moment changes. */
      draw(0);
      const watch = window.setInterval(() => draw(0), 400);
      return () => { window.clearInterval(watch); resized?.disconnect(); };
    }
    const start = performance.now();
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (document.hidden) return;
      frame += 1;
      if (touch && frame % 2) return;
      draw((now - start) / 1000);
    };
    raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); resized?.disconnect(); };
  }, []);

  return <canvas ref={canvas} className="live-bar-wave" aria-hidden="true" />;
}
