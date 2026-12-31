/**
 * What the PDF piece's right-click menu holds (docs/PANACEA-SPEC.md, sections 4 and 5, S-K4): its groups, its ten quick icons to start
 * with, and the words each entry goes by. piece.ts runs them and src/frames/menu.ts draws them; this file is data, so tests can read it.
 *
 * The menu is the PDF's whole interface, as a document's is: no title bar, no tool bar, no menu bar, no left-hand file panel. What
 * Spectra's own menus offered is in the group it is about, under plain words. Left out on purpose: zoom (the wheel and two fingers,
 * S-M10); recent files, new windows, updates and the tray, which are Autora's or a desktop program's; the exports LibreOffice makes
 * (Word, RTF, ODT, web page), which the image does not have; and what works through whole folders of the server's disk.
 *
 * An id is one of five kinds:
 *   - one of Spectra's tools ("highlight", "sign"...), in TOOLS;
 *   - "@action", one of the piece's own actions, done by the window or the board (src/lib/pieceBus.ts);
 *   - "cmd:name", one of Spectra's plain commands, in COMMANDS;
 *   - "panel:id", one of Spectra's side panels (Pages, Bookmarks...);
 *   - "own:name", what piece.ts does itself.
 */

/** What an entry is called, drawn with (a glyph of icons.ts), found by besides its name, and the keys that do the same. */
export interface Said { label: string; icon: string; says?: string; key?: string }
/** A tool of Spectra's: the canvas mode it arms (`tools.<mode>`), the tool it opens (`tools.open.<id>`), or one pane of a tool (`tools.panel.<id>`). */
export interface Tool extends Said { mode?: string; opens?: string; pane?: string }

export const TOOLS: Record<string, Tool> = {
  // Mark up
  highlight: { label: "Highlight", icon: "highlighter", mode: "highlight", says: "hl mark" },
  inkhighlight: { label: "Highlight by hand", icon: "brush", mode: "inkhighlight", says: "pen freehand marker" },
  draw: { label: "Draw", icon: "pen", mode: "ink", says: "ink pen freehand" },
  text: { label: "Text", icon: "type", mode: "freetext", says: "type write words box" },
  shape: { label: "Shapes", icon: "shapes", mode: "shape", says: "box rectangle circle line arrow cloud" },
  note: { label: "Note", icon: "sticky-note", mode: "note", says: "sticky comment" },
  callout: { label: "Callout", icon: "message-square-text", mode: "callout", says: "bubble pointer" },
  stamp: { label: "Stamps", icon: "stamp", mode: "stamp", says: "approved draft" },
  erase: { label: "Erase", icon: "eraser", mode: "inkerase", says: "rubber remove" },
  comments: { label: "Comments", icon: "messages-square", pane: "comments", says: "list replies" },
  // Sign, fill, redact
  sign: { label: "Sign", icon: "signature", mode: "stamp", says: "signature autograph initials" },
  digitalsign: { label: "Sign with a certificate", icon: "badge-check", mode: "signature", says: "digital id" },
  forms: { label: "Fill fields", icon: "text-cursor-input", mode: "forms", says: "form fill in" },
  prepareform: { label: "Make a form", icon: "clipboard-list", pane: "prepareform", says: "fields tick box" },
  redact: { label: "Redact", icon: "eye-off", mode: "redact", says: "black out hide censor" },
  findredact: { label: "Find and redact…", icon: "text-search", pane: "search_redact", says: "every occurrence search black out names numbers" },
  sanitize: { label: "Remove hidden information…", icon: "brush-cleaning", pane: "sanitize", says: "metadata scrub clean private" },
  protect: { label: "Password", icon: "lock", opens: "protect", says: "protect encrypt permissions" },
  // Insert
  addtext: { label: "Text in the page", icon: "text-cursor", mode: "addtext", says: "add words type" },
  addimage: { label: "Image", icon: "image", mode: "addimage", says: "picture photo add" },
  link: { label: "Link", icon: "link", mode: "linkdraw", says: "url web address" },
  watermark: { label: "Watermark", icon: "droplet", opens: "watermark" },
  headerfooter: { label: "Header and footer", icon: "panel-top", opens: "headerfooter", says: "page numbers" },
  // Pages
  organize: { label: "Several pages…", icon: "files", opens: "organize", says: "organise organize turn delete range" },
  optimize: { label: "Compress", icon: "shrink", opens: "optimize", says: "smaller size optimise grey" },
  pagebox: { label: "Crop", icon: "crop", opens: "pagebox", says: "trim margins" },
  pagelabels: { label: "Page labels", icon: "tag", opens: "pagelabels", says: "numbering roman" },
  // Edit. On words, their paragraph is opened there and then.
  edit: { label: "Edit text", icon: "pencil-line", mode: "edit", says: "change words" },
  select: { label: "Select", icon: "mouse-pointer-2", says: "pointer arrow" },
  // Tools
  ocrclean: { label: "Clean up a scan…", icon: "scan-line", opens: "ocr", says: "straighten despeckle ocr" },
  compare: { label: "Compare", icon: "file-diff", opens: "compare", says: "difference two files" },
  measure: { label: "Measure", icon: "ruler", opens: "measure", says: "distance area scale" },
  takeoff: { label: "Count", icon: "tally-5", pane: "takeoff", says: "takeoff tally" },
  extract: { label: "Words and tables", icon: "text-select", pane: "extract_text", says: "extract text review table" },
  accessibility: { label: "Accessibility", icon: "accessibility", opens: "accessibility", says: "tags reading order check" },
  portfolio: { label: "Portfolio", icon: "briefcase", opens: "portfolio" },
  printproduction: { label: "Print shop", icon: "printer-check", opens: "printproduction", says: "printer marks ink preflight pdf/x" },
  repair: { label: "Repair", icon: "wrench", opens: "repair", says: "recover broken" },
  actions: { label: "Steps in a row…", icon: "zap", opens: "actions", says: "guided actions batch" },
};
/** What Measure can measure, chosen under its entry (S-M3): Spectra's own modes. */
export const MEASURES = [
  { label: "Distance", mode: "measuredist" }, { label: "Around", mode: "measureperim" }, { label: "Area", mode: "measurearea" }, { label: "Set the scale", mode: "measurecal" },
] as const;
/** The command that runs a tool; Select puts away whatever is open. */
export const commandOf = (t: Tool): string => (t.mode ? `tools.${t.mode}` : t.opens ? `tools.open.${t.opens}` : t.pane ? `tools.panel.${t.pane}` : "tools.close");

