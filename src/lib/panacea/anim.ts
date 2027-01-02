/**
 * An animation on the canvas (intent/2027-01-02-canvas-animation.md): a stage, the characters on it, and what each does and when. What the
 * person moves by hand and what Autora is asked for are the same list of moves, changed by the same functions. How a character looks and
 * moves at a moment is figures.ts.
 *
 * Shared by the server and the page, so written without DOM or Node types.
 */

import type { Value } from "./atoms";
import type { ParamSpec } from "./surfaces";

/** A move of the whole body: one at a time, in a row. The first three may go somewhere. */
export const BODY_MOVES = { walk: "Walk", run: "Run", jump: "Jump", sit: "Sit down", dance: "Dance", bow: "Bow" } as const;
/** A move of the arms, which goes with whatever the body does. */
export const ARM_MOVES = { wave: "Wave", point: "Point", clap: "Clap", cheer: "Cheer" } as const;
export const MOVES: Record<MoveKind, string> = { ...BODY_MOVES, ...ARM_MOVES };
export type MoveKind = keyof typeof BODY_MOVES | keyof typeof ARM_MOVES;
export const GOES: readonly MoveKind[] = ["walk", "run", "jump"];
const isArms = (kind: MoveKind) => kind in ARM_MOVES;

export interface Spot { x: number; y: number }
export interface Move { id: string; do: MoveKind; /** s from the start */ from: number; for: number; to?: Spot }

/** The cast: what each is called, how fast it goes (its own heights a second), and the colours it has. */
export const FIGURES = {
  woman: { label: "Woman", legs: 2, size: 300, walk: 0.8, run: 2, colours: { skin: "#e0a98a", hair: "#4a2f27", top: "#c65b4b", legs: "#34465e", shoes: "#2b2b30" } },
  man: { label: "Man", legs: 2, size: 320, walk: 0.82, run: 2.1, colours: { skin: "#c98f6b", hair: "#2a211d", top: "#3f7a86", legs: "#4a4a55", shoes: "#3a2b22" } },
  child: { label: "Child", legs: 2, size: 200, walk: 0.9, run: 2, colours: { skin: "#eab893", hair: "#8a5a2b", top: "#e2a33c", legs: "#4f6f8f", shoes: "#b0483c" } },
  robot: { label: "Robot", legs: 2, size: 280, walk: 0.7, run: 1.8, colours: { skin: "#c9d2da", hair: "#e2574c", top: "#8fa3b3", legs: "#6d7f8d", shoes: "#46535e" } },
  dog: { label: "Dog", legs: 4, size: 150, walk: 1.5, run: 4.2, colours: { skin: "#b9814f", hair: "#7c4f2c", top: "#c0483c" } },
  cat: { label: "Cat", legs: 4, size: 110, walk: 1.5, run: 4.5, colours: { skin: "#8d8f98", hair: "#62646d", top: "#3f7a86" } },
  picture: { label: "Picture", legs: 0, size: 240, walk: 0.8, run: 2, colours: {} },
} as const satisfies Record<string, { label: string; legs: number; size: number; walk: number; run: number; colours: Partial<Record<Part, string>> }>;
export type FigureName = keyof typeof FIGURES;
export type Part = "skin" | "hair" | "top" | "legs" | "shoes";
/** What a colour is of, on this figure. */
export const partName = (as: FigureName, part: Part): string =>
  as === "robot" ? { skin: "Head", hair: "Light", top: "Body", legs: "Limbs", shoes: "Feet" }[part]
    : FIGURES[as].legs === 4 ? { skin: "Coat", hair: "Ears and tail", top: "Collar", legs: "", shoes: "" }[part]
      : { skin: "Skin", hair: "Hair", top: "Top", legs: "Trousers", shoes: "Shoes" }[part];

export interface Actor extends Spot {
  id: string; name: string; as: FigureName;
  /** How tall, in the stage's pixels. Its x and y are where it stands when the animation begins. */
  size: number;
  /** Looks to the left until it goes somewhere. */
  left?: boolean;
  colours: Partial<Record<Part, string>>;
  moves: Move[];
  /** A picture of the person's own, and its width for each bit of height. */
  artifact?: string; wide?: number;
}
export interface AnimState { w: number; h: number; /** s */ long: number; /** A colour behind everyone, or "" for see-through. */ back: string; actors: Actor[]; /** What is picked. */ sel?: string; selMove?: string }

