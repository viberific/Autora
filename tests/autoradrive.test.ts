/**
 * Test drive (server/autoradrive.ts), without a browser: the hints a look gives against the rules, the findings a report
 * accepts, the report it writes (with each finding in the improvements log), and the words that bring the tool in.
 *
 *   npx tsx tests/autoradrive.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { checkFindings, hintsFor, rubricText, writeReport, RUBRIC } from "../server/autoradrive";
import { FAMILIES } from "../server/toolload";
import { findTool } from "../server/tools";

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

const control = (over: Partial<{ ref: string; role: string; name: string; disabled: boolean; covered: boolean; w: number; h: number }>) => ({
  ref: "e1", role: "button", name: "Bold", disabled: false, covered: false, x: 0, y: 0, w: 40, h: 40, ...over,
});

await test("a calm screen gives no hints", () => {
  const seen = { controls: [control({}), control({ ref: "e2", name: "Italic" })], texts: ["Quarterly plan"], overflowX: false, title: "Autora" };
  assert.deepEqual(hintsFor(seen, "desktop", []), []);
});

await test("controls that do not apply, have no name, or lie under something are each named by ref", () => {
  const seen = {
    controls: [control({ ref: "e1", disabled: true, name: "Sort" }), control({ ref: "e2", name: "" }), control({ ref: "e3", name: "Save", covered: true })],
    texts: [], overflowX: false, title: "",
  };
  const hints = hintsFor(seen, "desktop", []);
  assert.match(hints.find((h) => /cannot be used now/.test(h.text))!.text, /e1 "Sort"/);
  assert.equal(hints.find((h) => /cannot be used now/.test(h.text))!.principle, "only-needed");
  assert.match(hints.find((h) => /no name/.test(h.text))!.text, /e2 button/);
  assert.match(hints.find((h) => /lies over/.test(h.text))!.text, /e3 "Save"/);
});

await test("standing instructions, plumbing and errors are flagged; small targets and sideways scroll only where a finger is", () => {
  const seen = {
    controls: [control({ ref: "e1", name: "x", w: 20, h: 20 })],
    texts: ["Double-click the grid to add a piece", "Called panacea_open with undefined"], overflowX: true, title: "",
  };
  const phone = hintsFor(seen, "phone", ["page error: boom"]).map((h) => h.text).join("\n");
  assert.match(phone, /standing instruction/);
  assert.match(phone, /Plumbing/);
  assert.match(phone, /smaller than 32px/);
  assert.match(phone, /scrolls sideways/);
  assert.match(phone, /1 error since the last look: page error: boom/);
  assert.doesNotMatch(hintsFor(seen, "desktop", []).map((h) => h.text).join("\n"), /smaller than/);
});

await test("a crowded screen is a hint, and the limit is lower on a phone", () => {
  const many = Array.from({ length: 30 }, (_, i) => control({ ref: `e${i + 1}`, name: `b${i}` }));
  const seen = { controls: many, texts: [], overflowX: false, title: "" };
  assert.ok(hintsFor(seen, "phone", []).some((h) => /30 controls are on screen/.test(h.text)));
  assert.ok(!hintsFor(seen, "desktop", []).some((h) => /controls are on screen/.test(h.text)));
});

await test("the rubric is the person's requirements, and every finding must name one of them", () => {
  assert.deepEqual(RUBRIC.map((r) => r.id), ["adaptive", "context", "intelligent", "pleasant", "only-needed", "creativity", "friction", "complete"]);
  assert.match(rubricText(), /A real, full app/);
  assert.match(checkFindings([{ title: "t", happened: "h", suggestion: "s", principle: "vibes" }]).error ?? "", /principle is one of/);
  assert.match(checkFindings([{ title: "t", principle: "pleasant" }]).error ?? "", /needs title, happened and suggestion/);
  const ok = checkFindings([
    { title: "low one", happened: "h", suggestion: "s", principle: "pleasant", severity: "low" },
    { title: "high one", happened: "h", suggestion: "s", principle: "complete", severity: "high" },
  ]);
  assert.equal(ok.error, undefined);
  assert.deepEqual(ok.findings.map((f) => f.title), ["high one", "low one"], "most severe first");
});

await test("a report writes each finding to the improvements log and the whole drive, with a brief, secrets blanked", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "autora-drive-"));
  const at = {
    improvements: path.join(home, "improvements"), reports: path.join(home, "reports"), pictures: path.join(home, "pictures"),
    origin: { by: "Autora", model: "fake/model", version: "9.9.9" }, redact: (t: string) => t.replace(/sk-[a-z0-9]+/g, "[secret]"),
    now: new Date("2026-11-29T10:00:00Z"),
  };
  const r = writeReport("no-drive", {
    title: "Sheets on a phone", summary: "Mostly good; sorting is missing.", audience: "ai", strengths: ["Cells edit in place"],
    findings: [{
      title: "No sort on a block of cells", principle: "complete", severity: "high", where: "Sheets window, Data menu",
      happened: "Selected A1:B9 and opened Data; there was no Sort.", evidence: "key sk-abc123 shown", suggestion: "Offer Sort & filter on a block.",
    }],
  }, at);
  assert.equal(r.ok, true, r.summary);
  const md = fs.readFileSync(r.file!, "utf8");
  assert.match(md, /^# Test drive: Sheets on a phone/);
  assert.match(md, /## Brief for the agent who takes this/);
  assert.match(md, /\*\*high\*\* · A real, full app · Sheets window, Data menu/);
  assert.match(md, /## What works\n\n- Cells edit in place/);
  assert.doesNotMatch(md, /sk-abc123/);
  const entries = fs.readdirSync(at.improvements);
  assert.equal(entries.length, 1);
  const entry = fs.readFileSync(path.join(at.improvements, entries[0]!), "utf8");
  assert.match(entry, /\[complete\] Sheets window, Data menu: Selected A1:B9/);
  assert.match(entry, /area: ui/);
  assert.match(md, new RegExp(entries[0]!.replace(/\./g, "\\.")), "the report names the entry");
  assert.doesNotMatch(writeReport("no-drive", { findings: [], audience: "person" }, at).summary, /improvements log/);
});

await test("the tool is a specialist set, brought in by asking for a test drive or a UI review", () => {
  assert.ok(findTool("autora_drive"));
  const fam = FAMILIES.find((f) => f.id === "drive")!;
  assert.ok(fam.match("autora_drive"));
  for (const said of ["test-drive Autora", "do a usability pass on Panacea", "test the interface as if you're a user", "dogfood the PDF window"]) {
    assert.ok(fam.words.test(said), said);
  }
  assert.ok(!fam.words.test("write me a cover letter"));
});

console.log(`autoradrive: ${passed} passed, 0 failed`);
