import assert from "node:assert/strict";
import type { Locator, Page } from "playwright-core";

const WORK_MENU = "header.top .phone-work-btn";

/** On a phone the piece being worked on is a card this far in from the header, the screen's sides and the conversation. */
export const CARD_GAP = 8;

const onPhone = (page: Page) => page.locator(".panacea-workspace.is-phone").count().then((n) => n > 0);

/** A phone's list of the board and every piece (the "..." at the top right of its header), opened if it is not. */
export async function openWorkMenu(page: Page): Promise<Locator> {
  const list = page.locator(".phone-work-list");
  await page.locator(WORK_MENU).waitFor();
  if (!(await list.count())) await page.locator(WORK_MENU).click();
  await list.waitFor();
  return list;
}

/** On a phone, the board with every piece on it: none is the card any more. */
export async function showBoard(page: Page): Promise<void> {
  await (await openWorkMenu(page)).getByRole("menuitem", { name: "The board", exact: true }).click();
  await page.waitForSelector(".pw-engine.is-max, .pa-surface.is-max", { state: "detached" });
}

/**
 * Establish the real scene/entry contract before testing an engine's own controls. The dock is always there (S-C1, CV-1); on
 * a blank canvas (`blank`) it has no piece to jump to.
 */
export async function workspaceReady(page: Page, options: { blank?: boolean } = {}): Promise<void> {
  const workspace = page.getByRole("region", { name: "Panacea workspace", exact: true });
  await workspace.waitFor();
  assert.equal(await workspace.count(), 1, "work belongs to one workspace");
  assert.equal(await page.getByLabel("Panacea work mode").count(), 0, "no exclusive mode combobox");
  assert.equal(await page.getByRole("textbox", { name: "Ask Autora", exact: true }).count(), 1, "engine work keeps the same main entry");
  // A phone has no dock: the "..." in its header lists the board and every piece.
  if (await onPhone(page)) {
    await page.locator(WORK_MENU).waitFor();
    assert.equal(await page.locator(WORK_MENU).count(), 1, "one work menu, in the header");
    return;
  }
  const navigation = page.getByRole("navigation", { name: "Jump to work", exact: true });
  await navigation.waitFor({ state: "attached" });
  if (options.blank) assert.equal(await navigation.locator("[data-jump]").count(), 0, "a blank canvas has no piece to jump to");
  assert.equal(await navigation.count(), 1);
  assert.ok(await navigation.evaluate((node) => !node.closest(".pa-world")), "work navigation is unscaled viewport chrome");
}

/** The dock's buttons (jump to a piece of work, zoom out, show all) wait behind the edge while a piece is maximised. This brings them out. */
export async function openWorkButtons(page: Page): Promise<void> {
  const toggle = page.getByRole("button", { name: "Show the work buttons", exact: true });
  if (await toggle.count()) {
    await toggle.click();
    // They arrive with a short motion; what is measured or pressed next is at rest.
    await page.waitForTimeout(350);
  }
  // More than four pieces fold into the dock's Pieces list (S-C1a): opened, each piece's jump is there.
  const pieces = page.locator('.pw-jump-pieces[aria-expanded="false"]');
  if (await pieces.count()) await pieces.click();
}

export async function focusWork(page: Page, name: string): Promise<void> {
  await workspaceReady(page);
  if (await onPhone(page)) {
    await (await openWorkMenu(page)).getByRole("menuitem", { name: `Go to ${name}`, exact: true }).click();
    return;
  }
  await openWorkButtons(page);
  await page.getByRole("navigation", { name: "Jump to work", exact: true }).or(page.getByRole("dialog", { name: "Pieces", exact: true }))
    .getByRole("button", { name: `Jump to ${name}`, exact: true }).click();
}

/**
 * A point on the canvas with nothing on it, over it or, with `room`, in the box to its right and below it (where a panel put down there
 * lands): no piece, handle, panel, dock or conversation.
 */
export async function emptySpot(page: Page, room = { w: 0, h: 0 }): Promise<{ x: number; y: number }> {
  const at = await page.evaluate(({ w, h }) => {
    const r = document.querySelector(".pa-board")!.getBoundingClientRect();
    for (let y = r.top + 60; y < r.bottom - 60 - h; y += 30) for (let x = r.left + 30; x < r.right - 30 - w; x += 30) {
      let clear = true;
      for (let dy = 0; clear && dy <= h; dy += 30) for (let dx = 0; clear && dx <= w; dx += 30) {
        const el = document.elementFromPoint(x + dx, y + dy);
        clear = !!el?.closest(".pa-board") && !el.closest(".pa-panel, .pa-surface, .pa-summon, .pa-chrome, .pw-engine, .conversation-flow, .pw-handle, .pw-jump-dock");
      }
      if (clear) return { x, y };
    }
    return null;
  }, room);
  assert.ok(at, "an empty spot on the canvas");
  return at;
}
