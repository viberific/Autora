/**
 * The office shims are injected into the editor's <head> by office/vite/editor.mjs, so they run before <body> exists. Anything
 * they touch on the body at load throws, and because the shim is one function, the throw takes the whole preload API with it:
 * window.desktop is never set, the editor opens as a black screen with no page and no caret, and the only symptom is an
 * editor that will not work. This test loads each shim exactly the way the build does and insists the API survives.
 *
 * A phone (?phone=1) is the case that broke: the zoom block added there built its pill at load. (Test drive 2026-11-30.)
 *
 * No build and no app needed: it reads office/shim/*.js and drives a page with a browser. Skips without a browser.
 *
 *   npx tsx tests/office-shim-boot.test.ts */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium, type Browser } from "playwright-core";
import { CHROME } from "./chrome";

if (!fs.existsSync(CHROME)) { console.log("  skip  no browser here"); process.exit(0); }

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

const SHIM = path.join(import.meta.dirname, "..", "office", "shim");
const read = (name: string) => fs.readFileSync(path.join(SHIM, `${name}.js`), "utf8");
const inline = (code: string) => `<script>${code.replace(/<\/script/gi, "<\\/script")}</script>`;

/* What the host stands in with. Deliberately a stub: this test is about what a shim does to the document, not about the host. */
const HOST = `<script>window.__autora={host:async()=>null,onPush:()=>{},framed:true,headless:false,b64:()=>"",addStyle:()=>{}};</script>`;
/* The editor's own furniture, so a shim that lays something out has something to find. */
const BODY = `<div class="editor-scroll"><div class="pages"><div class="doc-page" style="width:794px;height:1123px;background:#fff">` +
  `<div class="ProseMirror" contenteditable="true">The launch is on Friday.</div></div></div></div><div id="autora-rail"></div>`;

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "shim-boot-"));
/** A page built the way office/vite/editor.mjs builds one: the shims inline in <head>, the body after. */
function page(app: string, extra = ""): string {
  const head = [`common`, `hand`, `rail-icons`, `rail`, app].map((n) => { try { return read(n); } catch { return ""; } }).join("\n");
  const file = path.join(dir, `${app}${extra.replace(/\W/g, "")}.html`);
  fs.writeFileSync(file, `<!doctype html><html><head>${HOST}${inline(head)}</head><body>${BODY}</body></html>`);
  return `file://${file}`;
}