/** The piece's own actions, as the host knows them (src/lib/pieceBus.ts PieceAction). */
export const PIECE_ACTS: Record<string, Said> = {
  save: { label: "Save", icon: "save", key: "Ctrl+S" },
  load: { label: "Open a file…", icon: "folder-open", says: "load" },
  close: { label: "Close", icon: "x" },
  versions: { label: "History", icon: "history", says: "versions earlier restore" },
  rename: { label: "Rename", icon: "pencil", key: "F2", says: "name" },
  duplicate: { label: "Duplicate", icon: "copy", says: "save as copy" },
  max: { label: "Maximise", icon: "maximize", says: "full screen" },
  download: { label: "Download", icon: "download" },
  print: { label: "Print…", icon: "printer", key: "Ctrl+P" },
  control: { label: "Take control", icon: "hand" },
};

/** Spectra's own commands that are not tools. `is`: on while that is so (piece.ts `IS`), and the menu stays open after it. */
export const COMMANDS: Record<string, Said & { command: string; is?: string }> = {
  undo: { label: "Undo", icon: "undo-2", command: "edit.undo", key: "Ctrl+Z", says: "back" },
  redo: { label: "Redo", icon: "redo-2", command: "edit.redo", key: "Ctrl+Y", says: "forward" },
  find: { label: "Find", icon: "search", command: "edit.find", key: "Ctrl+F", says: "search" },
  copy: { label: "Copy", icon: "copy", command: "edit.copy", key: "Ctrl+C" },
  selectall: { label: "Select every page", icon: "square-check-big", command: "edit.selectAll", key: "Ctrl+A", says: "all" },
  deselect: { label: "Select no pages", icon: "square-dashed", command: "edit.deselect", says: "none" },
  merge: { label: "Merge files…", icon: "combine", command: "document.combineFiles", says: "join" },
  split: { label: "Split", icon: "scissors", command: "tools.panel.split", says: "cut apart files" },
  addpages: { label: "Pages from a file…", icon: "file-input", command: "document.insertFromFile", says: "insert" },
  blank: { label: "Blank page", icon: "file-plus", command: "document.insertBlankPage", says: "empty new" },
  exporttext: { label: "Text (.txt)…", icon: "file-text", command: "file.exportText", says: "words plain" },
  exportexcel: { label: "Spreadsheet (.xlsx)…", icon: "file-spreadsheet", command: "file.exportExcel", says: "excel tables sheet" },
  exportpowerpoint: { label: "Presentation (.pptx)…", icon: "presentation", command: "file.exportPowerpoint", says: "powerpoint slides" },
  exportimages: { label: "Pictures of the pages…", icon: "images", command: "file.exportImages", says: "png jpeg tiff images" },
  properties: { label: "Properties…", icon: "info", command: "file.properties", says: "title author fonts" },
  preferences: { label: "Preferences…", icon: "sliders-horizontal", command: "edit.preferences", says: "settings options" },
  present: { label: "Present", icon: "monitor-play", command: "view.presentation", says: "full screen show" },
  rulers: { label: "Rulers", icon: "ruler", command: "view.rulers", is: "rulers" },
  grid: { label: "Gridlines", icon: "grid-3x3", command: "view.grid", is: "grid" },
  guides: { label: "Guides", icon: "move", command: "view.guides", is: "guides" },
  clearguides: { label: "Clear the guides", icon: "x", command: "view.clearGuides" },
  snapping: { label: "Snapping", icon: "magnet", command: "view.snapping", is: "snapping" },
  readpage: { label: "This page", icon: "file", command: "view.readAloud.page", says: "read aloud speak" },
  readon: { label: "From here to the end", icon: "book-open", command: "view.readAloud.document", says: "read aloud speak" },
  readpause: { label: "Pause", icon: "pause", command: "view.readAloud.pause", says: "read aloud go on" },
  readstop: { label: "Stop", icon: "square", command: "view.readAloud.stop", says: "read aloud" },
};

