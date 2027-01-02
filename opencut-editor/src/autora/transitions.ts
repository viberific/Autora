/**
 * How a clip comes in and goes out (docs/MEDIA-MENUS.md, Video). It is kept with the clip's own properties, so it is undone, saved,
 * copied and read like any of them: `transition.in` (one of the kinds below), `transition.in.from` and `transition.in.seconds`; the
 * same with `out`. On a cut, the clip before stays on for as long as the next one takes to come in: nothing moves on the timeline.
 *
 * This file is the arithmetic alone, and says nothing of the editor or the page. plain/dress.ts puts it on the picture.
 */
export const KINDS = [
  { value: "none", label: "None" },
  { value: "dissolve", label: "Dissolve" },
  { value: "fade", label: "Fade" },
  { value: "push", label: "Push" },
  { value: "cover", label: "Cover" },
  { value: "wipe", label: "Wipe" },
  { value: "circle", label: "Circle" },
  { value: "zoom", label: "Zoom" },
  { value: "blur", label: "Blur" },
] as const;
export type Kind = Exclude<(typeof KINDS)[number]["value"], "none">;
export const SIDES = [
  { value: "left", label: "Left" }, { value: "right", label: "Right" }, { value: "top", label: "Top" }, { value: "bottom", label: "Bottom" },
] as const;
export type Side = (typeof SIDES)[number]["value"];
export const HAS_SIDE: readonly string[] = ["push", "cover", "wipe"];
export const LENGTH = { min: 0.1, max: 3, usual: 0.6 };

export interface Transition { kind: Kind; from: Side; seconds: number }
type Params = Readonly<Record<string, unknown>>;

/** What a clip has for one of its ends, or null. */
export function transitionOf(params: Params, end: "in" | "out"): Transition | null {
  const kind = params[`transition.${end}`];
  if (!KINDS.some((k) => k.value === kind && kind !== "none")) return null;
  const side = params[`transition.${end}.from`], seconds = Number(params[`transition.${end}.seconds`]);
  return {
    kind: kind as Kind, from: SIDES.find((s) => s.value === side)?.value ?? "right",
    seconds: Number.isFinite(seconds) && seconds > 0 ? Math.min(LENGTH.max, Math.max(LENGTH.min, seconds)) : LENGTH.usual,
  };
}

/** What both its ends have, as the agent is told it. */
export function endsOf(params: Params): { in?: Transition; out?: Transition } | undefined {
  const comes = transitionOf(params, "in"), goes = transitionOf(params, "out");
  return comes || goes ? { ...(comes && { in: comes }), ...(goes && { out: goes }) } : undefined;
}

const without = <T extends Params>(params: T, end: "in" | "out"): T =>
  Object.fromEntries(Object.entries(params).filter(([key]) => key !== `transition.${end}` && !key.startsWith(`transition.${end}.`))) as T;
/** The halves of a clip cut in two: it still comes in and goes out, but not at the cut. */
export function halves<T extends { params: Params }>(clips: T[]): T[] {
  return clips.map((clip, i) => ({ ...clip, params: without(clip.params, i === 0 ? "out" : "in") }));
}

/** What is done to a clip's picture at one moment: moved by parts of the whole picture's size, made larger, seen through, blurred (0 to 1), or
    shown in part. `hides`: the part shown is the rest of it. */
export interface Look { x: number; y: number; scale: number; opacity: number; blur: number; part: { shape: "wipe" | "circle"; from: Side; gone: number; hides: boolean } | null }
const PLAIN: Look = { x: 0, y: 0, scale: 1, opacity: 1, blur: 0, part: null };
const clamp = (n: number) => Math.min(1, Math.max(0, n));
/** Starts and ends gently. */
const ease = (p: number) => { const t = clamp(p); return t * t * (3 - 2 * t); };
/** Where the side is, from the middle of the picture. */
const TOWARD: Record<Side, readonly [number, number]> = { left: [-1, 0], right: [1, 0], top: [0, -1], bottom: [0, 1] };

