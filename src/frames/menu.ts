/**
 * The right-click menu of a piece whose editor is in a frame of its own: Documents, Sheets and Slides (office/shim/rail.js) and the
 * PDF editor (spectra-editor/src/autora/piece.ts). One drawing for all of them, so they look and move the same (docs/PANACEA-SPEC.md,
 * S-M2, S-M7); menu.css beside this is its look. The page's own menu is src/components/panacea/BoardMenu.tsx, of the same shape.
 *
 * An editor says what it is about (`MenuHost`): its groups as they are now, the words picked, and what runs. The menu does the rest:
 * Ask Autora on top, which finds a command as its name is typed (S-M9), ten quick icons, groups beside their row, pins, the keys, a
 * value under its entry, and where it stands on the screen. It decides nothing of when it opens: that is each editor's own.
 *
 * The PDF editor bundles it; for the Office editors it is made into a plain script at the top of their page (office/shims.mjs), as
 * `__autoraPieceMenu`. It imports only what stands beside it.
 */
import { BAR, barOf } from "./bar";
import { hunt, isUse, showMe } from "./hunt";
import { scrubField } from "./scrub";
import { meanings, means } from "./words";

export interface Box { left: number; top: number; right: number; bottom: number; width: number; height: number }
/** One of the choices beside an entry that is a list. */
export interface Choice { label: string; /** What the menu writes for it, where the editor's own words are not Autora's. */ shown?: string; hint?: string; on?: boolean; off?: boolean }
type Choices = readonly Choice[] | null | undefined;

export interface MenuEntry {
  id: string;
  label: string;
  /** The markup of its icon. */
  icon: string;
  /** Other words it is found by. */
  says?: string;
  /** What the program people know it from calls it ("Name manager"): looked for after everything else. */
  was?: string;
  key?: string;
  /** On or off, for a switch; a tick shows it. */
  on?: boolean;
  /** Greyed: only what keeps its place in the menu is ever shown so (S-W3). */
  off?: boolean;
  /** The menu is still there after it (a switch, S-M3). */
  stay?: boolean;
  act?: (at: Box) => unknown;
  /** Its choices, beside it; null when there is no list to show, and then it is pressed. */
  rows?: () => Choices | Promise<Choices>;
  take?: (row: Choice, i: number) => unknown;
  /** Each choice in its own face. */
  fonts?: boolean;
  /** Its value, set under it (S-M3). */
  control?: () => HTMLElement;
  /** It is a tool besides having values: pressing it takes the tool up, where a plain value's row only leads to its control. */
  tool?: boolean;
  /** A group: the way to it. */
  path?: readonly string[];
  /** The group it is in. */
  group?: string;
}
export interface MenuGroup { id: string; path: string[]; name: string; icon: string; items: (MenuEntry | MenuGroup)[] }

/** The words the menu is about: where they are being typed, and the words. */
export interface Words { el: HTMLElement | null; range: Range | null }

export interface MenuHost {
  /** What the piece is: "document", "PDF". */
  what: string;
  phone: boolean;
  /** Ids of the quick icons it starts with, in order, or what says them as the menu opens (what is picked has its own). */
  defaults: readonly string[] | (() => readonly string[]);
  /** On a phone: what its bar starts with, by what is picked (S-F2b); the quick icons without it. */
  bar?: () => readonly string[] | null;
  /** What an entry was called before, so what a person pinned stays where they put it. */
  was?: Readonly<Record<string, string>>;
  store: { get(name: string, otherwise: unknown): unknown; set(name: string, value: unknown): void };
  groups(): MenuGroup[];
  /** What puts right the word it was opened on, over everything else: a few entries, and mostly none. */
  fixes?(): readonly MenuEntry[];
  /** What is picked, in a few words, and the words themselves. */
  picked(): string;
  words(): Words | null;
  ask(said: string, picked: string, range: Range | null): void;
  /** The menu has gone; `back`: the keys go back to where they were. */
  closed(was: OpenMenu, back: boolean): void;
  /** Runs something of the menu's while it is open: a value being set, a switch. */
  during?<T>(job: () => T | Promise<T>): Promise<T>;
  /** After such a change, once the editor has it: what it offers is read again. */
  settled?(): Promise<unknown>;
  /** How a value is set, when that is more than running it (text being typed on a slide). Otherwise it is run, and the switches read again. */
  setting?(job: () => unknown): Promise<unknown>;
  /** An entry was used. */
  used?(id: string): void;
  /** Whether a finger's menu leaves the caret where it is (text being typed on a slide ends without it). */
  keepsCaret?(words: Words | null): boolean;
  /** The keys that are the browser's own to do while nothing is typed in the field. */
  native?: RegExp;
  /** On a phone: the menu is docked at the foot of the frame, or gone. */
  docked?(up: boolean): void;
  /** How tall the docked menu is with nothing in it cut off, in the frame's pixels: the page makes the room for it (S-F2a). */
  tall?(px: number): void;
  /** On a phone: a finger is on the work, or has been off it for long enough that no menu comes of it. The page moves nothing under it (lib/reach.ts). */
  finger?(down: boolean): void;
  /** Marks the menu for the editor it is in. */
  mark?(el: HTMLElement): void;
}

export interface OpenMenu {
  el: HTMLElement;
  words: Words | null;
  picked: string;
  /** What had the keys before it. */
  from: Element | null;
  byFinger: boolean;
  place(): void;
  openPath(path: readonly string[]): void;
  /** Its switches as they are now. */
  refresh(): void;
}

/* ---------------------------------------------------------------- finding one by typing (S-M9) */
/**
 * How well an entry answers what was typed, lowest first: its name, one of the words it goes by ("b" is Bold, "h1" Heading 1), how
 * its name starts, then every word typed starting a word of its name, of what else it is called, of its group. A word in the middle
 * of another counts last. 9 is no answer.
 */
const split = (s: string | undefined) => String(s || "").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
function commandScore(typed: string, e: Pick<MenuEntry, "label" | "says" | "group" | "was">): number {
  const q = split(typed);
  if (!q.length) return 9;
  const name = split(e.label), all = [...name, ...split(e.says)];
  const starts = (words: string[]) => q.every((t) => words.some((w) => w.startsWith(t)));
  if (q.join(" ") === name.join(" ")) return 0;
  if (q.length === 1 ? all.includes(q[0]) : q.join(" ") === split(e.was).join(" ")) return 1;
  if (name.join(" ").startsWith(q.join(" "))) return 2;
  if (starts(name)) return 3;
  if (starts(all)) return 4;
  if (starts([...all, ...split(e.group)])) return 5;
  return q.length === 1 && q[0].length > 2 && all.some((w) => w.includes(q[0])) ? 6 : 9;
}
/**
 * The best few for what was typed. Alike, the shorter name comes first and then the order of the menu, so a letter always lands on the
 * same one. Words that name nothing as they stand are taken for what they mean (words.ts), and then for what another program calls it.
 */
