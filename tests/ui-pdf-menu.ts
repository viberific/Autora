/**
 * The PDF piece's menu, driven as a person drives it on a desktop (spectra-editor/src/autora/piece.ts): a right-click on the
 * piece's handle on the board opens the menu inside the editor's frame; All commands, then a group, then an entry.
 *
 * The presses inside the frame are delivered to the control itself: Playwright's hit test through the board's scaled frame
 * reports a control "intercepted" that a person can press (ui-pdfwindow and ui-office-needs do the same).
 */
import type { Frame, Page } from "playwright-core";
import { sleep } from "./e2e-harness";

/** The editor's frame: the only one served from the editor's own directory, as it is now (a reload detaches the old one). */
export async function pdfEditor(page: Page): Promise<Frame> {
  for (let i = 0; i < 150; i++) {
    const frame = page.frames().find((f) => f.url().includes("/spectra-editor/") && !f.isDetached());
    if (frame) return frame;
    await sleep(100);
  }
  throw new Error("the editor's frame never appeared");
}

export const pressIn = (frame: Frame, selector: string) => frame.locator(selector).first().dispatchEvent("click");

/** Opens the PDF's menu from its handle on the board, and gives the frame it opened in. */
export async function openPdfMenu(page: Page): Promise<Frame> {
  // The handle shows while the pointer is on the piece. A mouse that is only put down in the editor's frame tells the page nothing (a real
  // one does), so it travels in over the piece's edge.
  const piece = (await page.locator('.pw-engine[data-engine="pdf"]').first().boundingBox())!;
  await page.mouse.move(piece.x + piece.width / 2, piece.y - 20);
  await page.mouse.move(piece.x + piece.width / 2, piece.y + 60, { steps: 20 });
  await page.locator('.pw-engine[data-engine="pdf"] .pw-handle-name').first().click({ button: "right" });
  const frame = await pdfEditor(page);
  await frame.waitForSelector("#autora-pmenu .pm-panel[data-depth='0']", { timeout: 10_000 });
  return frame;
}

/** All commands, then `group`, in a menu that is open: gives the frame, with the group's panel showing. */
export async function openPdfGroup(frame: Frame, group: string): Promise<Frame> {
  // On a phone the groups are at the root (S-F2b).
  if (await frame.locator("#autora-pmenu.is-docked").count()) {
    if (!(await frame.locator("#autora-pmenu .is-more").count())) await pressIn(frame, "#autora-pmenu .pm-to-more");
    await pressIn(frame, `#autora-pmenu .pm-groups .pm-group[data-group='${group}']`);
    await frame.waitForSelector(`#autora-pmenu .pm-panel[data-depth='1'] [data-entry]`, { timeout: 5_000 });
    return frame;
  }
  await pressIn(frame, "#autora-pmenu .pm-group[data-group='All commands']");
  await frame.waitForSelector("#autora-pmenu .pm-panel[data-depth='1']", { timeout: 5_000 });
  await pressIn(frame, `#autora-pmenu .pm-panel[data-depth='1'] .pm-group[data-group='${group}']`);
  await frame.waitForSelector(`#autora-pmenu .pm-panel[data-depth='2'] [data-entry]`, { timeout: 5_000 });
  await sleep(300); // the group's panel eases in
  return frame;
}

/** The Autora group, at the menu's root beside All commands (Ask Autora, Take control; S-W6): gives the frame, its panel showing. */
export async function openPdfAutora(frame: Frame): Promise<Frame> {
  await pressIn(frame, "#autora-pmenu .pm-panel[data-depth='0'] .pm-group[data-group='Autora']");
  await frame.waitForSelector("#autora-pmenu .pm-panel[data-depth='1'] [data-entry]", { timeout: 5_000 });
  await sleep(300);
  return frame;
}

/** From the handle: All commands, `group`, then the entry `entry` (e.g. `@save`, `@close`, `@control`, `@load`, `@max`). */
export async function pdfMenuEntry(page: Page, entry: string, group = "File"): Promise<void> {
  const frame = await openPdfGroup(await openPdfMenu(page), group);
  await pressIn(frame, `#autora-pmenu .pm-panel[data-depth='2'] [data-entry='${entry}']`);
}

/** Picks an entry (`cmd:exporttext`, `watermark`, `own:turnright`) wherever the menu keeps it, by its id there (piece-menu.ts): gives the frame. */
export async function pdfCommand(page: Page, id: string): Promise<Frame> {
  const frame = await openPdfMenu(page);
  const found = await frame.evaluate(async (want) => {
    const nap = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const dig = async (depth: number): Promise<boolean> => {
      const hit = [...document.querySelectorAll<HTMLButtonElement>("#autora-pmenu [data-entry]")].find((b) => b.dataset.entry === want);
      if (hit) { hit.click(); return !hit.disabled; }
      const panel = `#autora-pmenu .pm-panel[data-depth='${depth}'] .pm-group`;
      for (const name of [...document.querySelectorAll<HTMLElement>(panel)].map((g) => g.dataset.group!)) {
        document.querySelector<HTMLElement>(`${panel}[data-group="${name}"]`)?.click();
        await nap(60);
        if (await dig(depth + 1)) return true;
      }
      return false;
    };
    return dig(0);
  }, id);
  if (!found) throw new Error(`the PDF's menu has no ${id}, or it is off`);
  return frame;
}
