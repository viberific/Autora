/**
 * Test drive: the agent uses Autora's own interface as a person would, to judge it and say what to fix.
 *
 * A headless Chromium of the server's own (the one the PDF and Office renderers share, server/pdfrender.ts) opens this
 * install's page in a chat made for the drive, at a phone, tablet or desktop size. The agent sees what a person sees (a
 * picture and the controls on screen, each with a ref, across the page and the editors' frames) and does what a person does:
 * click or tap, type, press keys, drag, scroll, and send the test chat a message and read the reply. Every look also checks
 * the screen against Autora's rules for a tool (CLAUDE.md: controls appear when the work needs them, no standing
 * instructions, no plumbing shown) and says what looks wrong, as hints the agent confirms with its own eyes.
 *
 * What the drive finds is written down twice: each finding as an entry in the improvements log (server/improvements.ts),
 * where the next agent working on Autora looks, and the whole drive as a report, with a brief another AI can work from.
 *
 * It is the real install, not a copy: a setting changed or a file deleted during a drive is changed or deleted. The drive
 * stays in its own chat (a message is only sent there), and a drive chat cannot start a drive of its own.
 */

import fs from "node:fs";
import path from "node:path";
import type { BrowserContext, Frame, Locator, Page } from "playwright-core";
import { holdBrowserContext } from "./pdfrender";
import { DEVICES, isDevice, type Device } from "./preview";
import { recordFinding } from "./improvements";
import { ellipsize } from "./text";

// ------------------------------------------------------------- the rubric --

/** What every tool in Panacea is judged against: the person's requirements, as questions to answer by using it. */
export const RUBRIC = [
  { id: "adaptive", name: "Adaptable", ask: "Does the tool reshape itself to the work in front of it (a cell vs a block of cells, a photo vs a board), rather than showing one fixed layout?" },
  { id: "context", name: "Context aware", ask: "Does it know what the person is doing (the selection, the file, the window in front, what they did last) and offer what fits?" },
  { id: "intelligent", name: "Intelligent", ask: "Does it make the sensible choice itself, give good defaults, and catch mistakes before the person does?" },
  { id: "pleasant", name: "Pleasant to use", ask: "Is it calm, quick and clear: readable, consistent with the rest of Autora, no jank, no dead ends, errors that say what to do?" },
  { id: "only-needed", name: "Only the controls needed now", ask: "Is every control on screen applicable right now? No standing instructions, empty-state text, tool names or chrome that does not apply." },
  { id: "creativity", name: "Creativity stays with the person", ask: "Where the work is creative (writing, design, music, a game's story), does the agent guide and the person decide? Nothing creative made for them unasked." },
  { id: "friction", name: "No software friction", ask: "Is the non-creative work done for them (set-up, conversion, wiring, forms)? How many steps, waits and hunts did the task take?" },
  { id: "complete", name: "A real, full app", ask: "Is it the full professional tool, not a lite version? Name what a pro would expect from the app it replaces (Word, Excel, Photoshop, a DAW, a video editor...) and check each is there and works." },
] as const;
type Principle = (typeof RUBRIC)[number]["id"];
const PRINCIPLES = new Set<string>(RUBRIC.map((r) => r.id));

export const rubricText = () => RUBRIC.map((r) => `- ${r.id} (${r.name}): ${r.ask}`).join("\n");

// ---------------------------------------------------------------- limits --

const MAX_CONTROLS = 140;
const MAX_TEXTS = 60;
const MAX_FRAMES = 6;
const MAX_SHOTS = 16;
const MAX_LOG = 300;
const ACT_MS = 6_000;
const SETTLE_MS = 350;
const IDLE_MS = 10 * 60_000;
const MAX_CHAT_WAIT_S = 300;
/** More visible controls than this at once is a lot of chrome to take in. */
const BUSY: Record<Device, number> = { phone: 28, tablet: 40, desktop: 55 };
/** A touch target smaller than this is hard to hit with a finger. */
const MIN_TAP = 32;
const COMPOSER = 'textarea[aria-label="Ask Autora"]';

// ----------------------------------------------------------------- state --

interface Control {
  ref: string; role: string; name: string; disabled: boolean; covered: boolean; value?: string; state?: string;
  x: number; y: number; w: number; h: number;
}
interface Seen { controls: Control[]; texts: string[]; overflowX: boolean; title: string }
interface Hint { principle: Principle | "errors"; text: string }
interface Shot { label: string; jpeg: Buffer }
interface Step { at: string; action: string; detail: string; ok: boolean }

interface Drive {
  owner: string;
  chat: string;
  base: string;
  device: Device;
  goal: string;
  context: BrowserContext;
  page: Page;
  close: () => Promise<void>;
  frames: Map<string, Frame>;
  controls: Control[];
  errors: string[];
  shots: Shot[];
  hints: Map<string, Hint>;
  log: Step[];
  started: Date;
  idle: NodeJS.Timeout | null;
}

const drives = new Map<string, Drive>();
/** Chats a drive made: a drive is never started from one, so a test chat cannot drive Autora in turn. */
const driveChats = new Set<string>();

const isDriveChat = (session: string) => driveChats.has(session);

