/**
 * What the PDF piece's right-click menu holds (docs/PANACEA-SPEC.md, sections 4 and 5, S-K4): its groups, its ten quick icons
 * to start with, and the launcher's matching. piece.tsx draws it; this file imports nothing from the editor, so tests can read it.
 *
 * The menu is the PDF's whole interface on a desktop, as Pages' is (office/shim/rail.js): no title bar, no tool bar, no grid,
 * no left-hand file panel. Its shape is Pages' shape, so a person who knows one knows the other: Ask Autora at the top with
 * the caret in it, two rows of five quick icons, and the groups under All commands.
 *
 * An entry id is one of four kinds:
 *   - a tool of the bar's (rail-tools.ts TOOLS: "highlight", "sign"...), run the way the bar ran it;
 *   - "@action", one of the piece's own actions, done by the window or the board (src/lib/pieceBus.ts);
 *   - "cmd:name", one of Spectra's plain commands, named in COMMAND_ENTRIES;
 *   - "panel:id", one of Spectra's side panels (Pages, Bookmarks...).
 */
import { TOOLS } from "./rail-tools";

/** The piece's own actions, as the host knows them (src/lib/pieceBus.ts PieceAction). */
export const PIECE_ACTS: Record<string, { label: string; icon: string; key?: string }> = {
  save: { label: "Save", icon: "save", key: "Ctrl+S" },
  load: { label: "Open a file…", icon: "folder-open" },
  rename: { label: "Rename", icon: "pencil", key: "F2" },
  download: { label: "Download", icon: "download" },
  versions: { label: "History", icon: "history" },
  duplicate: { label: "Duplicate", icon: "file-plus" },
  control: { label: "Take control", icon: "hand" },
  max: { label: "Maximise", icon: "maximize" },
  close: { label: "Close", icon: "x" },
  // Whether pages are dark: said to Autora, which remembers it for every PDF and document (paper.ts, S-W1a).
  darkpages: { label: "Dark pages", icon: "moon" },
};

/** Spectra's own commands that are not a tool of the bar's, with the words the menu gives them. */
export const COMMAND_ENTRIES: Record<string, { label: string; icon: string; command: string; key?: string }> = {
  undo: { label: "Undo", icon: "undo", command: "edit.undo", key: "Ctrl+Z" },
  redo: { label: "Redo", icon: "redo", command: "edit.redo", key: "Ctrl+Y" },
  find: { label: "Find", icon: "find", command: "edit.find", key: "Ctrl+F" },
  selectall: { label: "Select all", icon: "select", command: "edit.selectAll", key: "Ctrl+A" },
  copy: { label: "Copy", icon: "file-down", command: "edit.copy", key: "Ctrl+C" },
  saveas: { label: "Save as…", icon: "file-down", command: "file.saveAs" },
  merge: { label: "Merge files…", icon: "file-plus", command: "document.combineFiles" },
  addpages: { label: "Pages from a file…", icon: "file-plus", command: "document.insertFromFile" },
  blank: { label: "Blank page", icon: "file-plus", command: "document.insertBlankPage" },
  split: { label: "Split", icon: "split", command: "tools.panel.split" },
  rotatecw: { label: "Turn right", icon: "rotate-cw", command: "document.rotateSelectionCW" },
  rotateccw: { label: "Turn left", icon: "rotate-ccw", command: "document.rotateSelectionCCW" },
};

/** Spectra's side panels, in its order. */
export const PANEL_ENTRIES: Record<string, { label: string; icon: string }> = {
  pages: { label: "Pages", icon: "organize" },
  bookmarks: { label: "Bookmarks", icon: "bookmark" },
  search: { label: "Search", icon: "find" },
  signatures: { label: "Signatures", icon: "sign" },
  attachments: { label: "Attachments", icon: "clip" },
  layers: { label: "Layers", icon: "layers" },
  tags: { label: "Tags", icon: "tag" },
  articles: { label: "Articles", icon: "lines" },
};

