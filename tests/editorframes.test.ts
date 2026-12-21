/**
 * The editors that open files from anywhere (PDF, video, Office) run in Autora's window in a frame with no origin of its
 * own, so a file that finds a way to run script in them still cannot reach Autora's API. The sandbox is the window's frame
 * attribute; another site that framed the page would set none, run it with Autora's origin, and be the parent it takes
 * commands and documents from. So only Autora may frame them (frame-ancestors), and they talk to Autora's origin only.
 * Office's page also repeats the sandbox in its policy; the PDF and video pages cannot, since opened on their own they use
 * the API or the browser's storage directly. Served here from a stand-in build, so it is the built page's policy that is
 * checked, built or not.
 *
 *   npx tsx tests/editorframes.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "autora-editorframes-"));
process.env.AUTORA_STATE_DIR = path.join(dir, "state");

const { default: express } = await import("express");
const { serveSpectra } = await import("../server/spectra");
const { serveOpencut } = await import("../server/opencut");
const { serveOfficeEditors } = await import("../server/officedesk");

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

/** The page's policy as directives: name -> its values. */
function policy(header: string | null): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const part of (header ?? "").split(";")) {
    const [name, ...values] = part.trim().split(/\s+/);
    if (name) out.set(name.toLowerCase(), values);
  }
  return out;
}

/* What the windows' frames grant (SpectraWindow.tsx, OpenCutWindow.tsx, OfficeWindow.tsx): no more, and never an origin. */
const FRAME_GRANTS = ["allow-scripts", "allow-downloads", "allow-modals", "allow-popups"];

const dist = path.join(dir, "dist");
for (const page of ["spectra-editor/index.html", "opencut-editor/index.html", "office/sheets/index.html"]) {
  fs.mkdirSync(path.dirname(path.join(dist, page)), { recursive: true });
  fs.writeFileSync(path.join(dist, page), "<!doctype html><p>a stand-in editor");
}
const app = express();
serveSpectra(app, dist);
serveOpencut(app, dist);
serveOfficeEditors(app, path.join(dist, "office"));
const server = http.createServer(app);
await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

try {
  for (const [what, page] of [
    ["the PDF editor", "/spectra-editor/index.html"],
    ["the video editor", "/opencut-editor/index.html"],
    ["the Office editors", "/office-app/sheets/index.html"],
  ] as const) {
    await test(`only Autora may frame ${what}`, async () => {
      const res = await fetch(`${base}${page}`);
      assert.equal(res.status, 200);
      assert.match(await res.text(), /a stand-in editor/);
      const csp = policy(res.headers.get("content-security-policy"));
      assert.deepEqual(csp.get("frame-ancestors"), ["'self'"], `${page} can be framed by any site`);
      assert.ok(!(csp.get("sandbox") ?? []).includes("allow-same-origin"), "a sandbox that gives the page an origin is none");
    });
  }

  await test("the Office page repeats the frame's sandbox, granting what the frame grants and never an origin", async () => {
    const csp = policy((await fetch(`${base}/office-app/sheets/index.html`)).headers.get("content-security-policy"));
    assert.deepEqual([...(csp.get("sandbox") ?? [])].sort(), [...FRAME_GRANTS].sort());
  });

  await test("each window frames its editor without an origin", async () => {
    for (const file of ["src/components/SpectraWindow.tsx", "src/components/OpenCutWindow.tsx", "src/components/OfficeWindow.tsx"]) {
      const grants = [...fs.readFileSync(file, "utf8").matchAll(/sandbox="([^"]*)"/g)].map((m) => m[1].split(/\s+/).sort());
      assert.ok(grants.length > 0, `${file} frames its editor without a sandbox`);
      for (const g of grants) assert.deepEqual(g, [...FRAME_GRANTS].sort(), `${file}: ${g.join(" ")}`);
    }
  });

  await test("the editors' bridges talk to Autora's origin only: nothing is sent to any page, nothing taken from one", async () => {
    const bridges = [
      "office/shim/common.js",
      ...["host.ts", "piece.tsx", "rail.tsx", "storage.ts", "transport.ts"].map((f) => `spectra-editor/src/autora/${f}`),
      ...["bridge.ts", "piece.tsx"].map((f) => `opencut-editor/src/autora/${f}`),
    ];
    for (const file of bridges) {
      const text = fs.readFileSync(file, "utf8");
      assert.doesNotMatch(text, /postMessage\([^;]*,\s*"\*"/, `${file} sends to whatever page framed it`);
      // Every listener for messages checks where one came from (a named handler is checked where it is defined).
      const listeners = text.match(/addEventListener\("message"/g)?.length ?? 0;
      const checks = text.match(/\.origin !== location\.origin/g)?.length ?? 0;
      assert.ok(checks >= listeners, `${file} has ${listeners} message listener(s) and ${checks} origin check(s)`);
    }
  });
} finally {
  server.close();
  fs.rmSync(dir, { recursive: true, force: true });
}
console.log(`${passed} passed`);
