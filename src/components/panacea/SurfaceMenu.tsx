import { useMemo, useState, type ReactNode } from "react";
import type { Canvas, Panel, Surface } from "../../lib/panacea/canvas";
import { rankRecipes } from "../../lib/panacea/adaptive";
import type { Profile } from "../../lib/panacea/profile";
import { KINDS } from "../../lib/panacea/kinds";
import { addCard, freeSpot } from "../../lib/panacea/board";
import { instantiate, type Recipe } from "../../lib/panacea/library";
import type { Node } from "../../lib/panacea/recipe";
import { bindsOf } from "../../lib/panacea/recipe";
import { recipeContext } from "../../lib/panacea/rules";
import { treeLive } from "../../lib/panacea/wiring";
import { WORKSPACE_MODES, type WorkspaceMode } from "../../lib/workspace";
import { shortcut } from "../../lib/panacea/keys";
import { IconDownload, IconEye, IconFolder, IconSave, IconMaximize, IconMinimize, IconRotateCcw, IconRotateCw, IconSparkle, IconTidy, IconTrash, IconEdit, IconX, IconArrowRight, IconCopy, IconPlus, IconLink } from "../Icons";
import { Atom } from "./Atoms";
import { BoardMenu, type BoardMenuIcon, type BoardMenuItem } from "./BoardMenu";
import { PanaceaCtx, usePanacea } from "./context";

/** The placeholder a kind's library panels bind to ("@image.exposure"). */
const ALIAS: Partial<Record<Surface["kind"], string>> = { image: "@image.", data: "@data.", board: "@board." };

/** Atoms that only do something when pressed or only show something: a panel of nothing else is an action, not a setting. */
const PASSIVE = new Set(["button", "note", "label", "divider", "stat", "meter", "badge", "histogram"]);
function isSettings(tree: Node): boolean {
  let found = false;
  const walk = (n: Node) => { if (n.bind && !PASSIVE.has(n.atom)) found = true; n.children?.forEach(walk); };
  walk(tree);
  return found;
}

/** A kind's settings, in a few families and not one row each, so the menu stays short (Brian, 2026-12-18: "way too long"). Each
    family opens its panels one under the other, each under its name, in this order. A panel in none (one the person or the
    agent made) keeps a row of its own. */
const FAMILIES: Partial<Record<Surface["kind"], Array<[string, string[]]>>> = {
  image: [
    ["Light", ["photo.light", "photo.tone", "photo.curve", "photo.quick"]],
    ["Colour", ["photo.colour", "photo.white-balance"]],
    ["Looks", ["photo.looks", "photo.mono", "photo.film", "photo.mood", "photo.portrait", "photo.landscape"]],
    ["Detail & effects", ["photo.detail", "photo.effects"]],
    ["Crop & rotate", ["photo.crop", "photo.straighten", "photo.social"]],
  ],
  data: [
    ["Filter", ["data.filters", "data.filter-category", "data.filter-range", "data.search"]],
    ["Sort", ["data.sort", "data.top"]],
  ],
};

/** The menu's settings rows: a family for the panels in one (placed where its best-ranked panel was), a row for the rest. */
function settingsRows(kind: Surface["kind"], groups: Recipe[]): Array<{ name: string; recipes: Recipe[] }> {
  const families = FAMILIES[kind] ?? [];
  const rows: Array<{ name: string; recipes: Recipe[] }> = [];
  for (const r of groups) {
    const fam = families.find(([, ids]) => ids.includes(r.id));
    if (!fam) { rows.push({ name: r.name, recipes: [r] }); continue; }
    if (rows.some((x) => x.name === fam[0])) continue;
    rows.push({ name: fam[0], recipes: fam[1].flatMap((id) => groups.filter((g) => g.id === id)) });
  }
  return rows;
}

/**
 * A kind's library panels that fit this piece: the groups of its menu. First what fits what the person is doing on it
 * now (the adaptive ranking that used to offer a panel on the board: a bright photo puts Histogram near the top), then
 * the most used, then the library's own order.
 */
function settingsGroups(recipes: readonly Recipe[], s: Surface, canvas: Canvas, profile: Profile): Recipe[] {
  const alias = ALIAS[s.kind];
  if (!alias) return [];
  const fits = recipes.filter((r) => bindsOf(r.tree).some((b) => b.startsWith(alias)) && treeLive(r.tree) && isSettings(r.tree));
  const now = new Map(rankRecipes(canvas, fits, { surface: s.id, profile, limit: 3 }).map((x, i) => [x.recipe.id, i]));
  return fits
    .map((r, i) => ({ r, i }))
    .sort((a, b) => (now.get(a.r.id) ?? 99) - (now.get(b.r.id) ?? 99) || (b.r.uses ?? 0) - (a.r.uses ?? 0) || a.i - b.i)
    .map(({ r }) => r);
}