/** A chat that is gone takes its drive with it (server.ts `forgetSession`). */
export function forgetDrive(session: string): void {
  const d = drives.get(session);
  if (!d) return;
  drives.delete(session);
  if (d.idle) clearTimeout(d.idle);
  void d.close();
}

function keepAlive(d: Drive) {
  if (d.idle) clearTimeout(d.idle);
  d.idle = setTimeout(() => { if (drives.get(d.owner) === d) forgetDrive(d.owner); }, IDLE_MS);
  d.idle.unref?.();
}

const oneLine = (s: unknown) => String(s ?? "").replace(/\s+/g, " ").trim();

function note(d: Drive, action: string, detail: string, ok: boolean) {
  d.log.push({ at: new Date().toISOString().slice(11, 19), action, detail: ellipsize(oneLine(detail), 200), ok });
  if (d.log.length > MAX_LOG) d.log.shift();
}

// ------------------------------------------------------------- the look --

/* Runs inside each frame: marks every visible control with a ref and reads what it is, and the words on screen that are not
   on a control. Plain JavaScript in a string: it is evaluated by Chrome, never bundled (as server/mirror-script.ts). */
const COLLECT = String.raw`(args) => {
  const ROLES = ["button", "tab", "menuitem", "menuitemcheckbox", "menuitemradio", "option", "slider", "checkbox", "switch", "radio", "combobox", "textbox", "link", "spinbutton"];
  const SEL = ["button", "a[href]", "input:not([type=hidden])", "textarea", "select", "summary", "[contenteditable='']", "[contenteditable='true']",
    ...ROLES.map((r) => "[role='" + r + "']")].join(",");
  for (const old of document.querySelectorAll("[data-drive-ref]")) old.removeAttribute("data-drive-ref");
  const vw = window.innerWidth, vh = window.innerHeight;
  const shown = (el, r) => {
    if (r.width < 1 || r.height < 1 || r.bottom <= 0 || r.right <= 0 || r.top >= vh || r.left >= vw) return false;
    if (el.checkVisibility && !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
    return true;
  };
  const roleOf = (el) => {
    const r = el.getAttribute("role");
    if (r) return r;
    const tag = el.tagName.toLowerCase();
    if (tag === "a") return "link";
    if (tag === "select") return "combobox";
    if (tag === "textarea" || el.isContentEditable) return "textbox";
    if (tag === "summary") return "button";
    if (tag === "input") {
      const t = el.type;
      if (t === "checkbox" || t === "radio") return t;
      if (t === "range") return "slider";
      if (t === "file") return "file";
      if (t === "button" || t === "submit" || t === "reset" || t === "color") return "button";
      return "textbox";
    }
    return tag;
  };
  const nameOf = (el) => {
    const by = el.getAttribute("aria-labelledby");
    const labelled = by ? by.split(/\s+/).map((id) => (document.getElementById(id) || {}).textContent || "").join(" ") : "";
    const label = el.labels && el.labels[0] ? el.labels[0].innerText : "";
    const img = el.querySelector("img[alt]");
    const raw = el.getAttribute("aria-label") || labelled || label || el.getAttribute("title") || el.innerText ||
      el.placeholder || (img ? img.getAttribute("alt") : "") || "";
    return raw.replace(/\s+/g, " ").trim().slice(0, 80);
  };
  const controls = [];
  const taken = new Set();
  let n = 0;
  for (const el of document.querySelectorAll(SEL)) {
    if (controls.length >= args.maxControls) break;
    const r = el.getBoundingClientRect();
    if (!shown(el, r)) continue;
    let up = el.parentElement, nested = false;
    while (up) { if (taken.has(up)) { nested = true; break; } up = up.parentElement; }
    if (nested) continue;
    taken.add(el);
    const cx = Math.min(Math.max(r.left + r.width / 2, 0), vw - 1), cy = Math.min(Math.max(r.top + r.height / 2, 0), vh - 1);
    const top = document.elementFromPoint(cx, cy);
    const wrap = top && top.closest ? top.closest("label") : null;
    const covered = !!top && top !== el && !el.contains(top) && !(wrap && wrap.contains(el));
    const ref = args.prefix + (++n);
    el.setAttribute("data-drive-ref", ref);
    const states = [];
    for (const a of ["aria-pressed", "aria-checked", "aria-selected", "aria-expanded"]) if (el.getAttribute(a) === "true") states.push(a.slice(5));
    if ((el.type === "checkbox" || el.type === "radio") && el.checked) states.push("checked");
    const value = typeof el.value === "string" && el.tagName !== "BUTTON" && el.tagName !== "LI" && el.tagName !== "OPTION"
      ? (el.type === "password" ? (el.value ? "•••" : "") : el.value.slice(0, 40)) : "";
    const c = { ref, role: roleOf(el), name: nameOf(el), disabled: !!el.disabled || el.getAttribute("aria-disabled") === "true", covered,
      x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) };
    if (value) c.value = value;
    if (states.length) c.state = states.join(",");
    controls.push(c);
  }
  const texts = new Map();
  const okParent = new Map();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node && texts.size < args.maxTexts; node = walker.nextNode()) {
    const t = (node.textContent || "").replace(/\s+/g, " ").trim();
    const parent = node.parentElement;
    if (t.length < 2 || !parent) continue;
    let ok = okParent.get(parent);
    if (ok === undefined) {
      ok = !parent.closest("[data-drive-ref],script,style,noscript,template") && shown(parent, parent.getBoundingClientRect());
      okParent.set(parent, ok);
    }
    if (ok) texts.set(parent, ((texts.get(parent) || "") + " " + t).trim().slice(0, 160));
  }
  return { controls, texts: [...texts.values()], overflowX: document.documentElement.scrollWidth > vw + 2, title: document.title };
}`;

