/**
 * Autora 3D's page when the graphics go: a browser that gives it none is told so in words, and a picture that was taken away (a
 * phone does that to an app in the background) comes back.
 *
 * Needs the modeller built (`npm --prefix autora-3d run build`).
 *
 *   npx tsx tests/ui-3d-graphics.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { chromium } from "playwright-core";
import { CHROME } from "./chrome";

const dist = path.join(process.cwd(), "dist");
if (!fs.existsSync(CHROME) || !fs.existsSync(path.join(dist, "autora-3d/index.html"))) {
  console.log("  skip  no browser here, or the modeller is not built (npm --prefix autora-3d run build)");
  process.exit(0);
}
const TYPES: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".wasm": "application/wasm" };
const server = http.createServer((req, res) => {
  const file = path.join(dist, path.normalize(new URL(req.url ?? "/", "http://x").pathname));
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream" });
  fs.createReadStream(file).pipe(res);
});
await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/autora-3d/index.html`;
const browser = await chromium.launch({ executablePath: CHROME, args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] });

/** Wraps getContext: `none` gives no 3D graphics; `keep` holds on to the context, so the test can take it away. */
const graphics = (how: "none" | "keep") => `{
  const real = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, more) {
    if (!/webgl/.test(type)) return real.call(this, type, more);
    if (${JSON.stringify(how)} === "none") return null;
    const gl = real.call(this, type, { ...more, preserveDrawingBuffer: true });
    window.testGl ??= gl;
    return gl;
  };
}`;

try {
  {
    const page = await browser.newPage();
    await page.addInitScript(graphics("none"));
    await page.goto(url);
    await page.getByRole("alert").waitFor({ timeout: 20_000 });
    assert.match(await page.getByRole("alert").innerText(), /not giving the page any 3D graphics.*Your model is kept/s);
    assert.equal(await page.getByRole("button", { name: "Open it again" }).count(), 1);
    await page.close();
    console.log("  ok  with no graphics to draw with, it says so and how to put it right");
  }
  {
    const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
    await page.addInitScript(graphics("keep"));
    await page.goto(url);
    await page.locator("canvas").first().waitFor({ timeout: 20_000 });
    /** How many colours the picture has: an empty one has one. */
    const colours = () => page.evaluate(() => {
      const small = document.createElement("canvas");
      small.width = 90; small.height = 60;
      const c = small.getContext("2d")!;
      c.drawImage(document.querySelector("canvas")!, 0, 0, 90, 60);
      return new Set(new Uint32Array(c.getImageData(0, 0, 90, 60).data.buffer)).size;
    });
    const until = async (what: string, ok: (n: number) => boolean) => {
      let n = 0;
      for (let i = 0; i < 100; i++) { n = await colours(); if (ok(n)) return n; await page.waitForTimeout(150); }
      throw new Error(`${what}: the picture has ${n} colours`);
    };
    const before = await until("it is drawn", (n) => n > 50);
    await page.evaluate(() => {
      const w = window as unknown as { testGl: WebGLRenderingContext; testLose: WEBGL_lose_context };
      w.testLose = w.testGl.getExtension("WEBGL_lose_context")!;
      w.testLose.loseContext();
    });
    await until("it is gone", (n) => n <= 1);
    await page.evaluate(() => (window as unknown as { testLose: WEBGL_lose_context }).testLose.restoreContext());
    await until("it is back", (n) => n > before * 0.8);
    await page.close();
    console.log("  ok  a picture that was taken away comes back, with its light");
  }
} finally {
  await browser.close();
  server.close();
}
console.log("\n2 passed");
