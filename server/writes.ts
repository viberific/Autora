import express, { type Express } from "express";
import { readDoc, saveDoc } from "./store";

/**
 * Who writes the creative apps' work (docs/PANACEA-SPEC.md, S-G1; Brian's answer 11, 2026-12-12): Music, Video, Images and
 * Games, beside Pages, Slides and boards, which keep their own switch. "person": the person makes the creative choices and the
 * agent does the technical work around them, and the tools refuse the agent's creative steps; absent: Autora may make them
 * (what was asked, or productivity work). A spreadsheet and a PDF have no such switch.
 *
 * The switch is per chat and per app, kept on disk so it outlives a restart. The agent sets it with `writes` on the app's
 * edit tool; the person with You write in the app's menu (POST /api/writes/:session/:app) or by saying so.
 */
export const MAKERS = ["music", "video", "images", "games"] as const;
export type Maker = (typeof MAKERS)[number];
type Who = "person" | "agent";

const WHAT: Record<Maker, string> = { music: "song", video: "video", images: "picture", games: "game" };
/** The tool whose `writes` argument sets each app's switch. */
const SETTER: Record<string, Maker> = { studio_song: "music", video_edit: "video", photo_edit: "images", game_edit: "games" };

const docName = (session: string) => `writes-${session}`;
const valid = (session: string) => /^[A-Za-z0-9_-]{1,128}$/.test(session);
const cache = new Map<string, Partial<Record<Maker, "person">>>();

function read(session: string): Partial<Record<Maker, "person">> {
  let got = cache.get(session);
  if (!got) {
    const saved = valid(session) ? readDoc<Partial<Record<Maker, "person">>>(docName(session)) : null;
    got = {};
    for (const m of MAKERS) if (saved?.[m] === "person") got[m] = "person";
    cache.set(session, got);
  }
  return got;
}

function isMaker(app: unknown): app is Maker {
  return typeof app === "string" && (MAKERS as readonly string[]).includes(app);
}

/** Who writes this chat's work in `app`. */
export function writer(session: string, app: Maker): Who {
  return read(session)[app] === "person" ? "person" : "agent";
}

/** Every app's switch, for the windows' menus. */
function writers(session: string): Record<Maker, Who> {
  return Object.fromEntries(MAKERS.map((m) => [m, writer(session, m)])) as Record<Maker, Who>;
}

function setWriter(session: string, app: Maker, who: Who): void {
  const now = read(session);
  if ((now[app] === "person" ? "person" : "agent") === who) return;
  if (who === "person") now[app] = "person";
  else delete now[app];
  if (valid(session)) saveDoc(docName(session), () => ({ ...now }));
}

const NAME: Record<Maker, string> = { music: "Music", video: "Video", images: "Images", games: "Games" };
/** For the turn's note: the apps where the person makes the creative choices, or "" when none. */
export function writersNote(session: string): string {
  const theirs = MAKERS.filter((m) => writer(session, m) === "person");
  if (!theirs.length) return "";
  return `The person makes the creative choices in ${theirs.map((m) => NAME[m]).join(", ")} (You write): do the technical work there, and suggest the rest in the chat; the tools refuse the creative steps.`;
}

const said = (app: Maker) =>
  `The person makes this ${WHAT[app]}'s creative choices (its menu says You write): do the technical work around them, and suggest the rest in the chat for them to make. ` +
  `Pass writes "agent" only when they ask you to make it, and say so.`;

/** A melody, a part's notes: what a tune is made of. Backing parts (chords, bass, drums) and editing are help. */
function musicRefused(tool: string, args: Record<string, any>): string | null {
  if (tool === "studio_make" && args.kind === "melody") return `A melody is the tune itself. ${said("music")}`;
  if (tool === "studio_notes" && ["add", "replace", "clear", "remove"].includes(String(args.action))) return `studio_notes ${args.action} writes the notes of their part. ${said("music")} Transposing, quantizing, humanizing and velocity are still yours.`;
  return null;
}

/** The cut (which clips, where, how long) and the words on screen are theirs; effects, subtitles from speech and playback are help. */
const VIDEO_MAKES = new Set(["add_clip", "add_text", "add_sticker", "add_graphic", "split", "trim", "move", "delete", "duplicate", "paste"]);
function videoRefused(tool: string, args: Record<string, any>): string | null {
  if (tool !== "video_edit") return null;
  const steps: Record<string, any>[] = Array.isArray(args.steps) ? args.steps : [args];
  for (const s of steps) {
    const action = String(s?.action ?? "");
    if (VIDEO_MAKES.has(action)) return `${action} changes their cut or what is on screen. ${said("video")}`;
    if (action === "set" && s?.params && typeof s.params === "object" && "content" in s.params) return `set content changes words on screen. ${said("video")}`;
  }
  return null;
}

