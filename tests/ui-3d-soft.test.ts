/**
 * Cloth, rope and springs in the 3D window itself: tried, a tablecloth drapes, a rope hangs and a spring closes up, all as they are
 * drawn; a hand takes the cloth by a corner; stopped, everything is where it was and looks as it did.
 *
 * Needs the modeller built (npm --prefix autora-3d run build:app). `SOFT_SHOTS=<dir>` also writes pictures there.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { chromium } from "playwright-core";
import { CHROME } from "./chrome";

const dist = path.resolve("dist");
if (!fs.existsSync(CHROME) || !fs.existsSync(path.join(dist, "autora-3d/index.html"))) { console.log("  skip  no browser, or the modeller is not built"); process.exit(0); }
const TYPES: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".wasm": "application/wasm" };
const server = http.createServer((req, res) => {
  const file = path.join(dist, path.normalize(new URL(req.url ?? "/", "http://x").pathname));
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream" });
  fs.createReadStream(file).pipe(res);
});
await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
const shots = process.env.SOFT_SHOTS;
const browser = await chromium.launch({ executablePath: CHROME, args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] });
type Soft = { name: string; as: string; lowest: number; highest: number };
type Tried = { trying: boolean; time?: number; soft?: Soft[]; springs?: string[]; joints?: { value: number }[] };

try {
  const page = await browser.newPage({ viewport: { width: 1000, height: 720 } });
  const wrong: string[] = [];
  page.on("pageerror", (e) => wrong.push(e.message));
  await page.goto(`http://127.0.0.1:${(server.address() as AddressInfo).port}/autora-3d/index.html`);
  await page.locator("canvas").first().waitFor({ timeout: 20_000 });
  const ask = async <T>(name: string, args: unknown): Promise<T> => {
    const r = await page.evaluate(([n, a]) => (window as unknown as { craft3d: { execute: (n: string, a: unknown) => Promise<{ ok: boolean; result?: unknown; error?: unknown }> } }).craft3d.execute(n as string, a), [name, args] as const);
    assert.ok(r.ok, `${name}: ${JSON.stringify(r.error)}`);
    return r.result as T;
  };
  const until = async (what: string, ok: (t: Tried) => boolean): Promise<Tried> => {
    let t: Tried | null = null;
    for (let i = 0; i < 150; i++) { t = await ask<Tried>("ui_try", {}); if (ok(t)) return t; await page.waitForTimeout(150); }
    throw new Error(`${what}: ${JSON.stringify(t)}`);
  };
  const shot = async (name: string) => { if (shots) { fs.mkdirSync(shots, { recursive: true }); await page.screenshot({ path: path.join(shots, `${name}.png`) }); } };
  const add = async (args: Record<string, unknown>) => (await ask<{ id: string }>("shape_add", args)).id;

  await ask("shape_delete", { ids: ["body_block"] });
  const table = await add({ kind: "cylinder", width: 220, depth: 220, height: 160, x: 0, name: "Table", color: "#8a5a3c" });
  const sheet = await add({ kind: "box", width: 420, depth: 420, height: 2, x: 0, elevation: 165, name: "Tablecloth", color: "#c0392b" });
  const post = await add({ kind: "box", width: 20, depth: 20, height: 400, x: 360, name: "Post", color: "#555555" });
  const arm = await add({ kind: "box", width: 120, depth: 20, height: 20, x: 420, elevation: 380, name: "Arm", color: "#555555" });
  const rope = await add({ kind: "cylinder", width: 8, depth: 8, height: 230, x: 470, elevation: 160, name: "Rope", color: "#d9c08a" });
  const weight = await add({ kind: "sphere", width: 60, depth: 60, height: 60, x: 470, elevation: 105, name: "Weight", color: "#2c7be5" });
  const base = await add({ kind: "box", width: 80, depth: 80, height: 10, x: -360, name: "Base", color: "#555555" });
  const coil = await add({ kind: "cylinder", width: 30, depth: 30, height: 100, x: -360, elevation: 10, name: "Spring", color: "#9aa4ad" });
  const pan = await add({ kind: "box", width: 90, depth: 90, height: 20, x: -360, elevation: 112, name: "Pan", color: "#27ae60" });
  await ask("physics_set", { ids: [table, post, arm, base, coil], fixed: true });
  await ask("physics_set", { ids: [sheet], madeOf: "fabric", soft: true });
  await ask("physics_set", { ids: [rope], madeOf: "nylon", soft: true });
  await ask("physics_set", { ids: [pan], madeOf: "steel" });
  await ask("joint_set", { kind: "slider", a: pan, b: coil, at: { x: -360, y: 0, z: 112 }, axis: "z", spring: 0.5, min: -90, max: 20, name: "Plunge" });
  await ask("ui_view", {}).catch(() => {});
  await page.waitForTimeout(500);
  await shot("1-drawn");
  // tsx names the functions it compiles, which the page knows nothing of.
  await page.evaluate("globalThis.__name = (f) => f");
  const before = await page.locator("canvas").first().screenshot();

  await ask("ui_try", { on: true, around: "none" });
  const t = await until("the cloth to drape", (x) => (x.time ?? 0) > 1);
  const [cloth, line] = [t.soft!.find((x) => x.name === "Tablecloth")!, t.soft!.find((x) => x.name === "Rope")!];
  assert.ok(cloth.as === "cloth" && cloth.highest < 175 && cloth.lowest < 110, JSON.stringify(cloth));
  assert.ok(line.as === "rope" && line.lowest > 140, JSON.stringify(line));
  assert.deepEqual(t.springs, [coil]);
  assert.ok(t.joints![0].value < -5, JSON.stringify(t.joints));
  await shot("2-tried");
  console.log("  ok  a cloth drapes, a rope holds its weight and a spring closes up, in the window");

  const wind = await (async () => { await ask("ui_try", { wind: 15 }); await page.waitForTimeout(1500); return ask<Tried>("ui_try", {}); })();
  assert.ok(wind.time! > t.time!, "a wind keeps it going");
  await shot("3-wind");
  await ask("ui_try", { wind: 0 });
  console.log("  ok  a wind blows on it");

  // A hand, where the cloth is on the screen: taken hold of and lifted.
  const spot = await ask<{ targets?: unknown }>("ui_try", {}).then(() => page.evaluate(() => { const r = document.querySelector("canvas")!.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }));
  const high = (await ask<Tried>("ui_try", {})).soft!.find((x) => x.name === "Tablecloth")!.highest;
  await page.mouse.move(spot.x, spot.y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) { await page.mouse.move(spot.x, spot.y - i * 18); await page.waitForTimeout(40); }
  const up = await until("the cloth to come up", (x) => x.soft!.find((s) => s.name === "Tablecloth")!.highest > high + 15);
  await shot("4-held");
  await page.mouse.up();
  assert.ok(up.trying);
  console.log("  ok  a hand lifts the cloth");

  await ask("ui_try", { on: false });
  for (let i = 0; i < 40 && (await ask<Tried>("ui_try", {})).trying; i++) await page.waitForTimeout(100);
  await page.waitForTimeout(1200);
  await shot("5-back");
  const after = await page.locator("canvas").first().screenshot();
  const differ = await page.evaluate(async ([a, b]) => {
    const px = async (s: string) => { const i = new Image(); i.src = `data:image/png;base64,${s}`; await i.decode(); const c = document.createElement("canvas"); c.width = i.width; c.height = i.height; const x = c.getContext("2d")!; x.drawImage(i, 0, 0); return x.getImageData(0, 0, i.width, i.height).data; };
    const [p, q] = [await px(a), await px(b)];
    let n = 0;
    for (let i = 0; i < p.length; i += 4) if (Math.abs(p[i] - q[i]) + Math.abs(p[i + 1] - q[i + 1]) + Math.abs(p[i + 2] - q[i + 2]) > 60) n++;
    return n / (p.length / 4);
  }, [before.toString("base64"), after.toString("base64")]);
  assert.ok(differ < 0.01, `it looks as it did: ${differ}`);
  assert.deepEqual(wrong, []);
  console.log("  ok  stopped, everything is where it was drawn");
  console.log("\n4 passed");
} finally {
  await browser.close();
  server.close();
}
