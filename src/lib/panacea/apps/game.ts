/**
 * The Game panels' adapter (docs/archive/PANACEA-GAPS.md, G1): what a `game.*` control shows is read off the game in Autora
 * Games (the GDevelop project the server keeps), and moving it changes that project: the settings of the movement
 * behaviour on the object picked in the panel. Nothing about the game is kept on the canvas: the project is the one
 * source. The one value kept on the canvas is `game.object`, which object a control acts on.
 *
 * "Slippery" is the person's word for the behaviour's deceleration: a body that stops slowly slides. The rest of what a
 * game does is events the agent writes; the panels left for it (the level, enemies, win and lose, inventory, dialogue,
 * power-ups) hold the person's own choices and words for the agent to build, so the creative part stays theirs.
 *
 * Pure: shared by the server (which changes the project) and the page (which shows it).
 */
import type { Value } from "../atoms";
import { physicsBodies, physicsOf, readPhysics, writePhysics } from "../../gamephysics";
import { clamp } from "../../num";

export const GAME_OBJECT = "game.object";

/** The 3D physics a body has (src/lib/gamephysics.ts), in the words its panel uses. */
const BODY_BINDS = ["game.body", "game.weight", "game.bounce", "game.grip", "game.fall", "game.upright"] as const;
export const GAME_BINDS = [GAME_OBJECT, "game.speed", "game.jump", "game.gravity", "game.friction", ...BODY_BINDS] as const;
const isBodyBind = (bind: string) => (BODY_BINDS as readonly string[]).includes(bind);

/** Every `game.*` value something acts on: the adapter's, and what the panels that hold the person's choices keep. */
export const GAME_WIRED: readonly string[] = [
  ...GAME_BINDS, "game.tiles", "game.enemy", "game.aggro", "game.items", "game.lines", "game.powers", "game.win", "game.limit",
];

export const isGameBind = (bind: string): boolean => (GAME_BINDS as readonly string[]).includes(bind);

type Json = any;

/** The behaviours that move an object, with what each setting is called in them. */
const MOVERS = ["PlatformBehavior::PlatformerObjectBehavior", "TopDownMovementBehavior::TopDownMovementBehavior"];
const PLATFORMER = MOVERS[0]!;

/** How fast a body that stops quickest stops: the "grip" end of the Slippery slider. Slippery 0 is this; 100 is no braking. */
const GRIP = 2000;

const num = (v: Value): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const list = (v: unknown): Json[] => (Array.isArray(v) ? v : []);

/** Every object the game has, scene objects and global ones, that moves by a behaviour. */
function movers(project: Json): Array<{ object: Json; behavior: Json }> {
  const all = [...list(project?.layouts).flatMap((l) => list(l?.objects)), ...list(project?.objects)];
  const seen = new Set<string>();
  const out: Array<{ object: Json; behavior: Json }> = [];
  for (const object of all) {
    if (!object || typeof object.name !== "string" || seen.has(object.name)) continue;
    const behavior = list(object.behaviors).find((b) => MOVERS.includes(b?.type));
    if (behavior) { seen.add(object.name); out.push({ object, behavior }); }
  }
  return out;
}

/** The objects a person can pick: those that move by a behaviour, then those with 3D physics. */
export function gameOptions(project: Json): Array<{ value: string; label: string }> {
  const names = [...movers(project), ...physicsBodies(project)].map(({ object }) => object.name as string);
  return [...new Set(names)].map((name) => ({ value: name, label: name }));
}

/** The body a physics control acts on: the one picked, else the first with 3D physics. */
function body(project: Json, picked: unknown): { object: Json; behavior: Json } | null {
  const all = physicsBodies(project);
  return all.find((m) => m.object.name === picked) ?? all[0] ?? null;
}

/** The object a control acts on: the one picked, else the first that moves. */
function mover(project: Json, picked: unknown): { object: Json; behavior: Json } | null {
  const all = movers(project);
  return all.find((m) => m.object.name === picked) ?? all[0] ?? null;
}

/** What a control shows, read off the game; undefined when it has nothing for it (no moving object, or no such setting). */
export function readGame(project: Json, bind: string, picked?: unknown): Value | undefined {
  if (bind === GAME_OBJECT) return mover(project, picked)?.object.name ?? body(project, picked)?.object.name ?? "";
  if (isBodyBind(bind)) {
    const bd = body(project, picked);
    if (!bd) return undefined;
    const p = readPhysics(bd.behavior);
    switch (bind) {
      case "game.body": return p.body.toLowerCase();
      case "game.weight": return p.density;
      case "game.bounce": return Math.round(p.bounce * 100);
      case "game.grip": return Math.round(p.friction * 100);
      case "game.fall": return p.gravity;
      case "game.upright": return p.upright;
    }
  }
  const m = mover(project, picked);
  if (!m) return undefined;
  const b = m.behavior;
  switch (bind) {
    case "game.speed": return typeof b.maxSpeed === "number" ? Math.round(b.maxSpeed) : undefined;
    case "game.jump": return b.type === PLATFORMER && typeof b.jumpSpeed === "number" ? Math.round(b.jumpSpeed) : undefined;
    case "game.gravity": return b.type === PLATFORMER && typeof b.gravity === "number" ? Math.round(b.gravity) : undefined;
    case "game.friction": return typeof b.deceleration === "number" ? Math.round(clamp((1 - b.deceleration / GRIP) * 100, 0, 100)) : undefined;
  }
  return undefined;
}

