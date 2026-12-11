/**
 * Reggie's check of the click marker (item 8): the real AppPreview, in Chromium, against a running app instance whose
 * preview is a long page. The page is drawn shrunk to fit a small window, a tap is made at a known point, and the ring
 * is measured against where the pointer actually is. npx tsx tests/probe-marker.ts
 */
import fs from "node:fs";
import http from "node:http";
import { chromium } from "playwright-core";

import { CHROME } from "./chrome";
import { startApp } from "./e2e-harness";

const say = (n: string, ok: boolean, note: string) => console.log(`${ok ? "PASS" : "FAIL"} ${n}: ${note}`);
fs.mkdirSync("/tmp/probe", { recursive: true });

const long = `<!doctype html><html><body style="font:16px sans-serif;margin:0">
  <h1 style="margin:0">Long page</h1><p>a line</p><input id="f" aria-label="A field">
  ${Array.from({ length: 60 }, (_, i) => `<p style="margin:0">Filler ${i + 1}</p>`).join("")}
</body></html>`;
const site = http.createServer((_q, r) => { r.writeHead(200, { "content-type": "text/html" }); r.end(long); });
await new Promise<void>((r) => site.listen(0, "127.0.0.1", r));
const sitePort = (site.address() as any).port;

const app = await startApp();

