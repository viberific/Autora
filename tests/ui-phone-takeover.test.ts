/**
 * A tool full screen on a phone, and the Creator's pictures. In a real browser, on the built app:
 *
 *   - Full screen on a phone gives the tool the whole screen: nothing of the app's header, the board or the conversation
 *     is over any corner of it, nothing hovers over it, and Autora is a slim tab against the right edge;
 *   - a tap on the tab brings in the header, with the piece's name, Restore and Close, and the conversation, with the tool between
 *     them, and the tab has gone: the message box is there. A tap on the box's grip, a pull down on it or a touch in the tool sends them
 *     away, and the tab is back;
 *   - the tab slides along the edge (a quick flick too) and over to the other one, and is there again next time;
 *   - Restore in the header ends full screen, the window back on the board as it was;
 *   - a Creator page shown as pictures (a canvas falls back to them) never shows the window's white backdrop between two
 *     pictures: each one is decoded before it replaces the last.
 *
 *   npx tsx tests/ui-phone-takeover.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium, type Page } from "playwright-core";
import { sleep, startApp } from "./e2e-harness";
import { CHROME } from "./chrome";
import { OPEN_PANEL, groupRow } from "./ui-menu-groups";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

const SITE = `<!doctype html><html><head><meta name="viewport" content="width=device-width"><style>body{margin:0;background:#2a6;color:#fff;font:24px sans-serif}</style></head><body><h1>My app</h1><button>Press</button></body></html>`;
const CANVAS = `<!doctype html><html><head><style>body{margin:0;background:#123}</style></head><body><canvas id=c width=1280 height=800></canvas>
<script>const x=c.getContext('2d');let t=0;setInterval(()=>{x.fillStyle='hsl('+(t++%360)+',50%,30%)';x.fillRect(0,0,1280,800)},50)</script></body></html>`;

async function main() {
  if (!fs.existsSync(CHROME)) { console.log("  skip  no browser here"); return; }
  if (!fs.existsSync("dist/index.html")) { console.log("  skip  the app is not built"); return; }
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: CHROME });
  try {
    const open = async (html: string, title: string) => {
      const dir = title.toLowerCase();
      fs.mkdirSync(`${app.home}/${dir}`, { recursive: true });
      fs.writeFileSync(`${app.home}/${dir}/index.html`, html);
      const s = await app.newSession(title, "build");
      app.decide = (req) => req.messages.some((m) => m.role === "tool")
        ? { text: "Opened your app in the Creator." } : { tools: [{ name: "app_preview", args: { action: "start", dir } }] };
      await app.turn(s, "build", 60_000);
      app.decide = null;
      return s;
    };

    const s = await open(SITE, "Phone");
    const ctx = await browser.newContext({ viewport: { width: 390, height: 664 }, colorScheme: "dark" });
    await ctx.addInitScript("window.__name = (f) => f;");
    const page: Page = await ctx.newPage();
    await page.goto(`${app.base}/?session=${s}`);
    await page.waitForSelector(".app-screen", { timeout: 20_000 });
    await sleep(1500);
    const tabAt = () => page.evaluate(() => {
      const r = document.querySelector(".autora-tab")?.getBoundingClientRect();
      return r ? { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) } : null;
    });
    const tap = async () => { const t = (await tabAt())!; await page.mouse.click(t.x + t.w / 2, t.y + t.h / 2); await sleep(500); };
    const isOpen = () => page.locator(".chat-view.is-asked").count();

    await test("Full screen gives the tool the phone's whole screen, and Autora is a slim tab against its edge", async () => {
      // The app is a piece: no bar of its own, so Maximise is in its menu (MD-3), as for every piece.
      const win = (await page.locator(".app-window").boundingBox())!;
      await page.mouse.click(win.x + win.width / 2, win.y + win.height / 2, { button: "right" });
      await (await groupRow(page, "File")).dispatchEvent("click");
      await page.locator(OPEN_PANEL).getByRole("menuitem", { name: "Maximise" }).dispatchEvent("click");
      await page.waitForSelector(".pw-engine.is-takeover", { timeout: 5000 });
      await sleep(600);
      const hits = await page.evaluate(() => [[2, 2], [innerWidth - 3, 2], [2, innerHeight - 3], [innerWidth - 3, innerHeight - 3], [innerWidth / 2, innerHeight / 2]]
        .map(([x, y]) => Boolean(document.elementFromPoint(x, y)?.closest(".pw-engine.is-takeover"))));
      assert.deepEqual(hits, [true, true, true, true, true], "the tool is under every corner and the middle");
      const t = (await tabAt())!;
      assert.ok(t && t.x + t.w === 390 && t.w <= 28, `against the right edge, and slim: ${JSON.stringify(t)}`);
      assert.ok(t.y > 844 * 0.6 && t.y + t.h < 844 - 60, `low, where a thumb is: ${JSON.stringify(t)}`);
      const over = await page.evaluate(() => { let n = 0; for (let x = 4; x < innerWidth - 30; x += 12) for (let y = 4; y < innerHeight; y += 12) if (!document.elementFromPoint(x, y)?.closest(".pw-engine.is-takeover")) n += 1; return n; });
      assert.equal(over, 0, "nothing else is over the tool");
    });

    await test("a tap on the tab brings in the header and the conversation around the tool, and the tab goes: the message box is there now", async () => {
      await tap();
      assert.equal(await isOpen(), 1);
      const at = await page.evaluate(() => {
        const box = (q: string) => { const r = document.querySelector(q)!.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom) }; };
        const seen = (q: string) => { const r = document.querySelector(q)!.getBoundingClientRect(); return !!document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest(q); };
        return { header: box("header.top"), tool: box(".pw-engine.is-takeover"), talk: box(".conversation-flow"), tabs: document.querySelectorAll(".autora-tab").length,
          restore: seen('.top .pw-handle button[aria-label^="Restore"]'), close: seen('.top .pw-handle button[aria-label^="Close"]'), ask: seen('textarea[aria-label="Ask Autora"]') };
      });
      assert.ok(at.restore && at.close && at.ask, `Restore, Close and the message box can be pressed: ${JSON.stringify(at)}`);
      assert.ok(at.tool.top === at.header.bottom && Math.abs(at.tool.bottom - at.talk.top) <= 1, `the tool is between them: ${JSON.stringify(at)}`);
      const name = (await page.locator(".top .pw-handle-name").boundingBox())!;
      assert.ok(name.width >= 60, `its name can be read: ${name.width}`);
      assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector(".pa-board")!).backgroundImage), "none", "nothing of the canvas shows round the message box");
      assert.equal(at.tabs, 0, "no tab for what is already there");
    });

    await test("a tap on the message box's grip, a pull down on it, or a touch in the tool sends them away, and the tab is back", async () => {
      const grip = async () => { const r = (await page.locator(".conversation-flow__handle > span").boundingBox())!; return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; };
      const away = async (how: string) => {
        await sleep(500);
        assert.equal(await isOpen(), 0, how);
        assert.equal(await page.locator("header.top").isVisible(), false);
        assert.equal(await page.locator(".autora-tab").count(), 1, `${how}: the tab is back`);
      };
      let g = await grip();
      await page.mouse.click(g.x, g.y);
      await away("a tap on the grip");
      await tap();
      g = await grip();
      await page.mouse.move(g.x, g.y);
      await page.mouse.down();
      for (const dy of [20, 60, 120]) { await page.mouse.move(g.x, g.y + dy); await sleep(30); }
      await page.mouse.up();
      await away("a pull down on the grip");
      await tap();
      const tool = (await page.locator(".pw-engine.is-takeover").boundingBox())!;
      await page.mouse.click(tool.x + tool.width / 2, tool.y + tool.height / 2);
      await away("a touch in the tool");
    });

    await test("a quick flick slides the tab over to the other edge, at the height it was let go at, and it is there again next time", async () => {
      const t = (await tabAt())!;
      await page.mouse.move(t.x + 14, t.y + 28);
      await page.mouse.down();
      await page.mouse.move(80, 200); // one jump, straight off the tab
      await page.mouse.up();
      await sleep(400);
      const now = (await tabAt())!;
      assert.equal(now.x, 0, "against the left edge");
      assert.ok(Math.abs(now.y - 172) <= 2, `at the height it was let go at (${now.y})`);
      assert.equal(await isOpen(), 0, "a slide is not a tap");
      assert.deepEqual(await page.evaluate(() => (JSON.parse(localStorage.getItem("autora.tab") ?? "null") as { side?: string } | null)?.side), "left");
    });

    await test("Restore in the header ends full screen: the tool has the room between the header and the message box again", async () => {
      await tap();
      await page.locator('.top .pw-handle button[aria-label^="Restore"]').click();
      await sleep(700);
      assert.equal(await page.locator(".autora-tab").count(), 0);
      assert.equal(await page.locator(".pw-engine.is-takeover").count(), 0, "it has left the whole screen");
      assert.equal(await page.locator(".pw-engine.is-max").count(), 1, "and fills the room");
      assert.ok(await page.locator('.top .pw-handle button[aria-label^="Maximise"]').isVisible(), "its header offers the whole screen again");
    });
    await ctx.close();

    await test("the Creator's pictures never show its white backdrop between two of them", async () => {
      const c = await open(CANVAS, "Canvas");
      const wide = await browser.newContext({ viewport: { width: 1440, height: 1000 }, colorScheme: "dark" });
      const p = await wide.newPage();
      await p.goto(`${app.base}/?session=${c}`);
      await p.waitForSelector(".app-screen img.app-frame", { timeout: 30_000 });
      await sleep(2500);
      const screen = p.locator(".app-screen");
      let white = 0;
      let total = 0;
      const start = Date.now();
      while (Date.now() - start < 6000) {
        const png = await screen.screenshot({ animations: "allow" }).catch(() => null);
        if (!png) continue;
        total += 1;
        const share = await p.evaluate(async (b64) => {
          const img = new Image();
          img.src = `data:image/png;base64,${b64}`;
          await img.decode();
          const cv = document.createElement("canvas");
          cv.width = img.width; cv.height = img.height;
          const x = cv.getContext("2d")!;
          x.drawImage(img, 0, 0);
          const d = x.getImageData(0, 0, cv.width, cv.height).data;
          let w = 0;
          for (let i = 0; i < d.length; i += 4 * 97) if (d[i] > 240 && d[i + 1] > 240 && d[i + 2] > 240) w += 1;
          return w / (d.length / (4 * 97));
        }, png.toString("base64"));
        if (share > 0.5) white += 1;
      }
      assert.ok(total >= 10, `enough looks (${total})`);
      assert.equal(white, 0, `${white} of ${total} looks were the white backdrop`);
      await wide.close();
    });
  } finally {
    await browser.close();
    await app.stop();
  }
  console.log(`\n${passed} passed`);
}

main().then(() => process.exit(0), (err) => { console.error(err); process.exit(1); });
