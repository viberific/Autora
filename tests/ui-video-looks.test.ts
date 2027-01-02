/**
 * How clips come in and go out, and their light and colour (opencut-editor/src/autora/transitions.ts, adjust.ts, plain/dress.ts), by the
 * pictures the editor draws:
 *
 *   - on a cut the clip before stays on while the next one comes in, and nothing moves on the timeline;
 *   - a clip alone comes in and goes out on its own; one cut in two does neither at the cut;
 *   - light and colour on one clip, and as a layer over everything under it, leaving what is over it alone;
 *   - all of it in the right-click menu of the picked clip, seen on the timeline, taken back with Undo, and told to the agent.
 *
 * Needs the editor built (npm run build); skips without a browser.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import zlib from "node:zlib";
import { chromium, type Page } from "playwright-core";
import { CHROME, GPU_ARGS } from "./chrome";
import { sleep, startApp } from "./e2e-harness";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}
type Colour = [number, number, number];
const RED: Colour = [200, 40, 40], BLUE: Colour = [40, 60, 200];

function png(colour: Colour): Uint8Array {
  const chunk = (type: string, data: Buffer) => {
    const head = Buffer.alloc(4), crc = Buffer.alloc(4), body = Buffer.concat([Buffer.from(type), data]);
    head.writeUInt32BE(data.length); crc.writeUInt32BE(zlib.crc32(body));
    return Buffer.concat([head, body, crc]);
  };
  const w = 64, h = 36, head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), ...Array.from({ length: w }, () => Buffer.from(colour))]);
  return new Uint8Array(Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", zlib.deflateSync(Buffer.concat(Array.from({ length: h }, () => row)))), chunk("IEND", Buffer.alloc(0))]));
}

async function main() {
  if (!fs.existsSync(CHROME)) { console.log("  skip  no browser here"); return; }
  if (!fs.existsSync("dist/opencut-editor/index.html")) { console.log("  skip  the editor is not built (npm run build)"); return; }
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: CHROME, args: GPU_ARGS });
  try {
    const s = await app.newSession("Looks", "build");
    const page: Page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const wrong: string[] = [];
    page.on("console", (m) => { if (/panicked|cannot be drawn|Failed to render/.test(m.text())) wrong.push(m.text().slice(0, 200)); });
    await page.goto(`${app.base}/?session=${s}`);
    /** One step of the agent's: what it was told, and the last picture it was shown. */
    let shown = "";
    const agent = async (name: string, args: Record<string, unknown>): Promise<string> => {
      let asked = 0, said = "";
      app.decide = (req) => {
        if (/You check one action/.test(req.system)) return { text: '{"destructive": false, "requested": true}' };
        if (req.tools.length === 0) return { text: "SKIP" };
        if (asked++) { said = req.last; shown = [...JSON.stringify(req.messages).matchAll(/data:image\/\w+;base64,[A-Za-z0-9+/=]+/g)].pop()?.[0] ?? ""; return { text: "Done." }; }
        return { tools: [{ name, args }] };
      };
      await app.turn(s, "go on", 90_000);
      app.decide = null;
      return said;
    };
    const style = (args: Record<string, unknown>) => agent("video_style", args);
    /** The colours of a moment at places of the picture, given as parts of its width and height. */
    const at = async (time: number, places: Array<[number, number]>): Promise<Colour[]> => {
      const said = await agent("video_frame", { time, width: 320 });
      assert.ok(shown, `a picture came back: ${said.slice(0, 200)}`);
      return page.evaluate(async ([src, where]) => {
        const img = new Image();
        img.src = src as string;
        await img.decode();
        const c = document.createElement("canvas"), g = c.getContext("2d")!;
        c.width = img.width; c.height = img.height;
        g.drawImage(img, 0, 0);
        return (where as Array<[number, number]>).map(([x, y]) => [...g.getImageData(Math.floor(x * (c.width - 1)), Math.floor(y * (c.height - 1)), 1, 1).data].slice(0, 3) as [number, number, number]);
      }, [shown, places] as const);
    };
    const near = (have: Colour | undefined, want: Colour, what: string, off = 14) => assert.ok(have && have.every((v, i) => Math.abs(v - want[i]!) <= off), `${what}: ${have?.join()} for ${want.join()}`);
    const LEFT: [number, number] = [0.1, 0.5], MID: [number, number] = [0.5, 0.5], RIGHT: [number, number] = [0.9, 0.5];
    const ids: string[] = [];

    await test("two clips, and the second pushes the first away over the cut", async () => {
      for (const [i, colour] of [RED, BLUE].entries()) {
        const up = await fetch(`${app.base}/api/artifacts`, { method: "POST", headers: { "Content-Type": "application/octet-stream", "X-File-Name": `clip${i}.png` }, body: png(colour) as never });
        if (!i) await agent("video_open", { new: "Looks" });
        const mediaId = /\b([0-9a-f-]{36})\b/.exec(await agent("video_import", { file: (await up.json()).artifact.id }))![1];
        const said = await agent("video_edit", { action: "add_clip", mediaId, start: i * 2, duration: 2 });
        ids.push(new RegExp(`([0-9a-f-]{36})\\s+image "clip${i}[^\\n]* to `).exec(said)![1]!);
      }
      const said = await style({ action: "transition", elementId: ids[1], kind: "push", side: "right", seconds: 1 });
      assert.match(said, /clip1[^\n]*2(\.0+)?s? to 4[^\n]*\[in: push 1s\]/);
      const [l, r] = await at(2.5, [LEFT, RIGHT]);
      near(l, RED, "the first is still on, at the left"); near(r, BLUE, "the second has come half the way, from the right");
      const before = await at(1.9, [LEFT, RIGHT]), past = await at(3.1, [LEFT, RIGHT]);
      for (const c of before) near(c, RED, "before the cut");
      for (const c of past) near(c, BLUE, "after it");
    });

    await test("each kind is what its name says", async () => {
      const middle = async (kind: string, side?: string) => { await style({ action: "transition", elementId: ids[1], kind, ...(side ? { side } : {}) }); return at(2.5, [LEFT, MID, RIGHT, [0.01, 0.02]]); };
      let [l, m, r, corner] = await middle("wipe", "left");
      near(l, BLUE, "wiped from the left"); near(r, RED, "not yet at the right");
      [l, m, r, corner] = await middle("circle");
      near(m, BLUE, "a circle of it in the middle"); near(corner, RED, "the first around it");
      [l, m, r, corner] = await middle("cover", "top");
      near(m, RED, "covered from the top: at the middle line", 255); near(corner, BLUE, "its top is there");
      [l, m, r] = await middle("dissolve");
      near(m, [120, 50, 120], "half of each", 30);
      [l, m, r] = await middle("fade");
      near(m, [0, 0, 0], "through black", 20);
      for (const kind of ["zoom", "blur"]) { [l, m, r] = await middle(kind); assert.ok(m![2] > 60 && m![0] + m![2] > 90, `${kind}: ${m!.join()}`); }
      const none = await middle("none");
      for (const c of none) near(c, BLUE, "a cut again");
      assert.deepEqual(wrong, []);
    });

    await test("a clip comes in and goes out on its own, and not where it was cut in two", async () => {
      await style({ action: "transition", elementId: ids[0], kind: "fade", seconds: 1 });
      await style({ action: "transition", elementId: ids[1], end: "out", kind: "wipe", side: "right", seconds: 1 });
      near((await at(0.02, [MID]))[0], [0, 0, 0], "out of black", 20);
      const [l, r] = await at(3.5, [LEFT, RIGHT]);
      near(l, [0, 0, 0], "wiped away towards the right"); near(r, BLUE, "the right goes last");
      await style({ action: "transition", elementId: ids[1], kind: "dissolve", seconds: 0.4 });
      const said = await agent("video_edit", { action: "split", elementId: ids[1], time: 3 });
      const halves = said.split("\n").filter((line) => /"clip1.* to /.test(line));
      assert.equal(halves.length, 2, said);
      assert.ok(/\[in: dissolve/.test(halves[0]!) && !/\[out/.test(halves[0]!) && /\[out: wipe/.test(halves[1]!) && !/\[in/.test(halves[1]!), halves.join("\n"));
      await agent("video_edit", { action: "undo" });
    });

    await test("light and colour on one clip, and as a layer over what is under it only", async () => {
      await style({ action: "effect_add", elementId: ids[0], effectType: "adjustment", params: { saturation: -100 } });
      const [grey] = await at(1.5, [MID]);
      assert.ok(grey![0] > 30 && Math.abs(grey![0] - grey![1]) < 6 && Math.abs(grey![1] - grey![2]) < 6, `no colour left: ${grey!.join()}`);
      near((await at(2.9, [MID]))[0], BLUE, "the other clip keeps its own");
      const made = await agent("video_edit", { action: "add_effect_layer", effectType: "adjustment", start: 2, duration: 2 });
      const layer = /([0-9a-f-]{36})\s+effect "[^\n]* to /.exec(made)![1];
      near((await at(2.9, [MID]))[0], BLUE, "a layer at rest changes nothing", 4);
      assert.match(await agent("video_edit", { action: "set", elementId: layer, params: { exposure: -100 } }), /adjustment \{"exposure":-100\}/);
      const [dark] = await at(2.9, [MID]);
      assert.ok(dark![2] < 130 && dark![2] > 60, `darker under it: ${dark!.join()}`);
      await agent("video_edit", { action: "add_text", text: "██████", start: 2, duration: 2, fontSize: 40, color: "#ffffff" });
      const [word] = await at(2.9, [MID]);
      near(word, [255, 255, 255], "what lies over the layer is as it was", 30);
      assert.deepEqual(wrong, []);
    });

    await test("in the picked clip's menu, with its mark on the timeline, and Undo", async () => {
      const el = await page.waitForSelector('.pw-engine[data-engine="video"] iframe', { timeout: 20_000 });
      const frame = (await el.contentFrame())!;
      const open = async (id: string, what: string) => {
        await frame.evaluate((sel) => {
          const e = document.querySelector(sel)!, r = e.getBoundingClientRect();
          e.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2, button: 2 }));
        }, `[data-element-id="${id}"]`);
        await page.waitForSelector(".pa-board-menu", { timeout: 8_000 });
        await page.locator(".pa-board-menu-ask input").fill(what);
        await sleep(200);
        await page.keyboard.press("Enter");
      };
      const marks = () => frame.locator(`[data-element-id="${ids[0]}"] [data-transition]`).count();
      assert.equal(await marks(), 1, "it fades in");
      await open(ids[0]!, "transition");
      // The next clip touches this one: the cut between them is the next one's.
      const into = page.getByRole("radiogroup", { name: "Into the next clip" });
      await into.waitFor({ timeout: 6_000 });
      assert.equal(await into.getByRole("radio", { name: "Dissolve" }).getAttribute("aria-checked"), "true");
      await into.getByRole("radio", { name: "Push" }).click();
      await page.getByRole("radiogroup", { name: "From" }).waitFor({ timeout: 6_000 });
      await page.getByRole("radiogroup", { name: "Comes in" }).getByRole("radio", { name: "None" }).click();
      for (let i = 0; i < 40 && await marks(); i++) await sleep(100);
      assert.equal(await marks(), 0);
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");
      const said = await agent("video_look", {});
      assert.match(said, /clip1[^\n]*\[in: push 0\.4s\]/); assert.doesNotMatch(said, /clip0[^\n]*\[in/);
      await agent("video_edit", { action: "undo" });
      assert.match(await agent("video_look", {}), /clip0[^\n]*\[in: fade 1s\]/, "one step back");
      await open(ids[0]!, "light and colour");
      const slider = page.getByRole("slider", { name: "Saturation" });
      await slider.waitFor({ timeout: 6_000 });
      assert.equal(await slider.getAttribute("aria-valuenow"), "-100");
      await page.getByRole("button", { name: "As it was" }).click();
      for (let i = 0; i < 40 && await slider.getAttribute("aria-valuenow") !== "0"; i++) await sleep(100);
      assert.equal(await slider.getAttribute("aria-valuenow"), "0");
      near((await at(1.5, [MID]))[0], RED, "its own colour");
    });

    await test("one film on both sides of a cut: each side shows its own moment of it", async () => {
      const up = await fetch(`${app.base}/api/artifacts`, { method: "POST", headers: { "Content-Type": "application/octet-stream", "X-File-Name": "steps.mp4" }, body: fs.readFileSync("tests/fixtures/steps.mp4") });
      const mediaId = /\b([0-9a-f-]{36})\b/.exec(await agent("video_import", { file: (await up.json()).artifact.id }))![1];
      // Whole from 10 seconds on, to measure by; and from 20 its first second and then its last.
      await agent("video_edit", { action: "add_clip", mediaId, start: 10 });
      const put = async (start: number) => [...(await agent("video_edit", { action: "add_clip", mediaId, start })).matchAll(/([0-9a-f-]{36})\s+video "steps[^\n]*?(\d+)\.00s to /g)].find((m) => Number(m[2]) === start)![1]!;
      const first = await put(20);
      await agent("video_edit", { action: "trim", elementId: first, from: 0, to: 1 });
      const last = await put(30);
      await agent("video_edit", { action: "trim", elementId: last, from: 2, to: 3 });
      await agent("video_edit", { action: "move", elementId: last, start: 21 });
      assert.match(await style({ action: "transition", elementId: last, kind: "dissolve", seconds: 0.8 }), /21\.00s to 22\.00s[^\n]*\[in: dissolve 0\.8s\]/);
      const places: Array<[number, number]> = [LEFT, MID, RIGHT, [0.3, 0.2], [0.7, 0.8]];
      const [under, over, both] = [await at(11.4, places), await at(12.4, places), await at(21.4, places)];
      assert.ok(under.some((c, i) => c.some((v, j) => Math.abs(v - over[i]![j]!) > 30)), "two moments that look different");
      both.forEach((c, i) => near(c, c.map((_, j) => (under[i]![j]! + over[i]![j]!) / 2) as Colour, `half of each at ${places[i]!.join()}`, 24));
    });
  } finally {
    await browser.close();
    await app.stop();
  }
  console.log(`\n${passed} passed`);
}

main().catch((err) => { console.error(err); process.exit(1); });
