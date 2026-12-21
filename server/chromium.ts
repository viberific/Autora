/**
 * The Chrome behind the browser window: finding it, launching it, and sharing
 * it between sessions.
 *
 * One browser runs on one persistent profile (one set of sign-ins) and each
 * session takes a tab in it (`acquireContext` / `releaseContext`). Launching it
 * picks the binary, the GPU and WebGL flags, the user agent and the place the
 * person is (so a site's language and time zone match theirs), clears a lock a
 * crashed Chrome left, and installs the page scripts (server/pagescripts.ts).
 * Closing it takes the whole process tree and keeps every cookie, including
 * the session cookies Chrome drops on exit. What one session does with its tab
 * is server/browser.ts.
 */

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { launchArgs } from "./extensions";
import { gpuCandidates, noteBrowserGpu, pickGpu, type GpuCandidate } from "./browsergpu";
import { stateFilePath } from "./state";
import type { BrowserCookie } from "./cookies";
import { browserRoots, settleTree, sweepBrowsers } from "./processes";
import { writeAtomic } from "./fsx";
import { CURSOR_SCRIPT, STEALTH_SCRIPT } from "./pagescripts";

/* Playwright's types are not imported: the package is optional (see browser.ts). */
type Page = any;
type BrowserContext = any;

/** The capture size. Frame pixels map 1:1 to page pixels so a click at
    640,400 really is the middle of the picture -- the transcript's marker and
    the element picker both depend on that. */
export const VIEWPORT = { width: 1280, height: 800 };

/**
 * Where Chrome is.
 *
 * Named outright by AUTORA_BROWSER_PATH; otherwise the usual system packages,
 * in the order a machine is likely to have them. Playwright's own downloaded
 * browsers are found by Playwright itself and need nothing here.
 */
const CANDIDATE_PATHS = [
  "/usr/bin/chromium-browser",
  "/usr/bin/chromium",
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/usr/bin/microsoft-edge",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
];

/**
 * The flags that give a machine with no graphics card a WebGL context.
 *
 * A CAPTCHA that draws itself is often a WebGL canvas -- distorted letters
 * put through a shader, a 3D scene, a shape to drag -- and with no context
 * getContext("webgl") returns null, the page's own script gives up, and the
 * canvas stays empty for ever. That is not a page that has not drawn itself
 * yet; it is a page that never will. Hardware is not needed for this, only a
 * Vulkan driver: Mesa's software one (llvmpipe, the mesa-vulkan-swrast
 * package) draws it on the CPU, and ANGLE is pointed at it here. Without a
 * Vulkan driver on the machine both flags are left off, since asking for a
 * backend that is not there would take WebGL away from a browser that might
 * have had it.
 */
export function webglArgs(
  dirs: string[] = ["/usr/share/vulkan/icd.d", "/etc/vulkan/icd.d"],
): string[] {
  const somewhere = dirs.some((dir) => {
    try {
      return fs.readdirSync(dir).some((name) => name.endsWith(".json"));
    } catch {
      return false;
    }
  });
  return somewhere ? ["--use-angle=vulkan", "--ignore-gpu-blocklist"] : [];
}

/** The route to the graphics chip that worked for this server (undefined: not tried yet; null: none did, so none is tried again). */
let gpuChoice: GpuCandidate | null | undefined;

/** Which renderer a launched browser's WebGL really got (the chip's name, or SwiftShader / llvmpipe for the CPU); null when it gave no context. */
async function webglRenderer(context: BrowserContext): Promise<string | null> {
  const page = await context.newPage();
  try {
    return await Promise.race([
      page.evaluate(`(() => {
        const gl = document.createElement("canvas").getContext("webgl2") || document.createElement("canvas").getContext("webgl");
        if (!gl) return null;
        const info = gl.getExtension("WEBGL_debug_renderer_info");
        return String(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
      })()`) as Promise<string | null>,
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 10_000)),
    ]);
  } catch {
    return null;
  } finally {
    await page.close().catch(() => undefined);
  }
}