/** The clip that comes in, `p` of the way (0 to 1). */
export function coming({ kind, from }: Transition, p: number): Look {
  const q = ease(p), [x, y] = TOWARD[from];
  switch (kind) {
    case "dissolve": return { ...PLAIN, opacity: clamp(p) };
    case "fade": return { ...PLAIN, opacity: clamp(p * 2 - 1) };
    case "push": case "cover": return { ...PLAIN, x: x * (1 - q), y: y * (1 - q) };
    case "wipe": case "circle": return { ...PLAIN, part: { shape: kind, from, gone: q, hides: false } };
    case "zoom": return { ...PLAIN, scale: 0.7 + 0.3 * q, opacity: clamp(p * 1.4) };
    case "blur": return { ...PLAIN, opacity: clamp(p * 2 - 0.5), blur: 1 - q };
  }
}

const ACROSS: Record<Side, Side> = { left: "right", right: "left", top: "bottom", bottom: "top" };

/** The clip under it, which the other one takes the place of; `alone`: it goes and nothing comes, and `from` is the side it goes to. */
export function going({ kind, from }: Transition, p: number, alone = false): Look {
  const q = ease(p), [x, y] = TOWARD[from];
  switch (kind) {
    // Under one that is half seen through it is whole, or the picture would go dark in the middle; it goes once that one is nearly all there.
    case "dissolve": return { ...PLAIN, opacity: alone ? 1 - clamp(p) : 1 - clamp(p * 4 - 3) };
    case "fade": return { ...PLAIN, opacity: alone ? 1 - clamp(p) : 1 - clamp(p * 2) };
    case "push": return { ...PLAIN, x: alone ? x * q : -x * q, y: alone ? y * q : -y * q };
    case "cover": return alone ? { ...PLAIN, x: x * q, y: y * q } : PLAIN;
    case "wipe": case "circle": return { ...PLAIN, part: { shape: kind, from: alone ? ACROSS[from] : from, gone: q, hides: true } };
    case "zoom": return { ...PLAIN, scale: 1 + 0.35 * q, opacity: 1 - clamp(p * (alone ? 1 : 1.4)) };
    case "blur": return { ...PLAIN, opacity: alone ? 1 - clamp(p * 2 - 1) : 1 - clamp(p * 4 - 3), blur: q };
  }
}

interface Timed { id: string; type: string; startTime: number; duration: number; params: Params }
/** What a clip does over its time, in the editor's own ticks: in from `start`, out to `end`, and `under` the next one from `end` on. */
export interface Plan { start: number; end: number; in: (Transition & { ticks: number }) | null; out: (Transition & { ticks: number }) | null; under: (Transition & { ticks: number }) | null }

/** One track's clips in their order, and what each does; a clip with another coming in over its end is on for that much longer. */
export function planned<T extends Timed>(clips: readonly T[], second: number): { clips: T[]; plans: Map<string, Plan> } {
  const plans = new Map<string, Plan>();
  const timed = (clip: T, end: "in" | "out") => {
    const t = clip.type === "effect" || clip.type === "audio" ? null : transitionOf(clip.params, end);
    return t && { ...t, ticks: Math.max(1, Math.min(Math.round(t.seconds * second), clip.duration)) };
  };
  const made = clips.map((clip, i) => {
    const next = clips[i + 1], end = clip.startTime + clip.duration;
    // Clips that touch, give or take a hundredth of a second.
    const over = next && Math.abs(next.startTime - end) <= second / 100 ? timed(next, "in") : null;
    const plan: Plan = { start: clip.startTime, end, in: timed(clip, "in"), out: over ? null : timed(clip, "out"), under: over };
    if (!plan.in && !plan.out && !plan.under) return clip;
    plans.set(clip.id, plan);
    return over ? { ...clip, duration: clip.duration + over.ticks } : clip;
  });
  return { clips: made, plans };
}

/** How a clip looks at a moment, or null where nothing is done to it. */
export function lookAt(plan: Plan, time: number): Look | null {
  if (plan.under && time >= plan.end) return going(plan.under, (time - plan.end) / plan.under.ticks);
  if (plan.in && time < plan.start + plan.in.ticks) return coming(plan.in, (time - plan.start) / plan.in.ticks);
  if (plan.out && time >= plan.end - plan.out.ticks) return going(plan.out, (time - plan.end + plan.out.ticks) / plan.out.ticks, true);
  return null;
}
