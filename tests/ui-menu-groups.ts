/**
 * A piece's menu drawn by the page (src/components/panacea/BoardMenu.tsx), driven as a person drives it: the root holds
 * All commands and Autora (docs/PANACEA-SPEC.md, S-M2), the kind's groups and File are under All commands, and each group
 * opens a panel beside the last.
 */
import type { Locator, Page } from "playwright-core";

/** A menu, or the page it is open on. */
type Within = Locator | Page;

const ALL = "All commands";

/** The page a menu is on: a group's panel is drawn beside the menu's list, not inside it. */
const pageOf = (menu: Within): Page => ("page" in menu && typeof menu.page === "function" ? (menu as Locator).page() : (menu as Page));

/** On a phone the first level is a bar and the groups are under More (S-F2b): opens it, and says whether the menu is a phone's. */
async function openMore(menu: Within): Promise<boolean> {
  const docked = pageOf(menu).locator(".pa-board-menu.is-docked");
  if (!(await docked.count())) return false;
  const more = docked.locator(".pa-board-menu-bar").getByRole("button", { name: "More" });
  if (await more.count()) { await more.dispatchEvent("click"); await docked.locator(".pa-board-menu-main").waitFor({ timeout: 5_000 }); }
  return true;
}

/** Opens All commands, if it is not open, and gives its panel. */
export async function openAll(menu: Within): Promise<Locator> {
  await pageOf(menu).locator(".pa-board-menu-main, .pa-board-menu-bar").first().waitFor({ timeout: 5_000 }).catch(() => undefined);
  if (await openMore(menu)) return pageOf(menu).locator(".pa-board-menu-main");
  const all = menu.locator(".pa-board-menu-main > button", { hasText: ALL });
  const panel = pageOf(menu).locator('.pa-board-menu .pa-board-menu-sub[data-depth="1"][aria-label="All commands"]');
  // A menu the page has only been asked for (a frame's right-click goes by message) may not be drawn yet.
  await all.first().waitFor({ timeout: 5_000 }).catch(() => undefined);
  if (!(await all.count())) return panel;
  if ((await all.getAttribute("aria-expanded")) !== "true") await all.dispatchEvent("click");
  await panel.waitFor({ timeout: 5_000 });
  return panel;
}

/** A group's row: Autora's at the root, every other under All commands (opened on the way). */
export async function groupRow(menu: Within, name: string | RegExp): Promise<Locator> {
  // Matched on the label alone: the row's text also holds its "›".
  await openMore(menu);
  const label = { has: pageOf(menu).locator("span", { hasText: name }) };
  const top = menu.locator(".pa-board-menu-main > button").filter(label);
  if (await top.count()) return top.first();
  const panel = await openAll(menu);
  return panel.locator(":scope > button").filter(label).first();
}

/** The names of a menu's groups: what All commands holds, then the root's own (Autora). */
export async function groupNames(menu: Within): Promise<string[]> {
  const panel = await openAll(menu);
  const kids = (await panel.locator(":scope > button[aria-haspopup] > span").allTextContents()).map((t) => t.trim());
  if (await pageOf(menu).locator(".pa-board-menu.is-docked").count()) return kids;
  const top = (await menu.locator(".pa-board-menu-main > button[aria-haspopup] > span").allTextContents()).map((t) => t.trim());
  return [...kids, ...top.filter((t) => t !== ALL)];
}

/** The panel of the group opened last (the deepest one open). */
export const OPEN_PANEL = ".pa-board-menu-sub:last-child";

/** In the canvas menu, open now: New, Think & data, Control… (the picker of panels, S-C3). */
export async function pickControl(page: Page): Promise<void> {
  const board = page.getByRole("menu", { name: "Board", exact: true });
  await board.getByRole("menuitem", { name: /^New/ }).dispatchEvent("click");
  // Delivered to the entry: a panel opened beside the menu can reach past the edge of a small test window.
  await page.getByRole("menu", { name: "New", exact: true }).getByRole("menuitem", { name: "Control…" }).dispatchEvent("click");
}

/** Tidy, from the canvas menu's View (S-C1a: not in the dock), opened on an empty part of the canvas. */
export async function tidyCanvas(page: Page): Promise<void> {
  await page.evaluate(() => {
    const board = document.querySelector(".pa-board")!;
    const r = board.getBoundingClientRect();
    board.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.left + r.width / 2, clientY: r.bottom - 40 }));
  });
  const board = page.getByRole("menu", { name: "Board", exact: true });
  await board.getByRole("menuitem", { name: /^View/ }).dispatchEvent("click");
  await page.getByRole("menu", { name: "View", exact: true }).getByRole("menuitem", { name: "Tidy" }).dispatchEvent("click");
}