const LONGEST = 120, MOST_ACTORS = 24, MOST_MOVES = 200;
export const FPS = 30;
export const createAnim = (): AnimState => ({ w: 1280, h: 720, long: 4, back: "", actors: [] });

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const r2 = (v: number) => Math.round(v * 100) / 100;
const num = (v: unknown, otherwise: number) => (typeof v === "number" && Number.isFinite(v) ? v : otherwise);
const COLOUR = /^#[0-9a-f]{6}$/i;
const ends = (m: Move) => m.from + m.for;
const fresh = (s: AnimState, letter: string) => {
  const used = new Set(s.actors.flatMap((a) => [a.id, ...a.moves.map((m) => m.id)]));
  let n = 1;
  while (used.has(`${letter}${n}`)) n++;
  return `${letter}${n}`;
};

/** Where a character has got to when everything up to `t` is done. */
export function standsAt(a: Actor, t: number): Spot {
  let at: Spot = { x: a.x, y: a.y };
  for (const m of a.moves) if (m.to && ends(m) <= t + 1e-6) at = m.to;
  return at;
}

/** How long a walk or a run to there takes at its own pace; a jump takes as long as a jump does. */
export function timeFor(a: Actor, kind: MoveKind, from: Spot, to?: Spot): number {
  const far = to ? Math.hypot(to.x - from.x, to.y - from.y) : 0;
  if (kind === "walk" || kind === "run") return far > 1 ? r2(Math.max(0.4, far / (FIGURES[a.as][kind] * a.size) + 0.25)) : 2;
  return kind === "jump" ? 1 : kind === "sit" ? 3 : 2;
}

/** The moves in order, none over another of its kind: a later one waits for the one before it. The film is as long as they need. */
function settle(s: AnimState): AnimState {
  const actors = s.actors.map((a) => {
    const moves = a.moves.map((m) => ({ ...m, from: r2(clamp(m.from, 0, LONGEST - 0.1)), for: r2(clamp(m.for, 0.2, LONGEST)) })).sort((x, y) => x.from - y.from);
    for (const arms of [false, true]) {
      let free = 0;
      for (const m of moves) if (isArms(m.do) === arms) { m.from = r2(Math.max(m.from, free)); free = ends(m); }
    }
    return { ...a, moves: moves.filter((m) => m.from < LONGEST).map((m) => (ends(m) > LONGEST ? { ...m, for: r2(LONGEST - m.from) } : m)).sort((x, y) => x.from - y.from) };
  });
  const last = Math.max(0, ...actors.flatMap((a) => a.moves.map(ends)));
  return { ...s, actors, long: r2(clamp(Math.max(s.long, last), 0.5, LONGEST)) };
}

type Made<T = unknown> = { anim: AnimState } & T;
export const actorOf = (s: AnimState, who: unknown): Actor | undefined => {
  const said = typeof who === "string" ? who.trim().toLowerCase() : "";
  return s.actors.find((a) => a.id === said) ?? s.actors.find((a) => a.name.toLowerCase() === said) ?? (who === undefined && s.actors.length === 1 ? s.actors[0] : undefined);
};
const onStage = (s: AnimState, x: number, y: number): Spot => ({ x: Math.round(clamp(x, -s.w, 2 * s.w)), y: Math.round(clamp(y, -s.h, 2 * s.h)) });

export function addActor(s: AnimState, o: { as: string; name?: string; x?: number; y?: number; size?: number; left?: boolean; colours?: unknown; artifact?: string; wide?: number }): string | Made<{ actor: Actor }> {
  if (!Object.hasOwn(FIGURES, o.as)) return `There is no "${o.as}" in the cast: ${Object.keys(FIGURES).join(", ")}.`;
  if (s.actors.length >= MOST_ACTORS) return `An animation holds ${MOST_ACTORS} characters.`;
  const as = o.as as FigureName;
  if (as === "picture" && !o.artifact) return "A picture needs the file of one.";
  const label = FIGURES[as].label;
  const alike = s.actors.filter((a) => a.name.replace(/ \d+$/, "") === label).length;
  const actor: Actor = {
    id: fresh(s, "a"), name: (o.name?.trim() || (alike ? `${label} ${alike + 1}` : label)).slice(0, 40), as, size: Math.round(clamp(num(o.size, FIGURES[as].size), 20, 2000)),
    // A little further along than the one before, so that two are not one.
    ...onStage(s, num(o.x, s.w * 0.25 + (s.actors.length % 5) * s.w * 0.12), num(o.y, s.h * 0.85)),
    ...(o.left ? { left: true } : {}), colours: coloursOf(o.colours), moves: [], ...(o.artifact ? { artifact: o.artifact, wide: clamp(num(o.wide, 1), 0.1, 10) } : {}),
  };
  return { anim: { ...s, actors: [...s.actors, actor], sel: actor.id, selMove: undefined }, actor };
}

