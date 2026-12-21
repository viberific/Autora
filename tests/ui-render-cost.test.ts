/**
 * What a page costs to keep up while the agent works with nothing new to show: a turn waiting on a silent command must
 * not re-render the app once a second to move the clock under the thread. The clock counts up on its own; the rest of
 * the page stays put. Counted through React's DevTools hook, which a production build still calls on every commit, with
 * the rule DevTools itself uses for "this component rendered" (its PerformedWork flag, and a subtree whose child list did
 * not change was not visited).
 *
 *   npx tsx tests/ui-render-cost.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright-core";
import { startApp } from "./e2e-harness";
import { CHROME } from "./chrome";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

/* Installed before the app loads, so React finds it and reports each commit to it. */
const COUNTER = `
  window.__commits = [];
  const PERFORMED_WORK = 1;
  const rendered = (next, prev) => {
    let n = prev ? (next.flags & PERFORMED_WORK ? 1 : 0) : 1;
    if (prev && next.child === prev.child) return n;
    for (let c = next.child; c; c = c.sibling) n += rendered(c, c.alternate);
    return n;
  };
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    supportsFiber: true, isDisabled: false, renderers: new Map(),
    inject() { return 1; },
    checkDCE() {}, onCommitFiberUnmount() {}, onPostCommitFiberRoot() {}, onScheduleFiberRoot() {},
    onCommitFiberRoot(_id, root) {
      const top = root.current;
      window.__commits.push({ at: performance.now(), rendered: rendered(top, top.alternate) });
    },
  };
`;

async function main() {
  if (!fs.existsSync(CHROME)) { console.log("  skip  no browser here"); return; }
  if (!fs.existsSync("dist/index.html") && !process.env.CI) { console.log("  skip  the app is not built (npm run build)"); return; }
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: CHROME });
  const errors: string[] = [];
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    page.on("pageerror", (e) => errors.push(e.message));
    await page.addInitScript(COUNTER);
    const s = await app.newSession("Render cost");
    await page.goto(`${app.base}/?session=${s}`);
    await page.waitForSelector('textarea[aria-label="Ask Autora"]');

    await test("a turn waiting on a silent command re-renders the clock, not the page", async () => {
      let step = 0;
      app.decide = () => {
        step += 1;
        return step === 1 ? { tools: [{ name: "terminal", args: { command: "sleep 8; echo done" } }] } : { text: "Finished." };
      };
      await page.fill('textarea[aria-label="Ask Autora"]', "wait a while");
      await page.keyboard.press("Control+Enter");
      await app.until(s, (ev) => ev.some((e) => e.kind === "tool.call" && e.payload.args?.command === "sleep 8; echo done"), "the slow step to start");
      // Let the step's own events land, then watch a quiet stretch.
      await page.waitForTimeout(1500);
      const from = await page.evaluate(() => performance.now());
      await page.waitForTimeout(4000);
      const quiet = await page.evaluate((t) => (window as any).__commits.filter((c: any) => c.at > t), from) as { rendered: number }[];
      assert.ok(await page.locator(".working").count() > 0, "the turn is still running");
      assert.ok(quiet.length >= 3, `the clock ticked (${quiet.length} commits in 4 s)`);
      const most = Math.max(...quiet.map((c) => c.rendered));
      assert.ok(most <= 3, `each tick re-rendered ${most} components (${quiet.map((c) => c.rendered).join(", ")}); the clock alone should`);
      assert.match(await page.locator(".working-when").innerText(), /\d/);
      await page.waitForFunction(() => document.body.innerText.includes("Finished."), null, { timeout: 15_000 });
    });
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await app.stop();
  }
  console.log(`\n${passed} passed`);
}

main().catch((err) => { console.error(err); process.exit(1); });
