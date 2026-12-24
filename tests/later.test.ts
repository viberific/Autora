/**
 * What Autora has taken is kept when it is stopped: writes that wait a moment are written then (server/later.ts), and from the first
 * moment of stopping no change is taken that would go with the process (server/stopping.ts).
 *
 *   npx tsx tests/later.test.ts
 */
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import express from "express";
import { Later, writeWaiting } from "../server/later";
import { Stopping } from "../server/stopping";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  await fn();
  passed += 1;
  console.log(`  ok  ${name}`);
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  await test("a run of asks is written once, and what was dropped is not", async () => {
    const wrote: string[] = [];
    const later = new Later<string>(40, (k) => wrote.push(k));
    later.soon("a"); later.soon("a"); later.soon("b"); later.drop("b");
    assert.deepEqual(wrote, []);
    await sleep(120);
    assert.deepEqual(wrote, ["a"]);
  });

  await test("asked afresh, the wait begins again; otherwise the first one's stands", async () => {
    const wrote: string[] = [];
    const afresh = new Later<string>(150, () => wrote.push("afresh"), true), first = new Later<string>(150, () => wrote.push("first"));
    for (let i = 0; i < 4; i++) { afresh.soon("k"); first.soon("k"); await sleep(60); }
    assert.deepEqual(wrote, ["first"]);
    await writeWaiting();
  });

  await test("on stopping everything that waits is written, with what that asks for in turn, and one failure stops nothing", async () => {
    const wrote: string[] = [];
    const inner = new Later<string>(60_000, async (k) => { await sleep(5); wrote.push(`inner ${k}`); });
    const outer = new Later<string>(60_000, (k) => { wrote.push(`outer ${k}`); inner.soon(k); });
    const bad = new Later<string>(60_000, () => { throw new Error("the disk is full"); });
    outer.soon("deck"); bad.soon("x");
    await writeWaiting();
    assert.deepEqual(wrote, ["outer deck", "inner deck"]);
    assert.deepEqual([outer.waiting, inner.waiting, bad.waiting], [[], [], []]);
  });

  await test("while Autora stops, what had arrived is answered, a new change is refused as by a server that is away, and pages can still be read", async () => {
    const written: string[] = [];
    const stopping = new Stopping(() => { written.push("deck"); throw new Error("the disk is full"); }, async () => { await sleep(10); written.push("the rest"); }), app = express();
    app.use(stopping.guard);
    let finish: () => void = () => undefined;
    app.post("/slow", (_req, res) => { finish = () => res.json({ kept: true }); });
    app.all("/quick", (_req, res) => { res.json({ kept: true }); });
    const server = http.createServer(app);
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const at = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      const slow = fetch(`${at}/slow`, { method: "POST" });
      await sleep(80);
      let quiet = false;
      const begun = stopping.begin().then(() => { quiet = true; });
      const late = await fetch(`${at}/quick`, { method: "PUT" });
      assert.equal(late.status, 503);
      assert.doesNotMatch(late.headers.get("content-type") ?? "", /json/, "what a page takes for nobody there, and sends again (src/lib/away.ts)");
      assert.equal((await fetch(`${at}/quick`)).status, 200);
      assert.equal(quiet, false, "one is still being answered");
      assert.deepEqual(written, [], "nothing is written down before the last of it is in");
      finish();
      assert.deepEqual(await (await slow).json(), { kept: true });
      await begun;
      assert.deepEqual(written, ["deck", "the rest"], "one that cannot be written does not keep the others");
    } finally { server.close(); server.closeAllConnections(); }
  });

  console.log(`\n${passed} passed`);
}

main().then(() => process.exit(0), (err) => { console.error(err); process.exit(1); });
