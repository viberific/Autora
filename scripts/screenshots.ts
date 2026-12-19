/**
 * The README's screenshots, made from a fresh Autora with demo content: a scripted model (tests/e2e-harness.ts), no keys,
 * no saved chats, nothing of anyone's. Run after `npm run build`, with a Chromium (tests/chrome.ts says where it looks):
 *
 *   npx tsx scripts/screenshots.ts [out-dir]      # default docs/screenshots
 *
 * The Screenshots workflow runs it on a pull request that changes it, and uploads the pictures for a person to look at
 * before they are committed.
 */
import fs from "node:fs";
import path from "node:path";
import { chromium, type Page } from "playwright-core";
import { sleep, startApp, turnStart, type Scripted } from "../tests/e2e-harness";
import { CHROME, GPU_ARGS } from "../tests/chrome";

const OUT = path.resolve(process.argv[2] ?? "docs/screenshots");
const SALES = "Month,Region,Revenue\n2026-07,EU,120\n2026-07,US,200\n2026-07,APAC,70\n2026-08,EU,150\n2026-08,US,260\n2026-08,APAC,90\n2026-09,EU,170\n2026-09,US,240\n2026-09,APAC,110\n";
const SUMMARY = "# Q3 revenue\n\nRevenue grew in every region this quarter. The US is still the largest market, and APAC grew fastest, from 70 to 110.\n\n## Next\n\n- Keep the EU launch on track for October.\n- Look at what drove the APAC growth.";

/** Waits until the canvas has stopped moving (the camera glides to new work). */
async function still(page: Page): Promise<void> {
  let last = "";
  for (let i = 0; i < 40; i += 1) {
    const now = await page.evaluate(() => getComputedStyle(document.querySelector(".pa-world") ?? document.body).transform);
    if (now === last) return;
    last = now;
    await sleep(150);
  }
}

async function main() {
  if (!CHROME || !fs.existsSync(CHROME)) throw new Error("No Chromium here: set AUTORA_BROWSER_PATH.");
  if (!fs.existsSync("dist/index.html")) throw new Error("No build: run npm run build first.");
  fs.mkdirSync(OUT, { recursive: true });
  const app = await startApp();
  const browser = await chromium.launch({ executablePath: CHROME, args: GPU_ARGS });
  try {
    const s = await app.newSession("Q3 revenue review", "build");
    const steps: Scripted[] = [
      { tools: [{ name: "panacea_surface", args: { csv: SALES, title: "Q3 sales" } }] },
      { tools: [{ name: "panacea_place", args: { recipe: "data.bar", why: "Revenue by region, as you asked." } }] },
      { tools: [{ name: "panacea_surface", args: { document: SUMMARY } }] },
      { text: "I put the Q3 sales on the canvas with a chart of revenue by region, and wrote a short summary beside them. APAC grew fastest this quarter." },
    ];
    const queue = [...steps];
    app.decide = (req) => (/You check one action/.test(req.system) ? { text: '{"destructive": false, "requested": true}' }
      : req.tools.length > 5 ? (turnStart(req) || queue.length ? queue.shift() ?? { text: "Done." } : { text: "Done." }) : { text: "ok" });
    await app.turn(s, "Chart our Q3 revenue by region and write a short summary", 60_000);

    const desktop = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })).newPage();
    await desktop.goto(`${app.base}/?session=${s}`);
    await desktop.waitForSelector(".pa-surface.is-data", { timeout: 30_000 });
    await sleep(2_000);
    await still(desktop);
    await desktop.screenshot({ path: path.join(OUT, "canvas.png") });

    const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 })).newPage();
    await phone.goto(`${app.base}/?session=${s}`);
    await phone.waitForSelector(".pa-surface.is-data", { timeout: 30_000 });
    await sleep(2_000);
    await still(phone);
    await phone.screenshot({ path: path.join(OUT, "phone.png") });
    console.log(`wrote ${path.join(OUT, "canvas.png")} and ${path.join(OUT, "phone.png")}`);
  } finally {
    await browser.close();
    await app.stop();
  }
}

main().then(() => process.exit(0), (err) => { console.error(err); process.exit(1); });