async function see(d: Drive): Promise<Seen> {
  d.frames.clear();
  const main = d.page.mainFrame();
  const all: Control[] = [];
  const texts: string[] = [];
  let overflowX = false;
  let title = "";
  const frames: Array<{ prefix: string; frame: Frame; dx: number; dy: number }> = [{ prefix: "e", frame: main, dx: 0, dy: 0 }];
  let k = 0;
  for (const f of d.page.frames()) {
    if (f === main || frames.length > MAX_FRAMES) continue;
    const box = await f.frameElement().then((h) => h.boundingBox()).catch(() => null);
    if (!box || box.width < 40 || box.height < 40) continue;
    frames.push({ prefix: `f${++k}e`, frame: f, dx: box.x, dy: box.y });
  }
  for (const { prefix, frame, dx, dy } of frames) {
    const args = JSON.stringify({ prefix, maxControls: MAX_CONTROLS - all.length, maxTexts: MAX_TEXTS - texts.length });
    const got = (await frame.evaluate(`(${COLLECT})(${args})`).catch(() => null)) as Seen | null;
    if (!got) continue;
    d.frames.set(prefix, frame);
    for (const c of got.controls) all.push({ ...c, x: Math.round(c.x + dx), y: Math.round(c.y + dy) });
    texts.push(...got.texts);
    if (frame === main) { overflowX = got.overflowX; title = got.title; }
  }
  d.controls = all;
  return { controls: all, texts, overflowX, title };
}

/* Words shown as standing instructions or empty states: what the person reads instead of doing the work. */
const INSTRUCTION = /^(?:click|tap|double[- ]?(?:click|tap)|drag|drop|press|start by|get started|to get started|choose .* to|select .* to|use the|no [a-z ]{1,30} yet|nothing (?:here|yet)|(?:this|the) (?:canvas|board|list|area) is empty|empty)\b/i;
/* Plumbing: tool names, values that leaked, errors printed as text. */
const PLUMBING = /\b(?:pdf|office|video|studio|panacea|game|photo|cad|browser|app|phone|learn|terminal|tools)_[a-z][a-z_]+\b|\bundefined\b|\bNaN\b|\[object Object\]|\b(?:TypeError|ReferenceError|SyntaxError|Uncaught)\b/;

/** What on this screen looks against the rules, for the agent to confirm by looking. Pure, so it can be tested. */
export function hintsFor(seen: Seen, device: Device, errors: string[]): Hint[] {
  const out: Hint[] = [];
  const live = seen.controls.filter((c) => !c.disabled);
  if (live.length > BUSY[device]) {
    out.push({ principle: "only-needed", text: `${live.length} controls are on screen at once (more than ${BUSY[device]} on a ${device}): is each one needed for what is being done now?` });
  }
  const off = seen.controls.filter((c) => c.disabled);
  if (off.length) {
    out.push({ principle: "only-needed", text: `${off.length} control${off.length === 1 ? " is" : "s are"} shown but cannot be used now: ${off.slice(0, 8).map((c) => `${c.ref} "${c.name || c.role}"`).join(", ")}. A control that does not apply should not be there.` });
  }
  const unnamed = seen.controls.filter((c) => !c.name);
  if (unnamed.length) {
    out.push({ principle: "pleasant", text: `${unnamed.length} control${unnamed.length === 1 ? " has" : "s have"} no name (no label, tooltip or words), so a person must guess what it does: ${unnamed.slice(0, 8).map((c) => `${c.ref} ${c.role} @${c.x},${c.y}`).join(", ")}.` });
  }
  const covered = seen.controls.filter((c) => c.covered && !c.disabled);
  if (covered.length) {
    out.push({ principle: "pleasant", text: `Something lies over ${covered.length} control${covered.length === 1 ? "" : "s"}, so a click at its middle hits something else: ${covered.slice(0, 6).map((c) => `${c.ref} "${c.name || c.role}"`).join(", ")}.` });
  }
  if (device !== "desktop") {
    const small = live.filter((c) => c.w < MIN_TAP || c.h < MIN_TAP);
    if (small.length) {
      out.push({ principle: "pleasant", text: `${small.length} control${small.length === 1 ? " is" : "s are"} smaller than ${MIN_TAP}px, hard to hit with a finger: ${small.slice(0, 8).map((c) => `${c.ref} "${c.name || c.role}" ${c.w}×${c.h}`).join(", ")}.` });
    }
  }
  if (seen.overflowX) out.push({ principle: "pleasant", text: `The page is wider than the ${device} screen: it scrolls sideways.` });
  const told = seen.texts.filter((t) => INSTRUCTION.test(t));
  if (told.length) {
    out.push({ principle: "only-needed", text: `Text that reads as a standing instruction or empty state: ${told.slice(0, 4).map((t) => `"${ellipsize(t, 80)}"`).join(", ")}. The work should show what to do, not a sentence.` });
  }
  const leaks = [...seen.texts, ...seen.controls.map((c) => c.name)].filter((t) => PLUMBING.test(t));
  if (leaks.length) {
    out.push({ principle: "only-needed", text: `Plumbing shown to the person (tool names, undefined values or errors as text): ${leaks.slice(0, 4).map((t) => `"${ellipsize(t, 80)}"`).join(", ")}.` });
  }
  if (errors.length) out.push({ principle: "errors", text: `${errors.length} error${errors.length === 1 ? "" : "s"} since the last look: ${errors.slice(0, 5).map((e) => ellipsize(e, 160)).join(" | ")}` });
  return out;
}