/** Painting, drawing, type and generated pixels are the picture itself; corrections, filters and export are help. */
const PAINTS = /(^|[.])(paint|brush|pencil|draw|text|type|generate|ai|stamp|clone|sticker|shape|fill)([.A-Z]|$)/i;
function imagesRefused(tool: string, args: Record<string, any>): string | null {
  if (tool !== "photo_edit") return null;
  const cmds: Record<string, any>[] = Array.isArray(args.commands) ? args.commands : [];
  for (const c of cmds) {
    const id = String(c?.id ?? "");
    if (PAINTS.test(id)) return `${id} paints, draws or writes on the picture. ${said("images")} Corrections and filters are still yours.`;
  }
  return null;
}

/** Where things go in a level and how they look are theirs; events, behaviors, physics and settings are the technical work. */
const LOOKS = /(^|[.\]])(instances|animations)([.[]|$)/;
function gamesRefused(tool: string, args: Record<string, any>): string | null {
  if (tool !== "game_edit") return null;
  const ops: Record<string, any>[] = Array.isArray(args.ops) ? args.ops : [];
  for (const op of ops) {
    const p = String(op?.path ?? "");
    if (LOOKS.test(p)) return `${op?.op ?? "an op"} at ${p} places things in their level or changes how they look. ${said("games")} Events, behaviors, physics and settings are still yours.`;
  }
  return null;
}

const CHECK: Record<Maker, (tool: string, args: Record<string, any>) => string | null> = {
  music: musicRefused, video: videoRefused, images: imagesRefused, games: gamesRefused,
};
const APP_OF = (tool: string): Maker | null =>
  tool.startsWith("studio_") ? "music" : tool.startsWith("video_") ? "video" : tool.startsWith("photo_") ? "images" : tool.startsWith("game_") ? "games" : null;

/**
 * Before one of the creative apps' tools runs: its `writes` argument applied (the agent's side of the switch), then the
 * step refused if it is the person's to make. An outcome to return instead of running the tool, or null to run it (with
 * `writes` taken out of the arguments). A call that only switches answers here.
 */
export function makersGate(session: string, tool: string, args: Record<string, any>): { ok: boolean; summary: string } | null {
  const app = APP_OF(tool);
  if (!app || !args || typeof args !== "object") return null;
  if (args.writes !== undefined) {
    if (SETTER[tool] !== app) return { ok: false, summary: `writes is set with ${Object.keys(SETTER).find((k) => SETTER[k] === app)}.` };
    if (args.writes !== "person" && args.writes !== "agent") return { ok: false, summary: 'writes is "person" (they make the creative choices; you do the technical work) or "agent" (you may make them).' };
    setWriter(session, app, args.writes);
    const rest = { ...args };
    delete rest.writes;
    if (Object.keys(rest).length === 0) {
      return { ok: true, summary: args.writes === "person"
        ? `The person makes this ${WHAT[app]}'s creative choices now (You write): do the technical work, and suggest the rest in the chat.`
        : `You may make this ${WHAT[app]}'s creative choices now: only what they asked, or productivity work. Say that you switched it; they can switch it back (You write).` };
    }
    for (const k of Object.keys(args)) delete args[k];
    Object.assign(args, rest);
  }
  if (writer(session, app) !== "person") return null;
  const refused = CHECK[app](tool, args);
  return refused ? { ok: false, summary: refused } : null;
}

/** The person's side of the switch: You write in an app's menu. */
export function writesRoutes(app: Express, opts: { exists: (session: string) => boolean }): void {
  app.get("/api/writes/:session", (req, res) => {
    const id = String(req.params.session);
    if (!opts.exists(id)) return res.status(404).json({ error: "There is no such chat." });
    res.json(writers(id));
  });
  app.post("/api/writes/:session/:app", express.json({ limit: "1kb" }), (req, res) => {
    const id = String(req.params.session);
    if (!opts.exists(id)) return res.status(404).json({ error: "There is no such chat." });
    const which = req.params.app;
    if (!isMaker(which)) return res.status(400).json({ error: "Only Music, Video, Images and Games have this switch here; Pages, Slides and boards keep their own." });
    const who = req.body?.writes;
    if (who !== "person" && who !== "agent") return res.status(400).json({ error: "writes is person or agent." });
    setWriter(id, which, who);
    res.json(writers(id));
  });
}
