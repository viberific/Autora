/**
 * Sound effects for Video's Sounds panel.
 *
 * They come from Freesound's open library through Openverse (api.openverse.org), which asks for no key. The editor's page may reach
 * nothing but this address, so the search and the sounds pass through here: only the words searched for leave this server, never the
 * person's address. What is offered is what a video may use: sounds free of any condition, and those that ask for their maker's name.
 *
 * Openverse gives so many searches a day to one address, so an answer is kept a day and a sound once heard is kept too.
 */
import fs from "node:fs";
import path from "node:path";
import type { Express, Response } from "express";
import { stateDir } from "./state";

const API = "https://api.openverse.org/v1/audio/";
/** Where the sounds themselves are: Freesound's previews. An address anywhere else is not fetched. */
const FROM = new Set(["cdn.freesound.org", "freesound.org"]);
const HEADERS = { "User-Agent": "Autora/1.0" };
const FILE_BYTES = 30 * 1024 * 1024;
const KEEP_BYTES = 200 * 1024 * 1024;
const DAY_MS = 24 * 60 * 60_000;
const ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** One sound, as the panel lists it. `credit` is what has to stand somewhere with the video, or null when nothing has to. */
interface Sound { id: string; name: string; by: string; credit: string | null; seconds: number }
interface Found { sounds: Sound[]; more: boolean }

/** Something to tell the person as it stands. */
class SoundError extends Error {}

const answers = new Map<string, { at: number; found: Found }>();
const addresses = new Map<string, string>();
const remember = <T>(map: Map<string, T>, key: string, value: T, most: number) => {
  map.delete(key);
  map.set(key, value);
  if (map.size > most) map.delete(map.keys().next().value!);
};

/** "in about 3 hours": Openverse says when it answers again. */
function backIn(seconds: number): string {
  if (!(seconds > 0)) return "later";
  return seconds < 5400 ? `in about ${Math.max(1, Math.round(seconds / 60))} min` : `in about ${Math.round(seconds / 3600)} hours`;
}

async function ask(url: string, fetcher: typeof fetch): Promise<any> {
  const res = await fetcher(url, { headers: HEADERS, signal: AbortSignal.timeout(15_000) });
  if (res.status === 429) {
    const wait = Number(res.headers.get("retry-after")) || Number(/available in (\d+)/.exec(await res.text())?.[1]);
    throw new SoundError(`The free sound library takes no more searches from here for now. Try again ${backIn(wait)}.`);
  }
  if (!res.ok) throw new SoundError("The free sound library did not answer. Try again in a moment.");
  return res.json();
}

/** The sounds for some words, a page at a time. */
export async function findSounds(words: string, page = 1, fetcher: typeof fetch = fetch): Promise<Found> {
  const q = words.trim().replace(/\s+/g, " ").slice(0, 100).toLowerCase();
  if (!q) return { sounds: [], more: false };
  const key = `${page} ${q}`, had = answers.get(key);
  if (had && Date.now() - had.at < DAY_MS) return had.found;
  const said = await ask(`${API}?${new URLSearchParams({ q, page: String(page), page_size: "20", source: "freesound", license: "cc0,pdm,by" })}`, fetcher);
  const sounds: Sound[] = [];
  for (const r of Array.isArray(said?.results) ? said.results : []) {
    if (typeof r?.id !== "string" || !ID.test(r.id) || typeof r.url !== "string" || !["cc0", "pdm", "by"].includes(r.license)) continue;
    const name = String(r.title || "Sound").replace(/\.(wav|mp3|ogg|flac|aiff?|m4a)$/i, "").slice(0, 120), by = String(r.creator || "").slice(0, 80);
    remember(addresses, r.id, r.url, 4000);
    sounds.push({ id: r.id, name, by, seconds: Math.round(Number(r.duration) || 0) / 1000, credit: r.license === "by" ? `“${name}” by ${by || "its maker"} (CC BY ${r.license_version || "4.0"})` : null });
  }
  const found = { sounds, more: page < Number(said?.page_count ?? 0) };
  remember(answers, key, { at: Date.now(), found }, 300);
  return found;
}

/** An mp3, by how it starts: a tag, or a frame. */
const isMp3 = (b: Buffer) => b.length > 200 && (b.toString("latin1", 0, 3) === "ID3" || (b[0] === 0xff && (b[1]! & 0xe0) === 0xe0));

/** One sound's file: the kept one, or fetched and kept. */
export async function soundFile(id: string, fetcher: typeof fetch = fetch): Promise<Buffer> {
  if (!ID.test(id)) throw new SoundError("There is no such sound.");
  const dir = path.join(stateDir(), "sounds"), at = path.join(dir, `${id}.mp3`);
  try { const kept = fs.readFileSync(at); fs.utimesSync(at, new Date(), new Date()); return kept; } catch { /* not here yet */ }
  const from = addresses.get(id) ?? String((await ask(`${API}${id}/`, fetcher))?.url ?? "");
  if (!URL.canParse(from) || new URL(from).protocol !== "https:" || !FROM.has(new URL(from).hostname)) throw new SoundError("That sound cannot be fetched.");
  const res = await fetcher(from, { headers: HEADERS, redirect: "error", signal: AbortSignal.timeout(30_000) });
  if (!res.ok || Number(res.headers.get("content-length") ?? 0) > FILE_BYTES) throw new SoundError("That sound cannot be fetched.");
  const body = Buffer.from(await res.arrayBuffer());
  if (body.length > FILE_BYTES || !isMp3(body)) throw new SoundError("That sound cannot be fetched.");
  try {
    fs.mkdirSync(dir, { recursive: true });
    const kept = fs.readdirSync(dir).map((name) => { const file = path.join(dir, name), st = fs.statSync(file); return { file, size: st.size, used: st.mtimeMs }; }).sort((a, b) => a.used - b.used);
    let total = kept.reduce((n, f) => n + f.size, body.length);
    for (const f of kept) { if (total <= KEEP_BYTES) break; fs.rmSync(f.file, { force: true }); total -= f.size; }
    fs.writeFileSync(`${at}.part`, body);
    fs.renameSync(`${at}.part`, at);
  } catch { /* a full disk: this once it is served without being kept */ }
  return body;
}

/** /autora-sounds/search?q=&page= and /autora-sounds/<id>.mp3. The editor's frame has no origin of its own, so it asks as another site would. */
export function soundRoutes(app: Express): void {
  const answer = async (res: Response, work: () => Promise<void>) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("X-Content-Type-Options", "nosniff");
    try { await work(); } catch (err) {
      res.status(502).setHeader("Cache-Control", "no-store");
      res.json({ error: err instanceof SoundError ? err.message : "This server did not reach the free sound library." });
    }
  };
  app.get("/autora-sounds/search", (req, res) => void answer(res, async () => {
    res.json(await findSounds(String(req.query.q ?? ""), Math.min(50, Math.max(1, Math.floor(Number(req.query.page)) || 1))));
  }));
  app.get("/autora-sounds/:file", (req, res) => void answer(res, async () => {
    const body = await soundFile(String(req.params.file).replace(/\.mp3$/, ""));
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    res.type("audio/mpeg").send(body);
  }));
}
