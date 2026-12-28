/**
 * Reactions on messages, and the Planning chip, in a real browser on the built app:
 *
 *   - the person can react to a reply with a face from the picker; the face shows on the reply, survives a reload, and
 *     clicking it again takes it back;
 *   - the agent's reaction (the react tool) shows on the person's own message;
 *   - the Planning chip carries a one-liner reason and the same room above it as a bubble.
 *
 *   npx tsx tests/ui-reactions.test.ts      (needs npm run build)
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium, type Page } from "playwright-core";
import { sleep, startApp, turnStart } from "./e2e-harness";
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
  const errors: string[] = [];
  try {
    const s = await app.newSession("Reactions");
    /* One turn that answers, then a second where the agent reacts to what the person said. */
    app.decide = (req) => turnStart(req)
      ? { text: "Here is the answer." }
      : { text: "Noted." };
    await app.turn(s, "first question", 30_000);
    app.decide = (req) => turnStart(req)
      ? { tools: [{ name: "react", args: { face: "happy" } }] }
      : { text: "Glad to help." };
    await app.turn(s, "second question", 30_000);

    const ctx = await browser.newContext({ viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    const page: Page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(`${app.base}/?session=${s}`);
    await page.waitForSelector(".thread .msg.agent", { timeout: 20_000 });
    await sleep(1200);

    await test("the agent's reaction shows on the person's message", async () => {
      const onUser = await page.locator(".msg.user .react-chip.is-agent").count();
      assert.ok(onUser >= 1, `a reaction chip on the person's message (${onUser})`);
    });

    await test("the person can react to a reply, and the face shows", async () => {
      const reply = page.locator(".msg.agent").last();
      await reply.locator(".react-plus").click();
      await page.waitForSelector(".react-picker", { timeout: 5_000 });
      await reply.locator('.react-pick[aria-label="Happy"]').click();
      await sleep(800);
      const mine = await reply.locator(".react-chip.is-mine").count();
      assert.ok(mine >= 1, "the person's reaction is on the reply");
    });

    await test("the reaction survives a reload", async () => {
      await page.reload();
      await page.waitForSelector(".thread .msg.agent", { timeout: 20_000 });
      await sleep(1200);
      const mine = await page.locator(".msg.agent .react-chip.is-mine").count();
      assert.ok(mine >= 1, `still there after a reload (${mine})`);
    });

    await test("clicking the face again takes it back", async () => {
      const chip = page.locator(".msg.agent .react-chip.is-mine").first();
      await chip.click();
      await sleep(800);
      assert.equal(await page.locator(".msg.agent .react-chip.is-mine").count(), 0, "taken back");
    });

    await test("the Planning chip carries a one-liner and sits at bubble spacing", async () => {
      /* A chat in Agent mode opens every turn in planning, and the chip is drawn at the top of the turn's work. */
      const a = await app.newSession("Agent chip", "agent");
      app.decide = (req) => turnStart(req)
        ? { tools: [{ name: "set_mode", args: { to: "build", reason: "the plan is set" } }] }
        : { text: "All done here." };
      await app.turn(a, "do the thing", 30_000);
      /* At full on a phone the steps behind the conversation are shown (a folded sheet hides them, the chip with them). */
      await page.evaluate(() => { try { localStorage.setItem("autora.chat.sheet", "full"); } catch { /* none */ } });
      await page.goto(`${app.base}/?session=${a}`);
      await page.waitForSelector(".mode-chip", { timeout: 20_000 });
      await sleep(900);
      const chips = await page.locator(".mode-chip").allInnerTexts();
      const plan = chips.find((c) => /Planning/.test(c)) ?? "";
      assert.match(plan, /Planning\s*·\s*\w/, `the Planning chip has a reason: ${JSON.stringify(plan)}`);
      /* The room above the chip is the same as the room above a bubble (16px: a 14px margin and the turn's 2px gap), not
         the 10px a step gets. */
      const gap = await page.evaluate(() => {
        const chip = document.querySelector<HTMLElement>(".mode-chip");
        const prev = chip?.closest(".work")?.previousElementSibling as HTMLElement | null;
        if (!chip || !prev) return null;
        return Math.round(chip.getBoundingClientRect().top - prev.getBoundingClientRect().bottom);
      });
      assert.ok(gap !== null && gap >= 14 && gap <= 18, `the chip sits at bubble spacing above it (${gap}px)`);
    });

    assert.deepEqual(errors, [], "no page errors");
  } finally {
    await browser.close();
    await app.stop();
  }
  console.log(`\n${passed} passed, 0 failed`);
}

main().catch((err) => { console.error(err); process.exit(1); });
