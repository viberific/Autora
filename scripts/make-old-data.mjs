#!/usr/bin/env node
/**
 * Writes a data folder as an older Autora leaves one, for tests/update.test.ts to update:
 *
 *   git worktree add /tmp/old <commit of that version>
 *   ln -s "$PWD/node_modules" /tmp/old/node_modules; ln -s "$PWD/autora-3d/node_modules" /tmp/old/autora-3d/node_modules
 *   npm --prefix /tmp/old/autora-3d run build:engine
 *   node scripts/make-old-data.mjs /tmp/old
 *
 * That version's own server is started on an empty folder, used for a while (scripts/old-chats.mjs, all made up), and stopped.
 * What it left goes to tests/fixtures/old-data/<version>/data, and what was in it to was.json beside that. Worth doing again for a
 * version that changes how something is kept, before it changes.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fill, look, startModel } from "./old-chats.mjs";

const checkout = path.resolve(process.argv[2] ?? "");
if (!process.argv[2] || !fs.existsSync(path.join(checkout, "server.ts"))) { console.error("Say where the older version is checked out: node scripts/make-old-data.mjs /tmp/old"); process.exit(2); }
const version = JSON.parse(fs.readFileSync(path.join(checkout, "package.json"), "utf8")).version;
const home = fs.mkdtempSync(path.join(os.tmpdir(), "autora-old-"));
const port = 18900 + (process.pid % 90);
const model = await startModel();
const PASS = ["PATH", "LANG", "TMPDIR"];
const server = spawn(process.execPath, ["--import", "tsx", "server.ts"], {
  cwd: checkout, stdio: ["ignore", "pipe", "pipe"],
  // Nothing of this machine's own settings or keys: the folder is kept in the repository.
  env: { ...Object.fromEntries(PASS.filter((k) => process.env[k]).map((k) => [k, process.env[k]])), HOME: home, AUTORA_HOME: home, AUTORA_WORKDIR: home, AUTORA_HOST: "127.0.0.1", AUTORA_PORT: String(port), PORT: String(port),
    AUTORA_TLS: "0", AUTORA_ALL_TOOLS: "1", AUTORA_RECALL_JUDGE: "off", AUTORA_ROUTE_JUDGE: "off", AUTORA_AUTO_SUBSCRIPTIONS: "0", NODE_ENV: "production" },
});
let said = "";
for (const out of [server.stdout, server.stderr]) out.on("data", (d) => { said += d; });
const ended = new Promise((r) => server.once("exit", r));
const base = `http://127.0.0.1:${port}`;
try {
  for (let i = 0; !(await fetch(`${base}/api/settings`).then((r) => r.ok, () => false)); i++) {
    if (i > 300 || server.exitCode !== null) throw new Error(`${version} did not start:\n${said.slice(-3000)}`);
    await new Promise((r) => setTimeout(r, 200));
  }
  await fill(base, `http://127.0.0.1:${model.port}/v1`);
  const was = await look(base);
  server.kill("SIGTERM");
  await ended;
  const out = path.join(import.meta.dirname, "..", "tests/fixtures/old-data", version);
  fs.rmSync(out, { recursive: true, force: true });
  // Only what a person would miss: not its logs, its keys for notifications and https, nor what it measured of this machine.
  const LEAVE = /(^|\/)(logs|tls|webpush\.json|inventory\.json|tool-health\.json|model-scores\.json|error-budget\.json|\.[^/]+)(\/|$)/;
  fs.cpSync(path.join(home, "settings"), path.join(out, "data/settings"), { recursive: true, filter: (from) => !LEAVE.test(path.relative(home, from)) });
  fs.writeFileSync(path.join(out, "was.json"), `${JSON.stringify(was, null, 1)}\n`);
  console.log(`${version}: ${Object.keys(was.chats).length} chats, ${Object.keys(was.files).length} files`);
} catch (err) {
  console.error(err.message, said.slice(-2000));
  process.exitCode = 1;
} finally {
  server.kill("SIGKILL");
  await model.stop();
  fs.rmSync(home, { recursive: true, force: true });
}
