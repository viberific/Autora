import type { EditorCore } from "@/core";
import type { SceneTracks, TimelineElement } from "@/timeline";
import { mediaTimeFromSeconds, mediaTimeToSeconds } from "@/wasm";
import { ADJUST } from "./adjust";
import { endsOf } from "./transitions";

/** Shared by the typed commands: seconds in and out, argument checks, and the project as the agent reads it. */

export const sec = (s: number) => mediaTimeFromSeconds({ seconds: s });
export const toSec = (t: number) => Math.round(mediaTimeToSeconds({ time: t as never }) * 1000) / 1000;

export function num(args: Record<string, unknown>, key: string): number | undefined {
  const v = args[key];
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}
export function str(args: Record<string, unknown>, key: string): string | undefined {
  const v = args[key];
  return typeof v === "string" && v ? v : undefined;
}
export function need<T>(v: T | undefined, what: string): T {
  if (v === undefined) throw new Error(`${what} is required`);
  return v;
}

export function allTracks(tracks: SceneTracks) {
  return [...tracks.overlay, tracks.main, ...tracks.audio];
}

export function findElement(editor: EditorCore, elementId: string) {
  const tracks = editor.scenes.getActiveScene().tracks;
  for (const track of allTracks(tracks)) {
    const element = (track.elements as TimelineElement[]).find((e) => e.id === elementId);
    if (element) return { track, element };
  }
  throw new Error(`No clip with id ${elementId}. Ask for the project state to see the ids.`);
}

/** Light and colour that is not at rest. */
const changed = (params: Record<string, unknown>) => Object.fromEntries(Object.entries(params).filter(([, v]) => typeof v === "number" && v !== 0));

export function describe(element: TimelineElement) {
  const base = {
    id: element.id,
    type: element.type,
    name: element.name,
    start: toSec(element.startTime),
    duration: toSec(element.duration),
    trimStart: toSec(element.trimStart),
    trimEnd: toSec(element.trimEnd),
  };
  const extra: Record<string, unknown> = {};
  if ("mediaId" in element) extra.mediaId = element.mediaId;
  if (element.type === "text") {
    extra.text = element.params.content;
    const { fontFamily, fontSize, color, textAlign, fontWeight } = element.params as Record<string, unknown>;
    extra.style = { fontFamily, fontSize, color, textAlign, fontWeight };
  }
  if ("effects" in element && element.effects?.length) extra.effects = element.effects.map((e) => ({ id: e.id, type: e.type, enabled: e.enabled, ...(e.type === ADJUST ? { params: changed(e.params) } : {}) }));
  // A layer of it, the same way: its own id stands for the effect's.
  if (element.type === "effect" && element.effectType === ADJUST) extra.effects = [{ id: element.id, type: ADJUST, enabled: true, params: changed(element.params) }];
  if ("masks" in element && element.masks?.length) extra.mask = { id: element.masks[0].id, type: element.masks[0].type };
  if (element.animations) {
    const keyed = Object.entries(element.animations as Record<string, { keys?: Array<{ id: string; time: number }> } | undefined>)
      .filter(([, channel]) => channel?.keys?.length)
      .map(([property, channel]) => ({ property, keys: (channel?.keys ?? []).map((k) => ({ id: k.id, at: toSec(k.time) })) }));
    if (keyed.length) extra.keyframes = keyed;
  }
  // The few properties Panacea's Video panels show (src/lib/panacea/apps/video.ts); the rest are video_catalog's to list.
  if ("params" in element && element.params) {
    const p = element.params as Record<string, unknown>;
    const keep: Record<string, unknown> = {};
    for (const key of ["opacity", "volume", "muted", "transform.scaleX", "transform.scaleY", "color"]) if (p[key] !== undefined) keep[key] = p[key];
    if (Object.keys(keep).length) extra.params = keep;
  }
  const ends = endsOf(element.params as Record<string, unknown>);
  if (ends) extra.transition = ends;
  if ("retime" in element && element.retime) extra.speed = element.retime.rate;
  if ("hidden" in element && element.hidden) extra.hidden = true;
  if ("muted" in element && element.muted) extra.muted = true;
  return { ...base, ...extra };
}

export function state(editor: EditorCore) {
  const project = editor.project.getActive();
  const scene = editor.scenes.getActiveScene();
  const tracks = allTracks(scene.tracks).map((track) => ({
    id: track.id,
    type: track.type,
    name: track.name,
    clips: (track.elements as TimelineElement[]).map(describe),
  }));
  return {
    project: { id: project.metadata.id, name: project.metadata.name },
    canvas: project.settings.canvasSize,
    fps: project.settings.fps,
    duration: toSec(editor.timeline.getTotalDuration()),
    playhead: toSec(editor.playback.getCurrentTime()),
    playing: editor.playback.getIsPlaying(),
    tracks,
    media: editor.media.getAssets().map((a) => ({
      id: a.id,
      name: a.name,
      type: a.type,
      duration: a.duration ?? null,
      width: a.width ?? null,
      height: a.height ?? null,
    })),
  };
}

