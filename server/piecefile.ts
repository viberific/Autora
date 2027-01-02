/**
 * What a piece of the chat's work is called, and which file in Artifacts is its own: Images, Music, 3D and Games, of which
 * a chat has one each at a time.
 *
 * The name is kept here, not in one browser, so another device shows it and Save uses it. Save writes a piece's own file
 * again; it never writes over a file of some other piece, so a second picture made in a chat is saved beside the first. New on
 * a piece that has work in it (`keepBefore`, then `startOver`) keeps that work in Artifacts first, beside anything saved
 * of it before.
 */
import type { Express, Request, Response } from "express";
import fs from "node:fs";
import path from "node:path";
import { cleanName, freeArtifactName, getArtifact, listArtifacts, readArtifact, saveArtifact, type Artifact } from "./artifacts";
import { stateDir } from "./state";
import { isSessionId } from "./session-types";
import { readDoc, saveDoc } from "./store";

const APPS = ["photo", "cad", "game", "studio"] as const;
type PieceApp = typeof APPS[number];

interface Piece {
  /** The name the person gave it. */
  name?: string;
  /** Its own files in Artifacts, by extension, each with the title and the file name it was saved under. */
  files?: Record<string, { id: string; title: string; as: string }>;
  /** Not the first of its kind in this chat: a file called as it would be may be an earlier one's. */
  again?: boolean;
}

const held = new Map<string, Partial<Record<PieceApp, Piece>>>();
const listeners = new Set<(session: string, app: PieceApp) => void>();
const docName = (session: string) => `pieces-${session}`;

function pieceOf(session: string, app: PieceApp): Piece {
  let all = held.get(session);
  if (!all) held.set(session, all = readDoc<Partial<Record<PieceApp, Piece>>>(docName(session)) ?? {});
  return all[app] ?? {};
}

function put(session: string, app: PieceApp, piece: Piece): void {
  const all = { ...held.get(session), [app]: piece };
  held.set(session, all);
  saveDoc(docName(session), () => all);
}

/** The name the person gave this chat's piece, or nothing. */
export const pieceName = (session: string, app: PieceApp): string | undefined => (isSessionId(session) ? pieceOf(session, app).name : undefined);

/** Told when a piece is given a name, so the page can be told. */
export function onPieceName(fn: (session: string, app: PieceApp) => void): void {
  listeners.add(fn);
}

interface Kept { session: string; app: PieceApp; title: string | null; fallback: string; ext: string; data: Buffer; mime?: string; note: string }

const titled = (k: Kept): string => cleanName(pieceName(k.session, k.app) ?? k.title ?? "", k.fallback).replace(/\.[a-z0-9]{1,5}$/i, "").slice(0, 80) || k.fallback;

/** The person pressed Save: the piece's own file, written again, or a new one under a name no other file there has. */
export function savePiece(k: Kept): Artifact {
  const piece = pieceOf(k.session, k.app), title = titled(k), own = piece.files?.[k.ext];
  const last = own && own.title === title ? getArtifact(own.id) : null;
  // A file moved or renamed in Artifacts since is the person's to keep as it is. One saved before this was written down is the
  // chat's first piece's.
  const mine = last && own && last.name === own.as ? last
    : !own && !piece.again ? listArtifacts().find((a) => a.session === k.session && a.app === k.app && a.name === `${title}.${k.ext}`) : undefined;
  const name = mine?.name ?? freeArtifactName(title, k.ext, k.session);
  const art = saveArtifact({ origin: "user", name, data: k.data, mime: k.mime, session: k.session, note: k.note, app: k.app, ...(mine ? { over: mine.id } : {}) });
  put(k.session, k.app, { ...piece, files: { ...piece.files, [k.ext]: { id: art.id, title, as: art.name } } });
  return art;
}

/** Duplicate (S-W3): the piece as it is now, as a file of its own called "… copy". The one on the canvas stays the one it was. */
export function copyPiece(k: Kept): Artifact {
  return saveArtifact({ origin: "user", name: freeArtifactName(`${titled(k)} copy`, k.ext, k.session), data: k.data, mime: k.mime, session: k.session, note: `A copy of ${titled(k)}`, app: k.app });
}

/** A piece about to make way for a new one, kept beside whatever was saved of it: the file it is in, which may be there already. */
export function keepBefore(k: Kept): Artifact {
  const same = listArtifacts().find((a) => a.session === k.session && a.app === k.app && a.size === k.data.byteLength
    && a.name.endsWith(`.${k.ext}`) && readArtifact(a.id)?.equals(k.data));
  if (same) return same;
  try {
    return saveArtifact({ origin: "user", name: freeArtifactName(titled(k), k.ext, k.session), data: k.data, mime: k.mime, session: k.session, note: k.note, app: k.app });
  } catch (err) {
    throw new Error(`what is there could not be kept in Artifacts first, so it was left as it is. ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** The chat's piece is a new one from here: no name yet, and no file of its own. */
export function startOver(session: string, app: PieceApp): void {
  put(session, app, { again: true });
}

/** The chat is gone: let go of what its pieces were called. */
export function dropPieces(session: string): void {
  held.delete(session);
  if (isSessionId(session)) fs.rmSync(path.join(stateDir(), `${docName(session)}.json`), { force: true });
}

/** POST /api/pieces/:session/name -- { app, name }: Rename, from a piece's handle or its menu. */
export function pieceRoutes(app: Express, exists: (id: string) => boolean): void {
  app.post("/api/pieces/:session/name", (req: Request, res: Response) => {
    const session = String(req.params.session);
    if (!isSessionId(session) || !exists(session)) return res.status(404).json({ error: "There is no such chat." });
    const { app: which, name } = (req.body ?? {}) as { app?: unknown; name?: unknown };
    const kind = APPS.find((a) => a === which && a !== "studio"); // a song's name is in the song
    const next = typeof name === "string" ? name.replace(/\s+/g, " ").trim().slice(0, 80) : "";
    if (!kind) return res.status(400).json({ error: "That piece keeps its own name." });
    if (!next) return res.status(400).json({ error: "A name cannot be empty." });
    put(session, kind, { ...pieceOf(session, kind), name: next });
    for (const fn of listeners) fn(session, kind);
    res.json({ name: next });
  });
}