/**
 * Changes the project, in place, to what a control was set to. Returns what was done, in a person's words, or an error
 * (a setting the object's behaviour does not have, like a jump on a top-down mover). `game.object` is not the game's.
 */
export function writeGame(project: Json, bind: string, v: Value, picked?: unknown): { did: string } | { error: string } {
  if (!isGameBind(bind) || bind === GAME_OBJECT) return { error: `nothing in the game answers to ${bind}` };
  if (isBodyBind(bind)) {
    const bd = body(project, picked);
    if (!bd) return { error: "no object in the game has 3D physics yet: bring one in from Autora 3D with physics (game_from_model)" };
    const who = bd.object.name;
    const n = num(v);
    // The panel speaks in percent for bounce and grip; the behaviour in 0 to 1.
    const spec: Record<string, unknown> =
      bind === "game.body" ? { body: v } :
      bind === "game.weight" ? { density: n } :
      bind === "game.bounce" ? { bounce: n === null ? n : n / 100 } :
      bind === "game.grip" ? { friction: n === null ? n : n / 100 } :
      bind === "game.fall" ? { gravity: n } :
      { upright: v === true };
    if (bind !== "game.body" && bind !== "game.upright" && n === null) return { error: "that is a number" };
    const asked = physicsOf(spec, readPhysics(bd.behavior));
    if ("error" in asked) return { error: asked.error };
    writePhysics(bd.behavior, asked.physics);
    const p = asked.physics;
    return { did: bind === "game.body" ? `${who} is ${p.body.toLowerCase()}` : bind === "game.upright" ? `${who} ${p.upright ? "stays upright" : "can tip over"}` : `${who}: ${bind.slice(5)} ${bind === "game.bounce" ? Math.round(p.bounce * 100) : bind === "game.grip" ? Math.round(p.friction * 100) : bind === "game.weight" ? p.density : p.gravity}` };
  }
  const m = mover(project, picked);
  if (!m) return { error: "no object in the game moves by a behaviour yet: add a player with a Platformer or Top-down movement behaviour" };
  const n = num(v);
  if (n === null) return { error: "that is a number" };
  const b = m.behavior;
  const who = m.object.name;
  const platformer = b.type === PLATFORMER;
  switch (bind) {
    case "game.speed": b.maxSpeed = clamp(Math.round(n), 0, 1000); return { did: `${who} runs at ${b.maxSpeed}` };
    case "game.jump":
      if (!platformer) return { error: `${who} moves top-down and does not jump` };
      b.jumpSpeed = clamp(Math.round(n), 0, 1500); return { did: `${who} jumps at ${b.jumpSpeed}` };
    case "game.gravity":
      if (!platformer) return { error: `${who} moves top-down and has no gravity` };
      b.gravity = clamp(Math.round(n), 0, 3000); return { did: `${who} has gravity ${b.gravity}` };
    case "game.friction": b.deceleration = Math.round(GRIP * (1 - clamp(n, 0, 100) / 100)); return { did: `${who} is ${Math.round(clamp(n, 0, 100))}% slippery` };
  }
  return { error: `nothing in the game answers to ${bind}` };
}

/* ---- How it feels: every number of the game a person tunes while playing, in the piece's menu (GameWindow.tsx). Two kinds: the
   settings above, of the thing picked (or the one that moves), and the numbers in the game's "Feel" variable, a structure the
   agent keeps what its own rules and scripts move by in, so that none of it is only in the code. ---- */

/** The global variable a game keeps its own feel in: a structure of numbers, each read by the rules every frame. */
const FEEL = "Feel";
const FEEL_BIND = "feel.";
export const isFeelBind = (bind: string): boolean => bind.startsWith(FEEL_BIND) && bind.length > FEEL_BIND.length;

/** What a running game is told when a setting moves (gdevelop-editor/overlay/GDJS/Runtime/autora-play.js). */
type Live = { autoraPlay: "feel"; name: string; value: number } | { autoraPlay: "set"; object: string; behavior: string; call: string; value: number };
export type FeelSetting = { bind: string; label: string; value: number; min: number; max: number; step: number; unit?: string };
export type Feel = { /** Whose settings these are: an object's name, or none for the game's own. */ of?: string; settings: FeelSetting[] };