async function look(d: Drive, label: string, picture = true): Promise<{ text: string; jpeg?: Buffer }> {
  const seen = await see(d);
  const errors = d.errors.splice(0);
  const hints = hintsFor(seen, d.device, errors);
  for (const h of hints) if (h.principle !== "errors") d.hints.set(`${h.principle}:${h.text.slice(0, 60)}`, h);
  const size = DEVICES[d.device];
  const lines = [
    `Autora on a ${d.device} (${size.width}×${size.height}), test chat ${d.chat}. Now at ${d.page.url().replace(d.base, "") || "/"}${seen.title ? ` — "${seen.title}"` : ""}.`,
    "",
    `Controls on screen (${seen.controls.length}; ref role "name" [state] @x,y w×h; act on one by ref):`,
    ...seen.controls.map((c) =>
      `  ${c.ref} ${c.role} "${c.name}"${c.value ? ` ="${c.value}"` : ""}${c.state ? ` [${c.state}]` : ""}${c.disabled ? " [disabled]" : ""}${c.covered ? " [covered]" : ""} @${c.x},${c.y} ${c.w}×${c.h}`),
    "",
    "Words on screen (not on a control):",
    ...(seen.texts.length ? seen.texts.map((t) => `  "${t}"`) : ["  (none)"]),
    "",
    hints.length ? "Hints against the rules (check each against the picture; a hint can be wrong):" : "No automatic hints on this screen; judge it against the rubric yourself.",
    ...hints.map((h) => `  - [${h.principle}] ${h.text}`),
  ];
  let jpeg: Buffer | undefined;
  if (picture) {
    jpeg = await d.page.screenshot({ type: "jpeg", quality: 70, timeout: 8_000 }).catch(() => undefined);
    if (jpeg) {
      d.shots.push({ label: ellipsize(oneLine(label), 60) || `look ${d.shots.length + 1}`, jpeg });
      if (d.shots.length > MAX_SHOTS) d.shots.shift();
    }
  }
  return { text: lines.join("\n"), jpeg };
}

// ---------------------------------------------------------------- targets --

type Target = { locator: Locator; what: string } | { point: [number, number]; what: string };

function targetOf(d: Drive, raw: unknown): Target | string {
  if (raw === undefined || raw === null || raw === "") return "Say which control: ref (from the last look), label, text, selector or at: [x, y].";
  const t = (typeof raw === "string" ? (/^f?\d*e\d+$/.test(raw) ? { ref: raw } : { label: raw }) : raw) as Record<string, unknown>;
  if (Array.isArray(t.at)) {
    const [x, y] = t.at.map(Number);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return "at is [x, y] in pixels on the screen.";
    return { point: [Math.round(x!), Math.round(y!)], what: `the point ${Math.round(x!)},${Math.round(y!)}` };
  }
  if (typeof t.ref === "string") {
    const ref = t.ref.trim();
    const prefix = ref.replace(/\d+$/, "");
    const frame = d.frames.get(prefix);
    const c = d.controls.find((x) => x.ref === ref);
    if (!frame || !c) return `There is no ${ref} in the last look: look again, the screen has changed.`;
    return { locator: frame.locator(`[data-drive-ref="${ref}"]`).first(), what: `${ref} "${c.name || c.role}"` };
  }
  if (typeof t.label === "string" && t.label.trim()) {
    const want = t.label.trim().toLowerCase();
    const c = d.controls.find((x) => x.name.toLowerCase() === want) ?? d.controls.find((x) => x.name.toLowerCase().includes(want));
    if (!c) return `No control named "${t.label}" in the last look. Look again, or use its ref, its text or at: [x, y].`;
    return targetOf(d, { ref: c.ref });
  }
  if (typeof t.text === "string" && t.text.trim()) return { locator: d.page.getByText(t.text.trim()).first(), what: `the words "${t.text.trim()}"` };
  if (typeof t.selector === "string" && t.selector.trim()) return { locator: d.page.locator(t.selector.trim()).first(), what: t.selector.trim() };
  return "Say which control: ref, label, text, selector or at: [x, y].";
}

async function centre(t: Target): Promise<[number, number] | null> {
  if ("point" in t) return t.point;
  const box = await t.locator.boundingBox({ timeout: ACT_MS }).catch(() => null);
  return box ? [box.x + box.width / 2, box.y + box.height / 2] : null;
}

