/**
 * Surface kinds: every kind of work that can sit on Panacea's canvas, and everything that is particular to each.
 *
 * A kind is one entry in `KINDS`. It says what the work publishes (parameters, actions), how it reads in words for
 * the agent and in the surface's title bar, how big it first is, and which part of the library its learned panels are
 * filed under. Nothing else in the model asks `kind === "image"`: it asks the registry, so a new kind is a new entry here
 * and the compiler names the places that still have to learn about it (the window's view of it, the server's adapter).
 * The design and the plan are in docs/PANACEA-ENGINE.md.
 *
 * Shared by the server and the page, so written without DOM or Node types.
 */
import type { Value } from "./atoms";
import type { Surface } from "./canvas";
import { ANIM_PARAMS, animParams, applyAnimParam, readAnim, type AnimState } from "./anim";
import { BOARD_PARAMS, applyBoardParam, boardParams, readBoardState, type BoardState } from "./board";
import { readDocState, type DocState } from "./oldDoc";
import type { Domain } from "./library";
import { GRID, snap } from "./grid";
import type { SelectionSignal } from "./intent";
import {
  DATA_ACTIONS, IMAGE_ACTIONS, IMAGE_PARAMS, dataParams, normalizeTable, pictureAspect,
  type ActionSpec, type ParamSpec, type Table,
} from "./surfaces";

interface SurfaceKindDef {
  /** The start of its surfaces' ids ("img" for img1k3). */
  prefix: string;
  /** The part of the library its learned panels are filed under. */
  domain: Domain;
  /** What a person calls one ("a photo"). */
  noun: string;
  /** What a surface of this kind is called when its file gives no name. */
  title: string;
  /** What it lets a control change; the table's depend on its columns. */
  params: (table?: Table | null) => ParamSpec[];
  actions: ActionSpec[];
  /** How big it is when it arrives, before it is snapped to the grid; `px` is the picture's own size, when it has one, and
      `table` the rows it holds. */
  size: (px?: { w: number; h: number } | null, table?: Table | null) => { w: number; h: number };
  /** For work with a shape of its own (a photo): the box it takes when it is asked to be `w` by `h`. */
  box?: (surface: Surface, w: number, h: number) => { w: number; h: number };
  /** Context exposed to recipe intent without teaching the scorer about a particular engine. */
  selection: (surface: Surface) => SelectionSignal;
  /** Dynamic parameter families (such as column filters) which count toward familiarity with this engine. */
  skillFamilies?: string[];
  /** The surface in a line of words for the agent. */
  describe: (surface: Surface) => string;
  /** The small print in its title bar. */
  meta: (surface: Surface) => string;
  /** What a saved surface carries beyond the fields every kind has, read and checked; null when it cannot be read. */
  read: (raw: Record<string, unknown>) => { table?: Table; doc?: DocState; board?: BoardState; anim?: AnimState } | null;
  /** Bring what is worked out from the work up to date with it: a board's `params`, off its selection; a photo's box, off its shape. */
  settle?: (surface: Surface) => void;
  /** For work a parameter is applied to rather than stored in: carry `value` out on the work itself. */
  apply?: (surface: Surface, param: string, value: Value) => void;
}

/** The narrowest a photo is drawn, and the widest. */
const PHOTO_W = { min: 96, max: 2400 };
/**
 * A photo as big as it goes in `w` by `h`, in its picture's own shape as it is cropped and turned, so its piece is the picture
 * itself with no bare bands beside it (docs/PANACEA-SPEC.md, S-W1). Its width keeps to the grid. A picture whose size is not
 * known yet takes the box it is given.
 */
const photoBox = (s: Surface, w: number, h: number): { w: number; h: number } => {
  const shape = s.px && s.px.w > 0 && s.px.h > 0 ? pictureAspect(s.params, s.px.w, s.px.h) : 0;
  if (!(shape > 0)) return { w: snap(w), h: snap(h) };
  const wide = Math.min(PHOTO_W.max, Math.max(PHOTO_W.min, snap(Math.min(w, h * shape))));
  return { w: wide, h: Math.round(wide / shape) };
};

