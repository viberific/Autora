import { useMemo, useState, type ReactNode } from "react";
import type { Canvas, Panel, Surface } from "../../lib/panacea/canvas";
import { rankRecipes } from "../../lib/panacea/adaptive";
import type { Profile } from "../../lib/panacea/profile";
import { KINDS } from "../../lib/panacea/kinds";
import { instantiate, type Recipe } from "../../lib/panacea/library";
import { controlGroups, isFiltered } from "../../lib/panacea/pieceControls";
import type { Node } from "../../lib/panacea/recipe";
import { bindsOf } from "../../lib/panacea/recipe";
import { recipeContext } from "../../lib/panacea/rules";
import type { Table } from "../../lib/panacea/surfaces";
import { addColumn, addRow, removeColumn, removeRow } from "../../lib/panacea/tableEdit";
import { treeLive } from "../../lib/panacea/wiring";
import { WORKSPACE_MODES, type WorkspaceMode } from "../../lib/workspace";
import { IconBulb, IconClock, IconCrop, IconDownload, IconEdit, IconEye, IconFile, IconFilter, IconImage, IconLooks, IconPalette, IconPlus, IconReload, IconSliders, IconSort, IconSparkle, IconSun, IconTidy, IconTrash, IconVideo, IconX, IconSend } from "../Icons";
import { Atom } from "./Atoms";
import { autoraGroup, fileGroup, lastIcons } from "./pieceMenu";
import { animDoing } from "./animMenu";
import { addCardOn } from "./BoardView";
import { pressedIn, writeIn } from "./DataView";
import { BoardMenu, type BoardMenuEntry, type BoardMenuIcon, type BoardMenuItem } from "./BoardMenu";
import { PanaceaCtx, usePanacea } from "./context";
import { workIcon } from "./workIcon";

/** The placeholder a kind's library panels bind to ("@image.exposure"). */
const ALIAS: Partial<Record<Surface["kind"], string>> = { image: "@image.", data: "@data.", board: "@board.", animation: "@animation." };

/** Atoms that only do something when pressed or only show something: a panel of nothing else is an action, not a setting. */
const PASSIVE = new Set(["button", "note", "label", "divider", "stat", "meter", "badge", "histogram"]);
function isSettings(tree: Node): boolean {
  let found = false;
  const walk = (n: Node) => { if (n.bind && !PASSIVE.has(n.atom)) found = true; n.children?.forEach(walk); };
  walk(tree);
  return found;
}

type GroupId = ReturnType<typeof controlGroups>[number]["id"];
const GROUP_ICON: Record<GroupId, (size: number) => ReactNode> = {
  light: (size) => <IconSun size={size} />, colour: (size) => <IconPalette size={size} />, looks: (size) => <IconLooks size={size} />,
  effects: (size) => <IconSliders size={size} />, crop: (size) => <IconCrop size={size} />,
  filter: (size) => <IconFilter size={size} />, sort: (size) => <IconSort size={size} />, style: (size) => <IconPalette size={size} />,
  stage: (size) => <IconImage size={size} />, character: (size) => <IconPalette size={size} />, move: (size) => <IconClock size={size} />,
};

/**
 * The panels the person or Autora has made for this kind of piece, each a row of its own after the kind's defined groups
 * (S-M6): first what fits what is being done on it now (the adaptive ranking), then the most used. The library's own panels are
 * not here: every setting they hold is in one of the groups already (lib/panacea/pieceControls.ts).
 */
function madeGroups(recipes: readonly Recipe[], s: Surface, canvas: Canvas, profile: Profile): Recipe[] {
  const alias = ALIAS[s.kind];
  if (!alias) return [];
  const fits = recipes.filter((r) => r.origin !== "builtin" && bindsOf(r.tree).some((b) => b.startsWith(alias)) && treeLive(r.tree) && isSettings(r.tree));
  const now = new Map(rankRecipes(canvas, fits, { surface: s.id, profile, limit: 3 }).map((x, i) => [x.recipe.id, i]));
  return fits
    .map((r, i) => ({ r, i }))
    .sort((a, b) => (now.get(a.r.id) ?? 99) - (now.get(b.r.id) ?? 99) || (b.r.uses ?? 0) - (a.r.uses ?? 0) || a.i - b.i)
    .map(({ r }) => r);
}

/**
 * A native piece's right-click menu (docs/PANACEA-SPEC.md, sections 4 and 5; S-K6, S-X2): a photo, a table or a board, in the
 * shape of every piece's (S-M2). Along the top, the ten icons most wanted on that kind of piece, its groups among them, Undo and
 * Redo last. Under All commands: its settings, the same groups in the same order every time and each control in one of them
 * only (lib/panacea/pieceControls.ts), used there (nothing is placed on the board); what else it does (Edit, or a board's
 * Cards); Send to; and the File group in every piece's order (S-W3: Close, which asks, S-W8; Undo and Redo, the piece's own,
 * naming the step; Rename, Duplicate, Link to…, Maximise; then its exports). Autora: Ask Autora about it, and on a board who
 * writes the cards (S-G1). The canvas's own Save and Open are on the canvas's menu (S-C3), not a piece's.
 */
