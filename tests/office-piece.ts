/**
 * A document, a workbook or a deck open in its real editor on the canvas, worked with a real mouse: for the browser tests of the office
 * menus (office/shim/). The editor's frame is drawn at the canvas's scale, so every spot in it is turned into one of the page first.
 */
import fs from "node:fs";
import { chromium, type Browser, type BrowserContextOptions, type CDPSession, type Frame, type Page } from "playwright-core";
import { CHROME, GPU_ARGS } from "./chrome";
import { sleep, startApp, type App } from "./e2e-harness";

export async function until(what: string, fn: () => Promise<boolean>, ms = 10_000): Promise<void> {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn().catch(() => false)) return; await sleep(80); }
  throw new Error(`timed out waiting for ${what}`);
}

export interface Spot { x: number; y: number }
type Kind = "docx" | "xlsx" | "pptx";

/** One test file's app and browser, and its count of what passed. `body` gets both; without a browser or the editors built, it is skipped.
    `gpu` for a file that also shows a picture, which is drawn with WebGL: a browser with no graphics chip has none unless told. */
export async function officeTests(body: (t: { app: App; browser: Browser; test: (name: string, fn: () => Promise<void>) => Promise<void> }) => Promise<void>, { gpu = false }: { gpu?: boolean } = {}): Promise<void> {
  if (!fs.existsSync(CHROME)) { console.log("  skip  no browser here"); process.exit(0); }
  if (!["docs", "slides", "sheets"].every((a) => fs.existsSync(`dist/office/web/${a}/index.html`)) || !fs.existsSync("dist/index.html")) { console.log("  skip  the app or the Office editors are not built"); process.exit(0); }
  let passed = 0;
  const failed: string[] = [];
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: CHROME, args: gpu ? GPU_ARGS : [] });
  try {
    await body({ app, browser, test: async (name, fn) => {
      try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { failed.push(name); console.error(`  FAIL ${name}\n`, err); }
    } });
  } finally {
    await browser.close();
    await app.stop();
  }
  console.log(`\n${passed} passed${failed.length ? `, ${failed.length} FAILED: ${failed.join("; ")}` : ""}`);
  process.exit(failed.length ? 1 : 0);
}

export class OfficePiece {
  constructor(readonly session: string, readonly page: Page, readonly frame: Frame, readonly phone = false, readonly at = ".office-window iframe") {}

