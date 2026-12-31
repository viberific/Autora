/**
 * The editors in their frames wear Autora's theme (docs/DESIGN.md; src/lib/frameTheme.ts): Documents, Sheets, Slides and
 * PDF are sandboxed frames that cannot read the page's tokens, so the page tells them, on load and when the theme changes.
 * What is checked is what a person sees: the accent each frame really has, and how light the room around the work is.
 *
 * The page is dark by night and light by day (lib/theme.ts), so an editor that is only ever dark is a black box on a
 * light canvas half the time. A document's and a PDF's page follows it too (S-W1a; tests/ui-dark-pages.test.ts has the page itself).
 *
 * Needs the app and the editors built; each editor that is not built is left out.
 *
 *   npx tsx tests/ui-editor-theme.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium, type Frame, type Page } from "playwright-core";
import { officeMenuPick, sleep, startApp } from "./e2e-harness";
import { CHROME } from "./chrome";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}
async function until(what: string, fn: () => Promise<boolean>, ms = 20_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn().catch(() => false)) return; await sleep(150); }
  throw new Error(`timed out waiting for ${what}`);
}

/** A small one-page PDF, written by hand: enough for the editor to show a page in its room. */
const PDF = (() => {
  const parts = ["%PDF-1.4\n"]; const at: number[] = [];
  const add = (s: string) => { at.push(parts.join("").length); parts.push(s); };
  add("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
  add("2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n");
  add("3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >>\nendobj\n");
  const start = parts.join("").length;
  parts.push(`xref\n0 4\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size 4 /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`);
  return Buffer.from(parts.join(""), "latin1");
})();

interface Editor { name: string; mode: string; frame: string; built: string }
const EDITORS: Editor[] = [
  { name: "Documents", mode: "pages", frame: "/office-app/docs/", built: "dist/office/web/docs/index.html" },
  { name: "Sheets", mode: "sheets", frame: "/office-app/sheets/", built: "dist/office/web/sheets/index.html" },
  { name: "Slides", mode: "slides", frame: "/office-app/slides/", built: "dist/office/web/slides/index.html" },
  { name: "PDF", mode: "pdf", frame: "/spectra-editor/", built: "dist/spectra-editor/index.html" },
];

async function main() {
  if (!CHROME || !fs.existsSync(CHROME)) { console.log("  skip  no browser here"); return; }
  if (!fs.existsSync("dist/index.html")) { console.log("  skip  no build (npm run build)"); return; }
  const editors = EDITORS.filter((e) => fs.existsSync(e.built));
  if (!editors.length) { console.log("  skip  no editor is built"); return; }
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: CHROME, args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  try {
    const s = await app.newSession("Theme", "build");
    for (const kind of ["docx", "xlsx", "pptx"]) {
      if (editors.some((e) => e.mode === ({ docx: "pages", xlsx: "sheets", pptx: "slides" } as Record<string, string>)[kind])) await app.api("POST", `/api/sessions/${s}/new`, { kind });
    }
    if (editors.some((e) => e.mode === "pdf")) {
      const res = await fetch(`${app.base}/api/panacea/${s}/import?name=page.pdf`, { method: "POST", headers: { "Content-Type": "application/pdf" }, body: PDF });
      assert.ok(res.ok, `the PDF was not taken: ${res.status} ${await res.text()}`);
    }
    const page: Page = await (await browser.newContext({ viewport: { width: 1920, height: 1000 } })).newPage();
    const theme = (mode: "dark" | "light") => page.locator(`.mode-switch button[aria-label="${mode === "dark" ? "Dark" : "Light"}"]`).click();
    const token = (name: string) => page.evaluate((n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), name);
    const frameOf = (e: Editor): Frame | undefined => page.frames().find((f) => f !== page.mainFrame() && f.url().includes(e.frame));
    const inFrame = (e: Editor, name: string) => frameOf(e)!.evaluate((n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), name);
    /** Bring a piece into view as a person does, with its icon in the canvas's dock. */
    const goTo = async (e: Editor) => { await page.locator(`.pw-jump-dock [data-jump="engine:${e.mode}"]`).click(); await sleep(500); };
    /** A document is its paper, as wide as its piece (S-W1), so it has a room to look at only where the piece is wider than a page grows:
     *  maximised on a wide screen, and then given back its size. */
    const wide = async (e: Editor, look: () => Promise<void>) => {
      if (e.mode !== "pages") return look();
      const width = () => page.locator('.pw-engine[data-work="engine:pages"] iframe').evaluate((f) => (f as HTMLElement).offsetWidth);
      const was = await width();
      await officeMenuPick(frameOf(e)!, "@max");
      await until("the document maximised", async () => (await width()) > 1150);
      await sleep(400);
      await look();
      await officeMenuPick(frameOf(e)!, "@max");
      await until("the document as it was", async () => (await width()) === was);
    };
    /** How light a piece is on screen, 0 to 1, by the median of its pixels in a band down its left and right edges (the room,
     *  not the paper in the middle), or over the whole piece for a sheet, whose grid is all there is. */
    const lightness = async (e: Editor, whole: boolean) => {
      const png = (await page.locator(`.pw-engine[data-work="engine:${e.mode}"] iframe`).screenshot()).toString("base64");
      return page.evaluate(async ([b64, all]) => {
        const img = new Image(); img.src = `data:image/png;base64,${b64}`; await img.decode();
        const c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
        const g = c.getContext("2d")!; g.drawImage(img, 0, 0);
        const d = g.getImageData(0, 0, c.width, c.height).data; const ls: number[] = [];
        for (let y = Math.round(c.height * 0.3); y < c.height * 0.6; y += 3) for (let x = 0; x < c.width; x += 3) {
          if (!all && x > c.width * 0.06 && x < c.width * 0.94) continue;
          const i = (y * c.width + x) * 4; ls.push((0.2126 * d[i]! + 0.7152 * d[i + 1]! + 0.0722 * d[i + 2]!) / 255);
        }
        ls.sort((a, b) => a - b); return ls[Math.floor(ls.length / 2)]!;
      }, [png, whole] as [string, boolean]);
    };
    const open = async (mode: "dark" | "light") => {
      await page.goto(`${app.base}/?session=${s}`);
      await page.waitForSelector(".pa-board");
      await theme(mode);
      await page.goto(`${app.base}/?session=${s}`);
      for (const e of editors) await until(`${e.name}'s frame`, async () => !!frameOf(e), 40_000);
    };

    await open("dark");
    for (const e of editors) {
      await test(`${e.name} takes Autora's accent as it opens, with no change of theme to prompt it`, async () => {
        const want = await token("--accent");
        await until(`${e.name}'s accent to be ${want}`, async () => (await inFrame(e, "--autora-accent")) === want, 15_000);
      });
    }

    await test("switched to the light theme, every editor is light, while it is open", async () => {
      await theme("light");
      for (const e of editors) {
        await until(`${e.name} to be told it is light`, async () => (await inFrame(e, "--autora-scheme")) === "light", 8_000);
        await goTo(e);
        await wide(e, async () => {
          let was = 0;
          await until(`${e.name} to look light`, async () => (was = await lightness(e, e.mode === "sheets")) > 0.75, 12_000).catch((err: Error) => { throw new Error(`${err.message}: its lightness is ${was.toFixed(2)}`); });
        });
      }
    });

    await test("and back in the dark one, dark, a document's page with it", async () => {
      await theme("dark");
      for (const e of editors) {
        await goTo(e);
        await wide(e, async () => {
          let was = 1;
          await until(`${e.name} to look dark`, async () => (was = await lightness(e, e.mode === "sheets")) < 0.3, 12_000).catch((err: Error) => { throw new Error(`${err.message}: its lightness is ${was.toFixed(2)}`); });
        });
        // And at the size it has, where it is all page: dark too, not a blinding white one.
        if (e.mode === "pages") assert.ok((await lightness(e, true)) < 0.3, "the page is dark in the dark theme");
      }
    });

    await test("opened in the light theme, a frame is not shown until it is light too: no dark flash", async () => {
      /* Every moment a frame could be seen before it had the theme, watched from inside the page as it opens. */
      await page.addInitScript(() => {
        if (window.parent !== window) return;
        const early: string[] = []; (window as unknown as { early: string[] }).early = early;
        const look = () => {
          for (const f of document.querySelectorAll<HTMLElement>(".pdf-frame[data-themed]")) {
            if (f.dataset.themed === "no" && getComputedStyle(f).visibility !== "hidden") early.push(f.getAttribute("src") ?? "a frame");
          }
          requestAnimationFrame(look);
        };
        requestAnimationFrame(look);
      });
      await open("light");
      for (const e of editors) {
        await until(`${e.name} to be shown, light`, async () => (await inFrame(e, "--autora-scheme")) === "light"
          && await page.locator(`.pw-engine[data-work="engine:${e.mode}"] iframe`).evaluate((f) => getComputedStyle(f).visibility === "visible"), 20_000).catch(async (err: Error) => {
          const page_ = await page.evaluate((m) => `Autora is ${document.documentElement.dataset.mode}, the frame ${document.querySelector<HTMLElement>(`.pw-engine[data-work="engine:${m}"] iframe`)?.dataset.themed ?? "gone"}`, e.mode);
          throw new Error(`${err.message}: ${page_}, in it ${await inFrame(e, "--autora-scheme").catch(() => "nothing")}`);
        });
      }
      assert.deepEqual(await page.evaluate(() => (window as unknown as { early: string[] }).early), []);
      // The PDF editor has a theme of its own, which its tool windows are drawn in: that one is light as well, not dark words on a dark window.
      const pdf = editors.find((e) => e.mode === "pdf");
      if (pdf) assert.equal(await frameOf(pdf)!.evaluate(() => document.documentElement.dataset.theme), "light", "the PDF editor's own theme");
    });

    const sheets = editors.find((e) => e.mode === "sheets");
    if (sheets) {
      await test("a theme switched while a sheet is still loading its fonts is not missed: it opened dark and stayed dark", async () => {
        const ctx = await browser.newContext({ viewport: { width: 1920, height: 1000 } });
        // Its fonts take 2 s, as on a slow machine: the theme was asked for before them and listened for only after.
        await ctx.addInitScript(() => {
          if (!location.pathname.includes("/office-app/sheets/")) return;
          document.fonts.load = () => new Promise((done) => { setTimeout(() => done([]), 2_000); });
        });
        const slow = await ctx.newPage();
        const pick = (label: string) => slow.locator(`.mode-switch button[aria-label="${label}"]`).click();
        const look = () => slow.frames().find((f) => f.url().includes(sheets.frame))?.evaluate(() => document.documentElement.dataset.theme) ?? Promise.resolve(undefined);
        await slow.goto(`${app.base}/?session=${s}`);
        await pick("Dark");
        await slow.goto(`${app.base}/?session=${s}`);
        await until("the sheet to be told it is dark", async () => (await look()) === "dark", 40_000);
        await pick("Light");
        await until("the sheet to be light", async () => (await look()) === "light", 8_000);
        await ctx.close();
      });
    }

    if (fs.existsSync("dist/autora-3d/index.html")) {
      await test("3D is in the same light: its page, its words and the accent its handles are drawn in", async () => {
        await app.api("POST", `/api/cad/${s}/open`);
        const cad = () => page.frames().find((f) => f.url().includes("/autora-3d/"));
        const wears = (scheme: string, accent: string) => until(`3D to be ${scheme}`, async () => {
          const got = await cad()!.evaluate(() => { const css = getComputedStyle(document.documentElement); return [css.colorScheme, css.getPropertyValue("--color-accent-500").trim(), css.getPropertyValue("--color-slate-300").trim(), css.getPropertyValue("--color-white").trim()]; });
          return got[0] === scheme && got[1] === accent && got[2] === await token("--text-2") && (scheme === "dark") === /^#fff/.test(got[3]!);
        }, 30_000);
        await until("3D's frame", async () => !!cad(), 20_000);
        await wears("light", await token("--accent"));
        await theme("dark");
        await wears("dark", await token("--accent"));
      });
    }
  } finally {
    await browser.close();
    await app.stop();
  }
  console.log(`ui-editor-theme: ${passed} passed`);
}
main().catch((e) => { console.error(e); process.exit(1); });
