/**
 * Talk mode's reply in the thread: the line that was said, and under it a folded "more" with the written answer, which
 * opens and closes and is never what the speaker under the reply reads. A typed reply has no "more". Desktop and phone.
 *
 *   npx tsx tests/ui-talk-detail.test.ts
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

const LONG = "Here is what I found:\n\n- The port is **8817**.\n- It listens on 127.0.0.1.\n\nI changed nothing.";
const SPOKEN = "It listens on port 8817, and I changed nothing.";

async function main() {
  if (!fs.existsSync(CHROME)) { console.log("  skip  no browser here"); return; }
  if (!fs.existsSync("dist/index.html")) { console.log("  skip  the app is not built"); return; }
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: CHROME });
  try {
    app.decide = (req) => {
      if (/You check one action/.test(req.system)) return { text: '{"destructive": false, "requested": true}' };
      if (/The work on their question is finished/.test(req.system)) return { text: SPOKEN };
      if (/marker-long/.test(req.last)) return { text: LONG };
      return { text: "ok" };
    };
    const spokenChat = await app.newSession("spoken", "build");
    await app.api("POST", `/api/sessions/${spokenChat}/message`, { text: "where does it listen marker-long", spoken: true });
    await app.until(spokenChat, (e) => e.some((x) => x.kind === "turn.agent.done"), "the spoken turn");
    const typedChat = await app.newSession("typed", "build");
    await app.turn(typedChat, "where does it listen marker-long");

    for (const [name, width] of [["desktop", 1200], ["phone", 390]] as const) {
      const page = await browser.newPage({ viewport: { width, height: 800 } });
      await page.goto(`${app.base}/?session=${spokenChat}`);
      const reply = page.locator(".msg.agent", { hasText: SPOKEN }).first();
      await reply.waitFor();

      await test(`${name}: the spoken line shows, with the written answer folded under it`, async () => {
        assert.match(await reply.locator(".msg-text").first().innerText(), /It listens on port 8817/);
        const more = reply.getByRole("button", { name: "more" });
        assert.equal(await more.getAttribute("aria-expanded"), "false");
        assert.equal(await reply.locator(".msg-detail").count(), 0, "folded until asked for");
      });

      await test(`${name}: "more" opens the written answer, drawn as written, and "less" folds it again`, async () => {
        await reply.getByRole("button", { name: "more" }).click();
        const detail = reply.locator(".msg-detail");
        await detail.waitFor();
        assert.match(await detail.innerText(), /The port is 8817/);
        assert.equal(await detail.locator("li").count(), 2, "the list is a list");
        await reply.getByRole("button", { name: "less" }).click();
        await detail.waitFor({ state: "detached" });
      });

      await page.goto(`${app.base}/?session=${typedChat}`);
      const typed = page.locator(".msg.agent", { hasText: "Here is what I found" }).first();
      await typed.waitFor();
      await test(`${name}: a typed reply is the whole answer, with no "more"`, async () => {
        assert.equal(await typed.getByRole("button", { name: /^(more|less)$/ }).count(), 0);
      });
      await page.close();
    }
  } finally {
    await browser.close();
    await app.stop();
  }
  console.log(`ui-talk-detail: ${passed} passed`);
}

main().then(() => process.exit(0), (err) => { console.error(err); process.exit(1); });