export function SurfaceMenu({ surface: s, x, y, at, recipes, maxed, sendTo, onMax, onRemove, onRename, onDuplicate, onSend, onLinkTo, undo = null, redo = null, onUndo, onRedo, onClose }: {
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
  const made = useMemo(() => madeGroups(recipes, s, api.canvas, api.profile), [recipes, s.id]);
  const ctx = recipeContext(api.canvas, s.id);

  /** A group's controls, as they are on the piece now; used here, they set the piece and tell Autora as a panel's would. */
  const controls = (id: string, title: string, tree: Node, recipe?: string) => (): ReactNode => (
    <MenuGroup tree={tree} panel={{
      id: `menu:${s.id}:${id}`, title, tree, ...(recipe ? { recipe } : {}), x: 0, y: 0, w: 280, h: 0,
      state: "live", context: s.id, why: "", by: "person", at: 0,
      // Already used: a group in a menu is the kind's own, not a new panel to learn from.
      touched: 1,
    }} />
  );
  const groups = controlGroups(s);
  /** Rows and columns, from the cell that was pressed: the right click is on the one they mean. */
  function tableDoing(t: Table): BoardMenuEntry[] {
    const spot = pressedIn(s.id);
    const col = spot && spot.col < t.columns.length ? spot.col : null;
    const row = spot && spot.row >= 0 && spot.row < t.rows.length ? spot.row : null;
    const name = col === null ? "" : t.columns[col]!.name;
    const write = (next: Table, label: string, at?: { row: number; col: number }) => () => { api.writeTable(s.id, next, label); if (at) writeIn(s.id, at); };
    const newRow = row === null ? t.rows.length : row + 1, newCol = col === null ? t.columns.length : col + 1;
    return [
      { label: row === null ? "Add a row" : "Add a row below", icon: <IconPlus size={15} />, act: write(addRow(t, newRow), "Added a row", { row: newRow, col: col ?? 0 }) },
      { label: col === null ? "Add a column" : `Add a column after ${name}`, icon: <IconPlus size={15} />, act: write(addColumn(t, newCol), "Added a column", { row: -1, col: newCol }) },
      ...(col === null ? [] : [{ label: `Rename ${name}…`, icon: <IconEdit size={15} />, act: () => writeIn(s.id, { row: -1, col }) }]),
      ...(row === null ? [] : [{ label: "Delete this row", icon: <IconTrash size={15} />, act: write(removeRow(t, row), "Deleted a row") }]),
      ...(col === null || t.columns.length < 2 ? [] : [{ label: `Delete ${name}`, icon: <IconTrash size={15} />, act: write(removeColumn(t, col), "Deleted a column") }]),
    ];
  }
  const settings: BoardMenuItem[] = [
    ...groups.map((g): BoardMenuItem => ({ label: g.name, icon: GROUP_ICON[g.id](15), controls: controls(g.id, g.name, g.tree) })),
    ...made.map((r): BoardMenuItem => ({ label: r.name, icon: <IconSliders size={15} />, controls: () => {
      const now = instantiate(r, ctx);
      return "error" in now ? <p className="pa-note">{now.error}</p> : controls(r.id, r.name, now.tree, r.id)();
    } })),
  ];

  // What the piece does besides its settings, in the menu's list and (the most wanted of it) along its top.
  const b = s.board;
  const flow = b?.diagram === "flowchart";
  const autoraWrites = b?.mode === "agent";
  const comparing = s.params.compare === true;
  const doing: BoardMenuEntry[] = s.kind === "image" ? [
    { label: "Auto fix", icon: <IconSparkle size={15} />, act: act("auto") },
    { label: "Before and after", icon: <IconEye size={15} />, on: comparing, act: () => api.setParams(s.id, { compare: !comparing }, comparing ? `Edit on ${s.title}` : `Before on ${s.title}`) },
    { label: "Reset", icon: <IconReload size={15} />, act: act("reset") },
  ] : b ? [
    { label: flow ? "Add a node" : "Add a card", icon: <IconPlus size={15} />, act: () => addCardOn(s.id) },
    ...(b.cards.length > 1 ? [{ label: "Tidy", icon: <IconTidy size={15} />, act: act("tidy") }] : []),
  ] : s.table ? tableDoing(s.table) : [];
  const anim = s.anim ? animDoing(s, s.anim, api) : null;
  const out: BoardMenuEntry[] = s.kind === "image" ? [{ label: "Export PNG", icon: <IconDownload size={15} />, act: act("export") }]
    : s.kind === "data" ? [{ label: "Export CSV", icon: <IconDownload size={15} />, act: act("export") }]
    : anim ? [{ label: "Export video", icon: <IconVideo size={15} />, act: act("export") }, { label: "Export game pictures", icon: <IconDownload size={15} />, act: act("exportsheet") }, { label: "Export this moment", icon: <IconImage size={15} />, act: act("exportframe") }]
    : b?.cards.length ? [{ label: "Export SVG", icon: <IconImage size={15} />, act: act("exportsvg") }, { label: "Export Markdown", icon: <IconFile size={15} />, act: act("export") }] : [];

  const undoStep = { act: onUndo ?? (() => {}), off: !(undo && onUndo), ...(undo ? { label: `Undo ${undo}` } : {}) };
  const redoStep = { act: onRedo ?? (() => {}), off: !(redo && onRedo), ...(redo ? { label: `Redo ${redo}` } : {}) };
  // Every settings group is here: the menu is the one home for a piece's settings, with no "More panels…" (NA-11, 2026-12-12).
  const file = fileGroup({ undo: undoStep, redo: redoStep, close: onRemove, rename: onRename, duplicate: onDuplicate, link: onLinkTo, max: { act: onMax, maxed }, out });
  const items: BoardMenuItem[] = [
    ...(b && doing.length ? [{ label: flow ? "Nodes" : "Cards", icon: <IconEdit size={15} />, items: doing }] : []),
    ...(anim?.items ?? []),
    ...settings,
    ...(!b && doing.length ? [{ label: s.table ? "Rows and columns" : "Edit", icon: <IconEdit size={15} />, items: doing }] : []),
    ...(sendTo.length ? [{ label: "Send to", icon: <IconSend size={15} />, items: sendTo.map((m) => ({ label: WORKSPACE_MODES[m].name, icon: workIcon(m, 15), act: () => onSend(m) })) }] : []),
    // The one File group (S-W3), the same order as every piece's; Close puts the piece away and asks first when it holds
    // work (S-W8).
    file,
    ...(s.kind === "board" ? [autoraGroup({ writes: { person: !autoraWrites, set: (person) => api.setMode(s.id, person ? "guide" : "agent") },
      ...(flow ? {} : { extra: [{ label: "Ask me questions", icon: <IconBulb size={15} />, act: () => ask("Ask me questions on the board that help me think this through. Do not answer them for me.") }] }) })!] : []),
  ];

  // The ten along the top, always in this order (S-M2a), a default that cannot be used now passed over; Undo and Redo, the
  // piece's own, last (S-M2b). A canvas piece is kept with the canvas, not as a file of its own, so it has no Save.
  const why = `A default for ${KINDS[s.kind].noun}`;
  const fileIcons = new Map(("items" in file ? file.items : []).map((e) => [e.label, e]));
  const entry = (label: string): BoardMenuIcon[] => {
    const e = doing.find((d) => d.label === label) ?? out.find((d) => d.label === label) ?? fileIcons.get(label);
    return e && !e.off ? [{ label: e.label, icon: e.icon, act: e.act, why, ...(e.on === undefined ? {} : { on: e.on }) }] : [];
  };
  const group = (id: GroupId): BoardMenuIcon[] => {
    const g = groups.find((it) => it.id === id);
    return g ? [{ label: g.name, icon: GROUP_ICON[id](16), act: () => undefined, opens: g.name, why }] : [];
  };
  const icons: BoardMenuIcon[] = [
    ...(s.kind === "image" ? [...entry("Auto fix"), ...entry("Before and after"), ...group("light"), ...group("colour"), ...group("looks"), ...group("crop"), ...entry("Reset"), ...entry("Export PNG")]
      : s.kind === "data" ? [...group("filter"), ...group("sort"), ...entry("Rename"), ...entry("Duplicate"), ...entry("Link to…"), ...entry("Maximise"), ...entry("Restore"), ...entry("Export CSV"),
        ...(isFiltered(s) ? [{ label: "Clear filters", icon: <IconX size={16} />, act: act("clear"), why }] : [])]
      : anim ? [...anim.icons.map((i) => ({ ...i, why })), ...group("character"), ...group("stage"), ...entry("Duplicate"), ...entry("Maximise"), ...entry("Restore"), ...entry("Export video")]
      : [...entry(flow ? "Add a node" : "Add a card"), ...entry("Tidy"), ...group("style"), ...entry("Duplicate"), ...entry("Link to…"), ...entry("Maximise"), ...entry("Restore"), ...entry("Export SVG"), ...entry("Export Markdown")]),
    ...lastIcons({ why, undo: undoStep, redo: redoStep }),
  ];
  function ask(text: string) {
    api.ask(`${text}\n\n(About the ${KINDS[s.kind].noun} "${s.title}" on the board.)`, { id: `menu:${s.id}`, title: s.title, tree: { atom: "stack" }, x: 0, y: 0, w: 0, h: 0, state: "live", context: s.id, why: "", by: "person", at: 0 });
  }
  return <BoardMenu x={x} y={y} at={at} label={s.title} icons={icons} items={items} onClose={onClose} pins={s.kind} ask={ask} />;
}

/** A settings group's controls in the menu: More and Less open and close its advanced controls here, not on a panel. */
function MenuGroup({ tree, panel }: { tree: Node; panel: Panel }) {
  const api = usePanacea();
  const [open, setOpen] = useState(false);
  const local = useMemo(() => ({ ...api, expand: (_: Panel, on: boolean) => setOpen(on) }), [api]);
  return <PanaceaCtx.Provider value={local}><Atom node={tree} panel={{ ...panel, expanded: open }} /></PanaceaCtx.Provider>;
}