/** The numbers of the game's own "Feel", wherever it was put: the game's variables, or a scene's. */
function feelNumbers(project: Json): Json[] {
  const holders = [project, ...list(project?.layouts)];
  const seen = new Set<string>();
  return holders.flatMap((h) => list(h?.variables)).filter((v) => v?.name === FEEL && v.type === "structure").flatMap((v) => list(v.children))
    .filter((c) => c && typeof c.name === "string" && Number.isFinite(Number(c.value)) && (c.type === "number" || c.type === undefined) && !seen.has(c.name) && !!seen.add(c.name));
}

/** "TopSpeed" as "Top speed". */
const inWords = (name: string): string => {
  const words = name.replace(/_/g, " ").replace(/([a-z0-9])([A-Z])/g, "$1 $2").trim().toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};
/** A slider's reach around a number nobody gave limits for: from nothing to three times it, to a round end. */
function reach(value: number): { min: number; max: number; step: number } {
  const far = Math.abs(value) * 3 || 1;
  const unit = 10 ** Math.floor(Math.log10(far));
  const max = Number((Math.ceil(far / unit) * unit).toPrecision(3));
  return { min: value < 0 ? -max : 0, max, step: Number((unit / 100).toPrecision(1)) };
}

const SETTINGS: Array<Omit<FeelSetting, "value">> = [
  { bind: "game.speed", label: "Run speed", min: 0, max: 1000, step: 5 },
  { bind: "game.jump", label: "Jump", min: 0, max: 1500, step: 5 },
  { bind: "game.gravity", label: "Gravity", min: 0, max: 3000, step: 10 },
  { bind: "game.friction", label: "Slippery", min: 0, max: 100, step: 1, unit: "%" },
  { bind: "game.weight", label: "Weight", min: 0.05, max: 20, step: 0.05 },
  { bind: "game.bounce", label: "Bounce", min: 0, max: 100, step: 1, unit: "%" },
  { bind: "game.grip", label: "Grip", min: 0, max: 100, step: 1, unit: "%" },
  { bind: "game.fall", label: "Gravity", min: -2, max: 3, step: 0.05, unit: "×" },
];

/** What can be tuned by hand now: the game's own numbers, then the settings of the thing picked, or with nothing picked of the one that moves. */
export function feelOf(project: Json, picked?: unknown): Feel[] {
  const out: Feel[] = [];
  const own = feelNumbers(project).slice(0, 24).map((c) => { const value = Number(c.value); return { bind: FEEL_BIND + String(c.name), label: inWords(String(c.name)), value, ...reach(value) }; });
  if (own.length) out.push({ settings: own });
  const options = gameOptions(project).map((o) => o.value);
  // Something picked that has nothing to tune is not answered with another thing's settings.
  const object = typeof picked === "string" && picked ? (options.includes(picked) ? picked : null) : mover(project, null)?.object.name ?? null;
  if (object) {
    const moves = movers(project).some((m) => m.object.name === object);
    const settings = SETTINGS.filter((s) => isBodyBind(s.bind) ? physicsBodies(project).some((b) => b.object.name === object) : moves)
      .flatMap((s) => { const value = readGame(project, s.bind, object); return typeof value === "number" ? [{ ...s, value }] : []; });
    if (settings.length) out.push({ of: object, settings });
  }
  return out;
}

/** Changes one number of the game's own feel, in place. */
export function writeFeel(project: Json, bind: string, v: Value): { did: string } | { error: string } {
  const n = num(v);
  const name = bind.slice(FEEL_BIND.length);
  const it = feelNumbers(project).find((c) => c.name === name);
  if (!it) return { error: `the game has no "${name}" in its ${FEEL} variable` };
  if (n === null) return { error: "that is a number" };
  it.value = n;
  return { did: `${inWords(name)} is ${n}` };
}

/** The same change, for the game that is running; null for what only a new start takes up. */
export function liveChange(project: Json, bind: string, value: number, object?: unknown): Live | null {
  if (isFeelBind(bind)) return { autoraPlay: "feel", name: bind.slice(FEEL_BIND.length), value };
  const at = isBodyBind(bind) ? body(project, object) : mover(project, object);
  const call = ({ "game.speed": "setMaxSpeed", "game.jump": "setJumpSpeed", "game.gravity": "setGravity", "game.friction": "setDeceleration", "game.weight": "setDensity", "game.bounce": "setRestitution", "game.grip": "setFriction", "game.fall": "setGravityScale" } as Record<string, string>)[bind];
  if (!at || !call) return null;
  const said = bind === "game.friction" ? GRIP * (1 - clamp(value, 0, 100) / 100) : bind === "game.bounce" || bind === "game.grip" ? value / 100 : value;
  return { autoraPlay: "set", object: at.object.name, behavior: at.behavior.name, call, value: said };
}
