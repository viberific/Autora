/**
 * Panacea's local rules: placing work on the canvas without a model call, the same from the server (when the agent adds a
 * surface or a panel) and from the page (when the person does). What a library panel is bound to near a piece
 * (recipeContext), where a panel goes (placeRecipe, placeComposed) and how a photo, a table or a board is put on the canvas
 * (addSurfaceTo). Nothing arrives on its own (docs/PANACEA-SPEC.md, S-A1): no panel opens beside a new piece and nothing is
 * offered; a piece's controls are in its right-click menu. Pure.
 */
import type { Value } from "./atoms";
import { contextOf, estimateHeight, MAX_SURFACES, nearestFree, placeFor, refocus, seedValues, snap, surfaceParams, uid, type Canvas, type Panel, type PanelState, type Side, type Surface, type Who } from "./canvas";
import { instantiate, type Recipe } from "./library";

import { checkTree, parseBind, type CheckContext, type Node } from "./recipe";
import { KINDS, KIND_NAMES, type SurfaceKind } from "./kinds";
import type { AnimState } from "./anim";
import type { BoardState } from "./board";
import type { DocState } from "./oldDoc";
import type { Table } from "./surfaces";

interface PlaceOptions {
  near?: string | null;
  state?: PanelState;
  why: string;
  by: Who;
  side?: Side;
  view?: { x: number; y: number; w: number; h: number };
  id?: string;
  title?: string;
  w?: number;
  at?: { x: number; y: number };
  values?: Record<string, Value>;
}

/** The surface a panel near `near` works on: `near` itself, the surface a panel near it works on, or the focus. */
function surfaceNear(canvas: Canvas, near: string | null | undefined, kind: SurfaceKind): string | null {
  const s = canvas.surfaces.find((x) => x.id === near && x.kind === kind);
  if (s) return s.id;
  const p = canvas.panels.find((x) => x.id === near);
  const viaPanel = p ? canvas.surfaces.find((x) => x.id === p.context && x.kind === kind) : undefined;
  if (viaPanel) return viaPanel.id;
  const focus = canvas.surfaces.find((x) => x.id === canvas.focus && x.kind === kind);
  return focus?.id ?? canvas.surfaces.filter((x) => x.kind === kind).at(-1)?.id ?? null;
}

/** For each kind, the surface of it a placeholder bind near `near` means. */
const nearTo = (canvas: Canvas, near: string | null | undefined): NonNullable<CheckContext["near"]> =>
  Object.fromEntries(KIND_NAMES.map((k) => [k, surfaceNear(canvas, near, k)]));

/** The same placeholder-resolution context for assembling and placing a panel near a surface or another panel. */
export function recipeContext(canvas: Canvas, near?: string | null): CheckContext {
  return contextOf(canvas, nearTo(canvas, near));
}

/** The context a tree belongs to: the one surface it works on, or "general". */
function contextFor(tree: Node, canvas: Canvas): string {
  const found = new Set<string>();
  const walk = (n: Node) => {
    if (n.bind?.startsWith("@")) { const s = parseBind(n.bind).surface; if (s) found.add(s); }
    if (typeof n.props?.surface === "string") found.add(n.props.surface);
    n.children?.forEach(walk);
  };
  walk(tree);
  const real = [...found].filter((s) => canvas.surfaces.some((x) => x.id === s));
  return real.length === 1 ? real[0]! : "general";
}

/** Put a checked tree on the canvas as a panel. */
function placeTree(canvas: Canvas, tree: Node, title: string, w: number, opts: PlaceOptions, recipe?: string): Panel {
  // A draft carries its reason and its buttons under it.
  const h = estimateHeight(tree, w) + (opts.state === "draft" ? 72 : 0);
  const context = contextFor(tree, canvas);
  const near = opts.near ?? (context !== "general" ? context : null);
  const at = opts.at ?? placeFor(canvas, w, h, near, opts.side, opts.view);
  const panel: Panel = {
    id: opts.id ?? uid("p"),
    title: (opts.title ?? title).slice(0, 60),
    tree,
    ...(recipe ? { recipe } : {}),
    x: at.x, y: at.y, w, h: 0,
    state: opts.state ?? "live",
    context,
    why: opts.why.slice(0, 240),
    by: opts.by,
    at: Date.now(),
  };
  for (const [k, v] of Object.entries(opts.values ?? {})) if (canvas.values[k] === undefined) canvas.values[k] = v;
  seedValues(canvas, tree);
  canvas.panels.push(panel);
  return panel;
}

