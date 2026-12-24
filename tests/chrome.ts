/**
 * The Chrome the browser tests drive.
 *
 * Each test used to name its own copy of one Playwright build's path (chromium-1194), so on a machine with any other
 * build every browser test quietly skipped, and a run that "passed" had not opened a page. One place now: the
 * binary AUTORA_BROWSER_PATH names, else the generic link Playwright's images keep, else a system package, else
 * the newest of Playwright's own downloads whatever its number. Empty when there is none, which a test reads as
 * "skip".
 */
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";

const PW = "/opt/pw-browsers";

function downloaded(): string[] {
  let dirs: string[] = [];
  try { dirs = fs.readdirSync(PW).filter((d) => /^chromium-\d+$/.test(d)); } catch { return []; }
  dirs.sort((a, b) => Number(b.slice(9)) - Number(a.slice(9)));
  return dirs.flatMap((d) => [path.join(PW, d, "chrome-linux64/chrome"), path.join(PW, d, "chrome-linux/chrome")]);
}

function findChrome(): string {
  const named = (process.env.AUTORA_BROWSER_PATH || "").trim();
  if (named) return named;
  const candidates = [
    path.join(PW, "chromium"),
    ...downloaded(),
    "/usr/bin/chromium-browser",
    "/usr/bin/chromium",
    "/usr/bin/google-chrome",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ];
  return candidates.find((p) => fs.existsSync(p)) ?? "";
}

export const CHROME = findChrome();

/** A Chrome that plays H.264, what a phone or a camera makes, for a test that looks at such a clip's pictures. The open-source
    build GitHub's machines have as `chromium` was made without it; Google Chrome, beside it there, has it. Each is asked. */
export async function chromeWithFilm(): Promise<string> {
  const here = [...new Set([CHROME, "/usr/bin/google-chrome", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"])].filter((p) => p && fs.existsSync(p));
  for (const executablePath of here) {
    const browser = await chromium.launch({ executablePath });
    try {
      const page = await browser.newPage();
      if (await page.evaluate(() => document.createElement("video").canPlayType('video/mp4; codecs="avc1.640028"'))) return executablePath;
    } finally { await browser.close(); }
  }
  throw new Error(`none of the browsers here plays H.264 (${here.join(", ")}): install Google Chrome, or name one in AUTORA_BROWSER_PATH`);
}

/** Software graphics for a test whose page draws with WebGL or the GPU (3D, Video, the PDF's marks): CI's machines have no
    graphics card, and without these Chrome refuses a WebGL context ("Error creating WebGL context.") and OpenCut's
    compositor never starts ("GPU context not initialized"). */
export const GPU_ARGS = ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"];
