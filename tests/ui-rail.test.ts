/**
 * The menu on the left, on a desktop: opened, its words are said once (the hidden copy it measures them from is never
 * seen), there is no Store, it is only as wide as its words need, and the whole list with its widgets fits a laptop's
 * height without scrolling -- opened or folded to icons.
 *
 *   npx tsx tests/ui-rail.test.ts      (needs `npm run build`)
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium, type Page } from "playwright-core";
import { settled, sleep, startApp } from "./e2e-harness";
import { CHROME } from "./chrome";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

async function main() {
  if (!fs.existsSync(CHROME)) { console.log("  skip  no browser here"); return; }
  if (!fs.existsSync("dist/index.html")) { console.log("  skip  the app is not built (npm run build)"); return; }
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: CHROME });
  /* How far the menu scrolls, not counting the two cards that exist only while the machine is in trouble (the meters, from 80%
     of anything, and a notice such as "the disk is 91% full"): they come and go with the host, and a menu is not asked to fit
     them in a short window. A card at the foot also arrives some seconds in and the list of chats is fitted again a frame later,
     so the read waits for the layout to settle. */
  const scrollNow = (page: Page) => page.evaluate(() => {
    const el = document.querySelector(".rail-scroll") as HTMLElement;
    const trouble = [".rail-vitals", ".rail-activity"].reduce((sum, q) => sum + (document.querySelector<HTMLElement>(q)?.offsetHeight ?? 0), 0);
    return Math.max(0, el.scrollHeight - el.clientHeight - trouble);
  });
  const scrolls = async (page: Page) => {
    let now = await scrollNow(page);
    for (let i = 0; i < 30 && now > 0; i += 1) { await page.waitForTimeout(100); now = await scrollNow(page); }
    return now;
  };
  try {
    // The menu starts as icons below 1366 px until chosen; these tests are about the whole menu, so the person has chosen it.
    const wholeMenu = "try { localStorage.setItem('autora.panes', JSON.stringify({ mini: false })); } catch {}";
    const ctx1 = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    await ctx1.addInitScript(wholeMenu);
    const page = await ctx1.newPage();
    await page.goto(`${app.base}/?page=sessions`);
    await page.waitForSelector(".rail .rail-nav");
    if (await page.locator(".rail.is-mini").count()) await page.locator('.top-rail-acts [aria-label="Show the whole menu"]').click();
    await page.waitForSelector(".rail:not(.is-mini)");
    await settled(page);
    await page.waitForTimeout(500);

    await test("opened, each word is drawn once: the copy it is measured from is not seen", async () => {
      const seen = await page.evaluate(() => {
        const out: string[] = [];
        for (const el of document.querySelectorAll(".rail span")) {
          const r = el.getBoundingClientRect();
          if (r.width && getComputedStyle(el).visibility === "visible" && /^(Chat|Sessions|Organization|System)$/.test(el.textContent ?? "")) out.push(el.textContent!);
        }
        return out;
      });
      assert.deepEqual(seen.sort(), ["Chat", "Organization", "Sessions", "System"]);
    });

    await test("there is no Store", async () => {
      assert.equal(await page.locator('.rail [data-page="store"]').count(), 0);
      assert.equal(await page.locator(".rail-nav-item", { hasText: "Store" }).count(), 0);
    });

    await test("it is as wide as its words, with no dead space after them", async () => {
      // The menu is measured from its words, so it settles once the font is in: read it then.
      await page.evaluate(() => document.fonts.ready);
      /* Its words need about 157px in the app's own font (lib/panes.ts); the menu's widest default is 172. As wide as its words
         means no wider than that, with little after the longest word and none cut. */
      for (let i = 0; i < 20 && (await page.evaluate(() => document.querySelector(".rail")!.getBoundingClientRect().width)) > 172; i++) await sleep(150);
      const fit = await page.evaluate(() => {
        const rail = document.querySelector(".rail")!.getBoundingClientRect();
        const ends = [...document.querySelectorAll(".rail-nav .rail-nav-item > span")].map((s) => s.getBoundingClientRect().right);
        return { width: rail.width, spare: rail.right - Math.max(...ends), cut: [...document.querySelectorAll(".rail-nav .rail-nav-item > span")].some((s) => s.scrollWidth > s.clientWidth + 1) };
      });
      assert.ok(fit.width <= 172, `the menu is ${fit.width}px`);
      assert.ok(fit.spare <= 40, `${fit.spare}px after the widest word`);
      assert.equal(fit.cut, false, "no word is cut");
    });

    await test("the whole list and its widgets fit a 720px window without scrolling", async () => {
      assert.ok((await scrolls(page)) <= 0, `it scrolls ${await scrolls(page)}px`);
    });

    await test("on a tall screen the latest chats fill the top of the menu, above the pages, whole rows only", async () => {
      for (let i = 0; i < 30; i += 1) await app.newSession(`Chat number ${i}`, "build");
      // A long title is cut to the menu, never widens it (a wider menu moves the board beside it).
      await app.newSession("A rather long chat title that keeps on going well past the width of the menu", "build");
      const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 1900 } });
      await ctx2.addInitScript(wholeMenu);
      const tall = await ctx2.newPage();
      await tall.goto(`${app.base}/?page=sessions`);
      // The latest chats are a row of words, so a menu that opened folded to icons is unfolded before they are looked for.
      await tall.waitForSelector(".rail .rail-nav");
      await tall.evaluate(() => document.fonts.ready);
      if (await tall.locator(".rail.is-mini").count()) await tall.locator('.top-rail-acts [aria-label="Show the whole menu"]').click();
      await tall.waitForSelector(".rail-recent-row", { timeout: 15_000 }).catch(async (e: Error) => {
        const said = await tall.evaluate(() => `rail ${document.querySelector(".rail")?.className} ${Math.round(document.querySelector(".rail")?.getBoundingClientRect().width ?? 0)}px; recent: ${document.querySelector(".rail-recent")?.outerHTML.slice(0, 200) ?? "none"}`);
        throw new Error(`no latest chats in the menu (${said}): ${e.message.split("\n")[0]}`);
      });
      await settled(tall);
      await tall.waitForTimeout(600);
      const recent = await tall.evaluate(() => {
        const box = document.querySelector(".rail-recent")!.getBoundingClientRect();
        const rows = [...document.querySelectorAll<HTMLElement>(".rail-recent-row:not([hidden])")].map((r) => r.getBoundingClientRect());
        const nav = document.querySelector(".rail-nav")!.getBoundingClientRect();
        return { above: box.bottom <= nav.top + 1, rows: rows.length, inside: rows.every((r) => r.bottom <= box.bottom + 0.5), names: [...document.querySelectorAll(".rail-recent-row span")].map((n) => n.textContent), height: box.height };
      });
      assert.ok(recent.rows >= 10, `${recent.rows} chats shown in ${Math.round(recent.height)}px`);
      assert.equal(recent.inside, true, "no row is cut at the foot");
      assert.equal(recent.above, true, "at the top of the menu, above the pages");
      const order = ((await app.api("GET", "/api/sessions")).body as { title: string }[]).map((r) => r.title);
      assert.deepEqual(recent.names, order.slice(0, recent.names.length), "in the Sessions list's order: pinned, then latest");
      assert.ok((await scrolls(tall)) <= 0, "the tall menu does not scroll");
      const width = await tall.evaluate(() => document.querySelector(".rail")!.getBoundingClientRect().width);
      assert.ok(width <= 172, `a long chat title leaves the menu as wide as its words: ${width}px`);
      await tall.close();
      // The short window still fits with no scrolling, and shows no half rows.
      await page.reload();
      await page.waitForSelector(".rail .rail-nav");
      await page.waitForTimeout(500);
      assert.ok((await scrolls(page)) <= 0, `it scrolls ${await scrolls(page)}px`);
    });

    await test("the menu stays whole when the app's font arrives after the page, left alone or at a width the person dragged it to", async () => {
      for (const panes of [{ mini: false }, { mini: false, rail: 166 }]) {
        const ctx = await browser.newContext({ viewport: { width: 1500, height: 900 } });
        await ctx.addInitScript((p) => { try { localStorage.setItem("autora.panes", JSON.stringify(p)); } catch { /* no storage */ } }, panes);
        const late = await ctx.newPage();
        // A slow line: the page is drawn in a wider stand-in first (as most machines' own font is), and the app's font comes in after it.
        let send = () => {};
        const held = new Promise<void>((go) => { send = go; });
        await late.route("**/fonts/inter-var.woff2", async (r) => { await held; await r.continue(); });
        await late.route(`${app.base}/?page=sessions`, async (r) => {
          const res = await r.fetch();
          await r.fulfill({ response: res, body: (await res.text()).replace("</head>", '<style>:root { --sans: "Inter", "DejaVu Sans", Verdana, sans-serif !important; }</style></head>') });
        });
        await late.goto(`${app.base}/?page=sessions`, { waitUntil: "commit" });
        await late.waitForSelector(".rail .rail-nav");
        await late.waitForTimeout(500);
        send();
        await late.waitForFunction(() => [...document.fonts].some((f) => f.family.includes("Inter") && f.status === "loaded"));
        await late.waitForTimeout(600);
        const now = await late.evaluate(() => ({
          mini: !!document.querySelector(".rail.is-mini"),
          cut: [...document.querySelectorAll(".rail-nav .rail-nav-item > span")].some((w) => w.scrollWidth > w.clientWidth + 1),
        }));
        assert.deepEqual(now, { mini: false, cut: false }, `with ${JSON.stringify(panes)}`);
        await ctx.close();
      }
    });

    await test("folded to icons, too", async () => {
      await page.locator('.rail [aria-label="Fold the menu to icons"]').click();
      await page.waitForSelector(".rail.is-mini");
      await page.waitForTimeout(400);
      assert.ok((await scrolls(page)) <= 0, `it scrolls ${await scrolls(page)}px`);
    });
  } finally {
    await browser.close();
    await app.stop();
  }
  console.log(`\n${passed} passed`);
}

main().catch((err) => { console.error(err); process.exit(1); });
