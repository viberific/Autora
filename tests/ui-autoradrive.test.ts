/**
 * A test drive through the agent loop, in a real browser: asked to test-drive Autora, the agent opens its own interface on a
 * phone in a test chat, sees the controls and a picture, talks to the test chat's agent and reads its reply, writes the report
 * and closes the drive, which deletes the test chat. The test chat's agent cannot start a drive of its own.
 *
 *   npx tsx tests/ui-autoradrive.test.ts          (needs npm run build, for the page)
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { startApp, type Seen } from "./e2e-harness";
import { CHROME } from "./chrome";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

const text = (c: unknown) => (typeof c === "string" ? c : Array.isArray(c) ? c.map((p: any) => p?.text ?? "").join("") : JSON.stringify(c));
/** The chat a request is for, by what the person first said in it (a picture a tool returned comes back as a later user message). */
const firstUser = (req: Seen) => text(req.messages.find((m) => m.role === "user")?.content);
const toolCount = (req: Seen) => req.messages.filter((m) => m.role === "tool").length;

async function main() {
  if (!CHROME || !fs.existsSync(CHROME)) { console.log("  skip  no browser here"); return; }
  if (!fs.existsSync("dist/index.html")) { console.log("  skip  no build (npm run build)"); return; }
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "autora-drive-repo-"));
  fs.mkdirSync(path.join(repo, ".git"));
  fs.writeFileSync(path.join(repo, "package.json"), JSON.stringify({ name: "autora" }));

  const app = await startApp({ env: { AUTORA_BROWSER_PATH: CHROME } });
  try {
    const ASK = "Test-drive Autora's interface on a phone, as if you were a user";
    const HELLO = "Hello, test chat";
    app.decide = (req) => {
      if (!req.tools.length) return null;
      const said = firstUser(req);
      const n = toolCount(req);
      if (said.includes(HELLO)) {
        // The test chat's own agent (a new chat plans first): it builds, tries to drive Autora in turn, then answers.
        if (n === 0) return { tools: [{ name: "set_mode", args: { to: "build", reason: "a small task" } }] };
        if (n === 1) return { tools: [{ name: "autora_drive", args: { action: "look" } }] };
        return { text: "Hello from the test chat." };
      }
      if (!said.includes(ASK)) return null;
      const steps = [
        { tools: [{ name: "autora_drive", args: { action: "open", device: "phone", goal: "smoke" } }] },
        { tools: [{ name: "autora_drive", args: { action: "chat", text: HELLO, wait_s: 60 } }] },
        { tools: [{ name: "autora_drive", args: {
          action: "report", repo, title: "Smoke drive", summary: "It opens and answers.",
          findings: [{ title: "A sample finding", principle: "pleasant", severity: "low", where: "Composer", happened: "Typed hello.", suggestion: "Nothing." }],
        } }] },
        { tools: [{ name: "autora_drive", args: { action: "close" } }] },
        { text: "Done." },
      ];
      return steps[Math.min(n, steps.length - 1)]!;
    };
    const before = new Set(((await app.api("GET", "/api/sessions")).body as Array<{ id: string }>).map((s) => s.id));
    const s = await app.newSession("Driver", "build");
    before.add(s);
    await app.turn(s, ASK, 150_000);

    const results = app.seen.flatMap((req) => req.messages.filter((m) => m.role === "tool").map((m) => text(m.content)));
    const firstWith = (re: RegExp) => results.find((r) => re.test(r)) ?? "";

    await test("open shows Autora on a phone in a test chat: the rubric, the controls by ref, and a picture", async () => {
      const opened = firstWith(/Opened Autora as a person sees it/);
      assert.ok(opened, results.join("\n---\n").slice(0, 2000));
      assert.match(opened, /Rubric:\n- adaptive/);
      assert.match(opened, /Autora on a phone \(390×844\)/);
      assert.match(opened, /e\d+ textbox "Ask Autora"/, "the composer is a control with a ref");
      const events = await app.events(s);
      assert.ok(events.some((e) => e.kind === "media.image"), "the person sees what the drive sees");
    });

    await test("chat speaks as the person in the test chat and reads back its agent's reply", async () => {
      assert.match(firstWith(/Its reply:/), /Hello from the test chat\./);
    });

    await test("the test chat's own agent cannot start a drive", async () => {
      assert.ok(results.some((r) => /cannot start a drive of its own/.test(r)), "refused in the drive chat");
    });

    await test("report writes the drive and its finding into the checkout; close deletes the test chat", async () => {
      const reports = fs.readdirSync(path.join(repo, "docs", "test-drives"));
      assert.equal(reports.length, 1);
      const md = fs.readFileSync(path.join(repo, "docs", "test-drives", reports[0]!), "utf8");
      assert.match(md, /# Test drive: Smoke drive/);
      assert.match(md, /## Steps\n\n- .* open: phone \//);
      assert.match(md, /chat: said "Hello, test chat"/);
      assert.equal(fs.readdirSync(path.join(repo, "docs", "improvements")).length, 1);
      assert.match(firstWith(/Closed the drive/), /deleted its test chat/);
      const after = ((await app.api("GET", "/api/sessions")).body as Array<{ id: string }>).map((x) => x.id).filter((id) => !before.has(id));
      assert.deepEqual(after, [], "no test chat is left behind");
    });
  } finally {
    await app.stop();
  }
  console.log(`ui-autoradrive: ${passed} passed, 0 failed`);
}

await main();