  /** Where a spot of the editor's page is on the screen. */
  async onScreen(at: Spot): Promise<Spot> {
    const f = (await this.page.locator(this.at).first().boundingBox())!;
    const k = f.width / (await this.frame.evaluate(() => window.innerWidth));
    return { x: f.x + at.x * k, y: f.y + at.y * k };
  }
  /** Moves the mouse there, as a hand does, and says where that is on the screen. */
  async point(at: Spot): Promise<Spot> {
    const to = await this.onScreen(at);
    await this.page.mouse.move(to.x, to.y, { steps: 4 });
    return to;
  }
  async press(at: Spot, button: "left" | "right" = "left", keys: { shift?: boolean } = {}): Promise<void> {
    await this.point(at);
    await sleep(60);
    if (keys.shift) await this.page.keyboard.down("Shift");
    await this.page.mouse.down({ button }); await sleep(30); await this.page.mouse.up({ button });
    if (keys.shift) await this.page.keyboard.up("Shift");
  }
  /** The middle of the first thing that answers `sel` (and starts with `words`), seen and within reach: nothing lies in front of it. */
  spot(sel: string, words = ""): Promise<Spot | null> {
    return this.frame.evaluate(([q, w]) => {
      for (const el of document.querySelectorAll(q!)) {
        const r = el.getBoundingClientRect();
        if (r.width < 4 || r.height < 4 || !el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
        if (w && !(el.textContent || "").trim().toLowerCase().startsWith(w.toLowerCase())) continue;
        const x = r.x + r.width / 2, y = r.y + r.height / 2, top = document.elementFromPoint(x, y);
        if (top && (el.contains(top) || top.contains(el))) return { x, y };
      }
      return null;
    }, [sel, words]);
  }
  async click(what: string, sel: string, words = ""): Promise<void> {
    // In reach, and no longer moving: a panel of the menu lands where there is room for it a moment after it opens,
    // and a phone's frame has the menu's room, or gives it back, a moment after that.
    let at: Spot | null = null, last = "", rest = 0;
    await until(`${what} to be there to press`, async () => { at = await this.spot(sel, words); const now = JSON.stringify(at); rest = at && now === last ? rest + 1 : 0; last = now; return rest >= (this.phone ? 4 : 1); }, 6_000);
    await (this.phone ? this.tap(at!) : this.press(at!));
  }

  /* ---- a finger, on a phone */
  /** A finger put down and lifted, `held` for as long as it stays (a long press opens the menu), moved to `to` on the way. It goes at its own
      speed, as a real one does: it does not wait for an editor that is busy to have heard of it. */
  async tap(at: Spot, held = 40, to?: Spot): Promise<void> {
    this.touch ??= await this.page.context().newCDPSession(this.page);
    const send = async (type: "touchStart" | "touchMove" | "touchEnd", p?: Spot) => this.touch!.send("Input.dispatchTouchEvent", { type, touchPoints: p ? [{ x: p.x, y: p.y, radiusX: 4, radiusY: 4, force: 1, id: 1 }] : [] });
    const from = await this.onScreen(at);
    const down = send("touchStart", from);
    await sleep(held);
    if (to) { const end = await this.onScreen(to); for (let i = 1; i <= 6; i++) { await send("touchMove", { x: from.x + ((end.x - from.x) * i) / 6, y: from.y + ((end.y - from.y) * i) / 6 }); await sleep(20); } }
    await Promise.all([down, send("touchEnd")]);
  }
  private touch: CDPSession | null = null;

  /* ---- the right-click menu */
  menuUp = (): Promise<boolean> => this.frame.evaluate(() => !!document.querySelector("#autora-pmenu .pm-panel"));
  async menu(at: Spot): Promise<void> {
    await (this.phone ? this.tap(at, 900) : this.press(at, "right"));
    await until("the menu", this.menuUp, 5_000);
    // On a phone it folds an open conversation as it comes, and goes down with the foot of the frame.
    if (this.phone) { let was = ""; await until("the menu to be at rest", async () => { await sleep(150); const now = await this.frame.evaluate(() => { const r = document.querySelector("#autora-pmenu .pm-panel")?.getBoundingClientRect(); return `${r?.top} ${r?.height}`; }), still = now === was; was = now; return still; }, 5_000); }
  }
  /** Opens a group from the root: `group("Page", "View")` is All commands, Page, View. Autora is at the root itself, and on a phone every group is under More. */
  async group(...path: string[]): Promise<void> {
    // A phone's first level is a bar, and the groups are under More (S-F2b).
    if (this.phone && await this.frame.evaluate(() => !!document.querySelector('#autora-pmenu .pm-panel[data-depth="0"]:not(.is-more)'))) await this.click("More", "#autora-pmenu .pm-to-more");
    for (const [depth, name] of (this.phone || path[0] === "Autora" ? path : ["All commands", ...path]).entries()) {
      const row = `#autora-pmenu .pm-panel[data-depth="${depth}"] .pm-row > [data-group="${name}"]`;
      if (await this.frame.evaluate((q) => !!document.querySelector(`${q}.open`), row)) continue;
      await this.frame.evaluate((q) => document.querySelector(q)?.scrollIntoView({ block: "nearest" }), row);
      await this.click(`the group ${name}`, row);
      await this.frame.waitForSelector(`#autora-pmenu .pm-panel[data-depth="${depth + 1}"]`, { timeout: 3_000 });
    }
  }
  /** Presses an entry of the group opened last, or, with nothing opened, one of the quick icons. */
  async entry(id: string): Promise<void> {
    const deepest = await this.frame.evaluate(() => document.querySelectorAll("#autora-pmenu .pm-panel").length - 1);
    const sel = deepest ? `#autora-pmenu .pm-panel[data-depth="${deepest}"] [data-entry="${id}"]` : `#autora-pmenu .pm-icons [data-entry="${id}"]`;
    await this.frame.evaluate((q) => document.querySelector(q)?.scrollIntoView({ block: "nearest" }), sel);
    await this.click(`the entry ${id}`, sel);
  }
  /** A right-click at `at`, the way through the groups, and one entry: choose(at, "Rows & columns", "delrow"). */
  async choose(at: Spot, ...path: string[]): Promise<void> {
    const id = path.pop()!;
    await this.menu(at);
    if (path.length) await this.group(...path);
    await this.entry(id);
  }
  /** What the menu shows now: the quick icons, and the groups and entries of its deepest panel. */
  shown(): Promise<{ icons: string[]; groups: string[]; entries: string[]; pressed: string[] }> {
    return this.frame.evaluate(() => {
      const panels = document.querySelectorAll<HTMLElement>("#autora-pmenu .pm-panel"), last = panels[panels.length - 1];
      const names = (root: ParentNode | undefined, q: string) => [...(root?.querySelectorAll<HTMLElement>(q) ?? [])].map((b) => b.dataset.group ?? b.dataset.entry!);
      return { icons: names(document, "#autora-pmenu .pm-icons [data-entry]"), groups: names(last, ".pm-row > .pm-group[data-group]"),
        entries: names(last, ".pm-row > [data-entry]"), pressed: names(document, "#autora-pmenu [data-entry][aria-pressed='true']") };
    });
  }
  async closeMenu(): Promise<void> {
    for (let i = 0; i < 6 && (await this.menuUp()); i++) { await this.page.keyboard.press("Escape"); await sleep(60); }
  }

  /* ---- places in the work */
  /** In the words of the `i`th paragraph of a document. */
  line(i: number): Promise<Spot> {
    return this.frame.evaluate((n) => { const r = document.querySelectorAll(".ProseMirror p")[n]!.getBoundingClientRect(); return { x: r.x + 30, y: r.y + r.height / 2 }; }, i);
  }
  /** The middle of a cell of the sheet that shows ("B3"), of a row's number ("3") or of a column's letter ("B"). */
  async cell(name: string): Promise<Spot> {
    const [col, row] = [/^[A-Z]+/.exec(name)?.[0], /\d+$/.exec(name)?.[0]];
    const r = await this.sheet<{ x: number; y: number; width: number; height: number }>(`const r = s.getRange("${col ?? "A"}${row ?? "1"}").getCellRect(); return { x: r.x, y: r.y, width: r.width, height: r.height };`);
    const g = await this.frame.evaluate(() => { const b = document.querySelector("canvas[id^='univer-sheet-main-canvas']")!.getBoundingClientRect(); return { x: b.x, y: b.y }; });
    return { x: col ? r.x + r.width / 2 : g.x + 20, y: row ? r.y + r.height / 2 : g.y + 10 };
  }
  /** Asks the spreadsheet editor about its workbook: `ask` is the body of a function of the sheet that shows (`s`) and the workbook (`b`). */
  sheet<T>(ask: string): Promise<T> {
    return this.frame.evaluate((body) => {
      const b = (window as unknown as { __genofficeDebug: { univerAPI: { getActiveWorkbook(): { getActiveSheet(): unknown } } } }).__genofficeDebug.univerAPI.getActiveWorkbook();
      return new Function("b", "s", body)(b, b.getActiveSheet()) as unknown;
    }, ask) as Promise<T>;
  }
  /** A place on the open slide, in its own 1280 by 720: the canvas has a margin round the slide, the same on its four sides. */
  slide(x: number, y: number): Promise<Spot> {
    return this.frame.evaluate(([px, py]) => { const r = document.querySelector(".stage-wrap canvas")!.getBoundingClientRect(), m = (16 * r.height - 9 * r.width) / 14; return { x: r.x + m + ((r.width - 2 * m) * px!) / 1280, y: r.y + m + ((r.height - 2 * m) * py!) / 720 }; }, [x, y]);
  }
}

/** A phone, held upright. One pixel to a pixel: more than that is not told to a frame with no origin of its own, which then takes its room for half. */
export const PHONE: BrowserContextOptions = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 };