/**
 * A native piece's right-click menu (docs/PANACEA-SPEC.md, sections 4 and 5; S-K6, S-X2): a photo, a table or a board.
 * Along the top, the icons most wanted on that kind of piece; then its settings, each one of that kind's library panels,
 * whose real controls open beside the list and are used there (nothing is placed on the board); then Send to, and the File
 * group (S-W3: Undo and Redo, the piece's own, naming the step (decision 3: the canvas has none); Save canvas, Load canvas…,
 * Rename, Duplicate, Maximise, Remove, which asks, S-W8), and Ask Autora about it. The same menu as the Pages piece's, drawn by the
 * board's own menu.
 */
export function SurfaceMenu({ surface: s, x, y, at, recipes, maxed, sendTo, onMax, onRemove, onRename, onDuplicate, onSend, onLinkTo, onSaveCanvas, onLoadCanvas, undo = null, redo = null, onUndo, onRedo, onClose }: {
  surface: Surface;
  x: number; y: number; at?: { x: number; y: number };
  recipes: readonly Recipe[];
  maxed: boolean;
  /** The windows this piece can be sent to (the node's list). */
  sendTo: readonly WorkspaceMode[];
  onMax: () => void;
  onRemove: () => void;
  onRename: () => void;
  /** A copy of the piece beside it (S-W6). */
  onDuplicate?: () => void;
  onSend: (mode: WorkspaceMode) => void;
  /** Link to… (S-L1a): link mode on the board, the windows that take this piece's work lit; absent when none could. */
  onLinkTo?: () => void;
  /** The whole library, for this piece: the picker at it. */
  /** The canvas's own Save and Load (the piece is kept with it), when there is somewhere to keep it. */
  onSaveCanvas?: () => void;
  onLoadCanvas?: () => void;
  /** The piece's own last step and the one put back, by name; null when there is none. */
  undo?: string | null;
  redo?: string | null;
  onUndo?: () => void;
  onRedo?: () => void;
  onClose: () => void;
}) {
  const api = usePanacea();
  const act = (param: string) => () => api.act(`@${s.id}.${param}`);
  // Read once as the menu opens: the order does not shift under the pointer while it is used.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const groups = useMemo(() => settingsGroups(recipes, s, api.canvas, api.profile), [recipes, s.id]);
  const ctx = recipeContext(api.canvas, s.id);

  const icons: BoardMenuIcon[] = [];
  if (s.kind === "image") {
    icons.push({ label: "Auto fix", icon: <IconSparkle size={16} />, act: act("auto") });
    const on = s.params.compare === true;
    icons.push({ label: on ? "Show the edit" : "Before and after", icon: <IconEye size={16} />, on, act: () => api.setParams(s.id, { compare: !on }, on ? `Edit on ${s.title}` : `Before on ${s.title}`) });
    icons.push({ label: "Reset", icon: <IconRotateCcw size={16} />, act: act("reset") });
    icons.push({ label: "Export PNG", icon: <IconDownload size={16} />, act: act("export") });
  } else if (s.kind === "data") {
    icons.push({ label: "Clear filters", icon: <IconX size={16} />, act: act("clear") });
    icons.push({ label: "Export CSV", icon: <IconDownload size={16} />, act: act("export") });
  } else if (s.kind === "board") {
    // Who writes the cards, and a flowchart's Add node: on the board's menu, not a bar over it (NA-2, NA-4; answer 11).
    const b = s.board;
    const writes = b?.mode === "agent";
    icons.push({ label: writes ? "Autora writes: press to write them yourself" : "You write: press to let Autora write cards", icon: <IconEdit size={16} />, on: writes, act: () => api.setMode(s.id, writes ? "guide" : "agent") });
    if (b?.diagram === "flowchart") icons.push({ label: "Add node", icon: <IconPlus size={16} />, act: () => {
      const made = addCard(b, { text: "", ...freeSpot(b), tone: s.params.tone, shape: s.params.shape, by: "person" });
      if (typeof made !== "string") api.writeBoard(s.id, { ...made.board, sel: made.card.id }, "Added a card");
    } });
    icons.push({ label: "Tidy", icon: <IconTidy size={16} />, act: act("tidy") });
    icons.push({ label: "Export Markdown", icon: <IconDownload size={16} />, act: act("export") });
    icons.push({ label: "Export SVG", icon: <IconDownload size={16} />, act: act("exportsvg") });
  }
  // Each says why it is in the row (S-M2b): what this kind of piece is for, then Maximise, which every piece has.
  for (const it of icons) it.why ??= `For ${KINDS[s.kind].noun}`;
  icons.push({ label: maxed ? "Restore" : "Maximise", icon: maxed ? <IconMinimize size={16} /> : <IconMaximize size={16} />, act: onMax, why: "Always here" });

  /** A group's controls, as they are on the piece now; used here, they set the piece and tell Autora as a panel's would. */
  const controls = (r: Recipe) => (): ReactNode => {
    const made = instantiate(r, ctx);
    if ("error" in made) return <p className="pa-note">{made.error}</p>;
    const panel: Panel = {
      id: `menu:${s.id}:${r.id}`, title: r.name, tree: made.tree, recipe: r.id, x: 0, y: 0, w: 280, h: 0,
      state: "live", context: s.id, why: "", by: "person", at: 0,
      // Already used: a group in a menu is the library's own panel, not a new one to learn from.
      touched: 1,
    };
    return <MenuGroup tree={made.tree} panel={panel} />;
  };
  /** A family's panels, one under the other, each under its name. */
  const family = (list: Recipe[]) => (): ReactNode => (
    <div className="pa-stack">
      {list.map((r) => (
        <section key={r.id} className="pa-menu-section" data-menu-section={r.name} aria-label={r.name}>
          <h6 className="pa-group-title">{r.name}</h6>
          {controls(r)()}
        </section>
      ))}
    </div>
  );

  // Every settings group is here: the menu is the one home for a piece's settings, with no "More panels…" (NA-11, 2026-12-12).
  const items: BoardMenuItem[] = [
    ...settingsRows(s.kind, groups).map(({ name, recipes: list }): BoardMenuItem => ({ label: name, controls: list.length === 1 ? controls(list[0]!) : family(list) })),
    ...(sendTo.length ? [{ label: "Send to", icon: <IconArrowRight size={15} />, items: sendTo.map((m) => ({ label: WORKSPACE_MODES[m].name, act: () => onSend(m) })) }] : []),
    { label: "File", icon: <IconFolder size={15} />, items: [
      ...(undo && onUndo ? [{ label: `Undo ${undo}`, icon: <IconRotateCcw size={15} />, act: onUndo, keys: shortcut("undo") }] : []),
      ...(redo && onRedo ? [{ label: `Redo ${redo}`, icon: <IconRotateCw size={15} />, act: onRedo, keys: shortcut("redo") }] : []),
      ...(onSaveCanvas ? [{ label: "Save canvas", icon: <IconSave size={15} />, act: onSaveCanvas, keys: shortcut("save") }] : []),
      ...(onLoadCanvas ? [{ label: "Load canvas…", icon: <IconFolder size={15} />, act: onLoadCanvas }] : []),
      ...(onLinkTo ? [{ label: "Link to…", icon: <IconLink size={15} />, act: onLinkTo }] : []),
      { label: "Rename", icon: <IconEdit size={15} />, act: onRename, keys: shortcut("rename") },
      ...(onDuplicate ? [{ label: "Duplicate", icon: <IconCopy size={15} />, act: onDuplicate, keys: shortcut("duplicate") }] : []),
      { label: maxed ? "Restore" : "Maximise", icon: maxed ? <IconMinimize size={15} /> : <IconMaximize size={15} />, act: onMax },
      { label: "Remove", icon: <IconTrash size={15} />, act: onRemove, keys: shortcut("remove") },
    ] },
  ];
  return <BoardMenu x={x} y={y} at={at} label={s.title} icons={icons} items={items} onClose={onClose} pins={s.kind}
    ask={(text) => api.ask(`${text}\n\n(About the ${KINDS[s.kind].noun} "${s.title}" on the board.)`, { id: `menu:${s.id}`, title: s.title, tree: { atom: "stack" }, x: 0, y: 0, w: 0, h: 0, state: "live", context: s.id, why: "", by: "person", at: 0 })} />;
}

/** A settings group's controls in the menu: More and Less open and close its advanced controls here, not on a panel. */
function MenuGroup({ tree, panel }: { tree: Node; panel: Panel }) {
  const api = usePanacea();
  const [open, setOpen] = useState(false);
  const local = useMemo(() => ({ ...api, expand: (_: Panel, on: boolean) => setOpen(on) }), [api]);
  return <PanaceaCtx.Provider value={local}><Atom node={tree} panel={{ ...panel, expanded: open }} /></PanaceaCtx.Provider>;
}