const KEY = /^(?:[A-Za-z0-9]|F\d{1,2}|Enter|Escape|Tab|Backspace|Delete|Space|Home|End|PageUp|PageDown|Arrow(?:Up|Down|Left|Right)|(?:(?:Control|Shift|Alt|Meta|ControlOrMeta)\+)+[A-Za-z0-9=+\-[\]/.,;']|(?:(?:Control|Shift|Alt|Meta|ControlOrMeta)\+)+(?:Enter|Tab|Backspace|Delete|Arrow(?:Up|Down|Left|Right)|Escape|Space))$/;

// --------------------------------------------------------------- actions --

interface DriveDeps {
  /** The driver's own chat. */
  session: string;
  /** This server's own address, as a browser on the same machine reaches it. */
  base: string;
  cancelled: () => boolean;
}

interface DriveResult { ok: boolean; summary: string; jpeg?: Buffer; preview?: string }

async function settle(d: Drive) {
  await d.page.waitForLoadState("domcontentloaded", { timeout: 3_000 }).catch(() => undefined);
  await d.page.waitForTimeout(SETTLE_MS);
}

async function open(deps: DriveDeps, args: Record<string, any>): Promise<DriveResult> {
  forgetDrive(deps.session);
  const device: Device = isDevice(args.device) ? args.device : "desktop";
  const goal = ellipsize(oneLine(args.goal), 120);
  const at = typeof args.path === "string" && args.path.trim() ? args.path.trim() : "/";
  if (!at.startsWith("/") || at.startsWith("//")) return { ok: false, summary: "path is a path on Autora itself, starting with / (\"/\" for the workspace). A drive does not leave Autora." };
  const size = DEVICES[device];
  const touch = device !== "desktop";
  const held = await holdBrowserContext({ viewport: { width: size.width, height: size.height }, isMobile: device === "phone", hasTouch: touch });
  try {
    const made = await held.context.request.post(`${deps.base}/api/sessions`, { data: { title: `Test drive${goal ? `: ${goal}` : ""}` }, timeout: 10_000 });
    const chat = String((await made.json().catch(() => ({})))?.id ?? "");
    if (!made.ok() || !chat) throw new Error(`Autora did not make a test chat (HTTP ${made.status()}).`);
    driveChats.add(chat);
    const page = await held.context.newPage();
    const d: Drive = {
      owner: deps.session, chat, base: deps.base, device, goal, context: held.context, page, close: held.close,
      frames: new Map(), controls: [], errors: [], shots: [], hints: new Map(), log: [], started: new Date(), idle: null,
    };
    page.on("pageerror", (e) => d.errors.push(`page error: ${e.message}`));
    page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) d.errors.push(`console: ${m.text()}`); });
    page.on("response", (r) => { if (r.status() >= 500 && r.url().startsWith(deps.base)) d.errors.push(`HTTP ${r.status()} from ${r.url().replace(deps.base, "")}`); });
    drives.set(deps.session, d);
    keepAlive(d);
    const url = `${deps.base}${at}${at.includes("?") ? "&" : "?"}session=${encodeURIComponent(chat)}`;
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30_000 });
    await page.waitForSelector(COMPOSER, { timeout: 20_000 }).catch(() => undefined);
    await page.waitForTimeout(800);
    note(d, "open", `${device} ${at}${goal ? ` to ${goal}` : ""}`, true);
    const l = await look(d, "opened");
    return {
      ok: true,
      summary:
        `Opened Autora as a person sees it, in a test chat of its own (${chat}). This is the real install: settings, keys, files and ` +
        "deletions are real, so change or delete nothing unless the test is about it and the person agreed, and send messages only in " +
        "the test chat (the chat action). Do the task the way a person would, by looking and acting; judge every screen against the " +
        `rubric, and note each finding as you go. End with report.\n\nRubric:\n${rubricText()}\n\n${l.text}`,
      jpeg: l.jpeg,
      preview: `test drive opened on a ${device}`,
    };
  } catch (err) {
    forgetDrive(deps.session);
    await held.close();
    return { ok: false, summary: `Could not open the drive: ${(err as Error)?.message ?? err}` };
  }
}

