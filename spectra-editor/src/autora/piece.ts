/**
 * The PDF as a piece on the canvas (docs/PANACEA-SPEC.md, sections 3 to 5): its pages, and a right-click menu that is the whole
 * interface. The menu itself is the one every framed editor has (src/frames/menu.ts); this says when it opens, what is in it now
 * (piece-menu.ts has the groups and the words) and what each entry runs: one of Spectra's own commands, or one of the piece's own
 * actions, which the window or the board does (src/components/SpectraWindow.tsx). Nothing here is a second editor.
 *
 * It opens on a right-click anywhere on the pages, a press and hold with a finger, the Menu key, Shift+F10 or `#`, and a right-click on
 * the piece's handle (`openAt`, asked by the window). It also puts Spectra's own window dressing away (`autora-piece`, autora.css), says
 * to the window what words are picked, for the agent, and gives a tool the colour and thickness it last had as it is taken up.
 */
import "../../../src/frames/menu.css";
import { paintPick, pieceMenu, type Box, type MenuEntry, type MenuGroup } from "../../../src/frames/menu";
import { getCommandContext, invokeCommand, isCommandEnabled } from "../renderer/commands/context";
import { COMMANDS as SPECTRA, type CommandId } from "../renderer/commands/registry";
import { getAutoraDetect, setAutoraDetect } from "../renderer/autora-style";
import { textRectAt } from "../renderer/autora-tap";
import { getSnapSettings } from "../renderer/lib/snap-settings";
import type { AppAction, CanvasTool, NavPanelId, PageAnnotation } from "../renderer/state/types";
import { installEdgeFade } from "./edgefade";
import { installFingers, letGo } from "./fingers";
import { ICONS } from "./icons";
import { choosePages, pagesDark } from "./paper";
import { COMMANDS, KEPT_GREYED, MEASURES, OWN, PDF_AUTORA, PDF_DEFAULT, PDF_GROUPS, PDF_WORDS_BAR, TOOLS, WAS, commandOf, describe, pickWords, type PdfGroup } from "./piece-menu";
import { FIGURES, VALUES, armValues, colourOf, figureNow, setColour, setFigure, setWidth, widthOf, type Colour } from "./tool-values";
import { until } from "./wait";

