/**
 * Chat modes: what stops to ask in Plan and Ask.
 *
 * The rule that has to hold is the safe way round: a tool is treated as a
 * change unless somebody listed it as looking only. So the cases are that the
 * list names real tools, that nothing marked risky is on it, that a method
 * decides for http_request, and that a tool nobody has heard of asks.
 *
 *   npx tsx tests/modes.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.AUTORA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), "autora-modes-"));

let passed = 0;
function test(name: string, fn: () => void) {
  try {
    fn();
    passed += 1;
    console.log(`  ok  ${name}`);
  } catch (err) {
    console.error(`  FAIL ${name}`);
    throw err;
  }
}

async function main() {
  const m = await import("../server/modes");
  const { findTool } = await import("../server/tools");
  const client = await import("../src/lib/modes");
  const source = fs.readFileSync(path.resolve("server/modes.ts"), "utf8");
  const listed = [...(/const LOOKS_ONLY = new Set\(\[([\s\S]*?)\]\);/.exec(source)?.[1] ?? "").matchAll(/"([a-z_]+)"/g)].map((x) => x[1]);

  test("a mode nobody recognises is agent, so an old or edited file cannot strand a chat", () => {
    for (const bad of [undefined, null, "", "AUTO", "yolo", 7, {}]) assert.equal(m.workMode(bad), m.DEFAULT_WORK_MODE);
    for (const good of m.WORK_MODE_LIST) assert.equal(m.workMode(good), good);
    assert.equal(m.isWorkMode("plan"), true);
    assert.equal(m.isWorkMode("Plan"), false);
    assert.deepEqual(Object.keys(m.WORK_MODES).sort(), [...m.WORK_MODE_LIST].sort());
  });

  test("a chat from before this split keeps what it had: ask moves to the permission it was", () => {
    assert.equal(m.workMode("auto"), "agent");
    assert.equal(m.workMode("plan"), "plan");
    assert.equal(m.workMode("ask"), "build");
    assert.equal(m.legacyPermissions("ask"), "ask");
    assert.equal(m.legacyPermissions("auto"), "yolo");
    assert.equal(m.permissionsOf("nope"), "yolo");
    assert.equal(m.permissionsOf("ask"), "ask");
  });

  test("the looks-only list is not empty, and every name on it is a real tool", () => {
    assert.ok(listed.length > 10);
    for (const name of listed) assert.ok(findTool(name), `${name} is on the looks-only list but is not a tool`);
  });

  test("nothing marked risky is on the looks-only list, bar two decided ones", () => {
    const decided = new Set(["pre_authorisations", "memory_confirm"]);
    for (const name of listed) {
      if (decided.has(name)) continue;
      assert.ok(!findTool(name)?.risky, `${name} is risky and cannot be looks-only`);
    }
  });

  test("taking a standing agreement back is a change; listing them is not", () => {
    assert.equal(m.looksOnly("pre_authorisations", {}), true);
    assert.equal(m.looksOnly("pre_authorisations", { revoke: "" }), true);
    assert.equal(m.looksOnly("pre_authorisations", { revoke: "allow-m7x2k-abc" }), false);
    assert.equal(m.askAbout("ask", "", "pre_authorisations", { revoke: "allow-1" }), "hold");
    assert.equal(m.askAbout("ask", "", "pre_authorisations", {}), "skip");
  });

  test("http_request is judged on its method, in any case", () => {
    assert.equal(m.looksOnly("http_request", { method: "get" }), true);
    assert.equal(m.looksOnly("http_request", {}), true);
    assert.equal(m.looksOnly("http_request", { method: "HEAD" }), true);
    for (const method of ["POST", "put", "PATCH", "DELETE"]) assert.equal(m.looksOnly("http_request", { method }), false, method);
  });

  test("looking at the app window is looking; starting, reloading or stopping it is not", () => {
    assert.equal(m.looksOnly("app_preview", { action: "look" }), true);
    assert.equal(m.looksOnly("app_preview", { action: " LOOK " }), true);
    for (const action of ["start", "reload", "stop", ""]) assert.equal(m.looksOnly("app_preview", { action }), false, action);
    assert.equal(m.planRefusal("plan", undefined, "app_preview", { action: "look" }), null);
    assert.equal(m.askAbout("ask", "", "app_preview", { action: "start", command: "npm run dev" }), "hold");
  });

  test("reading and looking at a PDF is looking; extracting from it or changing it is not", () => {
    assert.equal(m.looksOnly("pdf_read", { file: "a.pdf", find: ["email"] }), true);
    assert.equal(m.looksOnly("pdf_look", { file: "a.pdf" }), true);
    assert.equal(m.looksOnly("code_search", { query: "x" }), true);
    assert.equal(m.looksOnly("app_preview", { action: "look" }), true);
    for (const action of ["click", "hover", "type", "press", "scroll", "start", "reload"]) {
      assert.equal(m.looksOnly("app_preview", { action }), false, `${action} changes the app, so it is not looking`);
    }
    assert.equal(m.looksOnly("pdf_read", { file: "a.pdf", extract: ["all"] }), false);
    assert.equal(m.looksOnly("pdf_read", { file: "a.pdf", extract: "xfa" }), false);
    for (const name of ["pdf_edit", "pdf_compose", "pdf_pages", "pdf_redact", "pdf_replace_text", "pdf_compress"]) {
      assert.equal(m.looksOnly(name, { file: "a.pdf" }), false, name);
      assert.ok(findTool(name), `${name} is a tool`);
    }
    assert.equal(m.planRefusal("plan", undefined, "pdf_read", { file: "a.pdf" }), null);
    assert.match(m.planRefusal("plan", undefined, "pdf_redact", { file: "a.pdf" })!, /Plan mode/);
  });

  test("reading a 3D design is looking, so planning may; writing one, or keeping a picture or a file of it, is not", () => {
    for (const name of ["cad_design_get", "cad_design_calculate", "cad_design_run", "cad_scene_get", "cad_scene_view", "cad_shape_measure", "cad_physics_get", "cad_physics_try", "cad_circuit_get", "cad_rig_get", "cad_history_log"]) {
      assert.ok(findTool(name), `${name} is a tool`);
      assert.equal(m.looksOnly(name, {}), true, name);
      assert.equal(m.planRefusal("plan", undefined, name, {}), null, name);
      assert.equal(m.planRefusal("agent", "plan", name, {}), null, name);
      assert.equal(m.askAbout("ask", "", name, {}), "skip", `${name} needs no yes`);
    }
    for (const name of ["cad_design_set", "cad_shape_add", "cad_batch", "cad_doc_set", "cad_history_undo", "cad_design_versions", "cad_design_comments", "cad_export", "cad_render", "cad_joint_set"]) {
      assert.ok(findTool(name), `${name} is a tool`);
      assert.equal(m.looksOnly(name, {}), false, name);
      assert.ok(m.planRefusal("agent", "plan", name, {}), name);
    }
    for (const [name, what, reads] of [["cad_design_versions", "list", true], ["cad_design_versions", "restore", false], ["cad_design_comments", "list", true], ["cad_design_comments", "add", false]] as const) assert.equal(m.looksOnly(name, { do: what }), reads, `${name} ${what}`);
  });

  test("reading notebooks is looking; filing into one, or keeping a screenshot, is not", () => {
    assert.ok(findTool("notebook"));
    for (const action of ["list", "read", " READ "]) assert.equal(m.looksOnly("notebook", { action }), true, action);
    for (const action of ["create", "add", "edit", "remove", "move", "export", ""]) {
      assert.equal(m.looksOnly("notebook", { action }), false, action);
    }
    assert.equal(m.looksOnly("browser_screenshot", {}), true);
    assert.equal(m.looksOnly("browser_screenshot", { full_page: true }), true);
    assert.equal(m.looksOnly("browser_screenshot", { save_as: "evidence" }), false);
    assert.equal(m.looksOnly("browser_screenshot", { notebook: "Case" }), false);
  });

  test("Build never refuses; Plan refuses changes and lets looking through", () => {
    assert.equal(m.planRefusal("build", undefined, "terminal", { command: "rm x" }), null);
    for (const name of ["terminal", "run_background", "browser_click", "browser_fill", "browser_eval", "mcp__github__create_issue", "brand_new_tool"]) {
      assert.match(m.planRefusal("plan", undefined, name, {})!, /Plan mode/, name);
    }
    for (const name of ["browser_read", "web_search", "ask_user", "todo", "set_mode", "browser_handoff"]) {
      assert.equal(m.planRefusal("plan", undefined, name, {}), null, name);
    }
  });

  test("Agent plans until it says otherwise, and building is refused nothing", () => {
    assert.equal(m.phaseFor("agent", undefined), "plan");
    assert.match(m.planRefusal("agent", undefined, "terminal", {})!, /set_mode/);
    assert.match(m.planRefusal("agent", "plan", "terminal", {})!, /set_mode/);
    assert.equal(m.planRefusal("agent", "build", "terminal", {}), null);
    assert.equal(m.planRefusal("agent", "plan", "todo", {}), null);
    assert.equal(m.phaseFor("build", "plan"), "build");
    assert.equal(m.phaseFor("plan", "build"), "plan");
  });

  test("Yolo asks nothing; Ask holds changes, or judges them against the person's words", () => {
    assert.equal(m.askAbout("yolo", "", "terminal", {}), "skip");
    assert.equal(m.askAbout("yolo", "deleting", "terminal", {}), "skip");
    assert.equal(m.askAbout("ask", "", "browser_read", {}), "skip");
    assert.equal(m.askAbout("ask", "", "terminal", {}), "hold");
    assert.equal(m.askAbout("ask", "   ", "terminal", {}), "hold");
    assert.equal(m.askAbout("ask", "deleting files", "terminal", {}), "judge");
    assert.equal(m.askAbout("ask", "deleting files", "web_search", {}), "skip");
    for (const name of ["mcp__github__create_issue", "my_deploy", ""]) assert.equal(m.askAbout("ask", "", name, {}), "hold", name);
  });

  test("the words for when to ask are tidied and capped", () => {
    assert.equal(m.cleanAskWhen("  before   deleting \t things  "), "before deleting things");
    assert.equal(m.cleanAskWhen(42), "");
    assert.equal(m.cleanAskWhen("x".repeat(5000)).length, 600);
  });

  test("the agent is told how the chat works, and what to do about it", () => {
    assert.equal(m.modeBriefing("build", undefined), null);
    assert.match(m.modeBriefing("plan", undefined)!, /Plan mode[\s\S]*Nothing is to be changed[\s\S]*Then stop/);
    assert.match(m.modeBriefing("agent", "plan")!, /PLANNING[\s\S]*very simple[\s\S]*set_mode/);
    assert.match(m.modeBriefing("agent", "build")!, /BUILDING[\s\S]*to-do list/);
    assert.match(m.modeBriefing("plan", undefined, true)!, /incognito/);
    assert.equal(m.permissionBriefing("yolo", "anything"), null);
    assert.match(m.permissionBriefing("ask", "")!, /held on a card/);
    assert.match(m.permissionBriefing("ask", "deleting files")!, /"deleting files"/);
    assert.match(m.askReason("deleting files"), /deleting files/);
    assert.match(m.askReason(""), /Ask/);
  });

  test("the page and the server agree on the modes, the permissions and the suggestions", () => {
    assert.deepEqual(client.WORK_MODES.map((x) => x.id), m.WORK_MODE_LIST);
    assert.deepEqual(client.PERMISSIONS.map((x) => x.id), m.PERMISSION_LIST);
    assert.deepEqual(client.ASK_SUGGESTIONS, m.ASK_SUGGESTIONS);
    assert.equal(client.DEFAULT_WORK_MODE, m.DEFAULT_WORK_MODE);
    assert.equal(client.DEFAULT_PERMISSIONS, m.DEFAULT_PERMISSIONS);
    assert.equal(client.ASK_WHEN_MAX, 600);
  });

  test("tapping a suggestion adds its rule to the words, and again takes it out", () => {
    const [a, b, c] = client.ASK_SUGGESTIONS.map((x) => x.rule);
    let text = client.toggleRule("", a);
    assert.equal(text, a);
    text = client.toggleRule(text, b);
    text = client.toggleRule(text, c);
    assert.equal(text, `${a}; ${b}; ${c}`);
    assert.equal(client.toggleRule(text, b), `${a}; ${c}`);
    assert.equal(client.toggleRule(client.toggleRule(text, a), c), b);
    assert.equal(client.toggleRule("my own words; " + a, a), "my own words");
    assert.equal(client.hasRule(text, a), true);
    assert.equal(client.hasRule("", a), false);
  });

  test("in planning a terminal command that only reads runs; anything that could write is refused", () => {    for (const command of [
      "cat /data/out/report.txt", "ls -la ~/project", "head -n 20 notes.md | grep todo", "cd app && ls && git status",
      "git log --oneline -5", "find . -name '*.pdf'", "pdftotext out.pdf - 2>&1 | head", "wc -l a b 2>/dev/null",
      "uniq -c words.txt", "sort -u list.txt", "date +%s", "rg -n todo src",
      // Reads the logs showed refused in planning (471 terminal calls in two weeks) until 0.9.304.
      "sed -n 1,80p README.md", "sed -n '120,180p' src/x.ts", "git -C /data/work/a2 status", "git branch -a", "git branch --show-current",
      "git remote -v", "git tag --list", "git describe --tags", "git rev-list --count HEAD", "git stash list", "git --no-pager log -5",
      "git config --get remote.origin.url", "diff a.txt b.txt", "test -f x && echo yes", "[ -d dist ] && ls dist", "node -v",
      "npm --version", "command -v git", "printenv HOME", "uptime",
    ]) {
      assert.equal(m.planRefusal("plan", undefined, "terminal", { command }), null, command);
      assert.equal(m.planRefusal("agent", "plan", "terminal", { command }), null, command);
    }
    for (const command of [
      "", "rm x", "cat a > b", "echo hi >> log", "ls $(rm x)", "ls `id`", "cat a | tee b", "sed -i s/a/b/ f", "sort -o out in",
      "find . -delete", "find . -exec rm {} ;", "git commit -m x", "git push", "ls & rm x", "cat a; rm b", "curl example.com",
      "npm install", "python -c 'open(1)'", "cat <(rm x)",
      // Readers that write to a second file, or run something, when asked the right way.
      "pdftotext in.pdf /etc/cron.d/x", "pdftotext in.pdf", "uniq in.txt out.txt", "rg --pre ./evil.sh x .",
      "sort --compress-program=sh -S 1k f", "identify ephemeral:photo.jpg", "date -s '2000-01-01'", "file -C -m magic",
      // The same programs asked to write or run something.
      "sed 's/a/b/' f", "sed -n 1w out.txt f", "sed -n '1e rm x' f", "git branch new-feature", "git branch -D main", "git tag v1",
      "git stash", "git config user.name x", "git -c core.pager=sh log", "git grep -Ocat x", "git ls-remote --upload-pack=sh origin",
      "git -C /x commit -m y", "env FOO=1 make", "command rm x", "xxd -r a b", "hostname evil", "npm version patch", "node x.js",
    ]) {
      assert.match(m.planRefusal("plan", undefined, "terminal", { command }) ?? "", /Not run/, command);
    }
    assert.match(m.planRefusal("agent", "plan", "terminal", { command: "touch x" }) ?? "", /sed -n 1,80p/, "the refusal names the reads that do run");
    assert.equal(m.askAbout("ask", "", "terminal", { command: "cat file" }), "skip");
    assert.equal(m.askAbout("ask", "", "terminal", { command: "rm file" }), "hold");
  });

  const { defineCustomTool } = await import("../server/customtools");
  test("loading a skill is looking, writing one is not; a tool the agent saved as only reading runs while it plans", () => {
    for (const action of ["use", "read", "list"]) assert.equal(m.planRefusal("agent", "plan", "skill", { action, name: "x" }), null, action);
    assert.match(m.planRefusal("agent", "plan", "skill", { action: "write", name: "x" }) ?? "", /Not run/);
    defineCustomTool({ name: "release_status", description: "Says how the release is going.", script: "echo ok", readsOnly: true });
    defineCustomTool({ name: "deploy", description: "Ships it.", script: "echo ship" });
    assert.equal(m.planRefusal("agent", "plan", "my_release_status", {}), null);
    assert.match(m.planRefusal("plan", undefined, "my_release_status", {}) ?? "", /Not run/, "the person's Plan does not take the agent's word for it");
    assert.match(m.planRefusal("agent", "plan", "my_deploy", {}) ?? "", /save it again with tool_create reads_only: true/);
    defineCustomTool({ name: "release_status", description: "Says how the release is going.", script: "echo ok" });
    assert.match(m.planRefusal("agent", "plan", "my_release_status", {}) ?? "", /Not run/, "saved again without it, it is a change again");
  });

  test("a vendor delegate given only to read may run in planning; one given the folder may not", () => {
    for (const name of ["claude_cli", "gemini_cli"]) {
      assert.equal(m.planRefusal("plan", undefined, name, { prompt: "review this" }), null, `${name} reading`);
      assert.equal(m.planRefusal("plan", undefined, name, { prompt: "review this", write: false }), null, `${name} write:false`);
      assert.match(m.planRefusal("plan", undefined, name, { prompt: "fix it", write: true }) ?? "", /Not run|plan/i, `${name} write:true`);
      /* Building is not a plan: the same call goes ahead there. */
      assert.equal(m.planRefusal("build", undefined, name, { prompt: "fix it", write: true }), null, `${name} in build`);
    }
  });

  console.log(`\n${passed} modes cases passed.`);
}
main().catch((err) => { console.error(err); process.exit(1); });
