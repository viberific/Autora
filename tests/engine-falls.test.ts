/**
 * The programs beside Autora (an Office engine, the PDF engine, the picture editor's command line) can fall over at any moment, also while
 * something is being written to them. That write fails with EPIPE; with nobody listening for it the whole server went down and was
 * started again, with every chat on it. Each is killed here and written to before its end is noticed.
 *
 *     npx tsx tests/engine-falls.test.ts
 */
import assert from "node:assert/strict";
import type { ChildProcess } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { sessionHere } from "../server/officeengine";
import { EngineGone, OfficeHost } from "../server/officehost";
import { engineRoot, SpectraEngine } from "../server/spectra/engine";
import { childOf } from "../server/photodesk";

let passed = 0;
const uncaught: Error[] = [];
process.on("uncaughtException", (err) => { uncaught.push(err); });
async function test(name: string, fn: () => Promise<void>) {
  await fn();
  await new Promise((r) => setTimeout(r, 200));
  assert.deepEqual(uncaught.splice(0).map((e) => e.message), [], `${name}: nothing goes past to end the server`);
  passed += 1;
  console.log(`  ok  ${name}`);
}

/** The process is dead, and this one has not been told: no event is handed out before the next `await`. */
function killed(owner: unknown): void {
  const pid = (owner as { child: ChildProcess }).child.pid!;
  process.kill(pid, "SIGKILL");
  const end = Date.now() + 5_000;
  // Its first thread can be gone before the others are, and what it had open is closed with the last.
  const gone = () => { try { return fs.readdirSync(`/proc/${pid}/task`).length <= 1 && / [ZX] /.test(fs.readFileSync(`/proc/${pid}/stat`, "utf8").replace(/^.*\)/, "")); } catch { return true; } };
  while (!gone()) assert.ok(Date.now() < end, "the process would not die");
}

async function main() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "autora-falls-"));
  try {
    await test("a workbook's page names sessions of the engine before: each stands for the one it had in its place, whichever it names first", async () => {
      const here = { now: "n1", own: new Set(["n1"]), stands: new Map<string, string>() };
      assert.equal(sessionHere(here, "older", true), undefined, "putting away the session of the save before: it went with its engine");
      assert.equal(sessionHere(here, "old", false), "n1", "and the one the page has is still found; every save after was refused, once the other had come first");
      here.now = "n2"; here.own.add("n2"); // Its save opened the workbook again.
      assert.equal(sessionHere(here, "n2", false), "n2");
      assert.equal(sessionHere(here, "old", true), "n1", "what the page puts away now is the one before, not the one it works in");
    });

    if (fs.existsSync("dist/office/host/sheets.cjs")) {
      await test("an Office engine that fell over: a call says it did not get there, and a word sent without an answer is let go", async () => {
        const host = await OfficeHost.start("sheets", null, { AUTORA_OFFICE_HOME: dir });
        killed(host);
        host.send(1, "workbook:pending-edits", [0]);
        host.closed(1);
        await assert.rejects(host.invoke(1, "workbook:select"), EngineGone);
        await host.exited;
        await assert.rejects(host.invoke(1, "workbook:select"), EngineGone);
      });
    } else console.log("  skip  the Office tools are not built");

    if (fs.existsSync("/proc") && engineRoot()) {
      await test("the PDF engine: what did not get there is asked of the next one, and the end of the first does not touch that", async () => {
        const engine = new SpectraEngine("interactive");
        await engine.start();
        killed(engine);
        const said = await engine.request("ping").catch((err: Error) => err.message);
        assert.doesNotMatch(JSON.stringify(said), /EPIPE|stopped|not running/);
        assert.ok(engine.alive);
        engine.kill();
        const other = engine.request("ping").catch((err: Error) => err.message);
        assert.equal(JSON.stringify(await other), JSON.stringify(said), "one stopped on purpose is followed by the next too");
        engine.kill();
      });
    } else console.log("  skip  the PDF engine is not installed");

    await test("the picture editor's command line, gone before it has read what it was given", async () => {
      const { err } = await childOf("/bin/sh", ["-c", "exit 3"], { cwd: dir }, "x".repeat(4 * 1024 * 1024));
      assert.ok(err);
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  console.log(`\n${passed} passed`);
}

main().then(() => process.exit(0), (err) => { console.error(err); process.exit(1); });