/** Spectra's side panels, in its order. */
export const PANELS: Record<string, Said> = {
  pages: { label: "Pages", icon: "layout-grid", says: "thumbnails" },
  bookmarks: { label: "Bookmarks", icon: "bookmark", says: "contents outline" },
  search: { label: "Search", icon: "search" },
  signatures: { label: "Signatures", icon: "signature" },
  attachments: { label: "Attached files", icon: "paperclip" },
  layers: { label: "Layers", icon: "layers" },
  tags: { label: "Tags", icon: "list-tree" },
  articles: { label: "Articles", icon: "newspaper" },
};

/** What piece.ts does itself. */
export const OWN: Record<string, Said> = {
  // About the page the menu was opened on, or the pages that are selected.
  turnright: { label: "Turn right", icon: "rotate-cw", says: "rotate" },
  turnleft: { label: "Turn left", icon: "rotate-ccw", says: "rotate" },
  deletepage: { label: "Delete the page", icon: "trash-2", says: "remove" },
  allpages: { label: "All pages at once", icon: "layout-grid", says: "arrange reorder move organise organize" },
  layout: { label: "Side by side", icon: "columns-2", says: "two pages spread single" },
  cover: { label: "First page on its own", icon: "book", says: "cover side by side" },
  // About the mark the menu was opened on.
  markcolour: { label: "Colour of the mark", icon: "palette", says: "color" },
  deletemark: { label: "Delete the mark", icon: "trash-2", says: "remove" },
  // Whether pages are dark: said to Autora, which remembers it for every PDF and document (paper.ts, S-W1a).
  darkpages: { label: "Dark pages", icon: "moon", says: "black white paper night" },
  // The words in the pictures of its pages are read, and can be selected and found after (S-P7).
  searchable: { label: "Make searchable", icon: "scan-text", says: "ocr read scan recognise text" },
};

export interface PdfGroup { name: string; icon: string; items: (string | PdfGroup)[] }
/**
 * S-K4, the PDF's groups (the person left the final grouping to the agent's judgement): Mark up, Sign, Fill, Redact, Insert, Pages, and
 * then a document's own Edit, View and File, with what is left under Tools. Stamps is under both Mark up and Insert, as the spec has it.
 */