export function findCommands<E extends Pick<MenuEntry, "label" | "says" | "group" | "off" | "was">>(typed: string, pool: readonly E[], limit = 3): E[] {
  const best = (score: (e: E) => number) => pool.map((e, i) => ({ e, i, s: e.off ? 9 : score(e) })).filter((x) => x.s < 9)
    .sort((a, b) => a.s - b.s || a.e.label.length - b.e.label.length || a.i - b.i).slice(0, limit).map((x) => x.e);
  const q = split(typed), as = best((e) => commandScore(typed, e)), want = as.length ? null : meanings(q);
  const meant = want ? best((e) => { const name = split(e.label), all = [...name, ...split(e.says)]; return means(want, name) ? 0 : means(want, all) ? 1 : means(want, [...all, ...split(e.group)]) ? 2 : 9; }) : as;
  return meant.length || !q.length ? meant : best((e) => { const all = [e.was, e.label, e.says, e.group].flatMap(split); return e.was && q.every((t) => all.some((w) => w.startsWith(t))) ? 0 : 9; });
}

/* ---------------------------------------------------------------- the ten quick icons (S-M2a) */
const SLOTS = 10, OFTEN = 3;
/** Docked on a phone: entries that fill the card, three to a row, and the least the card is worth in height. */
const ENOUGH = 15, LEAST = 190;
/** Scrolls what holds the words, so they are over the docked menu rather than under it. */
function toSight(range: Range, by: number): void {
  let el = range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement;
  for (; el; el = el.parentElement) if (el.scrollHeight > el.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(el).overflowY)) { el.scrollTop += by; return; }
}
type Why = "pinned" | "used" | "default";
/**
 * Which ten: the person's own pins first, then the defaults, then what they use most. One that cannot be used now is passed over.
 * A pin is only ever replaced by the person, never by use, so nothing they have learned to hit moves under their hand.
 */
export function quickRow<E extends { off?: boolean }>(all: ReadonlyMap<string, E>, pins: readonly string[], defaults: readonly string[], use: Readonly<Record<string, number>> = {}): { id: string; e: E; why: Why }[] {
  const out: { id: string; e: E; why: Why }[] = [];
  const add = (id: string, why: Why) => { const e = all.get(id); if (e && !e.off && out.length < SLOTS && !out.some((x) => x.id === id)) out.push({ id, e, why }); };
  pins.forEach((id) => add(id, "pinned"));
  defaults.forEach((id) => add(id, "default"));
  Object.entries(use).filter(([, n]) => n >= OFTEN).sort((a, b) => b[1] - a[1]).forEach(([id]) => add(id, "used"));
  return out;
}
/** A pin pressed: on if it was off, off if it was on; at most ten, the oldest let go first. */
export const togglePin = (pins: readonly string[], id: string): string[] => (pins.includes(id) ? pins.filter((x) => x !== id) : [...pins, id].slice(-SLOTS));

/** Whether the person keeps opening the menu and using nothing (hunt.ts). */
const hunts = hunt();

/* ---------------------------------------------------------------- small things it is made of */
/** The menu's own glyphs, Lucide's (ISC license, lucide.dev); an entry brings its own. */
const GLYPHS: Record<string, string> = {
  help: '<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><path d="M12 17h.01"/>',
  pin: '<path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  "chevron-left": '<path d="m15 18-6-6 6-6"/>',
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  "chevron-right": '<path d="m9 18 6-6-6-6"/>',
  "rotate-ccw": '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
  sparkles: '<path d="M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594z"/><path d="M20 2v4"/><path d="M22 4h-4"/><circle cx="4" cy="20" r="2"/>',
  ellipsis: '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
  "layout-grid": '<rect width="7" height="7" x="3" y="3" rx="1"/><rect width="7" height="7" x="14" y="3" rx="1"/><rect width="7" height="7" x="14" y="14" rx="1"/><rect width="7" height="7" x="3" y="14" rx="1"/>',
};
const glyph = (name: string, cls = "") => `<svg${cls ? ` class="${cls}"` : ""} viewBox="0 0 24 24" aria-hidden="true">${GLYPHS[name]}</svg>`;
const isGroup = (it: MenuEntry | MenuGroup): it is MenuGroup => "items" in it;

const make = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = ""): HTMLElementTagNameMap[K] => { const el = document.createElement(tag); if (cls) el.className = cls; if (text) el.textContent = text; return el; };
/**
 * Puts the caret in the menu's field and keeps it there for the first moment. An editor answers the right-click that opened the menu by taking
 * the caret itself, some of them a frame later: in a document nobody had pressed in yet, the first words typed went into the page, with the
 * menu standing open over it. A command run in that moment ends it, as the editor then has the caret by right; so does what this gives.
 */
function holdCaret(field: HTMLElement, menu: HTMLElement, up: () => boolean): () => void {
  const take = () => field.focus({ preventScroll: true });
  const keep = (e: FocusEvent) => { if (up() && e.target instanceof Node && !menu.contains(e.target)) take(); };
  const ran = (e: Event) => { if (e.type === "click" || (e as KeyboardEvent).key === "Enter") rest(); };
  const rest = () => {
    clearTimeout(held);
    document.removeEventListener("focusin", keep, true);
    for (const sort of ["click", "keydown"]) menu.removeEventListener(sort, ran, true);
  };
  const held = setTimeout(rest, 400);
  for (const sort of ["click", "keydown"]) menu.addEventListener(sort, ran, true);
  document.addEventListener("focusin", keep, true);
  take();
  return rest;
}

/** The words stay picked while the menu is pressed: a press on it takes no focus from the work. */
/** A press or a key is the last word: what the mouse was about to open before it does not open after it. */
const lastWord = (menu: HTMLElement, forget: () => void) => { for (const type of ["click", "keydown"]) menu.addEventListener(type, forget, true); };
const hold = (el: HTMLElement) => { el.addEventListener("pointerdown", (e) => e.preventDefault()); el.addEventListener("mousedown", (e) => e.preventDefault()); };
const button = (text: string, name = "") => { const b = make("button", "", text); b.type = "button"; if (name) { b.setAttribute("aria-label", name); b.title = name; } hold(b); return b; };

/** The part of the screen a keyboard leaves: every panel is kept inside it (S-F2). */
export const view = () => { const v = window.visualViewport; return v ? { top: v.offsetTop, left: v.offsetLeft, width: v.width, height: v.height } : { top: 0, left: 0, width: window.innerWidth, height: window.innerHeight }; };
const MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || "");
const keyLabel = (k: string) => (MAC ? k.replace(/Control\+/g, "⌃").replace(/Ctrl\+/g, "⌘").replace(/Alt\+/g, "⌥").replace(/Shift\+/g, "⇧") : k.replace("Control+", "Ctrl+"));

/* ---------------------------------------------------------------- the words it was opened on */
/* They stay picked to the eye while it is open (the person, 2026-12-12: on a phone the text "doesn't stay highlighted purple, so can't
   see what text is highlighted"). A page has one selection, so the browser stops drawing the words' own once a field has the caret; they
   are painted instead (`::highlight(autora-pick)`). A browser that cannot paint a range gets boxes laid over the words. */