/** Makes a file with the scripted model (`args` of office_create, then `edits`, ops of office_edit) and opens its chat on a page of its own. */
export async function openOffice(app: App, browser: Browser, type: Kind, args: Record<string, unknown>, { edits = [], look = { viewport: { width: 1440, height: 900 } } }: { edits?: Record<string, unknown>[]; look?: BrowserContextOptions } = {}): Promise<OfficePiece> {
  const session = await app.newSession(type, "build");
  const steps = [{ tools: [{ name: "office_create", args: { type, name: "things", ...args } }] }, ...(edits.length ? [{ tools: [{ name: "office_edit", args: { file: `things.${type}`, ops: edits } }] }] : [])];
  app.decide = (req) => /You check one action/.test(req.system) ? { text: '{"destructive": false, "requested": true}' }
    : req.tools.length === 0 ? { text: "SKIP" } : steps.shift() ?? { text: "Done." };
  await app.turn(session, "go", 120_000);
  app.decide = null;
  const page = await (await browser.newContext(look)).newPage();
  // The runner's compiler marks a function that has a name with a helper, which the page needs too when that function is run in it.
  // The spreadsheet editor gives a page that asks for it the workbook it holds (`sheetOf`).
  await page.addInitScript("window.__name = (f) => f; window.__genofficeDebugHooks = true;");
  await page.goto(`${app.base}/?session=${session}`);
  // A phone shows the pages as pictures first; a tap on one opens the editor.
  if (look.isMobile) { await page.waitForSelector(".office-window .office-page img", { timeout: 60_000 }); await page.tap(".office-window .office-page"); }
  let frame: Frame | undefined;
  await until("the editor's frame", async () => !!(frame = page.frames().find((f) => f.url().includes("/office-app/"))), 40_000);
  await frame!.waitForSelector("html[data-rail-scanned]", { state: "attached", timeout: 60_000 });
  await frame!.waitForSelector(type === "docx" ? ".ProseMirror p" : type === "pptx" ? ".stage-wrap canvas" : "canvas[id^='univer-sheet-main-canvas']", { timeout: 40_000, state: "attached" });
  await sleep(600);
  return new OfficePiece(session, page, frame!, !!look.isMobile);
}