function coloursOf(raw: unknown): Actor["colours"] {
  const out: Actor["colours"] = {};
  if (raw && typeof raw === "object") for (const p of ["skin", "hair", "top", "legs", "shoes"] as const) { const v = (raw as Record<string, unknown>)[p]; if (typeof v === "string" && COLOUR.test(v)) out[p] = v.toLowerCase(); }
  return out;
}

export function changeActor(s: AnimState, id: string, o: { name?: unknown; as?: unknown; size?: unknown; x?: unknown; y?: unknown; left?: unknown; colours?: unknown }): string | Made {
  const a = s.actors.find((x) => x.id === id);
  if (!a) return `There is no character "${id}".`;
  if (o.as !== undefined && (typeof o.as !== "string" || !Object.hasOwn(FIGURES, o.as) || (o.as === "picture") !== (a.as === "picture"))) return `"${String(o.as)}" is not one it can become.`;
  const next: Actor = { ...a, ...(typeof o.name === "string" && o.name.trim() ? { name: o.name.trim().slice(0, 40) } : {}), ...(o.as ? { as: o.as as FigureName } : {}),
    size: Math.round(clamp(num(o.size, a.size), 20, 2000)), ...onStage(s, num(o.x, a.x), num(o.y, a.y)), colours: { ...a.colours, ...coloursOf(o.colours) } };
  if (typeof o.left === "boolean") next.left = o.left || undefined;
  return { anim: { ...s, actors: s.actors.map((x) => (x.id === id ? next : x)) } };
}

export function removeActor(s: AnimState, id: string): AnimState {
  return { ...s, actors: s.actors.filter((a) => a.id !== id), ...(s.sel === id ? { sel: undefined, selMove: undefined } : {}) };
}

/** Gives a character something to do: after all it does already, or from a time; to a place, if it goes somewhere. */
export function addMove(s: AnimState, id: string, o: { do: string; from?: number; for?: number; to?: Spot }): string | Made<{ move: Move }> {
  const a = s.actors.find((x) => x.id === id);
  if (!a) return `There is no character "${id}".`;
  if (!Object.hasOwn(MOVES, o.do)) return `Nobody here can "${o.do}": ${Object.keys(MOVES).join(", ")}.`;
  if (a.moves.length >= MOST_MOVES) return `A character takes ${MOST_MOVES} moves.`;
  const kind = o.do as MoveKind;
  if (o.to && !GOES.includes(kind)) return `${MOVES[kind]} goes nowhere: only ${GOES.join(", ")} take a place.`;
  const from = o.from ?? Math.max(0, ...a.moves.filter((m) => isArms(m.do) === isArms(kind)).map(ends));
  if (from >= LONGEST) return `An animation is at most ${LONGEST} s long.`;
  const start = standsAt(a, from);
  const to = o.to ? onStage(s, o.to.x, o.to.y)
    // A walk with nowhere to go crosses to the other side.
    : kind === "walk" || kind === "run" ? onStage(s, start.x < s.w / 2 ? s.w * 0.8 : s.w * 0.2, start.y) : undefined;
  const move: Move = { id: fresh(s, "m"), do: kind, from, for: o.for ?? timeFor(a, kind, start, to), ...(to ? { to } : {}) };
  const anim = settle({ ...s, actors: s.actors.map((x) => (x.id === id ? { ...a, moves: [...a.moves, move] } : x)), sel: id, selMove: move.id });
  return { anim, move: anim.actors.find((x) => x.id === id)!.moves.find((m) => m.id === move.id) ?? move };
}

export const moveOf = (s: AnimState, id: unknown): { actor: Actor; move: Move } | undefined => {
  for (const actor of s.actors) { const move = actor.moves.find((m) => m.id === id); if (move) return { actor, move }; }
  return undefined;
};