export const PDF_GROUPS: PdfGroup[] = [
  { name: "Mark up", icon: "highlighter", items: ["own:markcolour", "own:deletemark", "highlight", "inkhighlight", "draw", "text", "shape", "note", "callout", "stamp", "erase", "comments"] },
  { name: "Sign", icon: "signature", items: ["sign", "digitalsign", "panel:signatures"] },
  { name: "Fill", icon: "text-cursor-input", items: ["forms", "prepareform"] },
  { name: "Redact", icon: "eye-off", items: ["redact", "findredact", "sanitize", "protect"] },
  { name: "Insert", icon: "plus", items: ["addtext", "addimage", "stamp", "link", "cmd:blank", "cmd:addpages", "headerfooter", "watermark", "panel:attachments"] },
  { name: "Pages", icon: "file", items: ["own:turnright", "own:turnleft", "own:deletepage", "own:allpages", "organize", "cmd:merge", "cmd:split", "optimize", "pagebox", "pagelabels"] },
  { name: "Edit", icon: "pencil-line", items: ["edit", "select", "cmd:find", "cmd:copy", "cmd:selectall", "cmd:deselect"] },
  { name: "View", icon: "eye", items: [
    "own:layout", "own:cover", "own:darkpages", "cmd:present",
    { name: "Panels", icon: "panel-left", items: ["panel:pages", "panel:bookmarks", "panel:search", "panel:tags", "panel:articles"] },
    { name: "Read aloud", icon: "volume-2", items: ["cmd:readpage", "cmd:readon", "cmd:readpause", "cmd:readstop"] },
    "cmd:rulers", "cmd:grid", "cmd:guides", "cmd:clearguides", "cmd:snapping",
  ] },
  { name: "Tools", icon: "wrench", items: ["own:searchable", "ocrclean", "extract", "compare", "measure", "takeoff", "accessibility", "panel:layers", "portfolio", "printproduction", "repair", "actions", "cmd:preferences"] },
  // Every piece's File order (S-W3; src/lib/panacea/fileOrder.ts). Take control is Autora's (S-W6).
  { name: "File", icon: "folder", items: [
    "@save", "@load", "@close", "cmd:undo", "cmd:redo", "@versions", "@rename", "@duplicate", "@max", "@download",
    { name: "Export", icon: "file-output", items: ["cmd:exporttext", "cmd:exportexcel", "cmd:exportpowerpoint", "cmd:exportimages"] },
    "@print", "cmd:properties",
  ] },
];

/** Autora's group after Ask Autora (S-W6): who has the PDF. */
export const PDF_AUTORA = ["@control"];

/** Undo and Redo stay in File, greyed while there is nothing to take back or put back (S-W3, S-M2b). */
export const KEPT_GREYED: ReadonlySet<string> = new Set(["cmd:undo", "cmd:redo"]);

/* Ten, so a fresh menu is a full grid of real commands: what a person reaches for in a PDF, then Save, Undo and Redo (S-W3). */
export const PDF_DEFAULT = ["highlight", "text", "draw", "shape", "note", "sign", "redact", "@save", "cmd:undo", "cmd:redo", "edit", "cmd:find"];

/** A phone's bar with words picked (S-F2b): what is done to words. */
export const PDF_WORDS_BAR = ["highlight", "cmd:copy", "note", "redact", "text", "draw", "cmd:find"];

/** Every id the groups name, once, in the order they first appear. */
export function allIds(): string[] {
  const of = (g: PdfGroup): string[] => g.items.flatMap((it) => (typeof it === "string" ? [it] : of(it)));
  return [...new Set([...PDF_GROUPS.flatMap(of), ...PDF_AUTORA])];
}

/** What an id is called and drawn with; null for an id that is none of the kinds. */
export function describe(id: string): Said | null {
  const [kind, name] = id.startsWith("@") ? ["@", id.slice(1)] : id.includes(":") ? id.split(":", 2) : ["", id];
  const table: Record<string, Record<string, Said>> = { "@": PIECE_ACTS, cmd: COMMANDS, panel: PANELS, own: OWN, "": TOOLS };
  return table[kind]?.[name] ?? null;
}

/** What an entry was called before 0.9.513, "menu:" and one of Spectra's commands among them, so a pin stays where the person put it. */
export const WAS: Record<string, string> = {
  ocr: "own:searchable", export: "group:File>Export", "@darkpages": "own:darkpages", "cmd:rotatecw": "own:turnright", "cmd:rotateccw": "own:turnleft", "cmd:saveas": "@duplicate", "group:Panels": "group:View>Panels",
  ...Object.fromEntries(Object.entries(COMMANDS).map(([name, c]) => [`menu:${c.command}`, `cmd:${name}`])),
  ...Object.fromEntries(Object.entries(TOOLS).map(([id, t]) => [`menu:${commandOf(t)}`, id])),
  ...Object.fromEntries(Object.keys(PANELS).map((id) => [`menu:view.navPanel.${id}`, `panel:${id}`])),
};

/** What the person has selected, as the agent is told it: the words, and the page they are on (null with nothing selected). */
export function pickWords(selected: string, page: number | null): string {
  const words = selected.replace(/\s+/g, " ").trim().slice(0, 120);
  return words ? (page ? `"${words}" (page ${page})` : `"${words}"`) : "";
}
