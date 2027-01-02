/**
 * Automations through the real server: a flow is made, run and its run kept; a webhook flow refuses the wrong secret and
 * runs on the right one; an old trigger becomes a flow and its old address still starts it; an old schedule becomes a
 * flow and is gone from the schedules.
 *
 *   npx tsx tests/e2e-flows.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { startApp } from "./e2e-harness";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    passed += 1;
    console.log(`  ok  ${name}`);
  } catch (err) {
    console.error(`  FAIL ${name}`);
    throw err;
  }
}

const app = await startApp();
const until = async <T>(fn: () => Promise<T | null | undefined>, what: string): Promise<T> => {
  for (let i = 0; i < 100; i++) {
    const got = await fn();
    if (got) return got;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`timed out waiting for ${what}`);
};

try {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "autora-flows-"));
  const file = path.join(dir, "page.txt");
  fs.writeFileSync(file, "Price: $42.50 today\n");

  await test("a flow is made, runs its blocks with no model, and keeps the run", async () => {
    const made = await app.api("POST", "/api/flows", {
      name: "Price log", when: { kind: "manual" },
      steps: [
        { kind: "read_file", args: { path: file, save: "page text" } },
        { kind: "find", args: { what: "number", source: "{page text}", save: "price" } },
        { kind: "write_file", args: { how: "append", path: path.join(dir, "log.csv"), text: "{price}" } },
      ],
    });
    assert.equal(made.status, 200);
    const before = app.seen.length;
    const ran = await app.api("POST", `/api/flows/${made.body.flow.id}/run`, {});
    assert.equal(ran.body.run.ok, true, ran.body.run.error);
    assert.equal(fs.readFileSync(path.join(dir, "log.csv"), "utf8"), "42.5\n");
    assert.equal(app.seen.length, before, "no model was asked anything");
    const listed = (await app.api("GET", "/api/flows")).body.flows.find((f: any) => f.id === made.body.flow.id);
    assert.equal(listed.runs.length, 1);
  });

  await test("a flow may not write into Autora's own data", async () => {
    const made = await app.api("POST", "/api/flows", {
      name: "Bad write", steps: [{ kind: "write_file", args: { how: "replace", path: path.join(app.home, "settings", "x.txt"), text: "x" } }],
    });
    const ran = await app.api("POST", `/api/flows/${made.body.flow.id}/run`, {});
    assert.equal(ran.body.run.ok, false);
    assert.match(ran.body.run.error, /Autora's own data/);
  });

  await test("a webhook flow runs on its secret and refuses any other", async () => {
    const made = await app.api("POST", "/api/flows", {
      name: "Hook", when: { kind: "webhook" },
      steps: [{ kind: "write_file", args: { how: "replace", path: path.join(dir, "hook.txt"), text: "{webhook body}" } }],
    });
    const { flow, token } = made.body;
    assert.ok(token && flow.hook.url.endsWith(`/api/flows/${flow.id}/hook`));
    assert.ok(!JSON.stringify((await app.api("GET", "/api/flows")).body).includes(token), "the list never shows the secret");
    const bad = await fetch(`${app.base}/api/flows/${flow.id}/hook`, { method: "POST", headers: { "x-autora-token": "nope" }, body: "x" });
    assert.equal(bad.status, 401);
    const ok = await fetch(`${app.base}/api/flows/${flow.id}/hook`, {
      method: "POST", headers: { "x-autora-token": token, "content-type": "text/plain" }, body: "deployed v2",
    });
    assert.equal(ok.status, 202);
    const text = await until(async () => (fs.existsSync(path.join(dir, "hook.txt")) ? fs.readFileSync(path.join(dir, "hook.txt"), "utf8") : null), "the hook's run");
    assert.equal(text, "deployed v2");
  });

  await test("an old trigger becomes a flow, and its old address and secret still start it", async () => {
    const made = await app.api("POST", "/api/triggers", { name: "CI", prompt: "Say what failed." });
    const { id, token } = made.body.trigger;
    const adopted = await app.api("POST", "/api/flows/adopt", { kind: "trigger", id });
    assert.equal(adopted.status, 200);
    assert.equal(adopted.body.flow.when.kind, "webhook");
    assert.equal(adopted.body.flow.steps[0].kind, "ask_agent");
    assert.ok(!(await app.api("GET", "/api/triggers")).body.some((t: any) => t.id === id), "the old trigger is gone");
    app.decide = () => ({ text: "Two tests failed." });
    const fired = await fetch(`${app.base}/api/triggers/${id}/fire`, { method: "POST", headers: { "x-autora-token": token }, body: "build 7" });
    assert.equal(fired.status, 202);
    const run = await until(async () => {
      const f = (await app.api("GET", "/api/flows")).body.flows.find((x: any) => x.id === adopted.body.flow.id);
      return f?.runs?.[0]?.finished ? f.runs[0] : null;
    }, "the adopted trigger's run");
    assert.equal(run.ok, true, run.error);
    assert.match(app.seen.at(-1)!.last, /build 7/);
    app.decide = null;
  });

  await test("an old schedule becomes a flow and leaves the schedules", async () => {
    const job = await app.api("POST", "/api/jobs", { name: "Say hi", cron: "0 4 * * *", command: "echo hi" });
    const adopted = await app.api("POST", "/api/flows/adopt", { kind: "job", id: job.body.id });
    assert.equal(adopted.body.flow.when.cron, "0 4 * * *");
    assert.deepEqual(adopted.body.flow.steps.map((s: any) => s.kind), ["run_command"]);
    assert.ok(!(await app.api("GET", "/api/jobs")).body.some((j: any) => j.id === job.body.id));
    const again = await app.api("POST", "/api/flows/adopt", { kind: "job", id: job.body.id });
    assert.equal(again.body.flow?.id, adopted.body.flow.id, "pressed in a second window, it opens the automation it became");
    assert.equal((await app.api("POST", "/api/flows/adopt", { kind: "job", id: "never-was" })).status, 404);
  });
} finally {
  await app.stop();
}
console.log(`${passed} passed`);