/** When, how long, where to, or what. Sent somewhere else with no time said, a walk takes what its own pace needs. */
export function changeMove(s: AnimState, id: string, o: { from?: number; for?: number; to?: Spot; do?: string }): string | Made {
  const found = moveOf(s, id);
  if (!found) return `There is no move "${id}".`;
  const { actor, move } = found;
  if (o.do !== undefined && !Object.hasOwn(MOVES, o.do)) return `Nobody here can "${o.do}": ${Object.keys(MOVES).join(", ")}.`;
  const kind = (o.do ?? move.do) as MoveKind;
  const goes = GOES.includes(kind);
  if (o.to && !goes) return `${MOVES[kind]} goes nowhere: only ${GOES.join(", ")} take a place.`;
  const to = !goes ? undefined : o.to ? onStage(s, o.to.x, o.to.y) : move.to;
  const from = o.from ?? move.from;
  const was = timeFor(actor, move.do, standsAt(actor, move.from), move.to);
  // One left at its own pace keeps it; one the person made slower or faster is so still, by as much.
  const long = o.for ?? (o.to || o.do ? timeFor(actor, kind, standsAt(actor, from), to) * (o.do ? 1 : clamp(move.for / was, 0.2, 5)) : move.for);
  const next: Move = { id, do: kind, from, for: long, ...(to ? { to } : {}) };
  return { anim: settle({ ...s, actors: s.actors.map((a) => (a.id === actor.id ? { ...a, moves: a.moves.map((m) => (m.id === id ? next : m)) } : a)) }) };
}

export function removeMove(s: AnimState, id: string): AnimState {
  return { ...s, actors: s.actors.map((a) => ({ ...a, moves: a.moves.filter((m) => m.id !== id) })), ...(s.selMove === id ? { selMove: undefined } : {}) };
}

/** Its size, how long it is, and what is behind it. */
export function setStage(s: AnimState, o: { w?: unknown; h?: unknown; long?: unknown; back?: unknown }): string | Made {
  if (o.back !== undefined && o.back !== "" && !(typeof o.back === "string" && COLOUR.test(o.back))) return "back is a colour such as #88bbee, or \"\" for see-through.";
  const [w, h] = [Math.round(clamp(num(o.w, s.w), 64, 3840)), Math.round(clamp(num(o.h, s.h), 64, 3840))];
  // Everyone keeps their place on it.
  const [kx, ky] = [w / s.w, h / s.h], k = Math.min(kx, ky);
  const spot = (p: Spot): Spot => ({ x: Math.round(p.x * kx), y: Math.round(p.y * ky) });
  const actors = kx === 1 && ky === 1 ? s.actors : s.actors.map((a) => ({ ...a, ...spot(a), size: Math.round(clamp(a.size * k, 20, 2000)), moves: a.moves.map((m) => (m.to ? { ...m, to: spot(m.to) } : m)) }));
  return { anim: settle({ ...s, actors, w, h, long: o.long === undefined ? s.long : num(o.long, s.long), ...(o.back === undefined ? {} : { back: String(o.back).toLowerCase() }) }) };
}

/** A saved one, read and checked; what cannot be read is left out, and null when there is nothing of it. */
export function readAnim(raw: unknown): AnimState | null {
  if (!raw || typeof raw !== "object" || !Array.isArray((raw as AnimState).actors)) return null;
  const o = raw as Record<string, unknown>;
  const ids = new Set<string>();
  const own = (v: unknown, letter: string) => { let id = typeof v === "string" && /^[am]\d{1,6}$/.test(v) && !ids.has(v) ? v : ""; for (let n = 1; !id; n++) if (!ids.has(`${letter}${n}`)) id = `${letter}${n}`; ids.add(id); return id; };
  const spot = (v: unknown): Spot | undefined => (v && typeof v === "object" && Number.isFinite((v as Spot).x) && Number.isFinite((v as Spot).y) ? { x: (v as Spot).x, y: (v as Spot).y } : undefined);
  const actors = (o.actors as unknown[]).slice(0, MOST_ACTORS).flatMap((v): Actor[] => {
    const a = v as Partial<Actor> | null;
    const at = spot(a);
    if (!a || !at || typeof a.as !== "string" || !Object.hasOwn(FIGURES, a.as) || (a.as === "picture" && typeof a.artifact !== "string")) return [];
    return [{
      id: own(a.id, "a"), name: typeof a.name === "string" && a.name.trim() ? a.name.slice(0, 40) : FIGURES[a.as].label, as: a.as, ...at, size: clamp(num(a.size, FIGURES[a.as].size), 20, 2000),
      ...(a.left === true ? { left: true } : {}), colours: coloursOf(a.colours), ...(a.as === "picture" ? { artifact: a.artifact, wide: clamp(num(a.wide, 1), 0.1, 10) } : {}),
      moves: (Array.isArray(a.moves) ? a.moves : []).slice(0, MOST_MOVES).flatMap((m): Move[] => {
        if (!m || typeof m !== "object" || !Object.hasOwn(MOVES, String(m.do))) return [];
        const to = GOES.includes(m.do) ? spot(m.to) : undefined;
        return [{ id: own(m.id, "m"), do: m.do, from: num(m.from, 0), for: num(m.for, 1), ...(to ? { to } : {}) }];
      }),
    }];
  });
  return settle({ w: clamp(num(o.w, 1280), 64, 3840), h: clamp(num(o.h, 720), 64, 3840), long: num(o.long, 4), back: typeof o.back === "string" && COLOUR.test(o.back) ? o.back : "", actors,
    ...(typeof o.sel === "string" && ids.has(o.sel) ? { sel: o.sel } : {}), ...(typeof o.selMove === "string" && ids.has(o.selMove) ? { selMove: o.selMove } : {}) });
}

