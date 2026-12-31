/**
 * The game window, in a real browser with the real editor: GDevelop's own editor (gdevelop-editor/), served by Autora
 * and working on the game the agent's tools make.
 *
 * What this checks is the wire, end to end: the agent makes a game and the window opens beside the chat with that game
 * in it; the editor is GDevelop's with no AI in it and no way to reach GDevelop's servers; the agent's next edit lands
 * in the open editor without a reload; a change by hand is saved by itself (renaming an object, which GDevelop does not
 * count as an unsaved change) and is what the agent sees next; and Preview runs the game in a box with no origin.
 *
 * Needs the editor built (npm run build); skips without a browser.
 *
 *   npx tsx tests/ui-game.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium, type Frame, type Page } from "playwright-core";
import { turnStart, sleep, startApp } from "./e2e-harness";
import { CHROME } from "./chrome";
import { groupNames, groupRow } from "./ui-menu-groups";

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

const catalog = JSON.parse(fs.readFileSync("server/game-catalog.json", "utf8"));
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

async function waitFor(what: string, ok: () => Promise<boolean>, ms = 30_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await (async () => ok())().catch(() => false)) return; // a frame not there yet throws before there is a promise
    await sleep(250);
  }
  throw new Error(`timed out waiting for ${what}`);
}

/** The game piece's menu (BoardMenu), opened from inside the editor with the menu key, once the editor has said it is up. The person has gone
    into the piece first: an editor does not take the keys by itself (tests/ui-caret.test.ts). */
async function openMenu(page: Page, frame: () => Frame) {
  await waitFor("the game's menu, with its tools", async () => {
    if (!(await page.locator(".pa-board-menu").count())) { await page.locator('iframe[src*="gdevelop-editor"]').focus(); await frame().locator("body").press("Shift+F10"); }
    if (!(await page.locator(".pa-board-menu").count())) await sleep(300);
    if (await page.locator('.pa-board-menu-icons button[data-icon="Add object"]').count()) return true;
    await page.keyboard.press("Escape");
    return false;
  }, 90_000).catch(async (e) => {
    // Say what was there instead: the menu and its row, or what had the keys in the editor.
    const row = await page.locator(".pa-board-menu-icons button").evaluateAll((bs) => bs.map((b) => b.getAttribute("data-icon"))).catch(() => []);
    const focus = await frame().evaluate(() => {
      const a = document.activeElement;
      const dialog = a?.closest("[role=dialog]");
      return `${a?.tagName ?? "nothing"}${a?.id ? `#${a.id}` : ""}${dialog ? ` in a dialog "${dialog.getAttribute("aria-label") ?? dialog.textContent?.slice(0, 60)}"` : ""}`;
    }).catch(() => "?");
    const top = await page.evaluate(() => { const a = document.activeElement; return `${a?.tagName ?? "nothing"}.${String(a?.className ?? "").slice(0, 40)}`; }).catch(() => "?");
    throw new Error(`${(e as Error).message} (menu ${(await page.locator(".pa-board-menu").count()) ? `open, row: ${row.join(", ")}` : "not open"}; the editor's keys were at ${focus}; the page's at ${top})`);
  });
}
/** An entry of a group of the open menu: the group, then the entry beside it. */
async function pick(page: Page, group: string, entry: string | RegExp) {
  await (await groupRow(page, new RegExp(`^${group}$`))).click();
  await page.getByRole("menu", { name: group }).getByRole("menuitem", { name: entry }).first().click();
}