const browser: Browser = await chromium.launch({ executablePath: CHROME, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
try {
  /* Only the Word editor is built here the way the real page is: Sheets and Slides need the preload that scripts/build-office.mjs
     generates over its stand-in for electron, which cannot be made from the shims alone, so their pages cannot be stood up honestly
     without a build. Pages is where the body-at-load bug was; it is the shape the other two follow. */
  for (const app of ["docs"]) {
    for (const phone of [false, true]) {
      const url = page(app, phone ? "?phone=1" : "");
      await test(`${app} shim in <head>${phone ? ", on a phone" : ""}: the editor's API survives`, async () => {
        const p = await browser.newPage({ viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 800 } });
        const errors: string[] = [];
        p.on("pageerror", (e) => errors.push(e.message));
        await p.goto(url + (phone ? "?phone=1" : ""));
        await p.waitForTimeout(300);
        const state = await p.evaluate(() => ({
          desktop: typeof (window as unknown as { desktop?: unknown }).desktop,
          projectApi: typeof (window as unknown as { projectApi?: unknown }).projectApi,
          body: !!document.body,
        }));
        await p.close();
        assert.deepEqual(errors, [], `the shim threw in <head>, and that takes the whole preload API down: ${errors.join("; ")}`);
        assert.equal(state.desktop, "object", "window.desktop is set, so the editor has its API and can draw a page");
        assert.equal(state.projectApi, "object", "window.projectApi is set too");
        assert.ok(state.body, "the page has its body");
      });
    }
  }

  /* The zoom pill is the reason the phone broke. It must arrive once there is a body -- and only on a phone. */
  await test("a phone gets its zoom pill once the page has a body, and a desktop does not", async () => {
    const phone = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await phone.goto(page("docs", "?phone=1") + "?phone=1");
    await phone.waitForSelector("#autora-docs-zoom", { timeout: 4000 });
    const pill = await phone.evaluate(() => {
      const el = document.getElementById("autora-docs-zoom");
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return {
        buttons: [...el.querySelectorAll("button")].map((b) => b.getAttribute("aria-label") || ""),
        words: [...el.querySelectorAll("button")].map((b) => (b.textContent || "").trim()),
        onScreen: r.top >= 0 && r.bottom <= window.innerHeight && r.width > 0,
        label: el.querySelector(".z-fit")?.textContent ?? "",      };
    });
    await phone.close();
    assert.ok(pill, "the pill is in the page");
    assert.deepEqual(pill!.buttons, ["Zoom out", "Fit the page to the screen", "Zoom in"], "zoom out, the figure, zoom in -- each named for a screen reader");
    assert.match(pill!.words[1] ?? "", /^\d+%$/, `the figure says what the zoom is (was "${pill!.words[1]}")`);
    assert.ok(pill!.onScreen, "and it is inside the screen, not below its edge");
    assert.match(pill!.label, /^\d+%$/, `the figure says what the zoom is (was "${pill!.label}")`);

    const desktop = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await desktop.goto(page("docs"));
    await desktop.waitForTimeout(300);
    const there = await desktop.evaluate(() => !!document.getElementById("autora-docs-zoom"));
    await desktop.close();
    assert.equal(there, false, "a desktop keeps the editor's own zoom and gets no second control");
  });

  /* The pill and a pinch move the editor's own zoom, through its status bar's slider, and never set CSS zoom on the page behind its
     back: the editor measures its blocks and divides by the zoom it knows, so a zoom it did not know broke the text into pages at
     random (Brian, 2026-12-12). */
  await test("on a phone the zoom pill moves the editor's own zoom and sets no CSS zoom of its own", async () => {
    const file = path.join(dir, "docs-slider.html");
    const head = ["common", "hand", "rail-icons", "rail", "docs"].map((n) => { try { return read(n); } catch { return ""; } }).join("\n");
    // The editor's slider, as it draws it (range, 10 to 500 in tens), with what it does on input: its zoom goes on the page's room.
    const slider = `<footer class="status-bar"><input class="zoom-slider" type="range" min="10" max="500" step="10" value="100"></footer>` +
      `<script>document.querySelector(".zoom-slider").addEventListener("input",function(e){window.__zooms=(window.__zooms||[]).concat(Number(e.target.value));});</script>`;
    fs.writeFileSync(file, `<!doctype html><html><head>${HOST}${inline(head)}</head><body>${BODY}${slider}</body></html>`);
    const p = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await p.goto(`file://${file}?phone=1`);
    await p.waitForSelector("#autora-docs-zoom", { timeout: 4000 });
    await p.waitForTimeout(500);
    const fitted = await p.evaluate(() => Number((document.querySelector(".zoom-slider") as HTMLInputElement).value));
    assert.ok(fitted < 100 && fitted % 10 === 0, `the page is fitted to the phone through the editor's slider, in tens: ${fitted}`);
    await p.click("#autora-docs-zoom button[aria-label='Zoom in']");
    await p.waitForTimeout(100);
    const after = await p.evaluate(() => ({
      value: Number((document.querySelector(".zoom-slider") as HTMLInputElement).value),
      heard: (window as unknown as { __zooms?: number[] }).__zooms ?? [],
      inline: [...document.querySelectorAll<HTMLElement>(".editor-scroll, .editor-scroll *")].filter((el) => el.style.zoom).length,
      label: document.querySelector("#autora-docs-zoom .z-fit")?.textContent ?? "",
    }));
    await p.close();
    assert.ok(after.value > fitted, `Zoom in moved the editor's zoom up: ${fitted} -> ${after.value}`);
    assert.equal(after.heard[after.heard.length - 1], after.value, "the editor heard it as it hears its own slider");
    assert.equal(after.inline, 0, "no CSS zoom set on the page behind the editor's back");
    assert.equal(after.label, `${after.value}%`);
  });

  console.log(`\n  ${passed} passed`);
} finally {
  await browser.close();
  fs.rmSync(dir, { recursive: true, force: true });
}