/**
 * S-K4, the PDF's groups (the person left the final grouping to the agent's judgement): Mark up, Sign, Fill, Redact, Insert,
 * Pages, File, and the rest of what the bar and its grid had, so nothing the editor could do before is lost (S-P7). Stamps is
 * under both Mark up and Insert, as the spec lists it. File holds Undo and Redo too (S-M2b).
 */
export const PDF_GROUPS: { name: string; icon: string; ids: string[] }[] = [
  { name: "Mark up", icon: "highlight", ids: ["highlight", "inkhighlight", "text", "draw", "shape", "note", "stamp", "callout", "erase", "comments"] },
  { name: "Sign", icon: "sign", ids: ["sign", "digitalsign"] },
  { name: "Fill", icon: "forms", ids: ["forms", "prepareform"] },
  { name: "Redact", icon: "redact", ids: ["redact", "protect"] },
  { name: "Insert", icon: "image", ids: ["addtext", "addimage", "stamp", "link", "watermark", "headerfooter", "cmd:blank", "cmd:addpages"] },
  { name: "Pages", icon: "organize", ids: ["organize", "cmd:merge", "cmd:split", "optimize", "cmd:rotatecw", "cmd:rotateccw", "pagebox", "pagelabels", "compare", "repair", "@darkpages"] },
  { name: "Edit", icon: "edit", ids: ["edit", "select", "cmd:undo", "cmd:redo", "cmd:find", "cmd:selectall", "cmd:copy"] },
  { name: "Panels", icon: "panel", ids: Object.keys(PANEL_ENTRIES).map((id) => `panel:${id}`) },
  { name: "Tools", icon: "zap", ids: ["measure", "takeoff", "ocr", "snapshot", "layers", "attachments", "portfolio", "accessibility", "printproduction", "actions"] },
  // Every piece's File order (docs/PANACEA-SPEC.md, S-W3; src/lib/panacea/fileOrder.ts): Save, Open a file…, Close; Undo, Redo,
  // History; Rename, Duplicate, Maximise; Download, Save as, Export. Take control is Autora's (S-W6).
  { name: "File", icon: "folder", ids: ["@save", "@load", "@close", "cmd:undo", "cmd:redo", "@versions", "@rename", "@duplicate", "@max", "@download", "cmd:saveas", "export"] },
];

/** Autora's group after Ask Autora (S-W6): who has the PDF. */
export const PDF_AUTORA = ["@control"];

/** Undo and Redo stay in File, greyed while there is nothing to take back or put back (S-W3, S-M2b). */
export const KEPT_GREYED = new Set(["cmd:undo", "cmd:redo"]);


/* Ten, so a fresh menu is a full grid of real commands: what a person reaches for in a PDF, then Save, Undo and Redo (S-W3). */
export const PDF_DEFAULT = ["highlight", "text", "draw", "shape", "note", "sign", "redact", "@save", "cmd:undo", "cmd:redo"];
export const PIN_SLOTS = 10;

/** Every id the groups name, once, in the order they first appear. */
export function allIds(): string[] {
  return [...new Set([...PDF_GROUPS.flatMap((g) => g.ids), ...PDF_AUTORA])];
}

/** What an id is called and drawn with; null for an id that is none of the four kinds. */
export function describe(id: string): { label: string; icon: string; color?: string; key?: string } | null {
  if (id.startsWith("@")) return PIECE_ACTS[id.slice(1)] ?? null;
  if (id.startsWith("cmd:")) { const c = COMMAND_ENTRIES[id.slice(4)]; return c ? { label: c.label, icon: c.icon, key: c.key } : null; }
  if (id.startsWith("panel:")) return PANEL_ENTRIES[id.slice(6)] ?? null;
  const t = TOOLS[id];
  return t ? { label: t.label, icon: t.icon, color: t.color } : null;
}

/**
 * The ten slots, in a fixed order: the person's pins first, then the defaults, so nothing a person has learned to hit moves
 * under their hand (the same rule as Pages'). An id that is not in the menu, or that cannot be used now, is passed over.
 */
