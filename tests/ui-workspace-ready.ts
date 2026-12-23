import assert from "node:assert/strict";
import type { Page } from "playwright-core";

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
  const navigation = page.getByRole("navigation", { name: "Jump to work", exact: true });
  await navigation.waitFor({ state: "attached" });
  if (options.blank) assert.equal(await navigation.locator("[data-jump]").count(), 0, "a blank canvas has no piece to jump to");
  assert.equal(await navigation.count(), 1);
  assert.ok(await navigation.evaluate((node) => !node.closest(".pa-world")), "work navigation is unscaled viewport chrome");
}

/**
 * A phone folds the work buttons (jump to a piece of work, zoom out, show all) into one small button until they are
 * wanted, and folds them away again a moment after one is used. This opens them; on a desktop they are always there.
 */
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
