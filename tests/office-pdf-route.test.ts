/**
 * File › Save as PDF in a document's menu (docs/PANACEA-SPEC.md, S-W3): the window asks the desk for a PDF, and the desk has
 * the route it asks for. The route was missing, so the entry only ever said "No PDF was made".
 *
 *   npx tsx tests/office-pdf-route.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const here = import.meta.dirname ?? path.dirname(new URL(import.meta.url).pathname);
const read = (p: string) => fs.readFileSync(path.join(here, "..", p), "utf8");

let passed = 0;
function test(name: string, fn: () => void) {
  try { fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

test("the window's Save as PDF asks for a route the desk has", () => {
  const win = read("src/components/OfficeWindow.tsx");
  assert.match(win, /case "pdf":\s*\n\s*void writtenRef\.current\(\)\.then\(\(\) => fetch\(api\("\/pdf"\), \{ method: "POST" \}\)\)/, "once the last words are in the file");
  const desk = read("server/officedesk.ts");
  assert.match(desk, /app\.post\("\/api\/officedesk\/:session\/pdf"/);
});

test("the PDF is laid out by the editor and kept in Artifacts", () => {
  const desk = read("server/officedesk.ts");
  const at = desk.indexOf('app.post("/api/officedesk/:session/pdf"');
  const route = desk.slice(at, desk.indexOf("\n  });", at));
  assert.match(route, /renderToPdf\(desk\.kind, desk\.data/);
  assert.match(route, /saveArtifact\(\{[\s\S]*mime: "application\/pdf"/);
});

test("the PDF opens in the PDF window, but never over work on another PDF open there", () => {
  const desk = read("server/officedesk.ts");
  const at = desk.indexOf('app.post("/api/officedesk/:session/pdf"');
  const route = desk.slice(at, desk.indexOf("\n  });", at));
  assert.match(route, /const there = deskState\(session\)/);
  assert.match(route, /there\.items\?\.length \?\? 0\) > 0 \|\| \(there\.marks\?\.length/);
  assert.match(route, /if \(opened\) deskHooks\(session\)\.open\(/);
});

console.log(`\n${passed} passed`);
