/**
 * What the piece's menu holds for the picked clips besides a title's own look (title.ts): how they come in and go out (transitions.ts), and
 * their light and colour (adjust.ts). Each is a set of controls the window draws (Autora's components/panacea/MenuControls.tsx), and what one
 * of them does here. With several clips picked they are all changed, in one step to undo.
 */
import type { EditorCore } from "@/core";
import { canElementBeHidden } from "@/timeline";
import type { TimelineElement } from "@/timeline";
import { buildEffectElement } from "@/timeline/element-utils";
import { buildDefaultEffectInstance } from "@/effects";
import { ADJUST, SETTINGS } from "./adjust";
import { allTracks, toSec } from "./helpers";
import { putAndPick, sameChange } from "./title";
import { HAS_SIDE, KINDS, LENGTH, SIDES, transitionOf, type Transition } from "./transitions";

type End = "in" | "out";
interface At { trackId: string; element: TimelineElement }
type Params = Record<string, unknown>;

function pickedClips(editor: EditorCore): At[] {
  const ids = new Set(editor.selection.getSelectedElements().map((s) => s.elementId));
  return allTracks(editor.scenes.getActiveScene().tracks).flatMap((track) => track.elements.filter((e) => ids.has(e.id)).map((element) => ({ trackId: track.id, element })));
}
/** Seen in the picture, and not a layer over it. */
const isSeen = ({ element }: At) => element.type !== "audio" && element.type !== "effect" && canElementBeHidden(element);

/** The clip that begins where this one ends, on its track. */
function after(editor: EditorCore, { trackId, element }: At): At | null {
  const track = allTracks(editor.scenes.getActiveScene().tracks).find((t) => t.id === trackId), end = toSec(element.startTime) + toSec(element.duration);
  const next = track?.elements.find((e) => e.id !== element.id && Math.abs(toSec(e.startTime) - end) <= 0.01);
  return next ? { trackId, element: next } : null;
}

/** Puts a transition on one end of clips, or takes it off (`kind` "none"); what is not said stays as it was. */
export function putTransition(editor: EditorCore, clips: At[], end: End, change: Partial<Record<keyof Transition, unknown>>, pushHistory = true): void {
  const key = `transition.${end}`;
  editor.timeline.updateElements({
    updates: clips.map(({ trackId, element }) => {
      const now = element.params as Params, had = transitionOf(now, end);
      const next = { kind: change.kind ?? had?.kind ?? "dissolve", from: change.from ?? had?.from ?? "right", seconds: change.seconds ?? had?.seconds ?? LENGTH.usual };
      const most = Math.max(LENGTH.min, Math.min(LENGTH.max, toSec(element.duration)));
      const params = { ...now, [key]: next.kind, [`${key}.from`]: next.from, [`${key}.seconds`]: Math.round(Math.min(most, Math.max(LENGTH.min, Number(next.seconds) || LENGTH.usual)) * 100) / 100 };
      return { trackId, elementId: element.id, patch: { params: params as never } };
    }),
    pushHistory,
  });
}

/** One end's controls; its ids begin with `id`. */
function endControls(id: string, heading: string, { element }: At, end: End): unknown[] {
  const t = transitionOf(element.params as Params, end);
  return [
    { kind: "choice", id: `${id}.kind`, label: heading, value: t?.kind ?? "none", options: KINDS },
    ...(t && HAS_SIDE.includes(t.kind) ? [{ kind: "choice", id: `${id}.from`, label: end === "in" ? "From" : "To", value: t.from, options: SIDES }] : []),
    ...(t ? [{ kind: "slider", id: `${id}.seconds`, label: "Seconds", value: t.seconds, min: LENGTH.min, max: LENGTH.max, step: 0.1 }] : []),
  ];
}

/** Where a clip's end is set: on the clip that follows, when one does, for the two share the cut. */
const endOf = (editor: EditorCore, clip: At): { at: At; end: End } => {
  const next = after(editor, clip);
  return next && isSeen(next) ? { at: next, end: "in" } : { at: clip, end: "out" };
};

export function lookControls(editor: EditorCore): Array<{ label: string; controls: unknown[] }> {
  const picked = pickedClips(editor), seen = picked.filter(isSeen), one = seen[0], groups: Array<{ label: string; controls: unknown[] }> = [];
  if (one && seen.length === picked.length) {
    const cut = endOf(editor, one);
    groups.push({ label: "Transition", controls: [
      ...endControls("transition.start", "Comes in", one, "in"),
      ...(seen.length === 1 ? endControls("transition.end", cut.end === "in" ? "Into the next clip" : "Goes out", cut.at, cut.end) : []),
    ] });
  }
  const lit = picked.filter((c) => isSeen(c) || isLight(c)), first = lit[0];
  if (first && lit.length === picked.length) {
    const now = lightOf(first);
    groups.push({ label: "Light and colour", controls: [
      ...SETTINGS.map(({ key, label, min }) => ({ kind: "slider", id: `light.${key}`, label, value: Number(now[key] ?? 0), min, max: 100, step: 1 })),
      ...(SETTINGS.some(({ key }) => Number(now[key] ?? 0) !== 0) ? [{ kind: "button", id: "light.reset", label: "As it was" }] : []),
    ] });
  }
  return groups;
}

/** A layer of light and colour over everything under it, rather than a clip with its own. */
const isLight = ({ element }: At) => element.type === "effect" && element.effectType === ADJUST;
const ownLight = (element: TimelineElement) => ("effects" in element ? element.effects : undefined)?.find((e) => e.type === ADJUST);
const lightOf = (at: At): Params => (isLight(at) ? at.element.params : ownLight(at.element)?.params ?? {}) as Params;

function putLight(editor: EditorCore, clips: At[], change: Params, pushHistory: boolean): void {
  editor.timeline.updateElements({
    updates: clips.map((at) => {
      const { trackId, element } = at;
      if (isLight(at)) return { trackId, elementId: element.id, patch: { params: { ...element.params, ...change } as never } };
      const effects = "effects" in element ? element.effects ?? [] : [], own = ownLight(element) ?? buildDefaultEffectInstance({ effectType: ADJUST });
      const changed = { ...own, params: { ...own.params, ...change } as typeof own.params };
      return { trackId, elementId: element.id, patch: { effects: effects.includes(own) ? effects.map((e) => (e === own ? changed : e)) : [changed, ...effects] } as never };
    }),
    pushHistory,
  });
}

/** One of them changed in the menu; false when it is none of them. */
export function setLook(editor: EditorCore, id: string, value: unknown): boolean {
  const clips = pickedClips(editor), [what, where, which] = id.split(".") as [string, string, string | undefined];
  if (!clips[0] || (what !== "transition" && what !== "light")) return false;
  const fresh = !sameChange(`${clips.map((c) => c.element.id).join()} ${id}`);
  if (what === "light") {
    putLight(editor, clips, where === "reset" ? Object.fromEntries(SETTINGS.map(({ key }) => [key, 0])) : { [where]: Math.round(Number(value) || 0) }, fresh);
    return true;
  }
  if (!which) return false;
  const cut = endOf(editor, clips[0]), change = { [which]: value };
  if (where === "end") putTransition(editor, [cut.at], cut.end, change, fresh || which !== "seconds");
  else putTransition(editor, clips, "in", change, fresh || which !== "seconds");
  return true;
}

/** Add > Adjustment: light and colour over everything under it, for as long as it lies there. */
export function addAdjustment(editor: EditorCore): void {
  putAndPick(editor, buildEffectElement({ effectType: ADJUST, startTime: editor.playback.getCurrentTime() }));
}
