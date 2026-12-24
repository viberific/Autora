/**
 * While Autora is dark, a document and a PDF are shown on dark pages, "not blinding white" (the person, 2026-12-23; docs/PANACEA-SPEC.md,
 * S-W1a; src/lib/darkPages.ts): with the theme, live, until Dark pages in either's menu says otherwise. On the screen only: a photo in them
 * looks as it does, and the file, a print and what the agent is shown keep the page's own colours.
 *
 *   npx tsx tests/ui-dark-pages.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { unzipSync, strFromU8 } from "fflate";
import type { Frame, Page } from "playwright-core";
import { PDFDocument, StandardFonts, rgb } from "@cantoo/pdf-lib";
import { sleep } from "./e2e-harness";
import { officeTests, openOffice, PHONE, until } from "./office-piece";
import { openPdfGroup, openPdfMenu, pdfEditor, pressIn } from "./ui-pdf-menu";

/** What a picture of the screen shows: how light its middle pixel is when they are put in order, its lightest and its darkest, and the
    colour at a few places (fractions of its width and height). */
interface Look { median: number; lightest: number; darkest: number; at: [number, number, number][] }
async function look(page: Page, png: Buffer, places: [number, number][] = []): Promise<Look> {
  return page.evaluate(async ([b64, spots]) => {
    const img = new Image(); img.src = `data:image/png;base64,${b64}`; await img.decode();
    const c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
    const g = c.getContext("2d")!; g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data, all: number[] = [];
    for (let i = 0; i < d.length; i += 4 * 3) all.push((0.2126 * d[i]! + 0.7152 * d[i + 1]! + 0.0722 * d[i + 2]!) / 255);
    all.sort((a, b) => a - b);
    const at = (x: number, y: number) => { const i = (Math.round(y * (c.height - 1)) * c.width + Math.round(x * (c.width - 1))) * 4; return [d[i]!, d[i + 1]!, d[i + 2]!] as [number, number, number]; };
    return { median: all[all.length >> 1]!, lightest: all[Math.floor(all.length * 0.999)]!, darkest: all[Math.floor(all.length * 0.001)]!, at: spots.map(([x, y]) => at(x, y)) };
  }, [png.toString("base64"), places] as [string, [number, number][]]);
}
const theme = (page: Page, mode: "Dark" | "Light") => page.locator(`.mode-switch button[aria-label="${mode}"]`).click();
const kept = (page: Page) => page.evaluate(() => localStorage.getItem("autora.darkPages"));
const PDF_FRAME = '.pw-engine[data-engine="pdf"] iframe', DOC_FRAME = '.pw-engine[data-work="engine:pages"] iframe';

/** Until what is in `frame` looks as `want` says; what it looked like last when it never does. */
async function comes(page: Page, frame: string, what: string, want: (l: Look) => boolean, places: [number, number][] = [], ms = 20_000): Promise<Look> {
  let last: Look | null = null;
  for (const end = Date.now() + ms; Date.now() < end; await sleep(200)) {
    last = await page.locator(frame).screenshot().then((png) => look(page, png, places)).catch(() => last);
    if (last && want(last)) return last;
  }
  throw new Error(`${what}: ${JSON.stringify(last)}`);
}
const darkPage = (l: Look) => l.median < 0.2 && l.lightest > 0.75;
const whitePage = (l: Look) => l.median > 0.95 && l.darkest < 0.4;