export function systemBrowser(): string | null {
  const named = (process.env.AUTORA_BROWSER_PATH || "").trim();
  if (named) return named;
  for (const candidate of CANDIDATE_PATHS) {
    try {
      if (fs.existsSync(candidate)) return candidate;
    } catch {
      // Unreadable is the same as absent for this purpose.
    }
  }
  return null;
}

/**
 * Where the browser keeps its profile.
 *
 * Beside the settings file, so it lands in whatever directory this
 * installation already treats as the one worth keeping -- `/data` in the
 * container, `.autora/` beside the app otherwise. Cookies and logins are as
 * sensitive as the API keys next door, so the directory is owner-only for the
 * same reason that one is.
 */
function profileDir(): string {
  const dir = path.join(path.dirname(stateFilePath()), "browser-profile");
  try {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  } catch {
    // Chrome will say so more precisely than we can guess at here.
  }
  return dir;
}

/**
 * What this browser says it is, told truthfully.
 *
 * The user agent was pinned to Chrome/126 while the browser underneath was
 * 152, whose own client hints -- Sec-CH-UA, navigator.userAgentData, the
 * full version list -- said so in the same request. Two versions of one
 * browser is the first thing a bot score reads, and it was ours. The version
 * now comes from the binary, so upgrading the browser carries the user agent
 * with it; "HeadlessChrome" is the one word in it that does have to go,
 * because that is the browser announcing itself as the headless one.
 */
let cachedVersion: string | null | undefined;

function browserVersion(): string | null {
  if (cachedVersion !== undefined) return cachedVersion;
  cachedVersion = null;
  const exe = systemBrowser();
  if (exe) {
    try {
      const out = spawnSync(exe, ["--version"], { encoding: "utf8", timeout: 15_000 });
      const found = /(\d+\.\d+\.\d+\.\d+)/.exec(`${out.stdout ?? ""} ${out.stderr ?? ""}`);
      if (found) cachedVersion = found[1];
    } catch {
      // No version to be had: the browser's own user agent is left alone,
      // which is still better than one that contradicts it.
    }
  }
  return cachedVersion;
}

/** The user agent to present: the real version, and never "Headless". */
function browserUserAgent(): string | undefined {
  const full = browserVersion();
  if (!full) return undefined;
  const platform =
    process.platform === "darwin"
      ? "Macintosh; Intel Mac OS X 10_15_7"
      : process.platform === "win32"
        ? "Windows NT 10.0; Win64; x64"
        : "X11; Linux x86_64";
  return `Mozilla/5.0 (${platform}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${full.split(".")[0]}.0.0.0 Safari/537.36`;
}

/**
 * Where this machine's traffic appears to come from, for the clock and the
 * language the browser reports.
 *
 * A browser that says it is in New York while its address is in Calgary is
 * hours out against its own IP, and the timezone is one of the few things a
 * page can read that is genuinely hard to fake consistently -- so it should be
 * the true one rather than a guess. Looked up once and cached for a week beside
 * the profile: an address changes about never, and a network round trip does
 * not belong in the path of opening a page.
 */
interface BrowserGeo {
  tz?: string;
  locale?: string;
  at: number;
}

function geoFile(): string {
  return path.join(path.dirname(stateFilePath()), "browser-geo.json");
}

/** The language a browser in that country would most plausibly be running. */
function languageFor(country: string | undefined): string | undefined {
  const english: Record<string, string> = {
    US: "en-US", CA: "en-CA", GB: "en-GB", AU: "en-AU", NZ: "en-NZ", IE: "en-IE",
  };
  return english[(country || "").toUpperCase()];
}