const PICK_PAINT = "autora-pick";
let pickBoxes: HTMLElement | null = null;
function unpaintPick(): void {
  try { if (typeof CSS !== "undefined" && CSS.highlights) CSS.highlights.delete(PICK_PAINT); } catch { /* not painted */ }
  pickBoxes?.remove(); pickBoxes = null;
}
/** Paints `range` (nothing for a bare caret); `into` holds the boxes where a range cannot be painted. */
export function paintPick(range: Range | null | undefined, into: HTMLElement | null): void {
  unpaintPick();
  if (!range || range.collapsed) return;
  if (typeof Highlight === "function" && typeof CSS !== "undefined" && CSS.highlights) { CSS.highlights.set(PICK_PAINT, new Highlight(range)); return; }
  if (!into) return;
  pickBoxes = make("div", "autora-pickboxes"); pickBoxes.setAttribute("aria-hidden", "true");
  for (const r of range.getClientRects()) {
    if (!r.width || !r.height) continue;
    const b = make("div");
    Object.assign(b.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
    pickBoxes.appendChild(b);
  }
  into.prepend(pickBoxes);
}

/* ---------------------------------------------------------------- where it stands */
const edges = (pn: HTMLElement) => { pn.classList.toggle("more-up", pn.scrollTop > 2); pn.classList.toggle("more-down", pn.scrollTop + pn.clientHeight < pn.scrollHeight - 2); };
/** An entry that opens something in the menu, rather than being done. */
const leads = (e: MenuEntry) => !!e.rows || (!!e.control && !e.tool);
/** A pin on every entry and every group (S-M5). */
function pinOf(id: string, label: string, pins: () => string[], setPin: (id: string) => void) {
  const b = button("");
  b.className = "pm-pin"; b.tabIndex = -1; b.innerHTML = glyph("pin");
  const paint = () => { const on = pins().includes(id); b.setAttribute("aria-pressed", String(on)); b.setAttribute("aria-label", `${on ? "Unpin" : "Pin"} ${label}`); b.title = on ? "Unpin (P)" : "Pin to the top (P)"; };
  paint();
  b.addEventListener("click", (ev) => { ev.stopPropagation(); setPin(id); paint(); });
  return b;
}
/** One of the editor's own shortcuts, pressed while nothing is typed, is for the editor: the menu goes and the command is done. Cut,
    copy and paste are the browser's own to do, and go through to the work as they were pressed. */
function shortcut(e: KeyboardEvent, all: ReadonlyMap<string, MenuEntry>, own: RegExp, x: number, y: number, close: () => void): void {
  e.stopPropagation();
  if (["Control", "Meta", "Shift"].includes(e.key)) return;
  const combo = `${e.ctrlKey || e.metaKey ? "Ctrl+" : ""}${e.shiftKey ? "Shift+" : ""}${e.key.length === 1 ? e.key.toUpperCase() : e.key}`;
  const it = [...all.values()].find((one) => one.act && !one.off && one.key && one.key.replace(/⌘|Control\+/g, "Ctrl+").replace(/⇧/g, "Shift+").toUpperCase() === combo.toUpperCase());
  const native = own.test(e.key) && !e.shiftKey;
  close();
  if (!it || native) return;
  e.preventDefault();
  void it.act?.({ left: x, top: y, right: x, bottom: y, width: 0, height: 0 });
}
/** Docked: the top of a level, with the way back, what it is, the choosing of quick icons (`pins`), and the way out. */
function dockHead(title: string, back: () => void, pins: (() => boolean) | null, out: HTMLElement): HTMLElement {
  const head = make("div", "pm-head"), b = button("", "Back");
  b.innerHTML = glyph("chevron-left");
  b.addEventListener("click", back);
  head.append(b, make("b", "", title));
  if (pins) {
    const p = button("", "Choose quick icons");
    p.innerHTML = glyph("pin"); p.setAttribute("aria-pressed", "false");
    p.addEventListener("click", () => p.setAttribute("aria-pressed", String(pins())));
    head.append(p);
  }
  head.append(out);
  return head;
}
/** While quick icons are being chosen, a press on an entry pins it. */
function pinPressed(this: HTMLElement, e: MouseEvent): void {
  const pin = this.classList.contains("is-pinning") && e.target instanceof Element && !e.target.closest(".pm-pin") ? e.target.closest(".pm-row")?.querySelector<HTMLElement>(".pm-pin") : null;
  if (pin) { e.stopPropagation(); pin.click(); }
}
/** The groups that follow a short one, so its card is not left empty (S-F2b). */
function groupsAfter(groups: readonly MenuGroup[], g: MenuGroup): MenuGroup[] {
  const from = groups.indexOf(g), out: MenuGroup[] = [];
  for (let k = 1, shown = g.items.length; from >= 0 && k < groups.length && shown < ENOUGH; k++) {
    const next = groups[(from + k) % groups.length];
    if (next.items.length) { out.push(next); shown += next.items.length; }
  }
  return out;
}
/** Docked, every level stands in one place: along the foot of the frame, from side to side, for half of it and a little at the most. The work ends where it starts (menu.css), with the words it is about scrolled over it. */
function dockPanels(panels: readonly HTMLElement[], v: ReturnType<typeof view>, s: number, about: Range | null | undefined, rest: number): number {
  const most = Math.min(v.height - 16, Math.max(LEAST, v.height * 0.54, v.height - rest));
  for (const pn of panels) Object.assign(pn.style, { left: `${Math.round(v.left)}px`, width: `${Math.ceil(v.width / s)}px`, height: "auto", maxHeight: "none" });
  // As tall as the level that shows, up to that.
  const whole = Math.ceil((panels[panels.length - 1]?.offsetHeight ?? 0) * s), high = Math.min(most, whole), top = v.top + v.height - high;
  for (const pn of panels) Object.assign(pn.style, { top: `${Math.round(top)}px`, maxHeight: `${Math.floor(high / s)}px` });
  document.documentElement.style.setProperty("--pm-dock", `${Math.round(window.innerHeight - top)}px`);
  const words = about && !about.collapsed ? about.getBoundingClientRect() : null;
  if (words?.height && words.bottom > top) toSight(about!, words.bottom - top + 24);
  return whole;
}
/** A level beside the row that opened it: at the right, or the left, or over the menu a little in when there is no room. */
function putBeside(pn: HTMLElement, b: HTMLElement, parent: HTMLElement, s: number): void {
  const v = view(), right = v.left + v.width - 8, bottom = v.top + v.height - 8;
  pn.style.maxHeight = `${Math.round(Math.min(560, (v.height - 16) / s))}px`;
  const w = pn.offsetWidth * s, h = pn.offsetHeight * s, r = b.getBoundingClientRect(), p = parent.getBoundingClientRect();
  let left = p.right + 4;
  if (left + w > right) left = p.left - w - 4;
  if (left < v.left + 8) left = Math.max(v.left + 8, right - w);
  pn.style.left = `${Math.round(left)}px`;
  pn.style.top = `${Math.round(Math.max(v.top + 8, Math.min(r.top - 5 * s, bottom - h)))}px`;
}
/** The first level at the pointer, clear of the words it is about. */
function putAt(main: HTMLElement, x: number, y: number, s: number, about: Range | null | undefined): void {
  const v = view(), right = v.left + v.width - 8, bottom = v.top + v.height - 8;
  const w = main.offsetWidth * s, h = main.offsetHeight * s;
  const r = about && !about.collapsed ? about.getBoundingClientRect() : null;
  let top = y + 2 + h <= bottom ? y + 2 : y - 2 - h;
  if (r && r.height && top < r.bottom && top + h > r.top && y > r.top) top = r.bottom + 6;
  const left = x + 2 + w <= right ? x + 2 : x - 2 - w;
  main.style.left = `${Math.round(Math.max(v.left + 8, Math.min(left, right - w)))}px`;
  main.style.top = `${Math.round(Math.max(v.top + 8, Math.min(top, bottom - h)))}px`;
}

/* ---------------------------------------------------------------- the menu */
interface RowOf { key?: string; hint?: string; opens?: boolean; on?: boolean; id?: string; pin?: boolean }

/** Tells the page when a finger is on the work, and when it has been off it for long enough that no menu comes of it. */
function sayFinger(say: (down: boolean) => void): void {
  let lifted: ReturnType<typeof setTimeout> | undefined;
  window.addEventListener("pointerdown", (e) => { if (e.pointerType !== "touch") return; clearTimeout(lifted); say(true); }, true);
  for (const type of ["pointerup", "pointercancel"]) window.addEventListener(type, (e) => { if ((e as PointerEvent).pointerType !== "touch") return; clearTimeout(lifted); lifted = setTimeout(() => say(false), 350); }, true);
}

/** What stands in the quick icons now: on a phone the bar's seven for what is picked (S-F2b), else the ten. */
function rowFor(host: MenuHost, all: ReadonlyMap<string, MenuEntry>, pins: readonly string[], use: Readonly<Record<string, number>>, docked: boolean) {
  const own = typeof host.defaults === "function" ? host.defaults() : host.defaults, mine = docked ? host.bar?.() : null;
  const quick = quickRow(all, pins, mine ? [...new Set([...mine.slice(0, BAR), "undo", "cmd:undo", ...own])] : own, use);
  if (!docked) return quick;
  return barOf(quick, (it) => (it.why === "pinned" ? null : /^(cmd:)?undo$/.test(it.id) ? "undo" : /^(cmd:)?redo$/.test(it.id) ? "redo" : it.id === "@save" ? "save" : null));
}

/** A phone's bar: the icons, More, and the way out. */
function barWith(icons: HTMLElement, unfold: () => void, out: HTMLElement): HTMLElement {
  const bar = make("div", "pm-bar"), more = button("", "More");
  more.className = "pm-to-more"; more.innerHTML = glyph("ellipsis"); more.setAttribute("aria-haspopup", "menu"); more.title = "More";
  more.addEventListener("click", unfold);
  bar.append(icons, more, out);
  return bar;
}

/** Not seen until the page has made room for it, or has none to make: it would flash over the work. */
function seenOnceRoomIsMade(el: HTMLElement): void {
  el.style.visibility = "hidden";
  const seen = () => { el.style.visibility = ""; };
  window.addEventListener("resize", seen, { once: true }); setTimeout(seen, 150);
}

/** What the keys step through in a panel. */
const stops = (pn: HTMLElement) => [...pn.querySelectorAll<HTMLButtonElement>(".pm-row > button:first-child, .pm-icons button")].filter((b) => !b.disabled && !b.hidden);

/** One row: its icon, its name, its keys and its pin; a chevron when it opens something beside it. */
const rowMaker = (phone: boolean, pins: () => string[], setPin: (id: string) => void) => (label: string, icon: string, { key = "", hint = "", opens = false, on, id = "", pin = true }: RowOf = {}) => {
  const r = make("div", "pm-row"), b = button("");
  b.setAttribute("role", on !== undefined ? "menuitemcheckbox" : "menuitem");
  b.innerHTML = icon;
  b.append(make("span", "", label));
  if (hint) b.append(make("small", "", hint));
  if (on !== undefined) { b.insertAdjacentHTML("beforeend", glyph("check", "pm-check")); b.setAttribute("aria-pressed", String(!!on)); }
  if (key && !phone) b.append(make("kbd", "", keyLabel(key)));
  if (opens) { b.insertAdjacentHTML("beforeend", glyph("chevron-right")); b.classList.add("pm-group"); b.setAttribute("aria-haspopup", "menu"); b.setAttribute("aria-expanded", "false"); }
  r.append(b);
  if (pin) r.append(pinOf(id, label, pins, setPin)); else b.classList.add("pm-plain");
  return { r, b };
};

/** What puts right the word the menu was opened on, in rows over everything else; nothing at all when there is nothing to put right. */
function fixRows(fixes: readonly MenuEntry[], rowOf: ReturnType<typeof rowMaker>, ready: (e: MenuEntry, b: HTMLElement) => void): HTMLElement[] {
  if (!fixes.length) return [];
  const box = make("div", "pm-fixes");
  box.setAttribute("role", "group"); box.setAttribute("aria-label", "Spelling");
  for (const e of fixes) { const { r, b } = rowOf(e.label, e.icon, { id: e.id, pin: false }); b.dataset.entry = e.id; ready(e, b); box.append(r); }
  return [box];
}

/** The row that asks to be shown instead of told: the words typed, or, for someone who keeps opening the menu and using nothing
    (`lost`: hunt.ts), on its own. */
function showMeRow(lost: boolean, point: () => void, press: () => void): { row: HTMLButtonElement; say(typed: string): void } {
  const row = button("") as HTMLButtonElement, span = make("span");
  row.className = "pm-askrow"; row.id = "pm-hit-show"; row.tabIndex = -1; row.innerHTML = glyph("help");
  row.setAttribute("role", "option"); row.append(span);
  row.addEventListener("pointermove", point); row.addEventListener("click", press);
  const say = (typed: string) => { row.hidden = !typed && !lost; span.textContent = typed ? `Show me how: “${typed}”` : "Show me how…"; };
  say("");
  return { row, say };
}

export function pieceMenu(host: MenuHost) {
  const { phone, store } = host;
  let open: OpenMenu | null = null, gone = () => {};
  /* A piece is drawn at the canvas's zoom, and its menu with it. The menu keeps the size the page's own menus have on the screen, as
     far as the piece has room for it. */
  let zoom = 1;
  /* On a phone it is docked (S-F2a): not at the finger but along the foot of the frame, over the conversation, which moves down for it, one level at a
     time with the way back in its head, and no taller than what is in it (S-F2b). menu.css, .is-docked. */
  const docked = phone;
  if (docked && host.finger) sayFinger(host.finger);
  /** The frame's height with no menu in it, so the work keeps it while the page makes the frame taller for one; and when the last one went. */
  let work = 0, shutAt = -Infinity;
  const scale = () => { const v = view(); return Math.max(0.5, Math.min(1 / zoom, 1.5, (v.width - 16) / 248, (v.height - 16) / 260)); };

  const pins = () => { const kept = store.get("pins", []); return (Array.isArray(kept) ? kept : []).filter((id): id is string => typeof id === "string").map((id) => host.was?.[id] ?? id); };
  const setPin = (id: string) => store.set("pins", togglePin(pins(), id));
  const uses = () => { const u = store.get("use", {}); return (u && typeof u === "object" ? u : {}) as Record<string, number>; };
  const noteUse = (id: string | null) => { if (!id) return; host.used?.(id); const u = uses(); store.set("use", { ...u, [id]: (Number(u[id]) || 0) + 1 }); };
  const why = (w: Why) => ({ pinned: "Pinned by you", used: "You use this often", default: `A default for ${host.what}s` })[w];
  const during = <T>(job: () => T | Promise<T>): Promise<T> => (host.during ? host.during(job) : Promise.resolve(job()));

  function close(): void {
    if (!open) return;
    const was = open, hadFocus = !!document.activeElement && was.el.contains(document.activeElement);
    open = null;
    if (docked) { document.documentElement.style.removeProperty("--pm-dock"); host.docked?.(false); shutAt = performance.now(); }
    unpaintPick();
    was.el.remove();
    gone();
    // Opened by a finger, closing gives the page no caret, so no keyboard comes up behind it.
    host.closed(was, hadFocus && !was.byFinger);
  }

  /* Where the pointer last really went. A menu that comes up or grows under a pointer at rest is told the pointer has entered it: that
     is not a person pointing at a row, and it closed the group just opened from the keys. */
  let real = false, last = { x: NaN, y: NaN };
  window.addEventListener("pointermove", (e) => { real = e.clientX !== last.x || e.clientY !== last.y; last = { x: e.clientX, y: e.clientY }; }, true);

  const rowOf = rowMaker(phone, pins, setPin);
  const labelled = (e: MenuEntry) => `${e.label}${e.key && !phone ? `  ${keyLabel(e.key)}` : ""}`;

  /** Opens it at a place in the window, about what is picked. */
  function show(x: number, y: number, finger = false): void {
    close();
    const words = host.words();
    // Docked, the message box is right under the menu: no row for Ask Autora (S-F2b).
    const groups = docked ? host.groups().map((g) => ({ ...g, items: g.items.filter((it) => !("id" in it && it.id === "ask")) })).filter((g) => g.items.length) : host.groups();
    const all = new Map<string, MenuEntry>();
    const gather = (g: MenuGroup) => {
      for (const it of g.items) { if (isGroup(it)) gather(it); else if (!all.has(it.id)) all.set(it.id, { ...it, group: g.name }); }
      if (!all.has(g.id)) all.set(g.id, { id: g.id, label: g.name, icon: g.icon, path: g.path });
    };
    groups.forEach(gather);

    const el = make("div");
    el.id = "autora-pmenu";
    host.mark?.(el);
    for (const name of ["click", "input"]) el.addEventListener(name, (e) => { if (isUse(e.target)) hunts.used(); }, true);
    if (docked) el.className = "is-docked";
    const panels: HTMLElement[] = [];
    let hover: ReturnType<typeof setTimeout> | undefined, over: HTMLElement | null = null;
    const here = () => open?.el === el;
    const redraw = () => { hunts.used(); show(x, y, finger); };
    const at = (b: HTMLElement): Box => { const r = b.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; };
    const refresh = () => {
      const now = new Map<string, MenuEntry>();
      const walk = (g: MenuGroup) => { for (const it of g.items) { if (isGroup(it)) walk(it); else now.set(it.id, it); } };
      host.groups().forEach(walk);
      for (const b of el.querySelectorAll<HTMLElement>("[data-entry][aria-pressed]")) { const it = now.get(b.dataset.entry ?? ""); if (it && it.on !== undefined) b.setAttribute("aria-pressed", String(!!it.on)); }
    };
    /** Runs an entry: the menu goes, or stays with every switch in it read again (S-M3). */
    const fire = (e: MenuEntry, b: HTMLElement) => {
      if (e.path) { openPath(e.path); return; }
      noteUse(e.id);
      const from = at(b);
      if (!e.stay) { close(); void e.act?.(from); return; }
      void during(() => e.act?.(from)).then(() => host.settled?.()).then(() => { if (here()) refresh(); });
    };

    const panel = (depth: number, title: string) => {
      const pn = make("div", "pm-panel");
      pn.dataset.depth = String(depth);
      pn.setAttribute("role", "menu"); pn.setAttribute("aria-label", title);
      pn.addEventListener("pointerdown", (e) => { if (!(e.target instanceof Element && e.target.closest("input"))) e.preventDefault(); });
      pn.addEventListener("keydown", (e) => keys(e, pn, depth));
      pn.addEventListener("scroll", () => edges(pn), { passive: true });
      return pn;
    };
    const trim = (depth: number) => {
      while (panels.length > depth + 1) panels.pop()?.remove();
      panels[depth]?.querySelectorAll(".open").forEach((r) => { r.classList.remove("open"); r.setAttribute("aria-expanded", "false"); });
    };
    /** Back to the panel before, on the row that opened this one. */
    const back = (depth: number) => { const opener = panels[depth - 1].querySelector<HTMLElement>(".open"); el.classList.remove("is-pinning"); trim(depth - 1); opener?.focus({ preventScroll: true }); };
    const shut = () => { const b = button("", "Close"); b.className = "pm-x"; b.innerHTML = glyph("x"); b.addEventListener("click", close); return b; };
    /** Docked: the top of a level, with the way back, what it is, the choosing of quick icons, and the way out. */
    const headOf = (depth: number, title: string, pins: boolean) => dockHead(title, () => back(depth), pins ? () => el.classList.toggle("is-pinning") : null, shut());
    /** Pointing at a row, after a short rest: longer while another group is open, since the pointer crosses other rows on its way to that
        group's entries and they must not snatch it away. */
    const pointed = (b: HTMLElement, depth: number, act: (() => void) | null) => {
      b.addEventListener("pointermove", (e) => {
        if (e.pointerType !== "mouse" || over === b || !real) return;
        over = b;
        clearTimeout(hover);
        const other = panels.length > depth + 1;
        if (!act && !other) return;
        hover = setTimeout(() => { if (!here() || over !== b) return; if (act) act(); else trim(depth); }, other ? 280 : 90);
      });
      b.addEventListener("pointerleave", () => { if (over === b) { over = null; clearTimeout(hover); } });
    };
    /** Opens a panel beside a row: at the right, or the left, or over the menu a little in when there is no room (a phone). */
    const beside = (b: HTMLElement, depth: number, title: string, fill: (into: HTMLElement) => void) => {
      trim(depth);
      b.classList.add("open"); b.setAttribute("aria-expanded", "true");
      const pn = panel(depth + 1, title);
      if (docked) pn.append(headOf(depth + 1, title, b.classList.contains("pm-group") && !!b.dataset.group));
      fill(pn);
      el.append(pn); panels.push(pn);
      set(pn, b, depth);
      return pn;
    };
    const set = (pn: HTMLElement, b: HTMLElement, depth: number) => {
      if (docked) { place(); return; }
      putBeside(pn, b, panels[depth], scale());
      edges(pn);
    };
    /** Whether a row's panel is up already; `focus` goes into it. */
    const already = (b: HTMLElement, depth: number, focus: boolean) => {
      if (!b.classList.contains("open") || panels.length <= depth + 1) return false;
      if (focus) stops(panels[depth + 1])[0]?.focus();
      return true;
    };

    /** A group: its entries, then what is inside it, in the order its editor has them. */
    const groupRow = (g: MenuGroup, depth: number) => {
      const top = g.name === "All commands";
      const { r, b } = rowOf(g.name, g.icon, { opens: true, id: g.id, pin: !top });
      b.dataset.group = g.name;
      const unfold = (focus: boolean) => {
        if (already(b, depth, focus)) return;
        const pn = beside(b, depth, g.name, (into) => {
          const fill = (of: MenuGroup) => { for (const it of of.items) into.append(...(isGroup(it) ? [groupRow(it, depth + 1)] : entryRow(it, depth + 1))); };
          fill(g);
          // Docked, a short group does not leave its card empty: the groups after it follow, each under its name (S-F2b).
          if (docked && !depth) for (const next of groupsAfter(groups, g)) { into.append(make("h5", "", next.name)); fill(next); }
          if (top && pins().length) into.append(...resetRow());
        });
        if (focus) stops(pn)[0]?.focus({ preventScroll: true });
      };
      pointed(b, depth, () => unfold(false));
      // A finger's press takes no focus into the group: a lit first entry would look switched on.
      b.addEventListener("click", () => unfold(!(docked && finger)));
      return r;
    };
    const entryRow = (e: MenuEntry, depth: number): HTMLElement[] => {
      const { r, b } = rowOf(e.label, e.icon, { key: e.key, opens: !!e.rows, on: e.on, id: e.id });
      b.dataset.entry = e.id; b.disabled = !!e.off;
      if (e.rows) {
        pointed(b, depth, () => void list(e, b, depth, false));
        b.addEventListener("click", () => void list(e, b, depth, true));
        return [r];
      }
      pointed(b, depth, null);
      const ctl = e.control ? e.control() : null;
      // An entry that is only a value has its control under it, and its row points at the control.
      b.addEventListener("click", () => (ctl && !e.tool ? ctl.querySelector<HTMLElement>("input, button")?.focus() : fire(e, b)));
      if (!ctl) return [r];
      if (!docked) return [r, ctl];
      const both = make("div", `pm-valued ${ctl.className.split(" ").slice(1).join(" ")}`);
      both.append(r, ctl);
      return [both];
    };
    /** A drop-down's choices, beside its entry (S-M3). One that is no list (a grid of sizes, a palette) opens as the editor draws it. */
    const list = async (e: MenuEntry, b: HTMLElement, depth: number, focus: boolean) => {
      if (already(b, depth, focus)) return;
      const pn = beside(b, depth, e.label, (into) => into.append(make("div", "pm-wait", "…")));
      const rows = await during(() => e.rows?.());
      if (!here() || !pn.isConnected) return;
      if (!rows) { trim(depth); if (focus) fire({ ...e, stay: false }, b); return; }
      pn.textContent = "";
      if (docked) pn.append(headOf(depth + 1, e.label, false));
      if (e.fonts) pn.classList.add("is-fonts");
      const ticks = rows.some((row) => row.on);
      rows.forEach((row, i) => {
        const { r, b: c } = rowOf(row.shown ?? row.label, "", { hint: row.hint && row.hint.length < 28 ? row.hint : "", on: ticks ? !!row.on : undefined, pin: false });
        if (e.fonts) c.querySelector("span")!.style.fontFamily = `"${row.label}", sans-serif`;
        c.dataset.choice = row.label; c.disabled = !!row.off;
        c.addEventListener("click", () => { noteUse(e.id); close(); void e.take?.(row, i); });
        pn.append(r);
      });
      set(pn, b, depth);
      const now = pn.querySelector<HTMLElement>('[aria-pressed="true"]');
      if (now) pn.scrollTop = now.parentElement!.offsetTop - pn.clientHeight / 2;
      edges(pn);
      if (focus && !(docked && finger)) (now || stops(pn)[0])?.focus({ preventScroll: true });
    };
    /** The person can put the quick icons back as they came (S-M5): at the foot of All commands, where every group is, once something is pinned. */
    const resetRow = () => {
      const sep = make("div", "pm-sep"); sep.setAttribute("role", "separator");
      const { r, b } = rowOf("Reset quick icons", glyph("rotate-ccw"), { pin: false });
      b.dataset.entry = "reset-pins";
      pointed(b, 1, null);
      b.addEventListener("click", () => { store.set("pins", []); redraw(); });
      return [sep, r];
    };
    const openPath = (path: readonly string[]) => {
      const names = docked || path[0] === "Autora" ? path : ["All commands", ...path];
      names.forEach((name, d) => panels[d]?.querySelector<HTMLElement>(`.pm-row > [data-group="${CSS.escape(name)}"]`)?.click());
    };
    /** An entry found that opens something, or takes a value: the menu at its group, with it in the keys. */
    const openTo = (e: MenuEntry) => {
      if (e.path) { openPath(e.path); return; }
      const where = (g: MenuGroup): string[] | null => { for (const it of g.items) { if (isGroup(it)) { const p = where(it); if (p) return p; } else if (it.id === e.id) return g.path; } return null; };
      const home = groups.map(where).find(Boolean);
      if (!home) return;
      openPath(home);
      const b = panels[panels.length - 1].querySelector<HTMLElement>(`[data-entry="${CSS.escape(e.id)}"]`);
      b?.scrollIntoView({ block: "nearest" });
      b?.click();
    };

    const picked = host.picked();
    const main = panel(0, picked ? `Menu for “${picked.slice(0, 40)}”` : `${host.what[0].toUpperCase()}${host.what.slice(1)}`);

    /* The top: Ask Autora, which is also how anything is found by typing (S-M9). It resolves with no model, so "bold" is Bold before a
       finger leaves the key; what matches nothing goes to Autora with what was picked. */
    const launch = make("div", "pm-launch"), field = make("input", "pm-launch-in"), found = make("div", "pm-hits");
    Object.assign(field, { type: "text", autocomplete: "off", spellcheck: false, placeholder: "Type a command, or ask Autora…" });
    field.setAttribute("aria-label", "Type a command, or ask Autora"); field.setAttribute("aria-autocomplete", "list");
    found.hidden = true; found.setAttribute("role", "listbox"); found.setAttribute("aria-label", "Matching commands");
    const askRow = button(""), askSpan = make("span");
    askRow.className = "pm-askrow"; askRow.id = "pm-hit-ask"; askRow.hidden = true; askRow.tabIndex = -1; askRow.innerHTML = glyph("sparkles");
    askRow.setAttribute("role", "option"); askRow.append(askSpan);
    const { row: showRow, say: showSay } = showMeRow(hunts.opened(Date.now()), () => { if (real && field.value.trim()) choose(hits.length + 1); }, () => send(true));
    if (docked) {
      field.placeholder = "Find a tool…"; field.setAttribute("aria-label", "Find a tool");
      const top = make("div", "pm-top"); const to = button("", "Back");
      to.innerHTML = glyph("chevron-left"); to.addEventListener("click", () => unfoldMore(false));
      top.append(to, field, shut()); launch.append(top, found, askRow, showRow);
    } else launch.append(field, found, askRow, showRow);
    main.append(launch, ...fixRows(host.fixes?.() ?? [], rowOf, (e, b) => { pointed(b, 0, null); b.addEventListener("click", () => fire(e, b)); }));
    /** Docked, the first level is a bar; what it has no place for is under More, with the field that finds a tool over it. */
    const unfoldMore = (on: boolean) => { main.classList.toggle("is-more", on); if (!on && field.value) { field.value = ""; search(); } place(); };
    /** To the field. */
    const toField = () => { if (docked) unfoldMore(true); field.focus({ preventScroll: true }); };
    let hits: MenuEntry[] = [], chosen = 0;
    const offers = () => [...found.children, askRow, showRow] as HTMLElement[];
    const send = (show = false) => { const q = field.value.trim(), range = open?.words?.range ?? null, about = open?.picked ?? picked; hunts.used(); close(); host.ask(show ? showMe(q) : q, about, range); };
    const choose = (i: number) => {
      chosen = i;
      offers().forEach((b, j) => { b.setAttribute("aria-selected", String(j === i)); });
      const on = offers()[i];
      if (on?.id) field.setAttribute("aria-activedescendant", on.id); else field.removeAttribute("aria-activedescendant");
    };
    const take = (e: MenuEntry, b: HTMLElement) => { field.value = ""; if (leads(e) || e.path) { search(); openTo(e); } else fire(e, b); };
    const search = () => {
      const q = field.value.trim();
      hits = q ? findCommands(q, [...all.values()], docked ? 6 : 3) : [];
      main.classList.toggle("is-typing", !!q);
      found.textContent = ""; found.hidden = !hits.length;
      hits.forEach((e, i) => {
        const b = button(""), span = make("span", "", e.label);
        b.className = "pm-askrow pm-hitrow"; b.id = `pm-hit-${i}`; b.tabIndex = -1; b.dataset.hit = e.id; b.innerHTML = e.icon;
        b.setAttribute("role", "option");
        if (e.group) span.append(make("small", "", e.group));
        b.append(span);
        if (e.key && !phone) b.append(make("kbd", "", keyLabel(e.key)));
        b.addEventListener("pointermove", () => { if (real) choose(i); });
        b.addEventListener("click", () => take(e, b));
        found.append(b);
      });
      askRow.hidden = !q; showSay(q);
      askSpan.textContent = `Ask Autora: “${q}”`;
      if (q) trim(0);
      choose(0);
      place();
    };
    askRow.addEventListener("pointermove", () => { if (real) choose(hits.length); });
    askRow.addEventListener("click", () => send());
    pointed(field, 0, null);
    field.addEventListener("input", search);
    field.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !field.value) { shortcut(e, all, host.native ?? /^[xcva]$/i, x, y, close); return; }
      // Whatever it does with the key, the panel (keys) must not do it again.
      e.stopPropagation();
      if (e.key === "Enter" && !e.isComposing) {
        e.preventDefault();
        if (hits[chosen]) take(hits[chosen], offers()[chosen]); else if (field.value.trim()) send(chosen > hits.length);
      } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const many = hits.length + 2;
        if (field.value.trim()) choose((chosen + (e.key === "ArrowDown" ? 1 : -1) + many) % many);
        else { const rows = stops(main); (e.key === "ArrowDown" ? rows[0] : rows[rows.length - 1])?.focus({ preventScroll: true }); }
      } else if (e.key === "Escape") { e.preventDefault(); if (field.value) { field.value = ""; search(); } else close(); }
    });
    const row = rowFor(host, all, pins(), uses(), docked);
    if (row.length) {
      const icons = make("div", "pm-icons");
      icons.setAttribute("role", "group"); icons.setAttribute("aria-label", "Quick icons");
      for (const { e, why: w } of row) {
        const b = button("");
        b.dataset.entry = e.id; b.innerHTML = `${e.icon}<i class="pm-why ${w}"></i>`;
        b.setAttribute("role", e.on !== undefined ? "menuitemcheckbox" : "menuitem");
        b.title = `${labelled(e)}\n${why(w)}`; b.setAttribute("aria-label", e.label); b.setAttribute("aria-description", why(w));
        if (e.on !== undefined) b.setAttribute("aria-pressed", String(!!e.on));
        pointed(b, 0, null);
        b.addEventListener("click", () => (leads(e) ? openTo(e) : fire(e, b)));
        // A right-click or P on it pins it where it is, or takes its pin away and gives the slot back (S-M5).
        b.addEventListener("contextmenu", (ev) => { ev.preventDefault(); ev.stopPropagation(); setPin(e.id); redraw(); });
        icons.append(b);
      }
      if (docked) {
        main.append(barWith(icons, () => unfoldMore(true), shut()));
      } else main.append(icons);
    } else main.classList.add("is-more");
    // The root is short on every piece (S-M2): what it can do under All commands, and Autora.
    const autora = groups.find((g) => g.name === "Autora"), rest = groups.filter((g) => g !== autora);
    if (docked) {
      main.append(make("div", "pm-groups"));
      main.lastElementChild!.append(...groups.map((g) => groupRow(g, 0)), ...(pins().length ? [resetRow()[1]!] : []));
    } else if (rest.length) main.append(groupRow({ id: "group:", path: [], name: "All commands", icon: glyph("layout-grid"), items: rest }, 0));
    if (autora && !docked) main.append(groupRow(autora, 0));
    el.append(main); panels.push(main);

    /** At the pointer, clear of the words it is about: a menu over them hides what the person is about to work on. Placed again as it
        grows and as a phone's keyboard comes and goes, so it is never under the keyboard. */
    let asked = 0;
    // Drawn again at once (a pin), the frame still has the room it was given for the last one.
    if (docked && performance.now() - shutAt > 600) work = view().height;
    const place = () => {
      const s = scale(), v = view(), about = open?.words?.range ?? words?.range;
      document.documentElement.style.setProperty("--pm-scale", s.toFixed(3));
      if (docked) {
        const whole = dockPanels(panels, v, s, about, work);
        if (whole !== asked) { asked = whole; host.tall?.(whole); }
        panels.forEach(edges);
        return;
      }
      main.style.maxHeight = `${Math.round((v.height - 16) / s)}px`;
      putAt(main, x, y, s, about);
      edges(main);
    };
    function keys(e: KeyboardEvent, pn: HTMLElement, depth: number): void {
      const cur = document.activeElement as HTMLButtonElement | null;
      if (cur?.closest(".pm-ctl input") && e.key !== "Escape") return;
      const rows = stops(pn), i = cur ? rows.indexOf(cur) : -1, inIcons = !!cur?.closest(".pm-icons");
      const mine = () => { e.preventDefault(); e.stopPropagation(); };
      const go = (b: HTMLElement | undefined) => { mine(); b?.focus(); };
      if (e.key === "Escape") { mine(); if (depth) back(depth); else close(); return; }
      if (e.key === "ArrowLeft" && depth && !inIcons) { mine(); back(depth); return; }
      if (e.key === "ArrowRight" && cur?.classList.contains("pm-group")) { mine(); cur.click(); return; }
      if (inIcons && /^Arrow/.test(e.key)) {
        const n = rows.filter((b) => b.closest(".pm-icons")).length;
        const to = i + (({ ArrowRight: 1, ArrowLeft: -1, ArrowDown: 5, ArrowUp: -5 } as Record<string, number>)[e.key]);
        if (e.key === "ArrowUp" && to < 0) { mine(); toField(); } else if (e.key === "ArrowDown" && to >= n) go(rows[n]); else go(rows[(to + n) % n]);
        return;
      }
      if (e.key === "ArrowUp" && !depth && !inIcons && !rows[i - 1]) { mine(); toField(); return; }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { go(rows[(i + (e.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length]); return; }
      if (e.key === "Home" || e.key === "End") { go(e.key === "Home" ? rows[0] : rows[rows.length - 1]); return; }
      const plain = !e.ctrlKey && !e.metaKey && !e.altKey;
      if (plain && /^p$/i.test(e.key)) {
        const pin = cur?.closest(".pm-row")?.querySelector<HTMLElement>(".pm-pin");
        if (pin) { mine(); pin.click(); return; }
        if (inIcons) { mine(); setPin(cur?.dataset.entry ?? ""); redraw(); return; }
      }
      // Any other letter goes into the field, so the menu can be typed into from anywhere in its first panel.
      if (plain && !depth && e.key.length === 1 && e.key !== " ") { mine(); toField(); field.value += e.key; search(); }
    }
    lastWord(el, () => clearTimeout(hover));
    // While quick icons are being chosen, a press on an entry pins it.
    if (docked) el.addEventListener("click", pinPressed, true);
    document.body.append(el);
    if (docked) seenOnceRoomIsMade(el);
    place();
    const vv = window.visualViewport;
    vv?.addEventListener("resize", place); vv?.addEventListener("scroll", place);
    gone = () => { clearTimeout(hover); vv?.removeEventListener("resize", place); vv?.removeEventListener("scroll", place); };
    open = { el, words, picked, from: document.activeElement, byFinger: finger, place, openPath, refresh };
    paintPick(words?.range, el);
    if (docked) host.docked?.(true);
    /* The field takes the caret when a mouse or the keys opened the menu, so a person can type at once (S-M9). A finger's hold is
       different (Brian, 2026-12-12: "the keyboard and popup menu fight for space even when the keyboard isn't needed"): nothing takes
       the caret, the page gives its up so the keyboard goes down, and it comes only when the field is tapped. Text being typed on a
       slide keeps it: without it the typing would end. */
    if (!finger && !docked) { toField(); const over = gone, rest = holdCaret(field, el, () => open?.el === el); gone = () => { rest(); over(); }; }
    else if (finger && !host.keepsCaret?.(words)) { const a = document.activeElement; if (a instanceof HTMLElement && a !== document.body && !el.contains(a)) a.blur(); }
  }

  /** A value goes through the editor like a command, one at a time; the menu stays open. */
  const setting = (job: () => unknown) => { void (host.setting ? host.setting(job) : during(() => job()).then(() => host.settled?.())).then(() => open?.refresh()); };
  return {
    /** The open menu, or null. */
    now: () => open,
    show, close, noteUse,
    /** How large the canvas draws the piece. */
    setZoom(z: number) { if (!(z > 0) || Math.abs(z - zoom) < 0.005) return; zoom = z; open?.place(); },
    ...controls(setting),
  };
}