/** All of it in words, for the agent: the stage, who is on it and what they do. */
export function animListing(s: AnimState): string {
  const at = (p: Spot) => `(${Math.round(p.x)}, ${Math.round(p.y)})`;
  const out = [`Stage ${s.w} x ${s.h} px (x right, y down; a character's place is where its feet stand), ${s.long} s, ${s.back ? `behind it ${s.back}` : "see-through"}.`];
  for (const a of s.actors) {
    out.push(`${a.id} "${a.name}" (${a.as}), ${Math.round(a.size)} px tall, begins at ${at(a)}${a.left ? ", looking left" : ""}:${a.moves.length ? "" : " stands there"}`);
    for (const m of a.moves) out.push(`  ${m.id} ${m.from}-${r2(ends(m))} s: ${m.do}${m.to ? ` to ${at(m.to)}` : ""}`);
  }
  return out.join("\n");
}

// ------------------------------------------------- its settings in a menu --

const SHAPES = { wide: [1280, 720], square: [960, 960], tall: [720, 1280] } as const;
const PARTS = ["skin", "hair", "top", "legs", "shoes"] as const;
const SKY = "#cfe3ee";

/** What its menus set: the stage's, then those of the character and of the move that are picked. */
export const ANIM_PARAMS: ParamSpec[] = [
  { name: "shape", kind: "choice", label: "Shape", options: Object.keys(SHAPES), default: "wide" },
  { name: "long", kind: "number", label: "Length", min: 0.5, max: LONGEST, step: 0.5, unit: "s", default: 4 },
  { name: "clear", kind: "bool", label: "See-through", default: true },
  { name: "back", kind: "color", label: "Behind it", default: SKY },
  { name: "size", kind: "number", label: "Height", min: 20, max: 2000, step: 5, unit: "px", default: 300 },
  ...PARTS.map((name): ParamSpec => ({ name, kind: "color", label: name, default: "#777777" })),
  { name: "from", kind: "number", label: "Starts at", min: 0, max: LONGEST, step: 0.1, unit: "s", default: 0 },
  { name: "for", kind: "number", label: "Lasts", min: 0.2, max: LONGEST, step: 0.1, unit: "s", default: 2 },
  { name: "characters", kind: "number", label: "Characters", default: 0, derived: true },
];

export const coloursNow = (a: Actor): Partial<Record<Part, string>> => ({ ...FIGURES[a.as].colours, ...a.colours });

/** Its settings as the work has them now. */
export function animParams(s: AnimState, now: Record<string, Value>): Record<string, Value> {
  const a = s.actors.find((x) => x.id === s.sel), m = moveOf(s, s.selMove)?.move;
  return { ...now, shape: s.w === s.h ? "square" : s.w > s.h ? "wide" : "tall", long: s.long, clear: !s.back, ...(s.back ? { back: s.back } : {}), characters: s.actors.length,
    ...(a ? { size: a.size, ...coloursNow(a) } : {}), ...(m ? { from: m.from, for: m.for } : {}) };
}

/** One of them carried out. */
export function applyAnimParam(s: AnimState, param: string, value: Value, back: Value | undefined): AnimState {
  const done = (r: string | Made): AnimState => (typeof r === "string" ? s : r.anim);
  if (param === "shape" && typeof value === "string" && Object.hasOwn(SHAPES, value)) { const [w, h] = SHAPES[value as keyof typeof SHAPES]; return done(setStage(s, { w, h })); }
  if (param === "long") return done(setStage(s, { long: value }));
  if (param === "clear") return done(setStage(s, { back: value === true ? "" : typeof back === "string" && back ? back : SKY }));
  if (param === "back") return done(setStage(s, { back: value }));
  if (s.sel && param === "size") return done(changeActor(s, s.sel, { size: value }));
  if (s.sel && (PARTS as readonly string[]).includes(param)) return done(changeActor(s, s.sel, { colours: { [param]: value } }));
  if (s.selMove && (param === "from" || param === "for") && typeof value === "number") return done(changeMove(s, s.selMove, { [param]: value }));
  return s;
}