async function act(d: Drive, action: string, args: Record<string, any>): Promise<DriveResult> {
  const touch = d.device !== "desktop";
  let did = "";
  switch (action) {
    case "click": case "tap": case "double_click": case "right_click": case "hover": {
      const t = targetOf(d, args.target);
      if (typeof t === "string") return { ok: false, summary: t };
      const count = action === "double_click" ? 2 : 1;
      const button = action === "right_click" ? "right" : "left";
      if ("point" in t) {
        const [x, y] = t.point;
        if (action === "hover") await d.page.mouse.move(x, y);
        else if (touch && count === 1 && button === "left") await d.page.touchscreen.tap(x, y);
        else await d.page.mouse.click(x, y, { clickCount: count, button });
      } else if (action === "hover") await t.locator.hover({ timeout: ACT_MS });
      else if (touch && count === 1 && button === "left") await t.locator.tap({ timeout: ACT_MS });
      else if (count === 2) await t.locator.dblclick({ timeout: ACT_MS });
      else await t.locator.click({ timeout: ACT_MS, button });
      did = `${action.replace("_", " ")} ${t.what}`;
      break;
    }
    case "type": {
      const text = String(args.text ?? "");
      if (!text && !args.clear) return { ok: false, summary: "type needs text." };
      if (args.target !== undefined) {
        const t = targetOf(d, args.target);
        if (typeof t === "string") return { ok: false, summary: t };
        if ("point" in t) await d.page.mouse.click(t.point[0], t.point[1]);
        else await t.locator.click({ timeout: ACT_MS });
        if (args.clear) {
          await d.page.keyboard.press("ControlOrMeta+a");
          await d.page.keyboard.press("Backspace");
        }
        did = `typed into ${t.what}`;
      } else did = "typed";
      if (text) await d.page.keyboard.type(text.slice(0, 4_000), { delay: 12 });
      if (args.submit) await d.page.keyboard.press("Enter");
      did += ` "${ellipsize(text, 60)}"${args.submit ? " and pressed Enter" : ""}`;
      break;
    }
    case "press": {
      const key = String(args.key ?? "").trim();
      if (!KEY.test(key)) return { ok: false, summary: `"${key}" is not a key. Use a letter or digit, Enter, Escape, Tab, Backspace, Delete, Space, an arrow, F1-F12, or a chord like Control+z or ControlOrMeta+s.` };
      await d.page.keyboard.press(key);
      did = `pressed ${key}`;
      break;
    }
    case "scroll": {
      const dy = Number(args.dy ?? 400), dx = Number(args.dx ?? 0);
      if (args.target !== undefined) {
        const t = targetOf(d, args.target);
        if (typeof t === "string") return { ok: false, summary: t };
        const p = await centre(t);
        if (p) await d.page.mouse.move(p[0], p[1]);
      }
      await d.page.mouse.wheel(Number.isFinite(dx) ? dx : 0, Number.isFinite(dy) ? dy : 400);
      did = `scrolled ${dy}`;
      break;
    }
    case "drag": {
      const from = targetOf(d, args.target);
      if (typeof from === "string") return { ok: false, summary: from };
      const to = targetOf(d, args.to);
      if (typeof to === "string") return { ok: false, summary: `to: ${to}` };
      const a = await centre(from), b = await centre(to);
      if (!a || !b) return { ok: false, summary: "Could not find where to drag from or to: look again." };
      await d.page.mouse.move(a[0], a[1]);
      await d.page.mouse.down();
      await d.page.mouse.move(b[0], b[1], { steps: 14 });
      await d.page.mouse.up();
      did = `dragged ${from.what} to ${to.what}`;
      break;
    }
    case "wait": {
      if (typeof args.for === "string" && args.for.trim()) {
        const seen = await d.page.getByText(args.for.trim()).first().waitFor({ timeout: Math.min(Number(args.ms) || 10_000, 30_000) }).then(() => true, () => false);
        did = seen ? `waited for "${args.for.trim()}"` : `"${args.for.trim()}" did not appear`;
        if (!seen) { note(d, "wait", did, false); const l = await look(d, did); return { ok: false, summary: `${did}.\n\n${l.text}`, jpeg: l.jpeg }; }
      } else {
        await d.page.waitForTimeout(Math.min(Math.max(Number(args.ms) || 1_000, 0), 10_000));
        did = "waited";
      }
      break;
    }
    case "back": await d.page.goBack({ timeout: 10_000 }).catch(() => undefined); did = "went back"; break;
    case "reload": await d.page.reload({ timeout: 20_000 }); did = "reloaded"; break;
    default: return { ok: false, summary: `Unknown action ${action}.` };
  }
  await settle(d);
  note(d, action, did, true);
  if (args.look === false) return { ok: true, summary: `Done: ${did}.`, preview: did };
  const l = await look(d, did);
  return { ok: true, summary: `Done: ${did}.\n\n${l.text}`, jpeg: l.jpeg, preview: did };
}

/** Send the test chat a message as the person, and wait for the agent's reply. */
async function chat(d: Drive, deps: DriveDeps, args: Record<string, any>): Promise<DriveResult> {
  const text = String(args.text ?? "").trim();
  if (!text) return { ok: false, summary: "chat needs text: what the person would say." };
  if (!d.page.url().includes(`session=${encodeURIComponent(d.chat)}`)) {
    return { ok: false, summary: "The page is not on the test chat, and a drive only ever speaks in its own chat. Use open again, or go back to it." };
  }
  const events = async () => {
    const r = await d.context.request.get(`${d.base}/api/sessions/${encodeURIComponent(d.chat)}/events`, { timeout: 10_000 });
    return r.ok() ? ((await r.json()) as Array<{ seq: number; kind: string; payload?: any }>) : [];
  };
  const before = (await events()).reduce((m, e) => Math.max(m, e.seq), 0);
  const box = d.page.locator(COMPOSER).first();
  if (d.device === "desktop") await box.click({ timeout: ACT_MS }); else await box.tap({ timeout: ACT_MS });
  await d.page.keyboard.type(text.slice(0, 4_000), { delay: 8 });
  /* Sent the way a person sends it: with the arrow. On a touch keyboard Enter is a new line (src/App.tsx). */
  const send = d.page.locator('button[aria-label="Send"]').first();
  if (await send.isVisible().catch(() => false)) {
    if (d.device === "desktop") await send.click({ timeout: ACT_MS }); else await send.tap({ timeout: ACT_MS });
  } else await d.page.keyboard.press("Enter");
  const until = Date.now() + Math.min(Math.max(Number(args.wait_s) || 120, 5), MAX_CHAT_WAIT_S) * 1_000;
  let reply = "", done = false, started = false, tools: string[] = [];
  while (Date.now() < until && !deps.cancelled()) {
    await d.page.waitForTimeout(1_000);
    const fresh = (await events().catch(() => [])).filter((e) => e.seq > before);
    started ||= fresh.some((e) => e.kind === "turn.user");
    reply = fresh.filter((e) => e.kind === "turn.agent.text" && !e.payload?.local).map((e) => String(e.payload?.text ?? "")).join("");
    tools = fresh.filter((e) => e.kind === "tool.call").map((e) => String(e.payload?.name ?? e.payload?.tool ?? "?"));
    if (fresh.some((e) => e.kind === "turn.agent.done")) { done = true; break; }
  }
  await settle(d);
  note(d, "chat", `said "${ellipsize(text, 80)}"${done ? "" : " (still working)"}`, started);
  const l = await look(d, `after "${ellipsize(text, 40)}"`);
  const head = !started
    ? "The message did not reach the chat (no turn started): the composer did not send it."
    : `${done ? "The agent finished." : "The agent is still working (wait, then look or chat again)."}${tools.length ? ` It used: ${[...new Set(tools)].join(", ")}.` : ""}\nIts reply:\n${ellipsize(reply.trim(), 4_000) || "(no words)"}`;
  return { ok: started, summary: `${head}\n\n${l.text}`, jpeg: l.jpeg, preview: `said: ${ellipsize(text, 60)}` };
}