const browser = await chromium.launch({ executablePath: CHROME });
try {
  const s = await app.newSession("Marker probe", "build");
  const open = await app.api("POST", `/api/sessions/${s}/preview/open`, { url: `http://localhost:${sitePort}/` });
  say("preview opens", open.status === 200, `HTTP ${open.status}`);
  await new Promise((r) => setTimeout(r, 2500));

  // The real built app, served through a fake host, with the session in the address so it opens that chat.
  const page = await browser.newPage({ viewport: { width: 900, height: 620 } });
  await page.route("http://autora.test/**", async (route: any) => {
    const url = new URL(route.request().url());
    const file = `/data/work/a2-docmenu/dist${url.pathname === "/" ? "/index.html" : url.pathname}`;
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) return route.fulfill({ status: 404, body: "" });
    const type = file.endsWith(".js") ? "text/javascript" : file.endsWith(".css") ? "text/css" : file.endsWith(".html") ? "text/html" : "application/octet-stream";
    return route.fulfill({ contentType: type, body: fs.readFileSync(file) });
  });
  // The session socket: the page's socket is bridged to a relay that forwards to the test server's own and adds the
  // handshake header the browser needs (the test server's own upgrade answers without it).
  const relay = http.createServer();

  relay.on("upgrade", (req: any, socket: any) => {

    const up = http.request({ host: "127.0.0.1", port: new URL(app.base).port, path: req.url, headers: { ...req.headers, Connection: "Upgrade", Upgrade: "websocket" } });
    up.on("upgrade", (res: any, upSocket: any, upHead: any) => {

      socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${String(res.headers["sec-websocket-accept"] ?? "")}\r\n\r\n`);
      if (upHead?.length) socket.write(upHead);
      upSocket.pipe(socket); socket.pipe(upSocket);
      upSocket.on("error", () => socket.destroy());
      socket.on("error", () => upSocket.destroy());
    });
    up.on("error", () => socket.destroy());
    up.end();
  });
  await new Promise<void>((r) => relay.listen(0, "127.0.0.1", r));
  const wsPort = (relay.address() as any).port;




  await page.routeWebSocket((u: any) => String(u).includes("/ws/session-"), (ws: any) => {
    const q = new URL(ws.url());

    // The app's server does not send Sec-WebSocket-Accept, which the browser insists on: a small relay adds it.
    const server = ws.connectToServer(`ws://127.0.0.1:${wsPort}${q.pathname}${q.search}`, { timeout: 5000 });





    server.onMessage((m: any) => { try { ws.send(m); } catch { /* page gone */ } });


    ws.onMessage((m: any) => { try { server.send(m); } catch { /* server gone */ } });
  });

  // The app talks to its own origin; point every API call at the test server.
  await page.route("http://autora.test/api/**", async (route: any) => {
    const url = new URL(route.request().url());
    const res = await fetch(`http://127.0.0.1:${new URL(app.base).port}${url.pathname}${url.search}`, {
      method: route.request().method(),
      headers: { "content-type": "application/json" },
      body: ["GET", "HEAD"].includes(route.request().method()) ? undefined : route.request().postData() ?? undefined,
    }).catch(() => null);
    if (!res) return route.fulfill({ status: 502, body: "{}" });
    return route.fulfill({ status: res.status, contentType: "application/json", body: await res.text() });
  });




  // The socket server answers with a proper accept header, so the bridge can connect.
  // The app's store module, exposed to the page so the window can be told the app is open without the socket.
  await page.addInitScript(() => {
    (window as any).__forcePreview = async (open: unknown) => {
      // The store module is a chunk of the entry bundle, not a script tag: find its file name in the loaded sources.
      // The store's setter (minified) is in the entry bundle: find it by its body and run it.
      const src = await (await fetch("/assets/index-9biBe_iy.js")).text();
      const at = src.indexOf("comments:Array.isArray(t.comments)?t.comments:[]");
      if (at < 0) return "no preview setter in the bundle";
      const start = src.lastIndexOf("function ", at);
      const body = src.slice(start, at + 260);
      // The slice can start mid-statement: cut it back to the last ";" before the function.
      const clean = body.slice(body.indexOf("function "));
      // The setter's own tail is cut short: take it to the end of its body by brace counting.
      let depth = 0, end = clean.indexOf("{");
      for (let i = end; i < clean.length; i++) { if (clean[i] === "{") depth++; else if (clean[i] === "}" && --depth === 0) { end = i + 1; break; } }
      const fnSrc = clean.slice(0, end);
      const name = fnSrc.slice(9, fnSrc.indexOf("("));
      // Its globals (the listener sets, the state) live in the bundle's own scope: rebuild them beside it.
      const decl = "const Tc={open:!1,comments:[]};let qh=Tc,Pc=null;const Bh=new Set,Lc=new Set;";
      const fn = new Function(decl + fnSrc + "\nreturn " + name + ";")();
      if (typeof fn !== "function") return "not a function: " + fnSrc.slice(0, 60);
      fn(open);
      console.log("FORCE RAN", JSON.stringify(open).slice(0, 40));
    };
  });
  page.on("console", (m: any) => console.log("PAGE:", m.text().slice(0, 120)));
  await page.goto(`http://autora.test/?session=${s}`);
  await page.waitForTimeout(4000);
  // If the stream has not told the page the app window is open, say so from the page's own store and let it draw.
  if ((await page.locator(".app-area").count()) === 0) {
    console.log("FORCING (no app pane drawn)");
    const forced = await page.evaluate(() => {
      const w = window as any;
      const open = { open: true, url: "", title: "", device: "desktop", viewport: { width: 1280, height: 800 }, since: Date.now(), how: "url", comments: [], errors: 0, consoleErrors: [], serverDown: null };
      return w.__forcePreview(open).catch((e: any) => "FORCE ERR " + String(e));
    });
    console.log("FORCED:", forced);
    await page.waitForTimeout(2500);
    console.log("AFTER FORCE: app-area", await page.locator(".app-area").count(), "app-pane", await page.locator(".app-pane").count());
  }

  say("app bundle loads", (await page.evaluate(() => document.body.innerHTML.length)) > 2000, `body length ${await page.evaluate(() => document.body.innerHTML.length)}`);
  await page.screenshot({ path: "/tmp/probe/marker-0.png" });
  // Where the preview's page is drawn, and how far it is shrunk.
  const box = await page.evaluate(() => {
    const scr = document.querySelector(".app-screen") as HTMLElement | null;
    const area = document.querySelector(".app-area") as HTMLElement | null;
    if (!scr || !area) return null;
    const r = scr.getBoundingClientRect(), a = area.getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: r.height, ax: a.left, ay: a.top, areaW: a.width };
  });
  say("app window is on screen", !!box, JSON.stringify(box));

  if (box) {
    const vp = 1280;
    const scale = box.w / vp;
    say("page is shrunk to fit", scale < 0.99, `scale ${scale.toFixed(3)} (page drawn ${Math.round(box.w)}px wide)`);
    // A tap at a known page point, then the ring measured against it.
    const pageX = 400, pageY = 120;
    const at = { x: box.x + pageX * scale, y: box.y + pageY * scale };
    await page.mouse.click(at.x, at.y);
    await page.waitForTimeout(120);
    const ring = await page.evaluate(() => {
      const r = document.querySelector(".click-ripple") as HTMLElement | null;
      if (!r) return null;
      const b = r.getBoundingClientRect();
      return { cx: b.left + b.width / 2, cy: b.top + b.height / 2, w: b.width };
    });
    await page.screenshot({ path: "/tmp/probe/marker-1.png" });
    say("the ring is drawn", !!ring, JSON.stringify(ring));
    if (ring) {
      const dx = ring.cx - at.x, dy = ring.cy - at.y;
      say("ring sits under the pointer", Math.abs(dx) <= 2 && Math.abs(dy) <= 2, `off by ${dx.toFixed(1)},${dy.toFixed(1)} px from the pointer at ${at.x.toFixed(0)},${at.y.toFixed(0)}`);
    }
  }
} finally {
  await browser.close();
  await app.stop();

  site.close();
}
