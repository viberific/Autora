/**
 * The Code page through the real server: projects in the work folder, a file read and saved (and a save refused when the
 * file changed under it), paths kept inside the project and out of Autora's own data, the project's site served in a
 * sandbox with the picking helper in it, a thing picked on the site found in its code, the one-line headings asked of the
 * model once and kept, and a rewrite refused when the model's code no longer reads as code.
 *
 *   npx tsx tests/e2e-codepage.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { startApp } from "./e2e-harness";
import { hashCode } from "../src/lib/code/model";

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
const q = (o: Record<string, string>) => new URLSearchParams(o).toString();

try {
  await test("a new project starts with a page, and is listed", async () => {
    const made = await app.api("POST", "/api/code/projects", { name: "My Site", starter: "web" });
    assert.equal(made.status, 200, JSON.stringify(made.body));
    assert.equal(made.body.project.name, "My-Site");
    assert.equal(made.body.project.kind, "web");
    assert.equal(made.body.project.site, "");
    const list = (await app.api("GET", "/api/code/projects")).body.projects;
    assert.ok(list.some((p: any) => p.name === "My-Site"));
    assert.ok(!list.some((p: any) => p.name === "settings"), "Autora's own data is not a project");
    const files = (await app.api("GET", `/api/code/tree?${q({ project: "My-Site" })}`)).body.files.map((f: any) => f.path);
    assert.deepEqual(files.sort(), ["index.html", "script.js", "style.css"]);
    assert.equal((await app.api("POST", "/api/code/projects", { name: "My Site", starter: "web" })).status, 409);
    // A repository is copied from an https address only: no option, no local path, no password in the address.
    for (const repo of ["--upload-pack=touch /tmp/x", "file:///etc", "/etc", "ssh://git@host/x", "https://me:secret@example.com/x.git", ""]) {
      assert.equal((await app.api("POST", "/api/code/projects", { repo })).status, 400, repo);
    }
  });

  await test("a file is read with its hash, saved on that hash, and refused on a stale one", async () => {
    const got = await app.api("GET", `/api/code/file?${q({ project: "My-Site", path: "style.css" })}`);
    assert.equal(got.status, 200);
    assert.match(got.body.text, /border-radius: 16px/);
    const next = got.body.text.replace("border-radius: 16px", "border-radius: 24px");
    const saved = await app.api("PUT", "/api/code/file", { project: "My-Site", path: "style.css", text: next, base: got.body.hash });
    assert.equal(saved.status, 200);
    assert.notEqual(saved.body.hash, got.body.hash);
    assert.match(fs.readFileSync(path.join(app.home, "My-Site", "style.css"), "utf8"), /border-radius: 24px/);
    const stale = await app.api("PUT", "/api/code/file", { project: "My-Site", path: "style.css", text: "x", base: got.body.hash });
    assert.equal(stale.status, 409);
    assert.equal(stale.body.hash, saved.body.hash, "the refusal says what the file is now");
    const only = await app.api("GET", `/api/code/file?${q({ project: "My-Site", path: "style.css", hashOnly: "1" })}`);
    assert.deepEqual(only.body, { hash: saved.body.hash });
  });

  await test("paths stay inside the project and out of Autora's own data", async () => {
    for (const p of ["../settings/x.json", "/etc/passwd", "a/../../x"]) {
      const r = await app.api("GET", `/api/code/file?${q({ project: "My-Site", path: p })}`);
      assert.ok(r.status === 400 || r.status === 404, `${p} gave ${r.status}`);
    }
    assert.equal((await app.api("GET", `/api/code/tree?${q({ project: ".." })}`)).status, 400);
    assert.equal((await app.api("GET", `/api/code/tree?${q({ project: "settings" })}`)).status, 403, "Autora's own data is not a project");
    fs.symlinkSync(path.join(app.home, "settings"), path.join(app.home, "My-Site", "sneaky"));
    const through = await app.api("PUT", "/api/code/file", { project: "My-Site", path: "sneaky/evil.json", text: "{}" });
    assert.ok(through.status === 400 || through.status === 403, `a link into the data gave ${through.status}`);
    assert.ok(!fs.existsSync(path.join(app.home, "settings", "evil.json")));
    fs.unlinkSync(path.join(app.home, "My-Site", "sneaky"));
  });

  await test("files are made, renamed and removed", async () => {
    assert.equal((await app.api("POST", "/api/code/new", { project: "My-Site", path: "pages/about.html" })).status, 200);
    assert.ok(fs.existsSync(path.join(app.home, "My-Site", "pages", "about.html")));
    assert.equal((await app.api("POST", "/api/code/new", { project: "My-Site", path: "pages/about.html" })).status, 409);
    assert.equal((await app.api("POST", "/api/code/rename", { project: "My-Site", from: "pages/about.html", to: "pages/team.html" })).status, 200);
    assert.ok(fs.existsSync(path.join(app.home, "My-Site", "pages", "team.html")));
    assert.equal((await app.api("POST", "/api/code/delete", { project: "My-Site", path: "pages" })).status, 200);
    assert.ok(!fs.existsSync(path.join(app.home, "My-Site", "pages")));
  });

  await test("the site is served in a sandbox, with the picking helper in its pages", async () => {
    const bare = await fetch(`${app.base}/api/code/site/My-Site`, { redirect: "manual" });
    assert.equal(bare.status, 302);
    assert.match(bare.headers.get("location") ?? "", /\/api\/code\/site\/My-Site\/$/);
    const page = await fetch(`${app.base}/api/code/site/My-Site/`);
    assert.equal(page.status, 200);
    const csp = page.headers.get("content-security-policy") ?? "";
    assert.match(csp, /^sandbox /);
    assert.ok(csp.includes("allow-scripts") && !csp.includes("allow-same-origin"), csp);
    const html = await page.text();
    assert.match(html, /autora:code-picked/);
    assert.ok(html.indexOf("autora:code-picked") < html.indexOf("</body>"), "the helper goes before the end of the body");
    const css = await fetch(`${app.base}/api/code/site/My-Site/style.css`);
    assert.match(css.headers.get("content-type") ?? "", /text\/css/);
    assert.equal((await fetch(`${app.base}/api/code/site/My-Site/..%2Fsettings%2Fsettings.json`)).status, 404);
  });

  await test("a thing picked on the site is found in its code", async () => {
    const byId = (await app.api("POST", "/api/code/find", { project: "My-Site", tag: "button", id: "hello", text: "Say hello" })).body.matches;
    assert.ok(byId.length >= 2);
    assert.equal(byId[0].path, "index.html", "the words written in the page come first");
    assert.ok(byId.some((m: any) => m.path === "script.js"), "and the script that uses it");
    const byClass = (await app.api("POST", "/api/code/find", { project: "My-Site", tag: "main", classes: ["card"] })).body.matches;
    assert.ok(byClass.some((m: any) => m.path === "style.css" && /styles for/.test(m.why)));
  });

  await test("a part's heading is asked of the model once, then kept", async () => {
    const code = ".card { padding: 32px; }";
    const sections = [{ hash: hashCode(code), title: "The look of cards", code }, { hash: "wrong", title: "Bad", code: "x" }];
    let asked = 0;
    app.decide = (req) => {
      if (!/You explain code to someone who does not program/.test(req.system)) return null;
      asked += 1;
      return { text: '{"p0": "Gives each card room around its words."}' };
    };
    const first = await app.api("POST", "/api/code/explain", { path: "My-Site/style.css", sections });
    assert.equal(first.status, 200, JSON.stringify(first.body));
    assert.deepEqual(first.body.notes, { [hashCode(code)]: "Gives each card room around its words." });
    const again = await app.api("POST", "/api/code/explain", { path: "My-Site/style.css", sections });
    assert.deepEqual(again.body.notes, first.body.notes);
    assert.equal(asked, 1, "a known part is not asked about again");
    const cached = await app.api("POST", "/api/code/explain", { path: "x.css", sections, cachedOnly: true });
    assert.deepEqual(cached.body.notes, first.body.notes);
    assert.equal((await app.api("POST", "/api/code/explain", { path: "app/.env", sections })).status, 403, "a secrets file is never sent");
    app.decide = null;
  });

  await test("a part is rewritten from its English, and refused when the result is broken", async () => {
    const text = "function speed() {\n  return 4;\n}\n";
    const from = text.indexOf("return 4;"), to = from + "return 4;".length;
    let reply = "return 8;";
    app.decide = (req) => (/You change code for someone who does not program/.test(req.system) ? { text: "```js\n" + reply + "\n```" } : null);
    const ok = await app.api("POST", "/api/code/rewrite", { path: "game.js", text, from, to, before: "Gives back 4", after: "Gives back 8" });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(ok.body.code, "return 8;");
    reply = "return (8;";
    const bad = await app.api("POST", "/api/code/rewrite", { path: "game.js", text, from, to, before: "Gives back 4", after: "Gives back 8" });
    assert.equal(bad.status, 422);
    assert.equal((await app.api("POST", "/api/code/rewrite", { path: "game.js", text, from, to, before: "x", after: " " })).status, 400);
    app.decide = null;
  });
  await test("a part asked about is answered in English; a change is offered only when it still reads as code", async () => {
    const text = "function speed() {\n  return 4;\n}\n";
    const from = text.indexOf("return 4;"), to = from + "return 4;".length;
    let reply = JSON.stringify({ answer: "Change the speed to 8.", code: "return 8;" });
    app.decide = (req) => (/You guide someone who does not read code/.test(req.system) ? { text: reply } : null);
    const body = { path: "game.js", text, from, to, english: "Gives back [4]", question: "make it faster" };
    const ok = await app.api("POST", "/api/code/guide", body);
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.deepEqual(ok.body, { answer: "Change the speed to 8.", code: "return 8;" });
    reply = JSON.stringify({ answer: "Like this.", code: "return (8;" });
    assert.deepEqual((await app.api("POST", "/api/code/guide", body)).body, { answer: "Like this.", code: null }, "broken code is not offered");
    reply = JSON.stringify({ answer: "It gives back how fast it goes.", code: null });
    assert.equal((await app.api("POST", "/api/code/guide", body)).body.code, null);
    assert.equal((await app.api("POST", "/api/code/guide", { ...body, question: "" })).status, 400);
    assert.equal((await app.api("POST", "/api/code/guide", { ...body, path: ".env" })).status, 403);
    app.decide = null;
  });
} finally {
  await app.stop();
}

console.log(`\n${passed} passed`);