const IMAGE: SurfaceKindDef = {
  prefix: "img",
  domain: "photo",
  noun: "a photo",
  title: "Image",
  params: () => IMAGE_PARAMS,
  actions: IMAGE_ACTIONS,
  size: (px) => {
    const w = 512;
    return { w, h: px && px.w > 0 ? Math.min(720, Math.max(192, (w * px.h) / px.w)) : 384 };
  },
  box: photoBox,
  settle: (s) => Object.assign(s, photoBox(s, s.w, s.h)),
  // Cropped to another shape or turned, it stays as big as it was.
  apply: (s, param) => {
    if ((param !== "aspect" && param !== "rotate") || !s.px) return;
    const area = s.w * s.h, shape = pictureAspect(s.params, s.px.w, s.px.h);
    if (shape > 0) Object.assign(s, photoBox(s, Math.sqrt(area * shape), Infinity));
  },
  selection: () => "none",
  describe: (s) => `image "${s.title}"${s.px ? ` ${s.px.w}x${s.px.h}` : ""}${s.artifact ? ` (artifact ${s.artifact})` : ""}`,
  meta: (s) => (s.px ? `${s.px.w} × ${s.px.h}` : "Photo"),
  read: () => ({}),
};

const DATA: SurfaceKindDef = {
  prefix: "dat",
  domain: "data",
  noun: "a table",
  title: "Table",
  params: (table) => dataParams(table ?? { columns: [], rows: [] }),
  actions: DATA_ACTIONS,
  // As tall as its rows, up to about a dozen: a short table has no bare band under it.
  size: (_px, table) => ({ w: 576, h: Math.min(352, Math.ceil((31 + Math.max(3, table?.rows.length ?? 12) * 28.5) / GRID) * GRID) }),
  selection: () => "none",
  describe: (s) => `data "${s.title}", ${s.table?.rows.length ?? 0} rows; columns ${s.table?.columns.map((c) => `${c.name} (${c.type})`).join(", ")}`,
  skillFamilies: ["filter."],
  meta: (s) => `${s.table?.rows.length.toLocaleString() ?? 0} rows`,
  read: (raw) => {
    const table = normalizeTable(raw.table);
    return table ? { table } : null;
  },
};

/** A canvas document, retired (S-D2): read only so the server can move it to Pages the first time the canvas opens. */
const DOC: SurfaceKindDef = {
  prefix: "doc",
  domain: "document",
  noun: "a document",
  title: "Document",
  params: () => [],
  actions: [],
  size: () => ({ w: 640, h: 592 }),
  selection: () => "none",
  describe: (s) => `document "${s.title}", being moved to Pages`,
  meta: () => "",
  read: (raw) => {
    const doc = readDocState(raw.doc);
    return doc ? { doc } : null;
  },
};

const BOARD_ACTIONS: ActionSpec[] = [
  { name: "tidy", label: "Tidy", about: "the cards laid out in columns, one for each set of linked cards; words and links unchanged" },
  { name: "export", label: "Export Markdown", about: "the board saved to the project as an outline in Markdown" },
  { name: "exportsvg", label: "Export SVG", about: "the board saved to the project as a picture (SVG) of its cards and links" },
];

const BOARD: SurfaceKindDef = {
  prefix: "brd",
  domain: "general",
  noun: "a board",
  title: "Board",
  params: () => BOARD_PARAMS,
  actions: BOARD_ACTIONS,
  size: () => ({ w: 832, h: 560 }),
  selection: (s) => s.board?.cards.some((c) => c.id === s.board?.sel) || s.board?.links.some((l) => l.id === s.board?.selLink) ? "card" : "none",
  describe: (s) => {
    const who = s.board?.mode === "agent" ? "Autora may write cards on it" : "its words are the person's: arrange, link, colour and ask questions, never write or remove their cards";
    return `${s.board?.diagram === "flowchart" ? "flowchart (process, decision, start/end nodes; directed connectors)" : "board"} "${s.title}", ${s.params.cards ?? 0} cards, ${s.params.links ?? 0} links, ${s.params.questions ?? 0} questions; ${who}`;
  },
  meta: (s) => {
    const n = Number(s.params.cards ?? 0);
    if (s.board?.diagram === "flowchart") return n ? `${n} ${n === 1 ? "node" : "nodes"}` : "";
    // Autora's questions are cards on the board too: "0 cards" over two of them read as a miscount.
    const q = Number(s.params.questions ?? 0);
    return [n ? `${n} ${n === 1 ? "card" : "cards"}` : "", q ? `${q} ${q === 1 ? "question" : "questions"}` : ""].filter(Boolean).join(" · ");
  },
  read: (raw) => {
    const board = readBoardState(raw.board);
    return board ? { board } : null;
  },
  settle: (s) => {
    if (s.board) s.params = boardParams(s.board, s.params);
  },
  apply: (s, param, value) => {
    if (s.board) {
      if (param === "diagram" && (value === "mindmap" || value === "flowchart") && value !== (s.board.diagram ?? "mindmap")) {
        s.params.shape = value === "flowchart" ? "process" : "card";
        s.params.direction = value === "flowchart" ? "forward" : "none";
      }
      s.board = applyBoardParam(s.board, param, value);
    }
  },
};