/** Put a library recipe on the canvas, made ready for it. Says why not when it does not fit. */
export function placeRecipe(canvas: Canvas, recipe: Recipe, opts: PlaceOptions): Panel | { error: string } {
  const ctx = recipeContext(canvas, opts.near);
  const made = instantiate(recipe, ctx);
  if ("error" in made) return made;
  return placeTree(canvas, made.tree, recipe.name, opts.w ?? recipe.w, { ...opts, values: { ...made.values, ...(opts.values ?? {}) } }, recipe.id);
}

/** Put an agent's own tree on the canvas, after the rulebook. */
export function placeComposed(canvas: Canvas, raw: unknown, title: string, w: number, opts: PlaceOptions): Panel | { error: string } {
  const ctx = recipeContext(canvas, opts.near);
  const checked = checkTree(raw, ctx);
  if (!checked.tree || checked.errors.length) return { error: checked.errors.join(" ") || "That is not a panel." };
  return placeTree(canvas, checked.tree, title, w, opts);
}

export interface SurfaceInput {
  kind: SurfaceKind;
  name: string;
  title?: string;
  artifact?: string;
  table?: Table;
  doc?: DocState;
  board?: BoardState;
  anim?: AnimState;
  px?: { w: number; h: number } | null;
  /** Where it goes, when it was dropped somewhere; else beside what is there. */
  at?: { x: number; y: number };
}

/**
 * A file made a surface: laid out (where it was dropped, or beside what is there) and made the focus. Nothing comes with
 * it (docs/PANACEA-SPEC.md, S-A1): its controls are in its right-click menu. The same whether the person dropped it or the
 * agent added it.
 */
export function addSurfaceTo(canvas: Canvas, input: SurfaceInput): { surface: Surface } | { error: string } {
  if (canvas.surfaces.length >= MAX_SURFACES) return { error: `The canvas already has ${MAX_SURFACES} surfaces; remove one first.` };
  const def = KINDS[input.kind];
  const size = def.size(input.px, input.table);
  const w = snap(size.w);
  const h = snap(size.h);
  // Where it was dropped if that is free, else the free spot nearest it, with a little room around it.
  const spot = input.at ? nearestFree(canvas, w + 32, h, { x: input.at.x + 16, y: input.at.y }) : placeFor(canvas, w + 48, h, null, "right", undefined, "piece");
  const at = { x: spot.x, y: spot.y };
  const surface: Surface = {
    id: uid(def.prefix),
    kind: input.kind,
    title: (input.title ?? input.name.replace(/\.[a-z0-9]+$/i, "")).slice(0, 80) || def.title,
    x: at.x, y: at.y, w, h,
    ...(input.artifact ? { artifact: input.artifact } : {}),
    name: input.name.slice(0, 200),
    params: surfaceParams(input.kind, input.table),
    ...(input.table ? { table: input.table } : {}),
    ...(input.doc ? { doc: input.doc } : {}),
    ...(input.board ? { board: input.board } : {}),
    ...(input.anim ? { anim: input.anim } : {}),
    ...(input.px ? { px: input.px } : {}),
  };
  def.settle?.(surface);
  canvas.surfaces.push(surface);
  refocus(canvas, surface.id);
  return { surface };
}

/** "Plot copy", then "Plot copy 2": the first of those names that no piece has. */
function copyName(title: string, taken: readonly string[]): string {
  const base = `${title.replace(/ copy( \d+)?$/, "").slice(0, 70)} copy`;
  let name = base;
  for (let n = 2; taken.includes(name); n += 1) name = `${base} ${n}`;
  return name;
}

/**
 * A copy of a piece the board draws (a photo, a table, a board): Duplicate in its menu, and Ctrl+C or Ctrl+X then Ctrl+V
 * on the canvas (docs/PANACEA-SPEC.md, S-W6, S-S1, S-S3). Everything it holds is copied, under the name with "copy" after
 * it, at the free spot nearest `at` (beside the original when no spot is given). `moved` is a piece that was cut and is being
 * put back: it keeps its own name, as a file that is moved does.
 */
export function copySurfaceTo(canvas: Canvas, source: Surface, at?: { x: number; y: number }, moved = false): { surface: Surface } | { error: string } {
  if (canvas.surfaces.length >= MAX_SURFACES) return { error: `The canvas already has ${MAX_SURFACES} surfaces; remove one first.` };
  const def = KINDS[source.kind];
  const spot = nearestFree(canvas, source.w + 32, source.h, at ?? { x: source.x + source.w * 1.5 + 32, y: source.y + source.h / 2 });
  const copy = JSON.parse(JSON.stringify(source)) as Surface;
  copy.id = uid(def.prefix);
  copy.title = moved ? source.title : copyName(source.title, canvas.surfaces.map((s) => s.title));
  copy.x = spot.x;
  copy.y = spot.y;
  canvas.surfaces.push(copy);
  refocus(canvas, copy.id);
  return { surface: copy };
}