const PHONE = new URLSearchParams(location.search).get("phone") === "1";
const glyph = (name: string) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] ?? ICONS.circle}</svg>`;

/* ------------------------------------------------------------------ the editor, as it is now */
const ui = () => getCommandContext()?.state.ui;
const send = (action: AppAction) => getCommandContext()?.dispatch(action);
const armed = (): string => ui()?.tool ?? "select";
const run = (command: string) => { invokeCommand(command as CommandId); };
const can = (command: string) => isCommandEnabled(command as CommandId);
const tell = (type: string, more: object = {}) => { if (window.parent !== window) window.parent.postMessage({ type: `autora:spectra:${type}`, ...more }, location.origin); };

/** Sign is Spectra's stamp tool with only the signatures showing (`autora-signing`, autora.css), so it ends when that tool is put away. */
let signing = false, signed = false;
function dress(): void {
  const mode = armed();
  if (signing && mode === "stamp") signed = true;
  else if (signing && signed) signing = signed = false;
  const root = document.documentElement.classList;
  root.toggle("autora-signing", signing && mode === "stamp");
  // A tool whose values are in the menu has no strip of its own over the page (S-M3, MN-3).
  root.toggle("autora-in-menu", mode in VALUES || mode === "redact");
}

/** Sign and Stamps come with one in hand, so the next press on the page puts it there: the one chosen last, else the newest signature or the
    first stamp. With no signature kept yet the first thing wanted is to make one: Spectra's own dialog (Draw or Type). */
async function ready(): Promise<void> {
  const kind = signing ? "signature" : "stamp", all = signing ? ".signature-preset" : ".stamp-preset:not(.signature-preset)";
  await until(() => document.querySelector(`${all}, [data-testid='signature-create']`), 5000);
  const there = [...document.querySelectorAll<HTMLElement>(`.secondary-toolbar :is(${all})`)];
  if (!there.length) { if (signing) document.querySelector<HTMLElement>("[data-testid='signature-create']")?.click(); return; }
  if (there.some((b) => b.getAttribute("aria-pressed") === "true")) return;
  const last = store.get(`last-${kind}`, "");
  (there.find((b) => b.dataset.testid === last) ?? there[signing ? there.length - 1 : 0]!).click();
}
/** The one pressed is the one Sign or Stamps starts with next time, and a signature just saved is in hand at once. */
function chosen(e: MouseEvent): void {
  if (!(e.target instanceof Element)) return;
  const preset = e.target.closest<HTMLElement>(".stamp-preset");
  if (preset?.dataset.testid) store.set(preset.classList.contains("signature-preset") ? "last-signature" : "last-stamp", preset.dataset.testid);
  if (!e.target.closest("[data-testid='signature-save']")) return;
  const places = () => [...document.querySelectorAll<HTMLElement>("[data-testid='signature-place']")], before = new Set(places());
  // As long as saving takes (a small server can take seconds over a typed one), unless the dialog was closed meanwhile.
  const dialog = e.target.closest("[role='dialog']");
  void until(() => places().find((b) => !before.has(b)) ?? (dialog?.isConnected ? null : document.body), 30_000).then((b) => { if (b !== document.body) b?.click(); });
}

const closeList = () => { if (ui()?.navPane.open) run("view.navPane"); };
const closePane = () => { if (ui()?.toolDock.open) send({ type: "UI_SET_TOOL_DOCK_OPEN", open: false }); };

function take(id: string): void {
  if (id === "sign") {
    if (signing) { run("tools.stamp"); return; }
    signing = true; signed = false;
    if (armed() !== "stamp") run("tools.stamp");
    void ready();
    return;
  }
  const was = signing;
  signing = signed = false;
  const t = TOOLS[id];
  // Pressed again, a pane that is up is put away with the tool it belongs to, as a tool in hand is put down.
  if (!t.mode && inHand(id)) { closePane(); run("tools.close"); return; }
  // A tool's pane (Password, Compress…) stands over the page: something to draw with puts it away. So does a phone's list of pages.
  if (t.mode) { closePane(); if (PHONE) closeList(); }
  if (id === "stamp" && was && armed() === "stamp") { dress(); void ready(); return; }
  run(commandOf(t));
  if (id === "stamp" && armed() === "stamp") void ready();
}
/** Whether a tool is the one in hand, or its pane is the one that is up. */
function inHand(id: string): boolean {
  const t = TOOLS[id], mode = armed();
  if (id === "sign") return signing;
  if (id === "stamp") return mode === "stamp" && !signing;
  if (t.mode) return mode === t.mode;
  if (id === "measure") return MEASURES.some((m) => m.mode === mode);
  const now = ui();
  return !!now?.toolDock.open && (t.pane ? now.activeOp === t.pane : now.activeToolId === t.opens);
}

/* ------------------------------------------------------------------ what the menu is about */
interface Mark { docId: string; pageId: string; it: PageAnnotation }
interface About { x: number; y: number; page: string | null; mark: Mark | null; words: boolean }
let about: About = { x: 0, y: 0, page: null, mark: null, words: false };

/** The mark at a place, by where it is drawn: with a tool in hand a press goes through the marks, and an outline is only its line. The
    smallest one, where one lies on another. */
function markAt(x: number, y: number): string | undefined {
  const near = 4, there: { id: string; size: number }[] = [];
  for (const el of document.querySelectorAll<HTMLElement>(".docview-row > .page [data-annot-id]")) {
    const r = el.getBoundingClientRect();
    if (x >= r.left - near && x <= r.right + near && y >= r.top - near && y <= r.bottom + near) there.push({ id: el.dataset.annotId!, size: r.width * r.height });
  }
  return there.sort((a, b) => a.size - b.size)[0]?.id;
}

/** The page, the mark and the words at a place in the window. */
function whatIs(x: number, y: number): About {
  const state = getCommandContext()?.state;
  const under = document.elementsFromPoint(x, y);
  const cell = under.map((e) => e.closest<HTMLElement>("[data-page-id]")).find(Boolean) ?? null;
  const page = cell?.dataset.pageId ?? state?.ui.currentPageId ?? null;
  const on = markAt(x, y);
  let mark: Mark | null = null;
  if (on) for (const d of state?.workspace.documents ?? []) for (const p of d.pages) { const it = p.annotations?.find((a) => a.id === on); if (it) mark = { docId: d.id, pageId: p.id, it }; }
  return { x, y, page, mark, words: !!cell?.classList.contains("page") && !!textRectAt(cell, x, y, "word") };
}
/** The pages an entry is about: the ones picked, when the menu was opened on one of them or on none; otherwise the one under it. */
function pagesMeant(): string[] {
  const picked = ui()?.selectedPageIds;
  if (picked?.size && (!about.page || picked.has(about.page))) return [...picked];
  return about.page ? [about.page] : [];
}
/** Runs one of Spectra's commands about picked pages on the pages meant, and leaves the pick as it was. */
async function onPages(command: CommandId): Promise<void> {
  const pageIds = pagesMeant(), before = new Set(ui()?.selectedPageIds);
  if (!pageIds.length) return;
  const mine = before.size !== pageIds.length || pageIds.some((id) => !before.has(id));
  if (mine) send({ type: "UI_SET_SELECTION", pageIds, anchor: pageIds[0] });
  await until(() => pageIds.every((id) => ui()?.selectedPageIds.has(id)) && isCommandEnabled(command));
  run(command);
  if (mine) send(before.size ? { type: "UI_SET_SELECTION", pageIds: [...before], anchor: [...before][0] } : { type: "UI_CLEAR_SELECTION" });
}
/** How many pages the file has. */
const pageCount = () => { const s = getCommandContext()?.state; const f = s?.activeFileId ? s.files.get(s.activeFileId) : undefined; return f?.pageCount ?? 0; };

/** Edit text on words: their paragraph is open for typing there and then, not only the tool in hand. */
async function editWords(): Promise<void> {
  const { x, y } = about;
  if (armed() !== "edit") take("edit");
  const words = await until(() => document.elementsFromPoint(x, y).find((e) => e.matches("[data-testid^='edit-para-'], [data-testid^='edit-text-']")), 6000);
  words?.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true, clientX: x, clientY: y }));
}

/** Make searchable: Spectra reads the pages that are pictures while Find is open, and writes what it read into the file at a button there. */
async function makeSearchable(): Promise<void> {
  const find = getCommandContext()?.canvas?.find;
  if (!find) return;
  const wasOpen = find.isOpen(), part = (id: string) => document.querySelector<HTMLButtonElement>(`[data-testid='${id}']`);
  if (!wasOpen) find.open();
  const done = (text: string) => { if (!wasOpen) getCommandContext()?.canvas?.find.close(); tell("say", { text }); };
  if (!await until(() => part("find-ocr-lang"), 4000)) { done("The words on these pages can be selected and found already"); return; }
  tell("say", { text: "Reading the pages…" });
  const go = await until(() => !part("find-ocr-progress") && part("find-apply-ocr"), 600_000);
  if (!go) { done("The pages could not be read"); return; }
  go.click();
  const said = await until(() => part("find-ocr-copy") ?? document.querySelector("[data-testid='ocr-apply-error']"), 120_000);
  // What went wrong is said by the editor, over the page.
  if (said?.getAttribute("data-testid") === "ocr-apply-error") { if (!wasOpen) getCommandContext()?.canvas?.find.close(); return; }
  done("The words on these pages can be selected and found now");
}

/* ------------------------------------------------------------------ what is in the menu */
let held = false;
/** What is on or off, for the commands that are switches (piece-menu.ts `is`). */
const IS: Record<string, () => boolean> = {
  rulers: () => getSnapSettings().showRulers, grid: () => getSnapSettings().showGrid, guides: () => getSnapSettings().showGuides, snapping: () => getSnapSettings().enabled,
};

/** A mark's or a tool's colour: its usual ones, the one it has, and any other. */
function colours(id: string, label: string, usual: readonly Colour[], now: string, set: (rgb: string) => unknown): HTMLElement {
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  const all = usual.some((c) => same(c.rgb, now)) ? usual : [...usual, { name: "The one it has", rgb: now }];
  return menu.swatches({ id, label }, all.map((c) => ({ ...c, on: same(c.rgb, now), set: () => set(c.rgb) })), (at) => anyColour(at, now, set));
}
/** The browser's own colour picker, opened where the button is. */
function anyColour(at: Box, now: string, set: (rgb: string) => unknown): void {
  const el = menu.now()?.el;
  if (!el) return;
  const pick = document.createElement("input");
  Object.assign(pick, { type: "color", value: /^#[0-9a-f]{6}$/i.test(now) ? now : "#000000" });
  pick.setAttribute("aria-label", "Any colour");
  Object.assign(pick.style, { position: "fixed", left: `${at.left}px`, top: `${at.top}px`, width: `${at.width}px`, height: `${at.height}px`, opacity: "0", pointerEvents: "none" });
  pick.addEventListener("input", () => set(pick.value));
  pick.addEventListener("change", () => { set(pick.value); pick.remove(); });
  el.append(pick);
  pick.click();
}

/** A tool's values, under its entry (S-M3). Setting one takes the tool up, and the menu stays. */
function valuesOf(id: string): (() => HTMLElement) | undefined {
  const { mode, label } = TOOLS[id];
  const hold = () => { if (armed() !== mode) take(id); };
  if (id === "redact") {
    return () => menu.choice({ id: "redact:takes", label: "A tap takes" }, (["word", "line"] as const).map((v) => ({ label: v === "word" ? "A word" : "A line", on: getAutoraDetect() === v, set: () => { setAutoraDetect(v); hold(); } })));
  }
  if (id === "measure") {
    const measured = (kind: string) => { if (ui()?.activeToolId !== "measure") take(id); send({ type: "UI_SET_TOOL", tool: kind as CanvasTool }); };
    return () => menu.choice({ id: "measure:what", label: "What to measure" }, MEASURES.map((m) => ({ label: m.label, on: armed() === m.mode, set: () => measured(m.mode) })));
  }
  const spec = mode ? VALUES[mode] : undefined;
  if (!spec || !mode) return undefined;
  return () => {
    const box = document.createElement("div");
    if (id === "shape") {
      const now = figureNow();
      box.append(menu.choice({ id: "shape:figure", label: "Shape" }, FIGURES.map((f) => ({ label: f.name, icon: glyph(f.icon), on: f.id === now, set: async () => { hold(); await until(() => setFigure(f.id)); } }))));
    }
    box.append(colours(`${id}:colour`, `${label} colour`, spec.colours, colourOf(mode), (rgb) => { setColour(mode, rgb); hold(); }));
    if (spec.width) box.append(menu.stepper({ id: `${id}:width`, label: `${label} thickness` }, { now: () => widthOf(mode), set: (v) => { setWidth(mode, v); hold(); }, least: spec.width.least, most: spec.width.most }));
    return box;
  };
}

/** One of piece.ts's own (piece-menu.ts OWN); null when it does not apply now (S-M6). */
function ownEntry(name: string): Partial<MenuEntry> | null {
  const many = pagesMeant().length, all = pageCount(), pages = ui();
  switch (name) {
    case "turnright": return many ? { label: many > 1 ? `Turn ${many} pages right` : OWN.turnright.label, act: () => onPages("document.rotateSelectionCW") } : null;
    case "turnleft": return many ? { label: many > 1 ? `Turn ${many} pages left` : OWN.turnleft.label, act: () => onPages("document.rotateSelectionCCW") } : null;
    // A file keeps at least one page.
    case "deletepage": return many && many < all ? { label: many > 1 ? `Delete ${many} pages` : OWN.deletepage.label, act: () => onPages("document.deleteSelection") } : null;
    case "allpages": return all > 1 ? { on: pages?.docViewMode === "organize", act: () => run(ui()?.docViewMode === "organize" ? "view.documentView" : "view.organizeAll") } : null;
    case "layout": return all > 1 && pages?.docViewMode === "document" ? { on: pages.pageLayout === "two", stay: true, act: () => run(ui()?.pageLayout === "two" ? "view.singlePage" : "view.twoUp") } : null;
    case "cover": return all > 1 && pages?.pageLayout === "two" ? { on: pages.twoUpCover, stay: true, act: () => run("view.twoUpCover") } : null;
    case "darkpages": return { on: pagesDark(), stay: true, act: () => choosePages(!pagesDark()) };
    case "searchable": return can("edit.find") ? { act: () => void makeSearchable() } : null;
    case "markcolour": {
      const m = about.mark;
      if (!m || m.it.kind === "stamp") return null;
      return { control: () => colours("own:markcolour", OWN.markcolour.label, [...VALUES.highlight.colours, ...VALUES.ink.colours], m.it.color, (color) => send({ type: "RECOLOR_ANNOTATION", docId: m.docId, pageId: m.pageId, annotationId: m.it.id, color })) };
    }
    case "deletemark": {
      const m = about.mark;
      return m ? { act: () => send({ type: "REMOVE_ANNOTATION", docId: m.docId, pageId: m.pageId, annotationId: m.it.id }) } : null;
    }
    default: return null;
  }
}

/** An entry as it is now, or null when it does not apply to the PDF now: such an entry is left out (S-M6). */
function entryOf(id: string): MenuEntry | null {
  const said = describe(id);
  if (!said) return null;
  const base = { id, label: said.label, icon: glyph(said.icon), says: said.says, key: said.key };
  const [kind, name] = id.startsWith("@") ? ["@", id.slice(1)] : id.includes(":") ? id.split(":", 2) : ["", id];
  if (kind === "@") {
    // A phone's browser cannot print a PDF that it is only shown; Download gives it to the phone, which can.
    if (name === "print" && PHONE) return null;
    return { ...base, label: name === "control" && held ? "Hand back" : name === "max" && maxed ? "Restore" : base.label, icon: name === "max" && maxed ? glyph("minimize") : base.icon, act: () => tell("piece", { action: name }) };
  }
  if (kind === "own") { const own = ownEntry(name); return own && { ...base, ...own }; }
  if (kind === "cmd") {
    const { command, is } = COMMANDS[name], off = !can(command);
    if (off && !KEPT_GREYED.has(id)) return null;
    // Reading aloud is the browser's voice, and not every browser has one.
    if (name.startsWith("read") && !window.speechSynthesis?.getVoices().length) return null;
    const onPage = name === "blank" || name === "addpages";
    return {
      ...base, off, on: is ? IS[is]() : undefined, stay: !!is,
      label: name === "readpause" && getCommandContext()?.canvas?.readAloud.isPaused() ? "Go on" : base.label,
      // New pages go after the page the menu was opened on.
      act: async () => { if (onPage && about.page) { const at = about.page; send({ type: "UI_SET_CURRENT_PAGE", pageId: at }); await until(() => ui()?.currentPageId === at, 500); } if (PHONE && name === "find") closeList(); run(command); },
    };
  }
  if (kind === "panel") {
    if (!can(`view.navPanel.${name}`)) return null;
    const pane = ui()?.navPane, on = !!pane?.open && pane.panel === name;
    // The panel that is up is put away; any other is opened in its place.
    return { ...base, on, act: () => { if (on) run("view.navPane"); else send({ type: "UI_OPEN_NAV_PANEL", panel: name as NavPanelId }); } };
  }
  const t = TOOLS[id];
  if (id === "select") return armed() === "select" && !ui()?.activeToolId ? null : { ...base, act: () => { signing = signed = false; run("tools.close"); if (armed() !== "select") send({ type: "UI_SET_TOOL", tool: "select" }); } };
  if (!can(commandOf(t))) return null;
  return { ...base, tool: true, on: inHand(id), control: valuesOf(id), act: () => (id === "edit" && about.words ? editWords() : take(id)) };
}

function groupsNow(): MenuGroup[] {
  const build = (g: PdfGroup, above: string[]): MenuGroup | null => {
    const path = [...above, g.name];
    const items = g.items.map((it) => (typeof it === "string" ? entryOf(it) : build(it, path))).filter((it): it is MenuEntry | MenuGroup => !!it);
    return items.length ? { id: `group:${path.join(">")}`, path, name: g.name, icon: glyph(g.icon), items } : null;
  };
  const mine = PDF_GROUPS.map((g) => build(g, [])).filter((g): g is MenuGroup => !!g);
  // Ask Autora is the field at the menu's top; here it is by name, as in a document (S-K4, PD-1).
  const ask: MenuEntry = { id: "ask", label: menu.now()?.picked || readPick() ? "Ask Autora about this" : "Ask Autora", icon: glyph("sparkles"), stay: true, act: () => menu.now()?.el.querySelector<HTMLElement>(".pm-launch-in")?.focus({ preventScroll: true }) };
  return [...mine, { id: "group:Autora", path: ["Autora"], name: "Autora", icon: glyph("sparkles"), items: [ask, ...PDF_AUTORA.map(entryOf).filter((e): e is MenuEntry => !!e)] }];
}

/* ------------------------------------------------------------------ the words picked */
/** The words picked in a page's text, as a range of their own; null when nothing is, or the pick is anywhere else. */
function pickedRange(): Range | null {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || !sel.rangeCount || !sel.anchorNode) return null;
  const at = sel.anchorNode instanceof Element ? sel.anchorNode : sel.anchorNode.parentElement;
  return at?.closest(".textLayer") ? sel.getRangeAt(0).cloneRange() : null;
}
/** The same in words, with the number of their page. */
function readPick(): string {
  const range = pickedRange();
  if (!range) return "";
  const from = range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement;
  const cell = from?.closest<HTMLElement>(".docview-row > .page[data-page-id]");
  const n = cell ? [...document.querySelectorAll<HTMLElement>(".docview-row > .page[data-page-id]")].indexOf(cell) + 1 : 0;
  return pickWords(range.toString(), n > 0 ? n : null);
}
let sentPick = "", sentAt = 0;
/** Said to the window when it changes, at most once a second: the agent's briefing carries it. */
function reportPick(): void {
  const pick = readPick(), now = performance.now();
  if (pick === sentPick || now - sentAt < 1000) return;
  sentPick = pick; sentAt = now;
  tell("pick", { text: pick });
}

/* ------------------------------------------------------------------ the menu */
const store = {
  get(name: string, otherwise: unknown): unknown { try { return JSON.parse(localStorage.getItem(`autora-piece-pdf-${name}`) ?? "null") ?? otherwise; } catch { return otherwise; } },
  set(name: string, value: unknown): void { try { localStorage.setItem(`autora-piece-pdf-${name}`, JSON.stringify(value)); } catch { /* not kept */ } },
};
const menu = pieceMenu({
  what: "PDF", phone: PHONE, defaults: PDF_DEFAULT, bar: () => (readPick() ? PDF_WORDS_BAR : null), was: WAS, store, groups: groupsNow, picked: readPick,
  words: () => { const range = pickedRange(); return range && { el: null, range }; },
  ask: (instruction, picked) => { if (instruction) tell("ask", { instruction, picked }); },
  closed: (was, back) => {
    const range = was.words?.range;
    if (range) { try { const sel = window.getSelection(); sel?.removeAllRanges(); sel?.addRange(range); } catch { /* the page was drawn again under them */ } }
    if (back && was.from instanceof HTMLElement && was.from !== document.body && was.from.isConnected) was.from.focus({ preventScroll: true });
  },
  // What a command changed is drawn a moment after it: what is on and off is read once it is.
  settled: () => new Promise((r) => setTimeout(r, 60)),
  finger: (down) => { tell("finger", { down }); },
  tall: (px) => { tell("menu-up", { up: true, tall: px }); },
  // The page keeps the room for it as its keyboard comes and goes; the editor draws to the room it has now (menu.css, --pm-dock).
  docked: (up) => { tell("menu-up", { up }); requestAnimationFrame(() => window.dispatchEvent(new Event("resize"))); },
  // Ctrl+C is the browser's own; Ctrl+A picks every page, which only the editor can do.
  native: /^[xcv]$/i,
});

let maxed = false;
/** Opens it at a place in this window. */
function open(x: number, y: number, finger = false): void {
  about = whatIs(x, y);
  tell("zoom?");
  menu.show(x, y, finger);
}
/** From the window: a right-click on the piece's handle, which can come while the editor is still starting. */
export async function openAt(x: number, y: number): Promise<void> {
  if (await until(() => getCommandContext(), 30_000)) open(x, y);
}
/** From the window: whether the person has the PDF, whether it fills the canvas, and how large the canvas draws it. */
export function told(now: { held?: boolean; maxed?: boolean; zoom?: number }): void {
  if (now.held !== undefined) held = now.held;
  if (now.maxed !== undefined) maxed = now.maxed;
  if (now.zoom !== undefined) menu.setZoom(now.zoom);
}

/* ------------------------------------------------------------------ when it opens, and when it goes */
/** Where a press is not one in the work: what is ours, and the editor's fields, dialogs and panes, which keep their own. A page in the
    side panel is a page. */
const NOT_WORK = "#autora-pmenu, input, textarea, select, [contenteditable='true'], [role=dialog], .tool-dock, .secondary-toolbar, .nav-pane";
/** A form's box is part of the page until its answer is being written: then it is a field, with a field's own menu. */
const restingBox = (t: Element) => { const box = t.closest(".page-form-widget"); return !!box && !box.contains(document.activeElement); };
const inWork = (t: EventTarget | null): t is Element => t instanceof Element && !!t.closest(".app-shell") && (!t.closest(NOT_WORK) || restingBox(t) || !!t.closest(".nav-pane [data-page-id]"));
const inMenu = (t: EventTarget | null) => t instanceof Element && !!t.closest("#autora-pmenu");
const touch = () => window.matchMedia("(pointer: coarse)").matches;

function listen(): void {
  let heldAt = 0, hold = 0;
  // A right press is for the menu: it does not put the caret in a form's box on the way.
  window.addEventListener("mousedown", (e) => { if (e.button === 2 && e.target instanceof Element && restingBox(e.target)) e.preventDefault(); }, true);
  window.addEventListener("contextmenu", (e) => {
    if (!inWork(e.target)) return;
    e.preventDefault(); e.stopPropagation();
    // What a browser makes of a finger's long press: the hold has opened it already.
    if (Date.now() - heldAt > 900) open(e.clientX, e.clientY);
  }, true);

  document.addEventListener("click", chosen, true);
  document.addEventListener("pointerdown", (e) => {
    // A press off the menu puts it away and does nothing else: it must not put a note on the page as well.
    if (menu.now() && e.isTrusted && !(e.target instanceof Element && e.target.closest("#autora-pmenu .pm-panel"))) { e.preventDefault(); e.stopPropagation(); menu.close(); return; }
    if (e.pointerType !== "touch" || !inWork(e.target)) return;
    window.clearTimeout(hold);
    const x = e.clientX, y = e.clientY;
    let gone = new AbortController();
    /** Hears the finger until it is lifted, or taken away by a scroll. */
    const onLift = (then: () => void) => { gone.abort(); gone = new AbortController(); for (const type of ["pointerup", "pointercancel"]) document.addEventListener(type, () => { gone.abort(); then(); }, { capture: true, signal: gone.signal }); };
    const stop = () => { window.clearTimeout(hold); gone.abort(); };
    hold = window.setTimeout(() => {
      // What the tool in hand began under the finger is let go. To the page that is a lift; the finger's own is still to come.
      gone.abort();
      letGo();
      heldAt = Date.now();
      onLift(() => { heldAt = Date.now(); });
      open(x, y, true);
    }, 480);
    onLift(stop);
    document.addEventListener("pointermove", (m) => { if (Math.hypot(m.clientX - x, m.clientY - y) > 10) stop(); }, { capture: true, signal: gone.signal });
  }, true);
  // The finger's lift after a hold is not a tap on the menu that opened under it.
  for (const type of ["pointerup", "mousedown", "mouseup", "click"]) document.addEventListener(type, (e) => { if (Date.now() - heldAt < 400 && inMenu(e.target)) { e.preventDefault(); e.stopPropagation(); } }, true);

  document.addEventListener("keydown", (e) => {
    const mine = () => { e.preventDefault(); e.stopPropagation(); };
    const mod = (e.ctrlKey || e.metaKey) && !e.altKey;
    // Printing is the window's to do: the editor's own asks for the server's printers.
    if (e.isTrusted && mod && !e.shiftKey && e.key.toLowerCase() === "p") { mine(); menu.close(); if (!PHONE) tell("piece", { action: "print" }); return; }
    if (menu.now()) { if (e.key === "Escape" && !inMenu(e.target)) { mine(); menu.close(); } return; }
    if (e.target instanceof Element && e.target.closest("input, textarea, select, [contenteditable='true'], [role=dialog]")) return;
    // `#` asks Autora, as it does in a document: here there is no text to type it into, so it opens the menu with its field.
    const hash = e.key === "#" && !e.ctrlKey && !e.metaKey && !e.altKey && !e.isComposing;
    if (!hash && e.key !== "ContextMenu" && !(e.shiftKey && e.key === "F10")) return;
    mine();
    const shell = document.querySelector(".app-shell")?.getBoundingClientRect();
    open((shell?.left ?? 0) + 40, (shell?.top ?? 0) + 40);
  }, true);
  document.addEventListener("wheel", (e) => { if (menu.now() && !(e.target instanceof Element && e.target.closest("#autora-pmenu .pm-panel"))) menu.close(); }, { capture: true, passive: true });
  // A phone's keyboard makes the window smaller: the menu keeps clear of it there, and goes on any other change of size (S-M4).
  window.addEventListener("resize", (e) => { if (!e.isTrusted || !menu.now()) return; if (touch()) menu.now()?.place(); else menu.close(); });
  window.addEventListener("blur", () => { if (!touch()) menu.close(); });
  /* A phone picks the word under a long press a moment after the menu has opened there: those words are the ones it is about. */
  document.addEventListener("selectionchange", () => {
    const now = menu.now(), range = now && !now.words ? pickedRange() : null;
    if (now && range) { now.words = { el: null, range }; now.picked = readPick(); paintPick(range, now.el); }
  });
}