/* ---------------------------------------------------------------- values inside the menu (S-M3) */
/** What a control is for: an entry's id, and its name. */
export interface Valued { id: string; label: string }
/* An entry that needs a value has its control right under it, and a change goes at once through the editor's own (unseen) control, so
   its undo sees it as any other edit. The menu stays open. */
function controls(setting: (job: () => unknown) => void) {
  const control = (tool: Valued, kind: string) => { const box = make("div", `pm-ctl is-${kind}`); box.dataset.ctl = tool.id; box.setAttribute("role", "group"); box.setAttribute("aria-label", tool.label); return box; };
  /** One of several, pressed: it is the one that is on, in its own set. */
  const press1 = (box: HTMLElement, b: HTMLElement) => box.querySelectorAll("[aria-pressed]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));

  function stepper(tool: Valued, { now, set, by = 1, least = 1, most = 9999, steps = null }: { now: () => number; set: (v: number) => unknown; by?: number; least?: number; most?: number; steps?: readonly number[] | null }) {
    const box = control(tool, "stepper"), field = make("input", "pm-ctl-in");
    const shown = () => { const v = now(); return Number.isFinite(v) ? String(v) : ""; };
    Object.assign(field, { type: "text", inputMode: "decimal", value: shown(), placeholder: "auto" });
    field.setAttribute("aria-label", tool.label);
    const go = (v: number) => { if (!(v >= least && v <= most)) { field.value = shown(); return; } field.value = String(v); setting(() => set(v)); };
    const from = () => { const v = parseFloat(field.value); return Number.isFinite(v) ? v : now() || least; };
    scrubField(field, () => ({ now: () => { const v = from(); return Number.isFinite(v) ? v : null; }, min: least, max: most, step: by, show: (v) => { field.value = String(v); }, give: go }));
    const down = button("−", "Less"), up = button("+", "More");
    down.addEventListener("click", () => { const v = from(); go(steps ? [...steps].reverse().find((x) => x < v) ?? Math.max(least, v - by) : Math.max(least, Math.round((v - by) * 100) / 100)); });
    up.addEventListener("click", () => { const v = from(); go(steps ? steps.find((x) => x > v) ?? Math.min(most, v + by) : Math.round((v + by) * 100) / 100); });
    field.addEventListener("keydown", (e) => {
      if (e.key === "Escape") return;
      e.stopPropagation();
      if (e.key === "Enter") { e.preventDefault(); go(parseFloat(field.value)); }
    });
    box.append(down, field, up);
    return box;
  }
  /** One of a few, by name, or by its icon with its name said. */
  function choice(tool: Valued, items: readonly { label: string; icon?: string; on?: boolean; set: () => unknown }[]) {
    const box = control(tool, items.some((it) => it.icon) ? "choice is-icons" : "choice");
    for (const it of items) {
      const b = it.icon ? button("", it.label) : button(it.label, `${tool.label} ${it.label}`);
      if (it.icon) b.innerHTML = it.icon;
      b.setAttribute("aria-pressed", String(!!it.on));
      b.addEventListener("click", () => { press1(box, b); setting(it.set); });
      box.append(b);
    }
    return box;
  }
  /** Colours: the ones reached for most, and with `more` the editor's whole palette behind the last. */
  function swatches(tool: Valued, items: readonly { name: string; rgb: string; on?: boolean; set: () => unknown }[], more?: (at: Box) => unknown) {
    const box = control(tool, "swatches");
    for (const it of items) {
      const b = button("", it.name);
      b.className = it.rgb ? "pm-swatch" : "pm-swatch is-none";
      if (it.rgb) b.style.background = it.rgb;
      b.setAttribute("aria-pressed", String(!!it.on));
      b.addEventListener("click", () => { press1(box, b); setting(it.set); });
      box.append(b);
    }
    if (more) {
      const b = button("", "More colours…");
      b.className = "pm-more"; b.innerHTML = glyph("ellipsis");
      b.addEventListener("click", () => { const r = b.getBoundingClientRect(); void more({ left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }); });
      box.append(b);
    }
    return box;
  }
  return { stepper, choice, swatches };
}