async function browserGeo(): Promise<BrowserGeo> {
  const forcedTz = (process.env.AUTORA_BROWSER_TZ || "").trim();
  const forcedLocale = (process.env.AUTORA_BROWSER_LOCALE || "").trim();
  if (forcedTz || forcedLocale) {
    return { tz: forcedTz || undefined, locale: forcedLocale || undefined, at: Date.now() };
  }

  let cached: BrowserGeo | null = null;
  try {
    cached = JSON.parse(fs.readFileSync(geoFile(), "utf8")) as BrowserGeo;
  } catch {
    cached = null;
  }
  if (cached?.tz && Date.now() - (cached.at || 0) < 7 * 24 * 3600_000) return cached;

  for (const source of ["https://ipinfo.io/json", "https://ipapi.co/json/"]) {
    try {
      const res = await fetch(source, {
        signal: AbortSignal.timeout(4000),
        headers: { accept: "application/json" },
      });
      if (!res.ok) continue;
      const data = (await res.json()) as { timezone?: string; country?: string; country_code?: string; languages?: string };
      const tz = typeof data.timezone === "string" && data.timezone.includes("/") ? data.timezone : undefined;
      if (!tz) continue;
      const country = data.country || data.country_code;
      const locale =
        languageFor(country) ||
        (typeof data.languages === "string" ? data.languages.split(",")[0].trim() : undefined);
      const fresh: BrowserGeo = { tz, locale, at: Date.now() };
      try {
        writeAtomic(geoFile(), JSON.stringify(fresh));
      } catch {
        // The cache is an optimisation, not a requirement.
      }
      return fresh;
    } catch {
      // Offline, or that lookup is blocked: try the next, then the clock.
    }
  }
  return cached ?? { at: 0 };
}

/**
 * Is there a browser to drive at all?
 *
 * Asked once and remembered. It cannot be answered synchronously -- the only
 * honest test that `playwright-core` is installed is importing it, and this
 * file is loaded as ESM in development and bundled to CJS in the container, so
 * `require.resolve` is available in exactly one of those. The probe therefore
 * runs at startup and everything afterwards reads the answer it left.
 */
let probed: { ok: boolean; detail: string | null } | null = null;

/** What the probe found, or null before it has run. */
export function probeResult(): { ok: boolean; detail: string | null } | null {
  return probed;
}

export async function probeBrowser(): Promise<{ ok: boolean; detail: string | null }> {
  if (probed) return probed;
  try {
    await import("playwright-core");
  } catch {
    probed = {
      ok: false,
      detail:
        "Browsing needs the optional `playwright-core` package, which is not installed here. " +
        "Run `npm install playwright-core` beside the app and restart.",
    };
    return probed;
  }
  if (!systemBrowser() && !process.env.PLAYWRIGHT_BROWSERS_PATH) {
    probed = {
      ok: false,
      detail:
        "No Chromium was found. Install one (apk add chromium, apt install chromium, or Chrome), " +
        "or point AUTORA_BROWSER_PATH at the binary.",
    };
    return probed;
  }
  probed = { ok: true, detail: null };
  return probed;
}

/**
 * Clear a profile lock nobody is holding.
 *
 * Chrome marks a profile in use with `SingletonLock`, a symlink to
 * `<hostname>-<pid>`. A container that was restarted or recreated leaves that
 * behind with the old container's hostname, and Chrome then refuses the
 * profile outright ("in use by another Chromium process on another computer")
 * and exits. A browser left running by an earlier run of this server holds it
 * for real; that one is an orphan nobody can reach, so it is stopped. Either
 * way nothing else should be using this profile: it is Autora's.
 */