/** Page 1: words, and a photo (strong colours in four quarters). Page 2: a slide, light words on a dark ground of its own. */
async function makePdf(page: Page): Promise<Buffer> {
  const photo = await page.evaluate(() => {
    const c = document.createElement("canvas"); c.width = 200; c.height = 200;
    const g = c.getContext("2d")!;
    for (const [i, colour] of ["rgb(200,60,40)", "rgb(40,120,60)", "rgb(40,70,160)", "rgb(120,90,60)"].entries()) { g.fillStyle = colour; g.fillRect((i % 2) * 100, (i >> 1) * 100, 100, 100); }
    return c.toDataURL("image/png").split(",")[1]!;
  });
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  const one = doc.addPage([612, 792]);
  for (let i = 0; i < 12; i++) one.drawText("The quick brown fox jumps over the lazy dog", { x: 50, y: 740 - i * 24, size: 18, font });
  one.drawImage(await doc.embedPng(Buffer.from(photo, "base64")), { x: 206, y: 196, width: 200, height: 200 });
  const two = doc.addPage([612, 792]);
  two.drawRectangle({ x: 0, y: 0, width: 612, height: 792, color: rgb(0.05, 0.1, 0.25) });
  two.drawText("A page that is dark already", { x: 50, y: 700, size: 30, font, color: rgb(1, 1, 1) });
  return Buffer.from(await doc.save());
}
const near = (a: [number, number, number], b: [number, number, number], by = 14) => a.every((v, i) => Math.abs(v - b[i]!) <= by);