/** The editor's state cannot be watched from here, but every change of it draws the page again: that is the clock. */
function follow(): void {
  let frame = 0, mode = "";
  const read = () => {
    frame = 0;
    reportPick();
    if (armed() !== mode) { mode = armed(); armValues(mode); }
    dress();
  };
  const soon = () => { if (!frame) frame = requestAnimationFrame(read); };
  new MutationObserver(soon).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-pressed", "data-tool", "class"] });
  window.setInterval(soon, 800);
  document.addEventListener("selectionchange", soon);
  soon();
}

export function installPiece(): void {
  window.speechSynthesis?.getVoices(); // the first asking only starts the browser looking
  document.documentElement.classList.add("autora-piece", ...(PHONE ? ["autora-phone"] : []));
  // Every command the menu names must be one of Spectra's: said once, so a slip is an error in the console and not a dead entry.
  for (const command of [...Object.values(COMMANDS).map((c) => c.command), ...Object.values(TOOLS).map(commandOf)]) if (!(command in SPECTRA)) console.error(`[autora piece] the menu names ${command}, which Spectra does not have`);
  installEdgeFade();
  installFingers();
  const start = () => { listen(); follow(); };
  if (document.body) start();
  else window.addEventListener("DOMContentLoaded", start, { once: true });
}