function clearStaleLock(dir: string) {
  const lock = path.join(dir, "SingletonLock");
  let target: string;
  try {
    target = fs.readlinkSync(lock);
  } catch {
    return; // No lock, or not a symlink: nothing to clear.
  }
  const dash = target.lastIndexOf("-");
  const host = dash > 0 ? target.slice(0, dash) : "";
  const pid = Number(target.slice(dash + 1));
  if (host === os.hostname() && Number.isInteger(pid) && pid > 0 && pid !== process.pid) {
    let alive = false;
    try {
      process.kill(pid, 0);
      alive = true;
    } catch {
      // Gone already.
    }
    if (alive) {
      let ours = false;
      try {
        ours = fs.readFileSync(`/proc/${pid}/cmdline`, "utf8").includes(dir);
      } catch {
        // No /proc (not Linux): leave a live process alone.
      }
      if (!ours) return;
      try {
        process.kill(pid, "SIGKILL");
      } catch {
        // Exited between the two calls.
      }
    }
  }
  for (const name of ["SingletonLock", "SingletonCookie", "SingletonSocket"]) {
    try {
      fs.rmSync(path.join(dir, name), { force: true });
    } catch {
      // Chrome will say so if it still minds.
    }
  }
}

/**
 * The one Chrome every session shares.
 *
 * A persistent profile can be open in one browser at a time, so a browser per
 * session meant the second conversation to open a page found the profile
 * locked by the first and failed. Instead there is one browser on the profile
 * -- one set of sign-ins -- and each session gets a tab of its own in it. It
 * stays up while any session has a tab and closes, flushing the profile, when
 * the last one lets go.
 */
let shared: { context: BrowserContext; users: number } | null = null;
let launching: Promise<BrowserContext> | null = null;
/** The chromium processes behind `shared`, recorded at launch so that closing
    it takes the whole tree. A browser is twenty-odd processes and the DevTools
    close only stops the top one; the rest are reparented to PID 1, which is
    the node server and reaps nothing, so they used to stay as zombies for the
    life of the container. See server/processes.ts. */
let browserTree: number[] = [];
/** Pages some session has taken, so the tab Chrome opens with is handed out
    once rather than to everyone. */
export const claimed = new WeakSet<object>();