/** As big as it goes in `w` by `h` in its stage's own shape, as a photo is in its picture's. */
const stageBox = (s: Surface, w: number, h: number): { w: number; h: number } => {
  const shape = s.anim ? s.anim.w / s.anim.h : 16 / 9;
  const wide = Math.min(PHOTO_W.max, Math.max(240, snap(Math.min(w, h * shape))));
  return { w: wide, h: Math.round(wide / shape) };
};

const ANIMATION: SurfaceKindDef = {
  prefix: "ani",
  domain: "general",
  noun: "an animation",
  title: "Animation",
  params: () => ANIM_PARAMS,
  actions: [
    { name: "export", label: "Export video", about: "the animation saved to the project as a video, see-through where nothing is behind it" },
    { name: "exportsheet", label: "Export game pictures", about: "the picked character's move saved as one picture of its frames, for a game" },
    { name: "exportframe", label: "Export this moment", about: "the moment on show saved as a PNG" },
  ],
  size: () => ({ w: 768, h: 432 }),
  box: stageBox,
  selection: (s) => (s.anim?.sel ? "card" : "none"),
  describe: (s) => `animation "${s.title}", ${s.anim?.w}x${s.anim?.h}, ${s.anim?.long} s; ${s.anim?.actors.map((a) => `${a.id} ${a.name} (${a.moves.map((m) => m.do).join(", ") || "stands"})`).join("; ") || "nobody on it yet"}`,
  meta: (s) => `${s.anim?.long ?? 0} s`,
  read: (raw) => { const anim = readAnim(raw.anim); return anim ? { anim } : null; },
  settle: (s) => {
    if (!s.anim) return;
    s.params = animParams(s.anim, s.params);
    // Given another shape, it stays as big as it was.
    const shape = s.anim.w / s.anim.h;
    if (Math.abs(s.w / s.h - shape) > 0.02) Object.assign(s, stageBox(s, Math.sqrt(s.w * s.h * shape), Infinity));
  },
  apply: (s, param, value) => { if (s.anim) s.anim = applyAnimParam(s.anim, param, value, s.params.back); },
};

/** Every kind there is. Adding one here widens `SurfaceKind`, and the compiler lists what else has to learn of it. */
export const KINDS = { image: IMAGE, data: DATA, doc: DOC, board: BOARD, animation: ANIMATION } as const satisfies Record<string, SurfaceKindDef>;

export type SurfaceKind = keyof typeof KINDS;

export const KIND_NAMES = Object.keys(KINDS) as SurfaceKind[];

export const isKind = (v: unknown): v is SurfaceKind => typeof v === "string" && Object.hasOwn(KINDS, v);

/** "an image", "a data": a kind named in a sentence. */
export const withArticle = (kind: SurfaceKind): string => `${/^[aeiou]/.test(kind) ? "an" : "a"} ${kind}`;

/** What a surface of a kind lets a control change. */
export function paramsOf(kind: SurfaceKind, table?: Table | null): ParamSpec[] {
  return KINDS[kind].params(table);
}

export function actionsOf(kind: SurfaceKind): ActionSpec[] {
  return KINDS[kind].actions;
}

/** The parameter a name refers to on a surface, if it declares one. */
export function findParam(kind: SurfaceKind, table: Table | null | undefined, name: string): ParamSpec | null {
  return paramsOf(kind, table).find((p) => p.name === name) ?? null;
}