async function close(d: Drive, args: Record<string, any>): Promise<DriveResult> {
  const keep = args.keep === true;
  if (!keep) {
    const at = `${d.base}/api/sessions/${encodeURIComponent(d.chat)}`;
    await d.context.request.post(`${at}/interrupt`, { timeout: 5_000 }).catch(() => undefined);
    await d.context.request.delete(at, { timeout: 10_000 }).catch(() => undefined);
    driveChats.delete(d.chat);
  }
  forgetDrive(d.owner);
  return { ok: true, summary: keep ? `Closed the drive; the test chat ${d.chat} is kept for the person to look at.` : "Closed the drive and deleted its test chat.", preview: "test drive closed" };
}

/** One action of the `autora_drive` tool, except `report` (`writeReport`). */
export async function runDrive(deps: DriveDeps, args: Record<string, any>): Promise<DriveResult> {
  const action = String(args.action ?? "").trim().toLowerCase();
  if (isDriveChat(deps.session)) return { ok: false, summary: "This is a test drive's own chat: it cannot start a drive of its own." };
  if (action === "open") return open(deps, args);
  const d = drives.get(deps.session);
  if (!d) return { ok: false, summary: "No drive is open in this chat. Start one with action open." };
  keepAlive(d);
  try {
    if (action === "look") {
      const l = await look(d, String(args.note ?? "look"));
      return { ok: true, summary: l.text, jpeg: l.jpeg, preview: "looked" };
    }
    if (action === "chat") return await chat(d, deps, args);
    if (action === "close") return await close(d, args);
    return await act(d, action, args);
  } catch (err) {
    const msg = oneLine((err as Error)?.message ?? err).replace(/=+ logs =+.*$/, "");
    note(d, action, `failed: ${msg}`, false);
    const l = await look(d, `${action} failed`).catch(() => null);
    return {
      ok: false,
      summary: `${action} did not work: ${ellipsize(msg, 400)}. If a person would hit this too, it is a finding.${l ? `\n\n${l.text}` : ""}`,
      jpeg: l?.jpeg,
    };
  }
}

// ---------------------------------------------------------------- report --

interface ReportFinding {
  title: string; principle: string; severity: string; where: string; happened: string; evidence?: string; suggestion: string; area?: string;
}

const SEVERITY_ORDER: Record<string, number> = { high: 0, medium: 1, low: 2 };

/** The findings as given, checked: each says which rule it breaks and what to change. */
export function checkFindings(raw: unknown): { findings: ReportFinding[]; error?: string } {
  if (!Array.isArray(raw)) return { findings: [], error: "findings is a list (it may be empty when nothing is wrong)." };
  const out: ReportFinding[] = [];
  for (const [i, f] of raw.slice(0, 40).entries()) {
    const o = (f ?? {}) as Record<string, unknown>;
    const at = `finding ${i + 1}`;
    const title = oneLine(o.title), happened = String(o.happened ?? "").trim(), suggestion = String(o.suggestion ?? "").trim();
    if (!title || !happened || !suggestion) return { findings: [], error: `${at} needs title, happened and suggestion.` };
    const principle = oneLine(o.principle);
    if (!PRINCIPLES.has(principle)) return { findings: [], error: `${at}: principle is one of ${[...PRINCIPLES].join(", ")}.` };
    const severity = ["low", "medium", "high"].includes(String(o.severity)) ? String(o.severity) : "medium";
    out.push({
      title, principle, severity, where: oneLine(o.where) || "Autora", happened, suggestion,
      ...(o.evidence ? { evidence: String(o.evidence) } : {}), ...(o.area ? { area: String(o.area) } : {}),
    });
  }
  out.sort((a, b) => SEVERITY_ORDER[a.severity]! - SEVERITY_ORDER[b.severity]!);
  return { findings: out };
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48) || "drive";

interface ReportPlaces {
  improvements: string;
  reports: string;
  pictures: string;
  origin: { by: string; model: string; version: string };
  redact: (t: string) => string;
  now?: Date;
}