async function launchShared(): Promise<BrowserContext> {
  const { chromium } = await import("playwright-core");
  const executablePath = systemBrowser();
  const dir = profileDir();
  const geo = await browserGeo();
  const agent = browserUserAgent();
  const extensionArgs = launchArgs();
  const launch = (gpu?: GpuCandidate) =>
    chromium.launchPersistentContext(dir, {
      // A route to the graphics chip may need its own environment (which Vulkan driver); see server/browsergpu.ts.
      ...(gpu?.env ? { env: { ...process.env, ...gpu.env } as Record<string, string> } : {}),
      // Extensions need Chrome's new headless mode, which is the whole
      // browser without a window; it is asked for by flag (see extensions.ts).
      headless: process.env.AUTORA_BROWSER_HEADED !== "1" && !extensionArgs.length,
      ...(executablePath ? { executablePath } : {}),
      viewport: VIEWPORT,
      deviceScaleFactor: 1,
      // The browser's own user agent, with "Headless" taken out of it and its
      // real version left in: see browserUserAgent.
      ...(agent ? { userAgent: agent } : {}),
      locale: geo.locale || "en-US",
      ...(geo.tz ? { timezoneId: geo.tz } : {}),
      ignoreDefaultArgs: extensionArgs.length ? ["--enable-automation", "--disable-extensions"] : ["--enable-automation"],
      args: [
        ...(process.env.AUTORA_BROWSER_HEADED === "1" ? extensionArgs.filter((a) => a !== "--headless=new") : extensionArgs),
        "--no-sandbox",
        "--disable-dev-shm-usage",
        "--hide-scrollbars",
        "--disable-blink-features=AutomationControlled",
        "--disable-features=IsolateOrigins,site-per-process",
        "--disable-infobars",
        "--force-color-profile=srgb",
        // A canvas the page draws needs a GL context: the chip when there is one (gpu), else the CPU's: see webglArgs.
        ...(gpu ? gpu.args : webglArgs()),
        `--window-size=${VIEWPORT.width},${VIEWPORT.height}`,
      ],
    });
  clearStaleLock(dir);
  /* Whatever chromium this launch started, successful or not: a launch that
     throws halfway through can still leave a browser behind, and that one
     holds the profile lock and every one of its children is an orphan. */
  const launchTracked = async (gpu?: GpuCandidate) => {
    const before = new Set(browserRoots());
    try {
      return await launch(gpu);
    } finally {
      const born = browserRoots().filter((pid) => !before.has(pid));
      if (born.length) browserTree = born;
    }
  };
  let context: BrowserContext | undefined;
  /* The graphics chip first, when the container can see one: without it a 3D page or a game draws on the CPU, a frame a second.
     Each route is tried and the browser asked what it really got; one that lands on software is closed and the next tried
     (server/browsergpu.ts). With no chip, or none that works, this does nothing and the browser starts as it always did. */
  const routes = gpuChoice === null ? [] : gpuChoice ? [gpuChoice] : gpuCandidates();
  if (routes.length) {
    const open = new Map<string, BrowserContext>();
    const got = await pickGpu(routes, async (route) => {
      clearStaleLock(dir);
      const ctx = await launchTracked(route);
      open.set(route.name, ctx);
      const renderer = await webglRenderer(ctx);
      return {
        renderer,
        close: async () => {
          open.delete(route.name);
          await ctx.close().catch(() => undefined);
          retireTree();
        },
      };
    });
    gpuChoice = got?.candidate ?? null; // remembered: a route that worked is the only one tried next time, and none is not tried again
    if (got) {
      context = open.get(got.candidate.name);
      noteBrowserGpu(got.candidate.name, got.renderer);
      console.log(`[browser] graphics chip in use (${got.candidate.name}): ${got.renderer}`);
    } else {
      noteBrowserGpu("software", null);
      console.log("[browser] a render device is here but no route to it gave WebGL on the chip; drawing on the CPU. AUTORA_BROWSER_GPU_ARGS names your own flags.");
      clearStaleLock(dir);
    }
  } else {
    noteBrowserGpu("software", null);
  }
  if (!context) try {
    context = await launchTracked();
  } catch (err) {
    // Once more after clearing again: a browser that was still shutting down
    // a moment ago may have released the profile by now.
    await new Promise((resolve) => setTimeout(resolve, 500));
    clearStaleLock(dir);
    try {
      context = await launchTracked();
    } catch {
      retireTree();
      throw new Error(`The browser would not start: ${firstLine(err)}`);
    }
  }
  if (!context) throw new Error("The browser would not start.");
  await restoreCookies(context);
  await context.addInitScript(STEALTH_SCRIPT);
  await context.addInitScript(CURSOR_SCRIPT);
  /* A passkey request -- Google's "Use your passkey", a site's "Sign in with
     a passkey" -- opens Chrome's own dialog, which a headless browser draws
     nowhere. It still holds the tab: every click on the page is dropped until
     it closes, so "Try another way" did nothing and the person had no dialog
     to close. With WebAuthn handed to the DevTools protocol there is no
     dialog; the request goes unanswered and the page stays clickable, so its
     other ways in (a code, a prompt on the phone, the password) can be
     chosen. A headed browser shows the real dialog, so it is left alone. */
  if (process.env.AUTORA_BROWSER_HEADED !== "1") {
    const noPasskeyDialog = (page: Page) => {
      void context
        .newCDPSession(page)
        .then((cdp: any) => cdp.send("WebAuthn.enable", { enableUI: false }))
        .catch(() => undefined);
    };
    context.pages().forEach(noPasskeyDialog);
    context.on("page", noPasskeyDialog);
  }
  context.on("close", () => {
    if (shared?.context === context) shared = null;
    retireTree();
  });
  return context;
}

/** Take down the tree behind the browser that has just been closed: wait a
    moment for it to exit by itself, then kill what is left, so nothing is
    reparented to PID 1 to become a zombie nobody can clear. */
function retireTree() {
  const tree = browserTree;
  browserTree = [];
  for (const pid of tree) void settleTree(pid);
}

/** A browser left running by an earlier run of this server in the same
    container is unreachable -- it holds the profile lock and nothing can close
    it -- and every child of it is waiting to be orphaned. Called once at
    startup. */