void officeTests(async ({ app, browser, test }) => {
  const markdown = `# A dark evening\n\n${Array.from({ length: 14 }, (_, i) => `Line ${i + 1} of the document, with enough words on it to be seen from across the room.`).join("\n\n")}\n`;
  const doc = await openOffice(app, browser, "docx", { markdown }, { edits: [{ op: "style", find: "Line 2", color: "#FF0000" }] }).catch(() => openOffice(app, browser, "docx", { markdown }));
  const { page, frame } = doc;
  const saved = async (name: string) => {
    const list = (await (await fetch(`${app.base}/api/artifacts`)).json()) as { artifacts: { id: string; name: string }[] };
    const art = list.artifacts.find((a) => a.name === name)!;
    return Buffer.from(await (await fetch(`${app.base}/api/artifacts/${art.id}`)).arrayBuffer());
  };
  const words = (docx: Buffer) => strFromU8(unzipSync(new Uint8Array(docx))["word/document.xml"]!);
  const paper = () => frame.evaluate(() => getComputedStyle(document.querySelector(".doc-page")!).backgroundColor);

  await test("in the dark theme a document's page is dark and its words are light; in the light one it is white, and it changes while it is open", async () => {
    await theme(page, "Dark");
    await comes(page, DOC_FRAME, "the document in the dark", darkPage);
    await theme(page, "Light");
    await comes(page, DOC_FRAME, "the document in the light", whitePage);
    assert.equal(await paper(), "rgb(255, 255, 255)");
    await theme(page, "Dark");
    await comes(page, DOC_FRAME, "the document in the dark again", darkPage);
  });

  await test("a logo in black ink on a clear ground is light on the dark page, and as it is on the white one", async () => {
    const logo = await page.evaluate(() => {
      const c = document.createElement("canvas"); c.width = 240; c.height = 120;
      const g = c.getContext("2d")!; g.lineWidth = 24; g.strokeStyle = "#111"; g.strokeRect(20, 20, 200, 80);
      return c.toDataURL("image/png").split(",")[1]!;
    });
    const [chooser] = await Promise.all([page.waitForEvent("filechooser", { timeout: 8_000 }), doc.choose(await doc.line(0), "Insert", "picture")]);
    await chooser.setFiles({ name: "logo.png", mimeType: "image/png", buffer: Buffer.from(logo, "base64") });
    const filter = () => frame.evaluate(() => { const img = document.querySelector<HTMLImageElement>(".ProseMirror img"); return img?.naturalWidth ? getComputedStyle(img).filter : "no picture"; });
    await until("the logo turned light", async () => (await filter()) === "invert(1) hue-rotate(180deg)", 8_000);
    await theme(page, "Light");
    await until("the logo as it is", async () => (await filter()) === "none", 8_000);
    await theme(page, "Dark");
    await until("the logo light again", async () => (await filter()) !== "none", 8_000);
  });

  await test("it is so as the page loads, too", async () => {
    await page.reload();
    await comes(page, DOC_FRAME, "the document after a reload", darkPage, [], 60_000);
  });
  const editor = (): Frame => page.frames().find((f) => f.url().includes("/office-app/"))!;

  await test("only the screen is dark: what is typed is saved in the document's own colours", async () => {
    const before = words(await saved("things.docx"));
    await editor().waitForSelector("html[data-rail-scanned]", { state: "attached", timeout: 60_000 });
    await editor().evaluate(() => { const p = document.querySelectorAll<HTMLElement>(".ProseMirror p")[2]!; p.scrollIntoView({ block: "center" }); const r = document.createRange(); r.selectNodeContents(p); r.collapse(false); (p.closest(".ProseMirror") as HTMLElement).focus(); getSelection()!.removeAllRanges(); getSelection()!.addRange(r); });
    await sleep(400);
    await page.keyboard.type(" Typed in the dark.", { delay: 20 });
    await page.keyboard.press("Control+s");
    let after = before;
    await until("the document to be saved with the new words", async () => (after = words(await saved("things.docx"))).includes("Typed in the dark."), 20_000);
    const colours = (xml: string) => [...new Set([...xml.matchAll(/w:(?:color w:val|fill)="([0-9A-Fa-f]{6})"/g)].map((m) => m[1]!.toUpperCase()))].sort();
    assert.deepEqual(colours(after), colours(before), "no colour in the file but the ones it had");
  });

  await test("Dark pages in its menu turns the page white in the dark, is remembered, and goes back to following the theme", async () => {
    const press = async () => {
      await editor().evaluate(() => { const at = document.querySelector(".ProseMirror p")!.getBoundingClientRect(); document.elementFromPoint(at.x + 20, at.y + 5)!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, view: window, clientX: at.x + 20, clientY: at.y + 5, button: 2 })); });
      await editor().waitForSelector("#autora-pmenu .pm-panel[data-depth='0']", { timeout: 5_000 });
      for (const group of ["All commands", "Page", "View"]) await editor().evaluate((g) => ([...document.querySelectorAll<HTMLElement>("#autora-pmenu .pm-group")].reverse().find((b) => b.dataset.group === g))!.click(), group).then(() => sleep(250));
      const on = await editor().getAttribute("#autora-pmenu [data-entry='@darkpages']", "aria-pressed");
      await editor().evaluate(() => document.querySelector<HTMLElement>("#autora-pmenu [data-entry='@darkpages']")!.click());
      await sleep(200);
      for (let i = 0; i < 5 && (await editor().$("#autora-pmenu")); i++) { await page.keyboard.press("Escape"); await sleep(80); }
      await editor().evaluate(() => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
      return on;
    };
    assert.equal(await press(), "true", "it says pages are dark now");
    await comes(page, DOC_FRAME, "white in the dark, as asked", whitePage);
    assert.equal(await kept(page), "off");
    await page.reload();
    await comes(page, DOC_FRAME, "white after a reload", whitePage, [], 60_000);
    await editor().waitForSelector("html[data-rail-scanned]", { state: "attached", timeout: 60_000 });
    assert.equal(await press(), "false");
    await comes(page, DOC_FRAME, "dark again", darkPage);
    assert.equal(await kept(page), null, "nothing is kept: the theme says again");
  });

  /** A page of the PDF as it is on the screen: the photo's four quarters, page 2's ground, and page 1's paper beside the photo. */
  const sheet = async (n: number) => {
    const el = (await pdfEditor(page)).locator(".pageview").nth(n);
    await el.scrollIntoViewIfNeeded();
    await sleep(500);
    const whole = await look(page, await el.screenshot()), at: Look["at"] = [];
    // A page is taller than its view, and its edges fade there: each place is looked at in the middle of the view.
    for (const [x, y] of [[0.42, 0.56], [0.58, 0.56], [0.42, 0.69], [0.58, 0.69], [0.2, 0.3], [0.15, 0.6]] as const) {
      await el.evaluate((e, down) => {
        let s = e.parentElement; while (s && s.scrollHeight <= s.clientHeight + 1) s = s.parentElement;
        const r = e.getBoundingClientRect(); if (s) s.scrollTop += r.top + r.height * down - innerHeight / 2;
      }, y);
      await sleep(350);
      const b = (await el.boundingBox())!;
      at.push((await look(page, await page.screenshot({ clip: { x: b.x + b.width * x - 1, y: b.y + b.height * y - 1, width: 3, height: 3 } }), [[0.5, 0.5]])).at[0]!);
    }
    return { ...whole, at };
  };
  await test("a PDF's page is dark with light words, a photo on it looks as it does, and a page that is dark already is left alone", async () => {
    assert.ok(fs.existsSync("dist/spectra-editor/index.html"), "the PDF editor is built");
    const session = await app.newSession("A PDF in the dark", "build");
    const res = await fetch(`${app.base}/api/panacea/${session}/import?name=evening.pdf`, { method: "POST", headers: { "Content-Type": "application/pdf" }, body: new Uint8Array(await makePdf(page)) });
    assert.ok(res.ok, await res.text());
    await page.goto(`${app.base}/?session=${session}`);
    await page.waitForSelector(PDF_FRAME, { timeout: 40_000 });
    await comes(page, PDF_FRAME, "the PDF in the dark", darkPage, [], 60_000);
    const one = await sheet(0);
    assert.ok(near(one.at[5]!, [27, 28, 31], 3), `the paper: ${one.at[5]!.join(",")}`);
    assert.ok(one.median < 0.2 && one.lightest > 0.75, `page 1: ${JSON.stringify(one)}`);
    for (const [i, colour] of ([[200, 60, 40], [40, 120, 60], [40, 70, 160], [120, 90, 60]] as [number, number, number][]).entries()) assert.ok(near(one.at[i]!, colour), `the photo's quarter ${i}: ${one.at[i]!.join(",")}, not ${colour.join(",")}`);
    await until("page 2 to be as it was made", async () => near((await sheet(1)).at[4]!, [13, 26, 64]), 15_000);
    await theme(page, "Light");
    await (await pdfEditor(page)).locator(".pageview").first().scrollIntoViewIfNeeded();
    await until("the PDF's page to be white in the light", async () => { const l = await sheet(0); return l.median > 0.95 && near(l.at[0]!, [200, 60, 40]); }, 15_000);
    await theme(page, "Dark");
    await until("and dark again", async () => (await sheet(0)).median < 0.2, 15_000);
  });

  await test("Dark pages is in a PDF's menu too, and one choice is for every document and PDF", async () => {
    await (await pdfEditor(page)).locator(".pageview").first().scrollIntoViewIfNeeded();
    const menu = await openPdfGroup(await openPdfMenu(page), "View");
    await pressIn(menu, "#autora-pmenu [data-entry='own:darkpages']");
    await until("the PDF white, as asked", async () => near((await sheet(0)).at[5]!, [255, 255, 255], 2), 15_000);
    assert.equal(await kept(page), "off");
    await page.goto(`${app.base}/?session=${doc.session}`);
    await comes(page, DOC_FRAME, "the document white by the same choice", whitePage, [], 60_000);
    await page.evaluate(() => localStorage.removeItem("autora.darkPages"));
  });

  await test("on a phone the pictures of a document's pages are dark too", async () => {
    const phone = await (await browser.newContext(PHONE)).newPage();
    await phone.addInitScript("window.__name = (f) => f;");
    await phone.goto(`${app.base}/?session=${doc.session}`);
    await phone.waitForSelector(".office-window .office-page", { timeout: 60_000 });
    let last: Look | null = null;
    await until("a dark picture of the page", async () => { last = await look(phone, await phone.locator(".office-page").first().screenshot()); return last.median < 0.2 && last.lightest > 0.5; /* small letters, so not as light as on a desktop */ }, 40_000).catch((e: Error) => { throw new Error(`${e.message}: ${JSON.stringify(last)}`); });
    await phone.context().close();
  });
  await page.context().close();
});
