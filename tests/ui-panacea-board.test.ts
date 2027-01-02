/**
 * A Panacea board as a person uses it, in a real browser: summoned from the picker, cards typed where they double-click,
 * dragged, linked by dragging from one card's dot onto another; the agent's question answered with a linked card; the
 * agent refused a card of its own while the words are the person's, and given one once they say Autora writes.
 *
 *   npx tsx tests/ui-panacea-board.test.ts          (PANACEA_SHOTS=<dir> keeps screenshots)
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium, type Page } from "playwright-core";
import { sleep, startApp } from "./e2e-harness";
import { workspaceReady } from "./ui-workspace-ready";
import { CHROME } from "./chrome";
import { pngFixture } from "./png-fixture";
import { groupRow, pickControl } from "./ui-menu-groups";

let passed = 0;
let onFail: () => Promise<void> = async () => undefined;
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); await onFail().catch(() => undefined); throw err; }
}

interface Card { id: string; x: number; y: number; text: string; ask?: boolean }

async function main() {
  const exe = CHROME;
  if (!exe || !fs.existsSync(exe)) { console.log("  skip  no browser here"); return; }
  if (!fs.existsSync("dist/index.html")) { console.log("  skip  no build (npm run build)"); return; }
  const shots = process.env.PANACEA_SHOTS || "";
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: exe });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const errors: string[] = [];
  const page: Page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  const shot = async (name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };
  onFail = () => shot("board-failed");
  try {
    const s = await app.newSession("Board", "build");
    await page.goto(`${app.base}/?session=${s}`);
    await page.waitForSelector('textarea[aria-label="Ask Autora"]');
    const board = async () => (await app.api("GET", `/api/panacea/${s}/doc`)).body.doc.surfaces.find((x: { kind: string }) => x.kind === "board")?.board as { mode: string; cards: Card[]; links: Array<{ from: string; to: string }> } | undefined;
    const toolResults = () => app.seen.flatMap((req) => req.messages.filter((m) => m.role === "tool").map((m) => (typeof m.content === "string" ? m.content : JSON.stringify(m.content))));
    const until = async (what: string, fn: () => Promise<boolean> | boolean, ms = 8000) => {
      const end = Date.now() + ms;
      while (Date.now() < end) { if (await fn()) return; await sleep(100); }
      throw new Error(`timed out: ${what}`);
    };
    const card = (text: string) => page.locator(".pa-brd-card", { hasText: text });

    await test("the picker offers a board, and it lands alone: its controls are in its right-click menu (S-A1)", async () => {
      assert.equal((await app.api("POST", `/api/panacea/${s}/open`)).status, 200);
      await page.waitForSelector(".pa-board");
      await workspaceReady(page, { blank: true });
      const box = (await page.locator(".pa-board").boundingBox())!;
      await page.mouse.click(box.x + 80, box.y + 80, { button: "right" });
      // The empty canvas's one menu (S-C3): a double-click there is not a second one (CV-6).
      await pickControl(page);
      await page.fill(".pa-summon-q", "brainstorm");
      await page.click('.pa-summon [data-recipe="blank.board"]');
      await page.waitForSelector(".pa-surface.is-board .pa-brd");
      assert.equal(await page.locator(".pa-panel").count(), 0, "no panel comes with it");
      // No bar over it and no instructions (CLAUDE.md): who writes is in the board's menu (NA-2, NA-4).
      assert.equal(await page.locator(".pa-surface.is-board .pa-doc-bar").count(), 0);
      await until("saved, the person's to write", async () => (await board())?.mode === "guide");
    });

    await test("double-click the space and type: a card; Enter keeps it; a second one beside it", async () => {
      const area = (await page.locator(".pa-brd").boundingBox())!;
      await page.mouse.dblclick(area.x + 140, area.y + 80);
      await page.waitForSelector(".pa-brd-card textarea");
      await page.keyboard.type("Mara, a safecracker");
      await page.keyboard.press("Enter");
      await page.mouse.dblclick(area.x + 460, area.y + 260);
      await page.waitForSelector(".pa-brd-card textarea");
      await page.keyboard.type("The vault");
      await page.keyboard.press("Enter");
      await until("two cards on the server", async () => (await board())?.cards.filter((c) => c.text).length === 2);
      assert.equal(await page.locator(".pa-brd-card textarea").count(), 0, "neither is still being written");
    });

    await test("a card dragged moves; dragging from its dot onto another links them, and a line is drawn", async () => {
      const before = (await board())!.cards.find((c) => c.text === "The vault")!;
      const b = (await card("The vault").boundingBox())!;
      await page.mouse.move(b.x + 30, b.y + 20);
      await page.mouse.down();
      await page.mouse.move(b.x + 90, b.y + 60, { steps: 6 });
      await page.mouse.up();
      await until("moved", async () => { const now = (await board())!.cards.find((c) => c.text === "The vault")!; return now.x > before.x + 40 && now.y > before.y + 24; });
      const from = card("Mara");
      await from.hover();
      const dot = (await from.locator(".pa-brd-dot").boundingBox())!;
      const to = (await card("The vault").boundingBox())!;
      await page.mouse.move(dot.x + dot.width / 2, dot.y + dot.height / 2);
      await page.mouse.down();
      await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 });
      await page.mouse.up();
      await until("linked", async () => (await board())!.links.length === 1);
      await page.waitForSelector(".pa-brd-links line:not(.pa-brd-hit)");
      await shot("board-1-cards");
    });

    await test("the agent asks a question, is refused a card of its own, and the person answers with a linked card", async () => {
      app.script = [
        { tools: [{ name: "panacea_board", args: { ops: [{ op: "ask", text: "Why does Mara need the money?" }] } }] },
        { tools: [{ name: "panacea_board", args: { ops: [{ op: "add", text: "Her brother owes a debt" }] } }] },
        { text: "I put a question on the board." },
      ];
      await app.turn(s, "Help me brainstorm this heist.");
      assert.ok(toolResults().some((r) => /the person's words/.test(r)), "its own card was refused");
      await page.waitForSelector(".pa-brd-card.is-ask:has-text('Why does Mara need the money?')");
      assert.equal(await card("Her brother").count(), 0, "the refused card is nowhere");
      await page.locator(".pa-brd-card.is-ask button", { hasText: "Answer" }).click();
      await page.waitForSelector(".pa-brd-card textarea");
      await page.keyboard.type("Her sister's hospital bill");
      await page.keyboard.press("Enter");
      await until("answered and linked to the question", async () => {
        const b = (await board())!;
        const q = b.cards.find((c) => c.ask);
        const a = b.cards.find((c) => c.text === "Her sister's hospital bill");
        return !!q && !!a && b.links.some((l) => [l.from, l.to].includes(q.id) && [l.from, l.to].includes(a.id));
      });
      await shot("board-2-question");
    });

    await test("Autora writes, once the person says so; Delete takes a selected card away; the handle counts them", async () => {
      await page.locator(".pa-surface.is-board").focus();
      await page.keyboard.press("Shift+F10");
      // Who writes the cards is the Autora group's You write switch (S-G1): turned off, Autora writes them.
      await (await groupRow(page.locator(".pa-board-menu"), "Autora")).click();
      await page.locator(".pa-board-menu").getByRole("menuitemcheckbox", { name: "You write" }).click();
      await until("given to Autora", async () => (await board())?.mode === "agent");
      app.script = [{ tools: [{ name: "panacea_board", args: { ops: [{ op: "add", text: "Getaway: a fishing boat" }] } }] }, { text: "Added." }];
      await app.turn(s, "Add the getaway to the board.");
      await page.waitForSelector(".pa-brd-card:has-text('Getaway: a fishing boat')");
      await card("Getaway").click();
      await page.keyboard.press("Delete");
      await until("taken away", async () => !(await board())!.cards.some((c) => c.text.startsWith("Getaway")));
      assert.match((await page.locator(".pa-surface.is-board .pa-surface-meta").textContent()) ?? "", /^3 cards · 1 question$/);
      await shot("board-3-done");
    });

    await test("several pieces picked with a box move together and share one menu: Align, Close asked once (S-C5a, CV-13)", async () => {
      // A second piece: a small table (the drop endpoint only reads a file; the page or the agent places it).
      app.script = [{ tools: [{ name: "panacea_surface", args: { csv: "name,n\na,1\nb,2\n", title: "Pairs" } }] }, { text: "Added." }];
      await app.turn(s, "Put a small table beside the board.");
      await page.waitForSelector(".pa-surface.is-data");
      const surfaces = page.locator(".pa-surface");
      await until("two pieces", async () => (await surfaces.count()) === 2);
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await page.getByRole("button", { name: "Show all work" }).first().click();
      await sleep(900);
      const boxes = await Promise.all([0, 1].map(async (i) => (await surfaces.nth(i).boundingBox())!));
      const grid = (await page.locator(".pa-board").boundingBox())!;
      // A start on the empty grid just outside both, then a box across into both of them.
      const empty = async (x: number, y: number) => page.evaluate(([px, py]) => {
        const el = document.elementFromPoint(px, py) as HTMLElement | null;
        return !!el && !!el.closest(".pa-board") && !el.closest(".pa-panel, .pa-surface, .pa-summon, .pa-chrome, .pw-engine, .pw-handle");
      }, [x, y]);
      const left = Math.min(...boxes.map((b) => b.x)), top = Math.min(...boxes.map((b) => b.y));
      const right = Math.max(...boxes.map((b) => b.x + b.width)), bottom = Math.max(...boxes.map((b) => b.y + b.height));
      const starts = [[left - 24, top - 24], [right + 24, bottom + 24], [left - 24, bottom + 24], [right + 24, top - 24]]
        .map(([x, y]) => [Math.max(grid.x + 4, Math.min(grid.x + grid.width - 4, x)), Math.max(grid.y + 4, Math.min(grid.y + grid.height - 4, y))]);
      let from: number[] | undefined;
      for (const at of starts) if (await empty(at[0], at[1])) { from = at; break; }
      assert.ok(from, "an empty spot beside the pieces");
      const centres = boxes.map((b) => [b.x + b.width / 2, b.y + b.height / 2]);
      const to = [from[0] < centres[0][0] ? Math.max(centres[0][0], centres[1][0]) : Math.min(centres[0][0], centres[1][0]),
        from[1] < centres[0][1] ? Math.max(centres[0][1], centres[1][1]) : Math.min(centres[0][1], centres[1][1])];
      await page.keyboard.down("Shift");
      await page.mouse.move(from[0], from[1]);
      await page.mouse.down();
      await page.mouse.move(to[0], to[1], { steps: 8 });
      await page.mouse.up();
      await page.keyboard.up("Shift");
      await until("both picked", async () => (await page.locator(".pa-surface.is-picked").count()) === 2);
      const doc = async () => (await app.api("GET", `/api/panacea/${s}/doc`)).body.doc.surfaces as Array<{ id: string; x: number; y: number; w: number; h: number }>;
      const before = await doc();
      // Moving one moves both.
      const handle = page.locator(".pa-surface-handle").first();
      const hb = (await handle.boundingBox())!;
      await page.mouse.move(hb.x + 12, hb.y + hb.height / 2);
      await page.mouse.down();
      await page.mouse.move(hb.x + 12 + 160, hb.y + hb.height / 2, { steps: 8 });
      await page.mouse.up();
      await until("both moved", async () => { const now = await doc(); return before.every((b) => now.find((n) => n.id === b.id)!.x > b.x + 40); });
      await until("still both picked", async () => (await page.locator(".pa-surface.is-picked").count()) === 2);
      // One menu for both.
      await page.locator(".pa-surface-handle").nth(1).click({ button: "right" });
      const menu = page.getByRole("menu", { name: "2 pieces", exact: true });
      await menu.waitFor();
      // What is one piece's alone (a link from it, its corner to pull) is not offered on several.
      assert.equal(await page.locator(".pa-surface.is-picked > :is(.pa-side-dot, .pa-resize)").count(), 0);
      await menu.getByRole("menuitem", { name: "Align" }).click();
      await page.getByRole("menu", { name: "Align" }).getByRole("menuitem", { name: "Left edges" }).click();
      await until("left edges lined up, neither on the other", async () => {
        const [a, b] = await doc();
        return a.x === b.x && (a.y + a.h <= b.y || b.y + b.h <= a.y);
      });
      await page.locator(".pa-surface-handle").nth(1).click({ button: "right" });
      await page.getByRole("menu", { name: "2 pieces", exact: true }).getByRole("menuitem", { name: "Close 2 pieces" }).click();
      // Asked once, for both.
      const ask = page.getByRole("alertdialog", { name: "Close 2 pieces?" });
      await ask.waitFor();
      await ask.getByRole("button", { name: "Cancel" }).click();
      assert.equal((await doc()).length, 2);
      await page.locator(".pa-board").focus();
      await page.keyboard.press("Escape");
      await until("let go", async () => (await page.locator(".pa-surface.is-picked").count()) === 0);
      await shot("board-4-several");
    });

    await test("every kind on the board, a board, a table and a photo: no title bar, its handle shows on hover, every control named, Ctrl+S kept from the browser (S-T6, S-T8, S-T10, PC-18)", async () => {
      // A photo: read by the drop endpoint, placed by the agent.
      const r = await fetch(`${app.base}/api/panacea/${s}/import?name=dot.png`, { method: "POST", headers: { "Content-Type": "image/png" }, body: new Uint8Array(pngFixture(64, 48)) });
      assert.equal(r.status, 200);
      const { artifact } = await r.json() as { artifact: string };
      app.script = [{ tools: [{ name: "panacea_surface", args: { file: artifact, title: "Dot" } }] }, { text: "Added." }];
      await app.turn(s, "Put the photo beside them.");
      await page.waitForSelector(".pa-surface.is-image");
      await page.getByRole("button", { name: "Show all work" }).first().click();
      await sleep(900);
      const kinds = await page.locator(".pa-surface").evaluateAll((els) => els.map((el) => el.className));
      for (const k of ["is-board", "is-data", "is-image"]) assert.ok(kinds.some((c) => c.includes(k)), `a ${k} piece on the board`);
      const count = await page.locator(".pa-surface").count();
      for (let i = 0; i < count; i++) {
        const piece = page.locator(".pa-surface").nth(i);
        const kind = (await piece.getAttribute("class")) || "";
        // No title bar (S-T6): no header strip, only the slim handle, hidden until the person is in it.
        assert.equal(await piece.locator(".pa-surface-head").count(), 0, `${kind}: no title bar`);
        const handle = piece.locator(":scope > .pa-surface-handle");
        assert.equal(await handle.count(), 1, `${kind}: one handle`);
        // A point where this piece is on top (pieces may overlap after lining up).
        const at = await piece.evaluate((el) => {
          const b = el.getBoundingClientRect();
          for (let fy = 0.5; fy < 1; fy += 0.1) for (const fx of [0.5, 0.25, 0.75, 0.1, 0.9]) {
            const x = b.left + b.width * fx, y = b.top + b.height * fy;
            if (document.elementFromPoint(x, y)?.closest(".pa-surface") === el) return [x, y];
          }
          return [b.left + b.width / 2, b.top + b.height / 2];
        });
        await page.mouse.move(0, 0);
        await page.mouse.move(at[0], at[1], { steps: 4 });
        await until(`${kind}: handle shows on hover`, async () => Number(await handle.evaluate((el) => getComputedStyle(el).opacity)) > 0.9);
        assert.match((await handle.getAttribute("aria-label")) || "", /drag to move, right-click for its menu/, `${kind}: handle says what it does`);
        // Ctrl+S saves the canvas, never the browser's own dialog (S-T8).
        await handle.locator(".pw-handle-name").focus();
        // Written as page text: the test runner names inner functions with a helper the page does not have.
        const kept = page.evaluate(`new Promise((done) => {
          window.addEventListener("keydown", function seen(e) { if (e.key.toLowerCase() !== "s") return; window.removeEventListener("keydown", seen); done(e.defaultPrevented); });
          setTimeout(() => done(false), 1500);
        })`) as Promise<boolean>;
        await sleep(50);
        await page.keyboard.press("Control+s");
        assert.equal(await kept, true, `${kind}: Ctrl+S kept from the browser`);
      }
      // Every control on the canvas has a name a screen reader can say (S-T10).
      const unnamed = await page.evaluate(`(() => {
        const root = document.querySelector(".pa-board");
        const shown = (el) => { const b = el.getBoundingClientRect(); const cs = getComputedStyle(el); return b.width > 0 && b.height > 0 && cs.visibility !== "hidden"; };
        const named = (el) => {
          const label = el.getAttribute("aria-label") || el.getAttribute("title") || (el.textContent || "").trim();
          if (label) return true;
          const by = el.getAttribute("aria-labelledby");
          return !!by && by.split(/\\s+/).some((id) => (document.getElementById(id)?.textContent || "").trim());
        };
        return [...root.querySelectorAll('button, [role="button"], [role="menuitem"], [role="slider"], input:not([type="hidden"]), select, textarea')]
          .filter((el) => shown(el) && !named(el) && !el.placeholder)
          .map((el) => el.outerHTML.slice(0, 120));
      })()`) as string[];
      assert.deepEqual(unnamed, [], "every control has a name");
      await shot("board-5-kinds");
    });

    await test("a finger held on a card, and on a panel, opens its menu there; neither wears a ⋯ (CH-4, S-M1)", async () => {
      const other = await app.newSession("Touch", "build");
      await app.api("POST", `/api/panacea/${other}/open`);
      const touch = await (await browser.newContext({ viewport: { width: 1180, height: 820 }, hasTouch: true })).newPage();
      await touch.goto(`${app.base}/?session=${other}`);
      await touch.waitForSelector(".pa-board");
      await workspaceReady(touch, { blank: true });
      for (const [name, recipe] of [["brainstorm", "blank.board"], ["slider", ""]]) {
        await touch.locator(".pa-board").press("/");
        await touch.fill(".pa-summon-q", name!);
        await touch.locator(recipe ? `.pa-summon [data-recipe="${recipe}"]` : ".pa-summon [data-recipe]").first().click();
        await touch.waitForSelector(".pa-summon", { state: "detached" });
      }
      const area = (await touch.locator(".pa-brd").boundingBox())!;
      await touch.mouse.dblclick(area.x + 140, area.y + 80);
      await touch.waitForSelector(".pa-brd-card textarea");
      await touch.keyboard.type("Held");
      await touch.keyboard.press("Enter");
      await sleep(900); // the mouse's own click is not the finger's echo
      const cdp = await touch.context().newCDPSession(touch);
      const hold = async (sel: string) => {
        const b = (await touch.locator(sel).first().boundingBox())!, at = { x: b.x + 24, y: b.y + 12, id: 1 };
        await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
        await sleep(650);
        await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      };
      await hold(".pa-brd-card");
      await touch.getByRole("menu", { name: "Card", exact: true }).waitFor({ timeout: 4000 });
      await touch.keyboard.press("Escape");
      await touch.waitForSelector(".pa-board-menu", { state: "detached" });
      await hold(".pa-panel .pa-title");
      await touch.getByRole("menuitem", { name: "Why it's here" }).waitFor({ timeout: 4000 });
      assert.equal(await touch.locator(".pa-brd-more, .pa-head .pa-more").count(), 0);
      await touch.context().close();
    });

    await test("nothing went wrong in the page", async () => {
      assert.deepEqual(errors, []);
    });
  } finally {
    await browser.close();
    await app.stop();
  }
  console.log(`\n${passed} passed`);
}

main().then(() => process.exit(0), (err) => { console.error(err); process.exit(1); });
