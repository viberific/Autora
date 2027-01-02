/**
 * New chat goes back to a chat nobody has used yet instead of adding another "New chat" to the list, and never to one that
 * holds anything: words, a name, a pin, a setting, a file on its canvas, or a draft in the person's browser.
 *
 *   npx tsx tests/untouched.test.ts
 */
import assert from "node:assert/strict";
import { sleep, startApp } from "./e2e-harness";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

async function main() {
  const app = await startApp();
  try {
    const open = async (held: string[] = []): Promise<string> => (await app.api("POST", "/api/sessions", { reuse: true, held })).body.id;
    const first = await open();
    await test("an untouched chat is opened again", async () => {
      assert.equal(await open(), first);
      assert.equal(await open(), first);
    });
    await test("one with a draft waiting in it is not", async () => assert.notEqual(await open([first]), first));
    await test("nor one that was named, pinned, set up, worked in on the canvas or talked in", async () => {
      const used = new Set<string>();
      for (const use of [
        (id: string) => app.api("PATCH", `/api/sessions/${id}`, { title: "Garden" }),
        (id: string) => app.api("PATCH", `/api/sessions/${id}`, { pinned: true }),
        (id: string) => app.api("PATCH", `/api/sessions/${id}`, { mode: "plan" }),
        (id: string) => app.api("POST", `/api/sessions/${id}/new`, { kind: "pdf" }),
        async (id: string) => { app.script = [{ text: "hello" }]; await app.turn(id, "hi"); return { status: 200 }; },
      ]) {
        const id = await open([first]);
        assert.ok(!used.has(id), "a used chat was handed out as an empty one");
        assert.equal((await use(id)).status, 200);
        used.add(id);
        await sleep(400); // what a tool keeps is written a moment later
      }
      assert.ok(!used.has(await open([first])));
    });
    await test("asked for plainly, a chat is always a new one", async () => {
      assert.notEqual((await app.api("POST", "/api/sessions", {})).body.id, (await app.api("POST", "/api/sessions", {})).body.id);
    });
  } finally {
    await app.stop();
  }
}

main().then(() => { console.log(`\n${passed} passed`); process.exit(0); }, (err) => { console.error(err); process.exit(1); });