/**
 * Write the drive down: each finding into the improvements log, and the whole drive (findings, what works, the steps, the
 * hints, a brief for whoever fixes it) as one report. Pictures stay in the install's own folder, not in the checkout.
 */
export function writeReport(session: string, args: Record<string, any>, at: ReportPlaces): { ok: boolean; summary: string; file?: string } {
  const checked = checkFindings(args.findings ?? []);
  if (checked.error) return { ok: false, summary: checked.error };
  const now = at.now ?? new Date();
  const day = now.toISOString().slice(0, 10);
  const d = drives.get(session);
  const title = oneLine(args.title) || d?.goal || "Test drive";
  const name = `${day}-${slug(title)}-${now.getTime().toString(36).slice(-4)}`;
  const audience = ["self", "ai", "person"].includes(String(args.audience)) ? String(args.audience) : "ai";
  const r = at.redact;

  const filed = checked.findings.map((f) => {
    const rec = recordFinding(at.improvements, {
      title: f.title,
      happened: `[${f.principle}] ${f.where}: ${f.happened}`,
      evidence: f.evidence, suggestion: f.suggestion, area: f.area ?? "ui", severity: f.severity,
    }, at.origin, r, now);
    return { ...f, entry: rec.file, again: rec.result === "again" };
  });

  let pictures: string[] = [];
  if (d?.shots.length) {
    const dir = path.join(at.pictures, name);
    fs.mkdirSync(dir, { recursive: true });
    pictures = d.shots.map((s, i) => {
      const file = path.join(dir, `${String(i + 1).padStart(2, "0")}-${slug(s.label)}.jpg`);
      fs.writeFileSync(file, s.jpeg);
      return file;
    });
  }

  const nameOf = (id: string) => RUBRIC.find((x) => x.id === id)?.name ?? id;
  const strengths = (Array.isArray(args.strengths) ? args.strengths : []).map((s: unknown) => oneLine(s)).filter(Boolean).slice(0, 20);
  const brief = audience === "person" ? [] : [
    `## Brief for ${audience === "self" ? "the next session of this agent" : "the agent who takes this"}`,
    "",
    "You are working on Autora (read `CLAUDE.md` first: the release bump, `npm run check`, the handbook rule for UI changes).",
    `A test drive used Autora as a person would${d ? ` on a ${d.device}` : ""} and found the problems below, judged against the rubric.`,
    "Take them in order (most severe first). For each: set its improvements entry to `taking-it`, reproduce it, fix it with a",
    "test that failed before, then drive Autora again with `autora_drive` to see it fixed, and set the entry `done` with a line",
    "on what changed. A finding is a report to weigh, not an order: if one is wrong, mark it `wontfix` and say why.",
    "",
  ];
  const md = [
    `# Test drive: ${r(title)}`,
    "",
    `${day} · Autora ${at.origin.version || "?"} · ${r(at.origin.model) || "?"} · by ${r(at.origin.by)}${d ? ` · ${d.device} · ${d.log.length} steps` : ""}`,
    "",
    "## Summary",
    "",
    r(String(args.summary ?? "").trim()) || "(no summary given)",
    "",
    ...brief,
    `## Findings (${filed.length})`,
    "",
    ...(filed.length ? filed.flatMap((f, i) => [
      `### ${i + 1}. ${r(f.title)}`,
      "",
      `**${f.severity}** · ${nameOf(f.principle)} · ${r(f.where)} · improvements entry \`${f.entry}\`${f.again ? " (seen before)" : ""}`,
      "",
      `**What happened.** ${r(f.happened)}`,
      "",
      ...(f.evidence ? ["**Evidence.**", "", "```text", r(f.evidence).replace(/```/g, "'''"), "```", ""] : []),
      `**What to change.** ${r(f.suggestion)}`,
      "",
    ]) : ["Nothing to fix was found.", ""]),
    ...(strengths.length ? ["## What works", "", ...strengths.map((s: string) => `- ${r(s)}`), ""] : []),
    "## The rubric",
    "",
    rubricText(),
    "",
    ...(d?.log.length ? ["## Steps", "", ...d.log.map((s) => `- ${s.at} ${s.ok ? "" : "✗ "}${s.action}: ${r(s.detail)}`), ""] : []),
    ...(d?.hints.size ? ["## Automatic hints seen", "", ...[...d.hints.values()].map((h) => `- [${h.principle}] ${r(h.text)}`), ""] : []),
    ...(pictures.length ? ["## Pictures", "", `In this install's own folder, not the repository: ${path.dirname(pictures[0]!)}`, ""] : []),
  ].join("\n");

  fs.mkdirSync(at.reports, { recursive: true });
  const file = path.join(at.reports, `${name}.md`);
  fs.writeFileSync(file, md);
  return {
    ok: true,
    file,
    summary:
      `Wrote the report to ${file}${filed.length ? ` and ${filed.length} finding${filed.length === 1 ? "" : "s"} to the improvements log (${filed.map((f) => f.entry).join(", ")})` : ""}. ` +
      "Written, not committed. Now tell the person in a few lines: what you tested, the worst findings, and where the report is; " +
      "offer to fix them now or leave the brief for another agent. Close the drive when you are done with it.",
  };
}
