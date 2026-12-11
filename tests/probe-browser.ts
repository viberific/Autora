/** Reggie's probe of the browser window changes (copy/paste, click marker). npx tsx tests/probe-browser.ts */
import fs from "node:fs";
import http from "node:http";
import { startApp } from "./e2e-harness";

const say = (n: string, ok: boolean, note: string) => console.log(`${ok ? "PASS" : "FAIL"} ${n}: ${note}`);

// A long page with a field, served locally so it can be scrolled and typed into.
const long = `<!doctype html><html><body style="font:16px sans-serif;margin:0">
  <h1 id="top">Long page</h1>
  <p>Pick me: the quick brown fox jumps over the lazy dog.</p>
  <input id="f" aria-label="A field" style="width:300px;padding:8px">
  <textarea id="t" aria-label="A textarea" style="width:300px;height:80px"></textarea>
  ${Array.from({ length: 60 }, (_, i) => `<p>Filler line ${i + 1}</p>`).join("")}
  <div style="height:1200px"></div>
</body></html>`;
const site = http.createServer((_q, r) => { r.writeHead(200, { "content-type": "text/html" }); r.end(long); });
await new Promise<void>((r) => site.listen(0, "127.0.0.1", r));
const sitePort = (site.address() as any).port;

const app = await startApp();
try {
  const s = await app.newSession("Browser probe", "build");
  // What the window does on Ctrl+V: click the field (as a person would) so it has focus, then send the value.
  // The window's own calls carry ?target=preview, so the app preview's browser is opened the same way.
  const open = await app.api("POST", `/api/sessions/${s}/preview/open`, { url: `http://localhost:${sitePort}/` });
  say("page opens", open.status === 200, `HTTP ${open.status} ${JSON.stringify(open.body).slice(0, 160)}`);
  // 8. The click marker: a click on the page's own point must land under the pointer, and the ring is drawn from the
  //    page point scaled into the area. Measured, not eyeballed: the ring's centre against the pointer's place.
  const pst = await app.api("GET", `/api/sessions/${s}/preview`);
  console.log("PREVIEW STATE:", JSON.stringify(pst.body).slice(0, 300));
  await new Promise((r) => setTimeout(r, 2500));
  const read = await app.api("POST", `/api/sessions/${s}/preview/inspect`, { x: 170, y: 200 });
  console.log("INSPECT:", read.status, JSON.stringify(read.body).slice(0, 120));
  const refs = (read.body?.info ? [{ ref: 0, ...read.body.info, x: read.body.info.rect.x, y: read.body.info.rect.y, w: read.body.info.rect.w, h: read.body.info.rect.h }] : []) as Array<{ ref: number; role: string; name: string | null; x: number; y: number; w: number; h: number }>;
  const field = refs.find((r) => r.role === "textbox") ?? refs[0];
  say("field is readable", !!field, `refs: ${JSON.stringify(refs.slice(0, 2))}`);
  const click = await app.api("POST", `/api/sessions/${s}/preview/inspect`, { x: field?.x ?? 0, y: field?.y ?? 0 });
  const click2 = await app.api("POST", `/api/sessions/${s}/browser/click?target=preview`, { x: field?.x ?? 0, y: field?.y ?? 0 });
  say("field clicked", click2.status === 200 && click2.body?.editable === true, `HTTP ${click2.status} ${JSON.stringify(click2.body).slice(0, 120)}`);
  const val = await app.api("POST", `/api/sessions/${s}/browser/mirror/val?target=preview`, { node: 2, v: "hello pasted" });
  say("val route answers", val.status === 200 && val.body?.ok === true, `HTTP ${val.status} ${JSON.stringify(val.body).slice(0, 200)}`);
  // What the copy actually holds, straight from the page's own mirror: which ids exist and what they are.
  const dbg = await app.api("GET", `/api/sessions/${s}/browser/devtools?target=preview`);
  console.log("CONSOLE:", JSON.stringify(dbg.body).slice(0, 600));
  // Is the copy actually holding the field? (a node id alone proves nothing)
  const copy = await app.api("GET", `/api/sessions/${s}/preview`);
  console.log("FIELDS IN COPY:", JSON.stringify(copy.body?.fields));
  const after = await app.api("POST", `/api/sessions/${s}/preview/inspect`, { x: field?.x ?? 0, y: field?.y ?? 0 });
  say("pasted text is in the real field", JSON.stringify(after.body ?? {}).includes("hello pasted"), JSON.stringify(after.body?.info?.attrs ?? {}).slice(0, 160));

  // The scroll route, last: it is the one that hangs.
  const scroll = await Promise.race([
    app.api("POST", `/api/sessions/${s}/browser/mirror/scroll?target=preview`, { node: 0, x: 0, y: 600 }),
    new Promise((r) => setTimeout(() => r({ status: -1, body: "no answer in 20s" }), 20_000)),
  ]) as { status: number; body: unknown };
  say("scroll route answers", scroll.status === 200, `HTTP ${scroll.status} ${JSON.stringify(scroll.body).slice(0, 200)}`);

  // Item 1: a turn sent the way the document's Ask Autora box sends it runs quick, with thinking off.
  const t = await app.newSession("Doc quick", "agent");
  app.script.push({ text: "Updated." });
  const sent = await app.api("POST", `/api/sessions/${t}/message`, { text: "[Autora Pages: Friday] make it Monday", fromDoc: true });
  say("fromDoc message accepted", sent.status === 200, `HTTP ${sent.status}`);
  await new Promise((r) => setTimeout(r, 2500));
  const call = app.seen.at(-1);
  say("fromDoc turn sends thinking off", !!call && call.body?.thinking === false, `thinking=${JSON.stringify(call?.body?.thinking)} phase event: ${JSON.stringify((await app.events(t)).filter((e) => e.kind === "mode.switch").map((e) => e.payload))}`);
} finally {
  await app.stop();
  site.close();
  fs.writeFileSync("/tmp/pb.done", "1");
}