export function quickRow(pins: readonly string[], usable: (id: string) => boolean = () => true): { id: string; why: "pinned" | "default" }[] {
  const out: { id: string; why: "pinned" | "default" }[] = [];
  // A group pins as an icon that opens the menu at it, and an entry of the editor's own menus pins as itself (S-M5, PD-5).
  const known = new Set([...allIds(), ...PDF_GROUPS.map((g) => `group:${g.name}`)]);
  const add = (id: string, why: "pinned" | "default") => {
    if (out.length < PIN_SLOTS && (known.has(id) || id.startsWith("menu:")) && usable(id) && !out.some((x) => x.id === id)) out.push({ id, why });
  };
  pins.slice(0, PIN_SLOTS).forEach((id) => add(id, "pinned"));
  PDF_DEFAULT.forEach((id) => add(id, "default"));
  return out;
}

/** A pin pressed on an entry: on if it was off, off if it was on; at most ten, the oldest let go first. */
export function togglePin(pins: readonly string[], id: string): string[] {
  return pins.includes(id) ? pins.filter((x) => x !== id) : [...pins, id].slice(-PIN_SLOTS);
}

/** The launcher's own words: a few ways of typing a command, so "sig" is Sign before a finger leaves the key. */
export const SAYS: Record<string, string> = {
  highlight: "highlight hl mark", text: "text type write words", draw: "draw ink pen", shape: "shape box rectangle circle arrow",
  note: "note sticky", stamp: "stamp approved", sign: "sign signature autograph", redact: "redact blackout hide censor",
  forms: "fill form fields", edit: "edit change text", addimage: "image picture photo", link: "link url",
  organize: "organize organise reorder pages", optimize: "compress shrink smaller", protect: "password lock encrypt",
  "@save": "save", "@versions": "history versions earlier restore", "@close": "close", "@rename": "rename name", "@load": "open load", "@download": "download", "@duplicate": "duplicate copy", "@darkpages": "dark pages night white light paper",
  "cmd:undo": "undo z back", "cmd:redo": "redo y forward", "cmd:find": "find search f", "cmd:merge": "merge combine join",
  "cmd:split": "split", "cmd:rotatecw": "rotate turn", "cmd:blank": "blank page", export: "export word convert",
};

/**
 * Commands whose words answer what has been typed, best first: the whole word, then a word it starts, then the label it
 * starts, then a word it merely appears in. Ties go by the id, so a single letter lands on the same command every time.
 */
export function matchIds(q: string, pool: readonly { id: string; label: string }[], limit = 3): string[] {
  const w = q.trim().toLowerCase();
  if (!w) return [];
  const score = (e: { id: string; label: string }) => {
    const says = `${e.label.toLowerCase()} ${SAYS[e.id] ?? ""}`.split(/\s+/).filter(Boolean);
    if (says.some((s) => s === w)) return 0;
    if (says.some((s) => s.startsWith(w))) return 1;
    if (e.label.toLowerCase().startsWith(w)) return 2;
    if (says.some((s) => s.includes(w))) return 3;
    return 9;
  };
  const seen = new Set<string>();
  return pool
    .filter((e) => (seen.has(e.id) ? false : (seen.add(e.id), true)))
    .map((e) => ({ id: e.id, s: score(e) }))
    .filter((x) => x.s < 9)
    .sort((a, b) => a.s - b.s || a.id.localeCompare(b.id))
    .slice(0, limit)
    .map((x) => x.id);
}

/**
 * What the window last asked of the piece's menu (piece.tsx): the menu opened at a spot, and whether the person holds the
 * PDF. The menu reads and clears `menu` when it starts listening, so a right-click on the handle while the editor is still
 * drawing opens the menu once it is there instead of being lost.
 */
export function pieceAsks(): { menu?: { x: number; y: number }; held?: boolean } {
  const w = window as unknown as { __autoraPieceAsks?: { menu?: { x: number; y: number }; held?: boolean } };
  return (w.__autoraPieceAsks ??= {});
}
