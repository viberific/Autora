/**
 * Find anything (server/find.ts, components/FindBox.tsx): the chats' names, what was said in them, files, notebooks and skills
 * in one answer; an incognito chat never; and the box itself, from Ctrl+K to the place that was found.
 *
 *   npx tsx tests/find.test.ts      (the browser half needs `npm run build`)
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright-core";
import { sleep, startApp } from "./e2e-harness";
import { CHROME } from "./chrome";

let passed = 0;
async function test(name: string, fn: () => Promise<void> | void) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

async function main() {
  const { snippet } = await import("../server/find");
  await test("a snippet is the words around what was found, on one line", () => {
    assert.equal(snippet("short\n and   plain", ["plain"]), "short and plain");
    const long = `${"before ".repeat(30)}NEEDLE ${"after ".repeat(60)}`;
    const got = snippet(long, ["needle"]);
    assert.ok(got.startsWith("…") && got.endsWith("…") && got.includes("NEEDLE"), got);
    assert.ok(got.length < 130);
  });

  const app = await startApp();
  const browser = fs.existsSync(CHROME) && fs.existsSync("dist/index.html") ? await chromium.launch({ executablePath: CHROME }) : null;
  try {
    const session = await app.newSession("Marmalade for the fair");
    app.script = [{ text: "The marmalade recipe needs seven oranges and a \"pinch\" of salt." }];
    await app.turn(session, "How do I make marmalade for the winter fair?");
    const other = await app.newSession();
    app.script = [{ text: "Here is a long answer. ".repeat(200) }, { text: "ok" }];
    await app.turn(other, "Tell me something else");
    const upload = (name: string, body: string) => fetch(`${app.base}/api/artifacts`, {
      method: "POST", headers: { "Content-Type": "application/octet-stream", "X-File-Name": name, "X-File-Type": "text/plain" }, body,
    });
    assert.ok((await upload("marmalade labels.txt", "x")).ok);
    await app.api("POST", "/api/notebooks", { title: "Winter fair", purpose: "Who sells what: marmalade, candles" });
    await sleep(400); // the log is written in batches
    const find = async (q: string) => (await app.api("GET", `/api/find?q=${encodeURIComponent(q)}`)).body as { hits: any[]; partial: boolean };

    await test("one word finds the chat, what was said in it, the file and the notebook", async () => {
      const { hits, partial } = await find("marmalade");
      assert.equal(partial, false);
      assert.deepEqual([...new Set(hits.map((h) => h.kind))].sort(), ["chat", "file", "notebook", "said"]);
      const said = hits.find((h) => h.kind === "said");
      assert.equal(said.id, session);
      assert.ok(said.turn > 0, "it says which turn");
    });
    await test("what Autora said is found too, every word of it, in any order", async () => {
      assert.ok((await find("oranges seven")).hits.some((h) => h.kind === "said" && h.id === session));
      assert.equal((await find("oranges penguins")).hits.length, 0);
      assert.ok((await find('"pinch"')).hits.length > 0, "a quoted word is found as it was written");
    });
    await test("nothing asked is nothing found, and an incognito chat is never in it", async () => {
      assert.deepEqual(await find("  "), { hits: [], partial: false });
      const hidden = (await app.api("POST", "/api/sessions", { incognito: true })).body;
      app.script = [{ text: "zanzibar it is" }];
      await app.turn(hidden.id ?? hidden.session?.id ?? hidden.session_id, "my secret word is zanzibar");
      await sleep(300);
      assert.deepEqual((await find("zanzibar")).hits, []);
    });

    if (!browser) { console.log("  skip  no browser or no build here"); return; }
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.goto(`${app.base}/?session=${other}`);
    await page.waitForSelector(".composer textarea, .composer-box textarea");
    await test("Ctrl+K opens the box from the message box, and a sentence said in another chat is one Enter away", async () => {
      await page.locator(".composer-box textarea").click();
      await page.keyboard.press("Control+k");
      const box = page.getByRole("dialog", { name: "Find anything" });
      await box.waitFor();
      await page.keyboard.type("seven oranges");
      await box.getByText("Said in a chat").waitFor();
      await page.keyboard.press("Enter");
      await box.waitFor({ state: "detached" });
      await page.waitForFunction((id) => new URLSearchParams(location.search).get("session") === id, session);
      await page.waitForSelector(".turn.is-found");
    });
    await test("a section of Settings is found by its name; Escape closes the box", async () => {
      await page.keyboard.press("Control+k");
      await page.keyboard.type("appearance");
      await page.getByRole("option", { name: "Settings: Appearance" }).click();
      await page.waitForSelector("#set-tab-appearance[aria-selected=true]");
      await page.keyboard.press("Control+k");
      const box = page.getByRole("dialog", { name: "Find anything" });
      await box.waitFor();
      await page.keyboard.press("Escape");
      await box.waitFor({ state: "detached" });
    });
    await test("a file is shown on its page", async () => {
      await page.keyboard.press("Control+k");
      await page.keyboard.type("labels.txt");
      await page.getByRole("option", { name: /marmalade labels/ }).click();
      await page.waitForFunction(() => new URLSearchParams(location.search).get("page") === "artifacts");
      await page.getByText("marmalade labels.txt").first().waitFor();
    });
  } finally {
    await browser?.close();
    await app.stop();
  }
}

main().then(() => { console.log(`\n${passed} passed`); process.exit(0); }, (err) => { console.error(err); process.exit(1); });