async function main() {
  const exe = CHROME;
  if (!fs.existsSync(exe)) { console.log("  skip  no browser here"); return; }
  if (!fs.existsSync("dist/gdevelop-editor/index.html")) { console.log("  skip  the editor is not built (npm run build)"); return; }
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: exe, args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  try {
    const s = await app.newSession("A game", "build");
    const hello = clone(catalog.templates.objects["TextObject::Text"]);
    hello.name = "Hello";
    hello.content.text = "Hello Autora";
    const sprite = clone(catalog.templates.objects.Sprite);
    sprite.name = "Cat";
    app.decide = (req) => turnStart(req)
      ? { tools: [
        { name: "game_open", args: { name: "Cat jump" } },
        { name: "game_edit", args: { ops: [
          { op: "insert", path: "layouts[Scene].objects", value: hello },
          { op: "insert", path: "layouts[Scene].objects", value: sprite },
          { op: "insert", path: "layouts[Scene].instances", value: { ...clone(catalog.templates.instance), name: "Hello", x: 100, y: 100 } },
        ] } },
      ] }
      : { text: "Started the game." };
    await app.turn(s, "make me a platformer game about a cat");
    app.decide = null;

    const context = await browser.newContext({ viewport: { width: 1500, height: 950 } });
    const page = await context.newPage();
    const errors: string[] = [];
    const answered = new Set<string>();
    page.on("pageerror", (e) => errors.push(String(e)));
    page.on("response", (r) => { try { answered.add(new URL(r.url()).host); } catch { /* not a URL */ } });
    let editorLoads = 0;
    page.on("framenavigated", (f) => { if (f.url().includes("/gdevelop-editor/")) editorLoads += 1; });
    await page.goto(`${app.base}/?session=${s}`);
    const editor = (): Frame => {
      const f = page.frames().find((fr) => fr.url().includes("/gdevelop-editor/"));
      if (!f) throw new Error("the editor's frame is not there");
      return f;
    };
    const editorText = () => editor().evaluate(() => document.body.innerText);

    await test("what the agent makes opens beside the chat, with the game in GDevelop's editor", async () => {
      await page.waitForSelector(".app-pane .pdf-window", { timeout: 20_000 });
      // A piece: no window bar and no tool bar; its tools are in its menu (the editor's tab strip and toolbar are away behind it).
      assert.equal(await page.locator(".app-pane .game-window .pdf-bar, .app-pane .game-window .rail-bar").count(), 0, "no window bar and no tool bar");
      // The scene alone, until something is asked for: no list beside it, no properties.
      await waitFor("the scene", () => editor().evaluate(() => !!document.querySelector("canvas")));
      assert.doesNotMatch(await editorText(), /Search objects|Click on an instance/);
      const scene = await editor().evaluate(() => { const r = document.querySelector("canvas")!.getBoundingClientRect(); return { width: r.width, of: innerWidth }; });
      assert.ok(scene.width > scene.of * 0.98, `the scene is the piece: ${JSON.stringify(scene)}`);
      await page.evaluate(() => document.querySelector<HTMLIFrameElement>(".game-window iframe")!.contentWindow!.postMessage({ autoraGameCmd: "run", id: "objects" }, location.origin));
      await waitFor("the objects to be listed", async () => /Hello/.test(await editorText()) && /Cat/.test(await editorText()));
      assert.match(await editorText(), /Scene Objects/, "the list is wide enough for its words");
    });

    await test("it is GDevelop's editor with the AI taken out and no way to reach GDevelop's servers", async () => {
      const text = await editorText();
      assert.ok(!/\bAsk AI\b|Ask the AI|Edit with AI/i.test(text), "no AI to ask");
      assert.ok(!/Log in|Sign up|Get the app/i.test(text), "no account");
      const outside = [...answered].filter((h) => !/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(h));
      assert.deepEqual(outside, [], "nothing was answered by a host outside this app");
    });

    await test("the editor wears Autora's colours", async () => {
      const bg = await editor().evaluate(() => getComputedStyle(document.body).backgroundColor);
      const mine = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--bg").trim());
      assert.ok(mine.length > 0);
      // Autora's background is the stone theme's, dark or light by the clock (Charcoal or Sandstone): the editor follows it.
      const [r, g, b] = (mine.match(/\d+/g) ?? []).map(Number);
      const [er, eg, eb] = (bg.match(/\d+/g) ?? []).map(Number);
      const dark = (x: number, y: number, z: number) => x + y + z < 3 * 128;
      assert.equal(dark(er, eg, eb), dark(r, g, b), `the page behind the editor (${bg}) is as dark or as light as Autora's (${mine})`);
    });

    await test("the agent's next edit lands in the open editor, without a reload", async () => {
      const before = editorLoads;
      app.script.push({ tools: [{ name: "game_edit", args: { ops: [{ op: "insert", path: "layouts[Scene].objects", value: { ...clone(catalog.templates.objects.Sprite), name: "Dog" } }] } }] });
      app.script.push({ text: "Added a dog." });
      await app.turn(s, "add a dog");
      await waitFor("the dog to be listed", async () => /\bDog\b/.test(await editorText()));
      assert.equal(editorLoads, before, "the frame was not reloaded");
    });

    await test("what the person does by hand is saved by itself, and is what the agent sees next", async () => {
      await editor().getByText("Cat", { exact: true }).first().click();
      await sleep(300);
      await page.keyboard.press("F2");
      await sleep(300);
      await page.keyboard.press("F2");
      await sleep(300);
      await page.keyboard.type("Kitty");
      await page.keyboard.press("Enter");
      await waitFor("the rename to reach the server", async () => {
        const { body } = await app.api("GET", `/api/game/${s}/project`);
        return body.project.layouts[0].objects.some((o: any) => o.name === "Kitty");
      }, 20_000);
      assert.equal((await app.api("GET", `/api/game/${s}`)).body.by, "person");
      app.script.push({ tools: [{ name: "game_look", args: { what: "scene", scene: "Scene" } }] });
      app.script.push({ text: "Seen." });
      await app.turn(s, "what is in the scene?");
      assert.match(JSON.stringify(app.seen[app.seen.length - 1].messages), /Kitty \(Sprite\)/);
    });

    await test("a right-click on the scene opens the piece's menu, with Play first and Ask Autora on top", async () => {
      await waitFor("the scene to be drawn", async () => (await editor().locator("canvas").count()) > 0, 60_000);
      const i = await editor().evaluate(() => {
        // No named function in here: the test runner's build would wrap it in a helper the page does not have.
        let best = 0;
        let most = -1;
        document.querySelectorAll("canvas").forEach((c, k) => {
          const r = c.getBoundingClientRect();
          if (r.width * r.height > most) { most = r.width * r.height; best = k; }
        });
        return best;
      });
      await editor().locator("canvas").nth(i).click({ button: "right", position: { x: 40, y: 40 } });
      await page.waitForSelector(".pa-board-menu", { timeout: 10_000 });
      const icons = await page.locator(".pa-board-menu-icons button").evaluateAll((b) => b.map((x) => x.getAttribute("data-icon")));
      assert.equal(icons[0], "Play", `the icon row: ${icons.join(", ")}`);
      assert.ok(icons.includes("Save"), "Save is always there");
      assert.equal(await page.locator(".pa-board-menu").getByRole("textbox", { name: "Ask Autora" }).count(), 1);
      const groups = await groupNames(page.locator(".pa-board-menu"));
      for (const g of ["Build", "Make it do things", "Scenes", "View", "Game", "File"]) assert.ok(groups.some((t) => t?.startsWith(g)), `the ${g} group (${groups.join(", ")})`);
      // The editor's own scene menu, opened by the same right-click, is put away: it would sit behind and catch the next press.
      await waitFor("the editor's own menu to go", async () => editor().evaluate(() =>
        [...document.querySelectorAll(".MuiPopover-root")].every((el) => getComputedStyle(el).visibility === "hidden")), 3_000);
      await page.keyboard.press("Escape");
    });

    await test("Play runs the game in the window, in a box with no origin of Autora's, and Stop puts it away", async () => {
      await openMenu(page, editor);
      await page.locator('.pa-board-menu-icons button[data-icon="Play"]').click();
      let game: Frame | undefined;
      await waitFor("the game to start", async () => {
        game = page.frames().find((f) => /\/preview\/[0-9a-f]+\/preview\/index\.html$/.test(f.url()));
        return !!game && await game.evaluate(() => !!document.querySelector("canvas") && typeof (window as any).gdjs === "object");
      }, 60_000);
      assert.match(game!.url(), new RegExp(`/api/game/${s}/preview/[0-9a-f]+/preview/index\\.html$`));
      assert.equal(await game!.evaluate(() => String(origin)), "null", "the game has no origin to reach the app with");
      const reach = await game!.evaluate(async (u) => fetch(u).then((r) => r.status, () => "blocked"), `${app.base}/api/sessions`);
      assert.equal(reach, "blocked", "and it cannot read the app's API");
      assert.equal(await editor().locator("#autora-play").count(), 1, "in a box over the scene, not a pop-up window");
      const stop = editor().locator("#autora-play button.is-stop");
      await stop.click({ timeout: 10_000 }).catch(async (e) => {
        const why = await editor().evaluate(() => {
          const b = document.querySelector("#autora-play button.is-stop");
          if (!b) return "no Stop button in the box";
          const hidden: string[] = [];
          for (let el: Element | null = b; el; el = el.parentElement) {
            if (el.getAttribute("aria-hidden") === "true" || el.hasAttribute("inert")) hidden.push(`${el.tagName}#${el.id}.${el.className}`);
          }
          const r = b.getBoundingClientRect();
          const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
          return `hidden by: ${hidden.join(", ") || "nothing"}; box ${Math.round(r.width)}x${Math.round(r.height)}; on top: ${top ? `${top.tagName}.${top.className}` : "none"}`;
        });
        throw new Error(`Stop could not be pressed (${why}): ${(e as Error).message.split("\n")[0]}`);
      });
      await waitFor("the box to go", async () => (await editor().locator("#autora-play").count()) === 0);
      await openMenu(page, editor);
      assert.equal(await page.locator('.pa-board-menu-icons button[data-icon="Play"]').count(), 1, "Play again, not Stop, once it has stopped");
      await page.keyboard.press("Escape");
    });

    await test("Add object opens on objects from scratch, with no Asset Store and no error", async () => {
      await openMenu(page, editor);
      await page.locator('.pa-board-menu-icons button[data-icon="Add object"]').click();
      await waitFor("the dialog", async () => /All categories/.test(await editorText()), 20_000).catch(async (e) => { console.log((await editorText()).slice(0, 800)); throw e; });
      const said = await editorText();
      assert.ok(!/error fetching|Asset Store/i.test(said), "nothing about a store");
      await page.keyboard.press("Escape");
    });

    await test("Rules shows the events sheet and a Back to the scene chip returns", async () => {
      await openMenu(page, editor);
      await pick(page, "Make it do things", "Rules");
      await page.getByRole("button", { name: /Back to the scene/ }).first().waitFor({ timeout: 15_000 });
      await page.getByRole("button", { name: /Back to the scene/ }).first().click();
      await waitFor("the chip to go", async () => (await page.getByRole("button", { name: /Back to the scene/ }).count()) === 0, 15_000);
    });

    await test("Scenes lists the scenes and New scene adds one", async () => {
      await openMenu(page, editor);
      await pick(page, "Scenes", "New scene");
      await waitFor("a second scene", async () => {
        await openMenu(page, editor);
        await (await groupRow(page, new RegExp(`^${"Scenes"}$`))).click();
        // The scene that is open says so to a screen reader too, so its role is a checkbox's.
        const n = await page.getByRole("menu", { name: "Scenes" }).locator("[role^=menuitem]").evaluateAll((b) => b.filter((x) => !/New scene|Scene settings|Scene variables/.test(x.textContent ?? "")).length);
        await page.keyboard.press("Escape");
        return n >= 2;
      }, 15_000);
    });

    await test("Export web game, from File, makes a .zip with the page, the data and the runtime", async () => {
      await openMenu(page, editor);
      await pick(page, "File", "Export web game");
      await editor().getByText("Make the .zip").first().click({ timeout: 20_000 }).catch(async (e: Error) => {
        // Say what lay over it: the editor's open pop-ups and what they hold.
        const over = await editor().evaluate(() => [...document.querySelectorAll(".MuiPopover-root, .MuiDialog-root, [role=presentation]")]
          .map((el) => `${el.className.toString().split(" ")[0]}${el.getAttribute("aria-hidden") === "true" ? "(hidden)" : ""}: ${(el.textContent ?? "").trim().slice(0, 60) || "empty"}`).join(" | ")).catch(() => "?");
        const it = await editor().evaluate(() => {
          const el = [...document.querySelectorAll("button, span")].find((x) => (x.textContent ?? "").trim() === "Make the .zip");
          if (!el) return "no such button";
          const b = el.closest("button");
          const r = el.getBoundingClientRect();
          const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
          return `button ${b ? (b.disabled ? "disabled" : "enabled") : "none"}, box ${Math.round(r.x)},${Math.round(r.y)} ${Math.round(r.width)}x${Math.round(r.height)}, on top ${top ? `${top.tagName}.${String(top.className).slice(0, 40)}` : "none"}`;
        }).catch(() => "?");
        const log = e.message.split("\n").filter((l) => /intercepts|not enabled|not visible|not stable|waiting for|outside/.test(l)).slice(-4).join(" / ");
        throw new Error(`Make the .zip could not be pressed (${it}; over it: ${over}; ${log}): ${e.message.split("\n")[0]}`);
      });
      await waitFor("the export to be done", async () => /Done!/.test(await editorText()), 60_000);
      const download = page.waitForEvent("download", { timeout: 20_000 });
      await editor().getByText(/Download/i).first().click();
      const file = await (await download).createReadStream();
      const chunks: Buffer[] = [];
      for await (const c of file!) chunks.push(c as Buffer);
      const { unzipSync } = await import("fflate");
      const names = Object.keys(unzipSync(new Uint8Array(Buffer.concat(chunks))));
      for (const want of ["index.html", "data.js", "code0.js", "gd.js"]) assert.ok(names.includes(want), `${want} is in the export (${names.length} files)`);
      assert.ok(names.some((n) => n.startsWith("Extensions/")), "with the runtime's extensions");
    });

    assert.deepEqual(errors.filter((e) => !/Network Error|Failed to fetch/.test(e)), [], "no uncaught errors in the page");
    await context.close();

    await test("on a phone the game is a piece too: no bars, its tools in its menu, the editor's own toolbar and tabs away", async () => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
      const phone = await ctx.newPage();
      await phone.goto(`${app.base}/?session=${s}`);
      await phone.waitForSelector('.pw-engine[data-engine="game"] .pdf-window', { timeout: 20_000 });
      assert.equal(await phone.locator(".game-window .pdf-bar, .game-window .rail-bar").count(), 0, "no window bar and no tool bar");
      let frame: Frame | undefined;
      await waitFor("the editor frame", async () => { frame = phone.frames().find((f) => f.url().includes("/gdevelop-editor/")); return !!frame; }, 20_000);
      assert.match(frame!.url(), /phone=1/);
      await openMenu(phone, () => frame!);
      const icons = await phone.locator(".pa-board-menu-icons button").evaluateAll((b) => b.map((x) => x.getAttribute("data-icon")));
      assert.deepEqual(icons.slice(0, 3), ["Play", "Add object", "Objects"], `the icon row: ${icons.join(", ")}`);
      await phone.keyboard.press("Escape");
      const shown = (id: string) => frame!.evaluate((q) => { const el = document.querySelector(q); return !!el && el.getClientRects().length > 0; }, id);
      for (const gone of ["#toolbar-preview-button", "#toolbar-save-button", "#toolbar-publish-button", "#game-editor-toggle", "#toolbar-history-button", "#main-toolbar-project-manager-button"]) {
        assert.equal(await shown(gone), false, `${gone} is the menu's now`);
      }
      /* A finger held on the scene: it opened the editor's own menu, and lifting pressed the entry that had come up under it. */
      const box = (await phone.locator('.pw-engine[data-engine="game"] iframe').boundingBox())!, cdp = await ctx.newCDPSession(phone);
      for (const down of [0.3, 0.6]) {
        const at = { x: box.x + box.width * 0.45, y: box.y + box.height * down };
        await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
        await phone.waitForSelector(".pa-board-menu", { timeout: 3_000 });
        await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
        await sleep(700);
        assert.equal(await phone.locator(".pa-board-menu").count(), 1, "still there once the finger is off");
        const own = await frame!.evaluate(() => [...document.querySelectorAll<HTMLElement>("[role=menu], [role=dialog]")].filter((el) => el.getClientRects().length && getComputedStyle(el).visibility !== "hidden").map((el) => el.innerText.slice(0, 60)));
        assert.deepEqual(own, [], "and nothing of the editor's own");
        // The scene keeps the finger's focus with the menu open (S-F2a): the menu's own × puts it away.
        await phone.getByRole("button", { name: "Close the menu" }).tap();
        await phone.waitForSelector(".pa-board-menu", { state: "detached" });
      }
      await ctx.close();
    });
  } finally {
    await browser.close();
    await app.stop();
  }
  console.log(`\n${passed} passed`);
}

main().then(() => process.exit(0), (err) => { console.error(err); process.exit(1); });
