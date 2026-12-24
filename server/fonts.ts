/**
 * The typefaces the creative tools offer (Video's titles, and Images' text).
 *
 * Neither editor may reach the internet (its page's own policy keeps it on this address), so a typeface is fetched here: once, from
 * Google Fonts, when it is first picked, and kept beside the settings. Only the family's name leaves this server, never the
 * person's address. Every one of them has an open licence.
 *
 * What may be asked for is what the lists hold, so this fetches fonts and nothing else, and what is kept has a ceiling.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Express, Response } from "express";
import { stateDir } from "./state";

/** A weight, and an i for italic: the names Video's list uses. */
type Style = string;
const STYLE = /^([1-9]00)(i?)$/;

/** All of what is kept, at most; the least recently used go first. */
const KEEP_BYTES = 400 * 1024 * 1024;
const FILE_BYTES = 40 * 1024 * 1024;

const dir = () => path.join(stateDir(), "fonts");

let listed: { file: string; stamp: number; fonts: Record<string, Style[]> } | null = null;
/** Every family that may be asked for, with its styles: the list Video's editor was built with. */
function families(dist = path.join(process.cwd(), "dist")): Record<string, Style[]> {
  const file = path.join(dist, "opencut-editor", "fonts", "font-atlas.json");
  const stamp = fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0;
  if (!listed || listed.file !== file || listed.stamp !== stamp) {
    const fonts: Record<string, Style[]> = {};
    try {
      for (const [name, entry] of Object.entries((JSON.parse(fs.readFileSync(file, "utf8")) as { fonts: Record<string, { s?: Style[] }> }).fonts)) {
        fonts[name] = (entry.s ?? []).filter((s) => STYLE.test(s));
      }
    } catch { /* Video's editor is not built here: there is no list */ }
    listed = { file, stamp, fonts };
  }
  return listed.fonts;
}
export function fontStyles(family: string, dist?: string): Style[] {
  const all = families(dist);
  return Object.prototype.hasOwnProperty.call(all, family) ? all[family] : [];
}

/** The same list for Images, as its editor reads it: `family | style | file`, the file relative to the editor's page. It fetches
    all of a family at once, so of the many weights some have it is given the four that Bold and Italic ask for. */
export function fontManifest(dist?: string): string {
  return Object.entries(families(dist)).flatMap(([family, styles]) => {
    const four = styles.filter((s) => ["400", "700", "400i", "700i"].includes(s));
    return (four.length ? four : styles.slice(0, 1)).map((s) => `${family} | ${s} | fonts/${family}/${s}.ttf`);
  }).join("\n") + "\n";
}

const isFont = (b: Buffer) => b.length > 1000 && ["\0\u0001\0\0", "OTTO", "true"].includes(b.toString("latin1", 0, 4));
const inFlight = new Map<string, Promise<Buffer>>();

/** Where a typeface's file is kept. */
export const fontPlace = (family: string, style: Style) => path.join(dir(), `${family.replace(/[^A-Za-z0-9]+/g, "-")}-${style}-${crypto.createHash("sha256").update(family).digest("hex").slice(0, 8)}.ttf`);

/** One typeface's file: the kept one, or fetched and kept. Throws a sentence for the person when it cannot be had. */
export async function fontFile(family: string, style: Style, fetcher: typeof fetch = fetch): Promise<Buffer> {
  const at = fontPlace(family, style);
  try {
    const kept = fs.readFileSync(at);
    if (isFont(kept)) { fs.utimesSync(at, new Date(), new Date()); return kept; }
  } catch { /* not here yet */ }
  const going = inFlight.get(at);
  if (going) return going;
  const work = (async () => {
    const [, weight, italic] = STYLE.exec(style)!;
    const sheet = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(family)}:ital,wght@${italic ? 1 : 0},${weight}`;
    // A plain client's name: a browser's would be answered with the family cut into dozens of files.
    const headers = { "User-Agent": "Autora/1.0" };
    const css = await fetcher(sheet, { headers, signal: AbortSignal.timeout(10_000) });
    const url = css.ok ? /url\((https:[^)\s]+)\)/.exec(await css.text())?.[1] : undefined;
    if (!url || new URL(url).hostname !== "fonts.gstatic.com") throw new Error(`Google Fonts has no ${family} in ${style}.`);
    const res = await fetcher(url, { headers, signal: AbortSignal.timeout(20_000) });
    if (!res.ok || Number(res.headers.get("content-length") ?? 0) > FILE_BYTES) throw new Error(`${family} could not be fetched.`);
    const body = Buffer.from(await res.arrayBuffer());
    if (body.length > FILE_BYTES || !isFont(body)) throw new Error(`${family} could not be fetched.`);
    keep(at, body);
    return body;
  })();
  inFlight.set(at, work);
  try { return await work; } finally { inFlight.delete(at); }
}

function keep(at: string, body: Buffer): void {
  try {
    fs.mkdirSync(dir(), { recursive: true });
    const kept = fs.readdirSync(dir()).map((name) => { const file = path.join(dir(), name), st = fs.statSync(file); return { file, size: st.size, used: st.mtimeMs }; })
      .sort((a, b) => a.used - b.used);
    let total = kept.reduce((n, f) => n + f.size, body.length);
    for (const f of kept) { if (total <= KEEP_BYTES) break; fs.rmSync(f.file, { force: true }); total -= f.size; }
    fs.writeFileSync(`${at}.part`, body);
    fs.renameSync(`${at}.part`, at);
  } catch { /* a full disk: this once it is served without being kept */ }
}

async function answer(res: Response, family: string, file: string): Promise<void> {
  // The editors' frames have no origin of their own, so a font is asked for the way another site would ask.
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("X-Content-Type-Options", "nosniff");
  const style = file.replace(/\.ttf$/, "");
  if (!fontStyles(family).includes(style)) { res.status(404).json({ error: `There is no typeface ${family} in ${style}.` }); return; }
  try {
    const body = await fontFile(family, style);
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    res.type("font/ttf").send(body);
  } catch (err) {
    res.status(502).setHeader("Cache-Control", "no-store");
    res.json({ error: err instanceof Error && !/fetch failed|aborted|timeout/i.test(err.message) ? err.message : `${family} could not be fetched: this server did not reach Google Fonts.` });
  }
}

/** The fonts' addresses: /autora-fonts/<family>/<style>.ttf, and the same beside Images' page with the list it reads. */
export function fontRoutes(app: Express): void {
  app.get("/autora-photo/fonts/manifest.txt", (_req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Cache-Control", "no-cache");
    res.type("text/plain").send(fontManifest());
  });
  app.get(["/autora-fonts/:family/:file", "/autora-photo/fonts/:family/:file"], (req, res) => { void answer(res, req.params.family, req.params.file); });
}