export function sweepLeftoverBrowsers(): number {
  let dir = "";
  try {
    dir = profileDir();
  } catch {
    // No profile configured yet: nothing to match on.
  }
  return sweepBrowsers([dir].filter(Boolean));
}

/** Playwright's launch errors carry the whole command line and browser log;
    the first line is the part worth reading. */
function firstLine(err: unknown): string {
  const text = err instanceof Error ? err.message : String(err);
  return text.split("\n")[0].trim();
}

export async function acquireContext(): Promise<BrowserContext> {
  if (!shared) {
    if (!launching) {
      launching = launchShared()
        .then((context) => {
          shared = { context, users: 0 };
          return context;
        })
        .finally(() => {
          launching = null;
        });
    }
    await launching;
  }
  if (!shared) throw new Error("The browser closed while it was starting.");
  shared.users += 1;
  return shared.context;
}

export async function releaseContext(context: BrowserContext, cookiesSaved = false) {
  if (!shared || shared.context !== context) return;
  shared.users -= 1;
  if (shared.users > 0) return;
  // The last tab is gone: closing the context is what stops Chrome and
  // flushes the profile to disk.
  shared = null;
  if (!cookiesSaved) await saveCookies(context);
  await context.close().catch(() => undefined);
  // The close event handles the happy path; this is for a close that threw
  // and so never fired one.
  if (browserTree.length) retireTree();
}

/** Whether letting go of `context` would stop the browser. */
export function lastUser(context: BrowserContext): boolean {
  return shared !== null && shared.context === context && shared.users <= 1;
}

/**
 * Every sign-in the browser holds, kept beside the profile.
 *
 * The profile keeps cookies with an expiry date, but Chrome drops the ones
 * without -- "session" cookies, which is how a good many sites (and parts of
 * Google, LinkedIn and Microsoft sign-in) hold you signed in -- every time it
 * stops, and it stops whenever the last conversation lets go of it. It also
 * writes its cookie store to disk only now and then, so a container that is
 * stopped rather than shut down loses the last sign-in. Both meant being asked
 * to sign in again to something you had signed in to. So every cookie is
 * saved here after each page load and when the browser closes, and on the
 * next start any the profile has lost are put back. Only missing ones: a
 * cookie the profile still has is newer than this copy.
 */
function cookieFile(): string {
  return path.join(path.dirname(stateFilePath()), "browser-cookies.json");
}

export async function saveCookies(context: BrowserContext) {
  try {
    const cookies = await context.cookies();
    writeAtomic(cookieFile(), JSON.stringify(cookies));
  } catch {
    // A browser mid-close, or a full disk: the profile still has most of it.
  }
}

async function restoreCookies(context: BrowserContext) {
  let saved: BrowserCookie[];
  try {
    const raw = JSON.parse(fs.readFileSync(cookieFile(), "utf8"));
    saved = Array.isArray(raw) ? raw : [];
  } catch {
    return;
  }
  const now = Date.now() / 1000;
  const key = (c: BrowserCookie) => `${c.name}\u0000${c.domain}\u0000${c.path}`;
  const have = new Set(((await context.cookies().catch(() => [])) as BrowserCookie[]).map(key));
  const missing = saved.filter((c) =>
    c && typeof c.name === "string" && typeof c.domain === "string" &&
    (c.expires === -1 || c.expires > now) && !have.has(key(c)));
  if (missing.length === 0) return;
  try {
    await context.addCookies(missing);
  } catch {
    for (const cookie of missing) await context.addCookies([cookie]).catch(() => undefined);
  }
}

let cookieSave: NodeJS.Timeout | null = null;

/** Save the sign-ins a moment after a page loads: a sign-in ends in a page
    load, and a moment later its cookies are all set. */
export function cookiesChanged() {
  if (cookieSave) return;
  cookieSave = setTimeout(() => {
    cookieSave = null;
    if (shared) void saveCookies(shared.context);
  }, 3000);
}
