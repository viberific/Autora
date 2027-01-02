/**
 * The Office window: the document the agent is working on (Word, PowerPoint or
 * Excel), open beside the conversation in GenOffice's own editor for it, for
 * the person to watch and to work on too.
 *
 * One per session, the sibling of the PDF window (./pdfdesk.ts). It holds the
 * document as bytes. The editor (built into dist/office/web/<docs|slides|sheets>,
 * shown in a sandboxed frame by src/components/OfficeWindow.tsx) saves, and each
 * save lands here: the file everyone else sees -- the Office tools, the
 * thread's file card, a download -- is an artifact kept current from it, so
 * there is no save button to forget. When the agent changes the document, the
 * new bytes replace these and the window loads them.
 *
 * Word keeps its document in the page: the page sends the bytes. PowerPoint and
 * Excel keep it in an engine (GenOffice's main-process code, run by
 * ./officehost.ts as a child process, one per window): the page reaches it
 * through /ipc, the engine saves to a file of its own, and that file is watched.
 *
 * What the person did is told to the agent once, in a sentence made by
 * comparing the text before and after (paragraphs, slide text, cells): with
 * the next Office tool result, or at the start of its next turn.
 *
 * The editor runs in a frame with no origin of its own and talks to the page by
 * messages only; it never calls this server (see office/shim/common.js).
 */

import { withStyles } from "./docxstyles";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { squeezed } from "./staticfiles";
import express, { type Express, type Request, type Response } from "express";
import { shownBy } from "./cellformat";
import { MAX_ARTIFACT_BYTES, cleanName, deleteArtifact, getArtifact, readArtifact, renameArtifact, saveArtifact } from "./artifacts";
import { wire } from "./officehost";
import { createOfficeEngines, Overtaken } from "./officeengine";
import { keptRev, moveOn, pageOf, refused, sign, signedBy, stale, type Signed } from "./frompage";
import { Later } from "./later";
import { Once } from "./once";
import { slideElements } from "./office";
import { dropPages, latestPages, pageFile, pagesFor, type Locator } from "./officepages";
import { addCommand, logText, openPersonRun, type OfficeCommand } from "./commandlog";
import { historyRows, keepsHistory } from "./piecehistory";
import { PICK_FRESH_MS, PICK_MAX } from "./picked";
import { stateDir } from "./state";
import { markSeen } from "./windowseen";
import { renderToPdf } from "./officerender";
import { keepChosen, takeChosen } from "./officefiles";
import { deskHooks, deskState } from "./pdfdesk";
import { isSessionId } from "./session-types";
import { errorMessage } from "../src/lib/errors";
import { readJsonFile, writeAtomic } from "./fsx";

const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
export type OfficeKind = "docx" | "pptx" | "xlsx";
const MIME: Record<OfficeKind, string> = {
  docx: DOCX_MIME,
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};
const kindOfName = (name: string): OfficeKind => (/\.pptx$/i.test(name) ? "pptx" : /\.xlsx$/i.test(name) ? "xlsx" : "docx");
/** What the person calls the document, and the surface they hold with Take control. */
const THING: Record<OfficeKind, string> = { docx: "Autora Pages", pptx: "Autora Slides", xlsx: "Autora Sheets" };

/**
 * One window per session and app: a Pages, a Sheets and a Slides document can be open beside the conversation at
 * once, each with its own document, versions, engine and tab (the person asked for this: switching to one window
 * used to put the other away).
 *
 * Everything below takes a DeskKey -- a session and a kind together -- rather than a bare session, so a call can
 * never quietly read or write another app's document: passing a session where a key is wanted does not compile.
 * Only the exported boundary functions (officeState, officeData, officeHooks, officeBriefing, closeOffice, the
 * routes) know about kinds at all. The key is also the stem of the files on disk (`abc-xlsx.json`), which reads
 * back unambiguously: no kind has a `-` in it.
 */
type DeskKey = string & { readonly __deskKey: unique symbol };
const KIND: OfficeKind[] = ["docx", "xlsx", "pptx"];
/**
 * Several documents open at once (docs/PANACEA-SPEC.md, S-C7; decision 5, one window per file, Documents first): a Pages
 * document past the first has a desk of its own, slot 2 and up, keyed `<session>-docx~<slot>` and kept in files of that
 * name. Slot 1 is the plain key, so every desk kept before there could be more than one is still read as it was. Sheets
 * and Slides keep one desk each for now.
 */
const MAX_SLOTS = 6;
const SLOTTED = new Set<OfficeKind>(["docx"]);
const keyOf = (session: string, kind: OfficeKind, slot = 1): DeskKey =>
  (slot > 1 && SLOTTED.has(kind) ? `${session}-${kind}~${slot}` : `${session}-${kind}`) as DeskKey;
const sessionOf = (key: DeskKey): string => key.slice(0, key.lastIndexOf("-"));
const kindOfKey = (key: DeskKey): OfficeKind => key.slice(key.lastIndexOf("-") + 1).replace(/~\d+$/, "") as OfficeKind;
const slotOfKey = (key: DeskKey): number => Number(/~(\d+)$/.exec(key)?.[1] ?? 1);
/** A slot as a request or the agent says it: 1 when it says none or something that is not one. */
export const slotFrom = (raw: unknown): number => {
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 && n <= MAX_SLOTS ? n : 1;
};
/** The slots past the first that each session has had, read from disk once and kept up to date after. */
const extraSlots = new Map<string, Set<number>>();
function slotsOf(session: string, kind: OfficeKind): number[] {
  if (!SLOTTED.has(kind)) return [1];
  let extra = extraSlots.get(session);
  if (!extra) {
    extra = new Set();
    try {
      const re = new RegExp(`^${session.replace(/[^\w-]/g, "")}-${kind}~(\\d+)\\.json$`);
      for (const f of fs.readdirSync(DIR)) {
        const m = re.exec(f);
        if (m && slotFrom(m[1]) > 1) extra.add(Number(m[1]));
      }
    } catch {
      // Nothing kept yet.
    }
    extraSlots.set(session, extra);
  }
  for (const key of desks.keys()) if (sessionOf(key) === session && kindOfKey(key) === kind && slotOfKey(key) > 1) extra.add(slotOfKey(key));
  return [1, ...[...extra].sort((a, b) => a - b)];
}
/** The desks of one session, whichever are open. */
const desksOf = (session: string): DeskKey[] => KIND.flatMap((kind) => slotsOf(session, kind).map((slot) => keyOf(session, kind, slot)));

type WordVersion = { n: number; label: string; at: number; by: "agent" | "person"; name: string };

type Desk = {
  open: boolean;
  kind: OfficeKind;
  name: string;
  /** The document as it is now. */
  data: Buffer;
  /** The artifact kept current from it, once there is one (never the person's own file). */
  working: string | null;
  /** The file it was opened from, when that was an artifact. */
  source: string | null;
  /** What the artifact is called, until it has been made. */
  outName: string;
  /** Goes up on every change, by anyone. */
  rev: number;
  /** Goes up when the agent changed the bytes: the window loads them again. */
  loadRev: number;
  /** Goes up with every change to the bytes, by anyone, and says whose it was: what a page compares its copy with (./frompage.ts). Not kept on disk. */
  body: Signed;
  since: number;
  /** What the person did that the agent has not been told. */
  news: string[];
  /** The last of it, when it is their own edits: from where they began to the last save, told as one account and not one per save. */
  untold?: { from: Buffer; to: Buffer; line: string };
  problem: string | null;
  versions: WordVersion[];
  vseq: number;
  /** The person changed something since the last version was kept. */
  dirty: boolean;
  /** Sheets: every change as a command (who, what, the version just before), oldest first. See commandlog.ts. */
  log?: OfficeCommand[];
  /** The number the next command gets. */
  lseq?: number;
  /** What the person has picked in the editor (words, a cell range, a box), and when it was said. Never kept on disk. */
  pick?: { text: string; at: number };
  /** Pages and Slides: who writes the words (docs/PANACEA-SPEC.md, S-G1). "person": the agent formats and structures, and may only
      propose rewording or removal (as tracked changes in Pages, in the chat in Slides); absent: Autora writes (productivity work
      unless said). Not a spreadsheet's (answer 11). */
  writes?: "person";
};

/** A pick older than this is no longer what the person is on. */
export { PICK_FRESH_MS };

const MAX_VERSIONS = 30;
const desks = new Map<DeskKey, Desk>();
const DIR = path.join(stateDir(), "worddesks");
const extOf = (kind: OfficeKind) => kind;

/** Every Office file is a zip. */
const isZip = (data: Buffer) => data.length > 100 && data[0] === 0x50 && data[1] === 0x4b && data[2] === 0x03 && data[3] === 0x04;
export const isDocx = isZip;
const MAIN_PART: Record<OfficeKind, string> = { docx: "word/document.xml", pptx: "ppt/presentation.xml", xlsx: "xl/workbook.xml" };
/** A zip that holds the part which makes it this kind of document. */
export const isOffice = (data: Buffer, kind: OfficeKind) => isZip(data) && zipEntry(data, MAIN_PART[kind]) !== null;

/** What the person does to the document, for whoever shares it with them (server/presence.ts). */
let tellTouched: (session: string, subject: string, kind: string, detail: string, opts?: { tell?: boolean }) => void = () => undefined;
export function onOfficeTouch(fn: typeof tellTouched) {
  tellTouched = fn;
}

let tellChanged: (session: string) => void = () => undefined;
/** Who to tell when a window changes: server.ts sends it to the session's sockets. */
export function onOfficeChange(fn: (session: string) => void) {
  tellChanged = fn;
}

/* The three below are reached with a desk key from inside this file and with the bare session outside it: the key
   is taken apart here, so no other line has to remember that a key is not a session. */
const touched = (key: DeskKey, subject: string, kind: string, detail: string, opts?: { tell?: boolean }) =>
  tellTouched(sessionOf(key), subject, kind, detail, opts);
/** Told of every change to any window, with which app it was (server/officejoin.ts keeps joined documents up to date). */
const changeWatchers: Array<(session: string, kind: OfficeKind) => void> = [];
export function watchOfficeChange(fn: (session: string, kind: OfficeKind) => void) {
  changeWatchers.push(fn);
}
const changed = (key: DeskKey) => {
  tellChanged(sessionOf(key));
  for (const fn of changeWatchers) fn(sessionOf(key), kindOfKey(key));
};

// ------------------------------------------- reading a Word file --

/** One entry of a zip, inflated; null when it is not there or is too big to be a document part. */
function zipEntry(zip: Buffer, wanted: string): Buffer | null {
  // The end-of-central-directory record is within the last 64 KB + 22 bytes.
  let end = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 22 - 0xffff); i -= 1) {
    if (zip.readUInt32LE(i) === 0x06054b50) { end = i; break; }
  }
  if (end < 0) return null;
  const count = zip.readUInt16LE(end + 10);
  let at = zip.readUInt32LE(end + 16);
  for (let n = 0; n < count && at + 46 <= zip.length; n += 1) {
    if (zip.readUInt32LE(at) !== 0x02014b50) return null;
    const method = zip.readUInt16LE(at + 10);
    const csize = zip.readUInt32LE(at + 20);
    const nameLen = zip.readUInt16LE(at + 28);
    const extraLen = zip.readUInt16LE(at + 30);
    const commentLen = zip.readUInt16LE(at + 32);
    const local = zip.readUInt32LE(at + 42);
    const name = zip.toString("utf8", at + 46, at + 46 + nameLen);
    if (name === wanted) {
      if (local + 30 > zip.length) return null;
      const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
      const body = zip.subarray(start, start + csize);
      try {
        if (method === 0) return body;
        if (method === 8) return zlib.inflateRawSync(body, { maxOutputLength: 64 * 1024 * 1024 });
      } catch {
        return null;
      }
      return null;
    }
    at += 46 + nameLen + extraLen + commentLen;
  }
  return null;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

/** The words of one paragraph of a document's XML, tabs and line breaks among them. */
export function paragraphWords(p: string): string {
  let text = "";
  for (const m of p.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\s*\/>|<w:br\s*\/>/g)) text += m[1] ?? (m[0].startsWith("<w:tab") ? "\t" : "\n");
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, e: string) => {
    if (e[0] !== "#") return ENTITIES[e.toLowerCase()] ?? whole;
    const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : whole;
  });
}

/** The text of each paragraph of the body, in order; null when the file cannot be read this way. */
export function docxParagraphs(data: Buffer): string[] | null {
  try {
    const xml = zipEntry(data, "word/document.xml")?.toString("utf8");
    if (!xml) return null;
    const out: string[] = [];
    for (const p of xml.matchAll(/<w:p[ >][\s\S]*?<\/w:p>/g)) {
      out.push(paragraphWords(p[0]));
      if (out.length > 20000) break;
    }
    return out;
  } catch {
    return null;
  }
}

const quote = (t: string) => {
  const s = t.replace(/\s+/g, " ").trim();
  return `"${s.length > 40 ? `${s.slice(0, 40)}…` : s}"`;
};

/** What differs between two versions of one paragraph: the middle, once the same start and end are set aside. `at` says where it is, when that is
    known better than by the paragraph's first words. */
export function fragment(was: string, now: string, at?: string): string {
  let head = 0;
  while (head < was.length && head < now.length && was[head] === now[head]) head += 1;
  let tail = 0;
  while (tail < was.length - head && tail < now.length - head && was[was.length - 1 - tail] === now[now.length - 1 - tail]) tail += 1;
  // A pure insertion or deletion is quoted as it is; a rewording is quoted by whole words ("Friday", not "Fri").
  if (was.slice(head, was.length - tail) !== "" && now.slice(head, now.length - tail) !== "") {
    while (head > 0 && !/\s/.test(was[head - 1])) head -= 1;
    while (tail > 0 && !/\s/.test(was[was.length - tail])) tail -= 1;
  }
  const cut = (t: string, len: number) => t.slice(head, t.length - len);
  const a = cut(was, tail), b = cut(now, tail);
  const show = (t: string) => `"${t.length > 80 ? `${t.slice(0, 80)}…` : t}"`;
  const where = was.replace(/\s+/g, " ").trim().slice(0, 30);
  const near = at ? ` ${at}` : where ? ` in the paragraph starting "${where}${was.length > 30 ? "…" : ""}"` : "";
  if (!a.trim() && b.trim()) return `added ${show(b)}${near}`;
  if (a.trim() && !b.trim()) return `deleted ${show(a)}${near}`;
  return `changed ${show(a)} to ${show(b)}${near}`;
}

/** A deck's line as `pptxParagraphs` gives it: the slide it is on, and its words. */
const onSlide = (line: string): { n: string; words: string } => { const m = /^Slide (\d+): ([\s\S]*)$/.exec(line); return { n: m?.[1] ?? "", words: m?.[2] ?? line }; };

/** What changed between two versions of a document (or a deck's lines), as phrases a colleague would say. */
export function describeChange(before: string[], after: string[], kind: "document" | "deck" = "document"): string[] {
  // A deck's lines are told apart by their words: a slide put in front of the others moves them on, and changes none of them.
  const deck = kind === "deck", key = (t: string) => (deck ? onSlide(t).words : t);
  // The same paragraphs at either end are not what changed.
  let head = 0;
  while (head < before.length && head < after.length && key(before[head]) === key(after[head])) head += 1;
  let tail = 0;
  while (tail < before.length - head && tail < after.length - head && key(before[before.length - 1 - tail]) === key(after[after.length - 1 - tail])) tail += 1;
  const was = before.slice(head, before.length - tail);
  const now = after.slice(head, after.length - tail);
  if (was.length === 0 && now.length === 0) return [];
  // Paragraphs that moved are not edits: only what is in one side and not the other counts.
  const count = (list: string[]) => list.reduce((m, t) => m.set(key(t), (m.get(key(t)) ?? 0) + 1), new Map<string, number>());
  const wasCount = count(was), nowCount = count(now);
  const gone = was.filter((t) => { const n = nowCount.get(key(t)) ?? 0; if (n > 0) { nowCount.set(key(t), n - 1); return false; } return true; });
  const fresh = now.filter((t) => { const n = wasCount.get(key(t)) ?? 0; if (n > 0) { wasCount.set(key(t), n - 1); return false; } return true; });
  const blank = (t: string) => t.trim() === "";
  const g = gone.filter((t) => !blank(t)), f = fresh.filter((t) => !blank(t));
  const out: string[] = [];
  const edited = Math.min(g.length, f.length);
  if (edited > 0) {
    // What is different inside each reworded paragraph, not the paragraph: what the agent needs to know.
    const parts = g.slice(0, Math.min(edited, 3)).map((was, i) => (deck ? fragment(key(was), key(f[i]), `on slide ${onSlide(f[i]).n}`) : fragment(was, f[i])));
    const rest = edited - parts.length;
    out.push(parts.join("; ") + (rest > 0 ? `; and ${rest} more ${deck ? "line" : "paragraph"}${rest === 1 ? "" : "s"} reworded` : ""));
  }
  if (deck) {
    const say = (verb: string, to: string, extra: string[]) => {
      if (!extra.length) return;
      const first = onSlide(extra[0]), last = onSlide(extra[extra.length - 1]).n, where = `${to} slide${first.n === last ? ` ${last}` : `s ${first.n} to ${last}`}`;
      out.push(extra.length === 1 ? `${verb} ${quote(first.words)} ${where}` : `${verb} ${extra.length} lines of text ${where} (starting ${quote(first.words)})`);
    };
    say("added", "on", f.slice(edited));
    say("removed", "from", g.slice(edited));
    return out.length ? out : ["changed the look or the order"];
  }
  if (f.length > edited) {
    const extra = f.slice(edited);
    out.push(extra.length === 1 ? `added a paragraph, ${quote(extra[0])}` : `added ${extra.length} paragraphs (starting ${quote(extra[0])})`);
  }
  if (g.length > edited) {
    const extra = g.slice(edited);
    out.push(extra.length === 1 ? `removed a paragraph, ${quote(extra[0])}` : `removed ${extra.length} paragraphs (starting ${quote(extra[0])})`);
  }
  if (out.length === 0) out.push("changed the formatting or the structure");
  return out;
}

// ------------------------------- reading a deck and a workbook --

/** The names of a zip's entries. */
function zipNames(zip: Buffer): string[] {
  let end = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 22 - 0xffff); i -= 1) {
    if (zip.readUInt32LE(i) === 0x06054b50) { end = i; break; }
  }
  if (end < 0) return [];
  const count = zip.readUInt16LE(end + 10);
  let at = zip.readUInt32LE(end + 16);
  const names: string[] = [];
  for (let n = 0; n < count && at + 46 <= zip.length; n += 1) {
    if (zip.readUInt32LE(at) !== 0x02014b50) break;
    const nameLen = zip.readUInt16LE(at + 28);
    names.push(zip.toString("utf8", at + 46, at + 46 + nameLen));
    at += 46 + nameLen + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
  return names;
}

const unescapeXml = (text: string) => text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, e: string) => {
  if (e[0] === "#") {
    const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : whole;
  }
  return ENTITIES[e.toLowerCase()] ?? whole;
});

/** The text of each paragraph on each slide, in order, each tagged with its slide ("Slide 2: Agenda"). */
export function pptxParagraphs(data: Buffer): string[] | null {
  try {
    const slides = zipNames(data)
      .map((n) => /^ppt\/slides\/slide(\d+)\.xml$/.exec(n))
      .filter((m): m is RegExpExecArray => m !== null)
      .sort((a, b) => Number(a[1]) - Number(b[1]));
    if (slides.length === 0 && zipEntry(data, "ppt/presentation.xml") === null) return null;
    const out: string[] = [];
    slides.forEach((m, index) => {
      const xml = zipEntry(data, m[0])?.toString("utf8") ?? "";
      for (const p of xml.matchAll(/<a:p[ >][\s\S]*?<\/a:p>/g)) {
        let text = "";
        for (const t of p[0].matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>|<a:br\s*\/>/g)) text += t[1] === undefined ? "\n" : t[1];
        text = unescapeXml(text);
        if (text.trim()) out.push(`Slide ${index + 1}: ${text}`);
      }
      if (out.length > 20000) return;
    });
    return out;
  } catch {
    return null;
  }
}

/** Each filled cell as "Sheet1!B2" -> its value (and formula), or null when the file cannot be read this way. With
    `values`, each is as the sheet shows it: a formula's last computed value, a date, a percentage or a sum as its format writes it. */
export function xlsxCells(data: Buffer, opts: { values?: boolean } = {}): Map<string, string> | null {
  try {
    const book = zipEntry(data, "xl/workbook.xml")?.toString("utf8");
    if (!book) return null;
    const names = [...book.matchAll(/<sheet\b[^>]*\bname="([^"]*)"/g)].map((m) => unescapeXml(m[1]));
    const shared: string[] = [];
    const sst = zipEntry(data, "xl/sharedStrings.xml")?.toString("utf8");
    if (sst) for (const si of sst.matchAll(/<si>([\s\S]*?)<\/si>/g)) shared.push(unescapeXml([...si[1].matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join("")));
    const cells = new Map<string, string>();
    const shown = opts.values ? shownBy(zipEntry(data, "xl/styles.xml")?.toString("utf8") ?? "", book) : null;
    const sheets = zipNames(data)
      .map((n) => /^xl\/worksheets\/sheet(\d+)\.xml$/.exec(n))
      .filter((m): m is RegExpExecArray => m !== null)
      .sort((a, b) => Number(a[1]) - Number(b[1]));
    sheets.forEach((m, index) => {
      const xml = zipEntry(data, m[0])?.toString("utf8") ?? "";
      const sheet = names[index] ?? `Sheet${index + 1}`;
      for (const c of xml.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const ref = /\br="([A-Z]+\d+)"/.exec(c[1])?.[1];
        if (!ref || !c[2]) continue;
        const type = /\bt="(\w+)"/.exec(c[1])?.[1];
        const f = /<f(?:\s[^>]*)?>([\s\S]*?)<\/f>/.exec(c[2])?.[1];
        const v = /<v>([\s\S]*?)<\/v>/.exec(c[2])?.[1];
        const inline = /<is>([\s\S]*?)<\/is>/.exec(c[2]);
        let value = "";
        if (type === "s" && v !== undefined) value = shared[Number(v)] ?? "";
        else if (type === "inlineStr" && inline) value = unescapeXml([...inline[1].matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join(""));
        else if (type === "b" && shown) value = v === "1" ? "TRUE" : "FALSE";
        else if (v !== undefined) value = shown && !type?.match(/^(str|e)$/) ? shown(unescapeXml(v), /\bs="(\d+)"/.exec(c[1])?.[1]) : unescapeXml(v);
        const formula = f && !opts.values ? `=${unescapeXml(f)}` : "";
        if (value === "" && !formula) continue;
        cells.set(`${sheet}!${ref}`, formula ? `${formula}${value !== "" ? ` (${value})` : ""}` : value);
        if (cells.size > 200000) return;
      }
    });
    return cells;
  } catch {
    return null;
  }
}

const clipCell = (t: string) => (t.length > 40 ? `${t.slice(0, 40)}…` : t);

/** What differs between two versions of a workbook, as a colleague would say it. */
export function describeCells(before: Map<string, string>, after: Map<string, string>): string[] {
  const changed: string[] = [], added: string[] = [], cleared: string[] = [];
  for (const [ref, now] of after) {
    const was = before.get(ref);
    if (was === undefined) added.push(`${ref} (${JSON.stringify(clipCell(now))})`);
    else if (was !== now) changed.push(`${ref} from ${JSON.stringify(clipCell(was))} to ${JSON.stringify(clipCell(now))}`);
  }
  for (const [ref, was] of before) if (!after.has(ref)) cleared.push(`${ref} (was ${JSON.stringify(clipCell(was))})`);
  const list = (verb: string, items: string[]) => (items.length ? `${verb} ${items.slice(0, 5).join(", ")}${items.length > 5 ? ` and ${items.length - 5} more` : ""}` : "");
  const out = [list("changed", changed), list("filled in", added), list("cleared", cleared)].filter(Boolean);
  return out.length ? out : ["changed the formatting or the structure"];
}

/**
 * What a tap on a page of pictures can be told about the document it came from: a deck's elements (by the ids
 * office_edit takes), a workbook's cells (when the tapped value is in only one).
 */
async function locatorFor(kind: OfficeKind, data: Buffer): Promise<Locator | null> {
  if (kind === "pptx") {
    const elements = await slideElements(data);
    if (elements.length === 0) return null;
    return {
      page(n, words) {
        const here = elements.filter((e) => e.page === n);
        const area = (x: number, y: number) => here
          .filter((e) => x >= e.box[0] && x <= e.box[2] && y >= e.box[1] && y <= e.box[3])
          .sort((a, b) => (a.box[2] - a.box[0]) * (a.box[3] - a.box[1]) - (b.box[2] - b.box[0]) * (b.box[3] - b.box[1]))[0];
        return {
          words: words.map((w) => {
            const e = area((w.box[0] + w.box[2]) / 2, (w.box[1] + w.box[3]) / 2);
            return e ? { ...w, ref: `${e.id}` } : w;
          }),
          areas: here.map((e) => ({ box: e.box, ref: e.id, label: e.text ? `${e.type} “${e.text.slice(0, 40)}”` : `${e.type}${e.name ? ` “${e.name}”` : ""}` })),
        };
      },
    };
  }
  if (kind === "xlsx") {
    const cells = xlsxCells(data);
    if (!cells) return null;
    // A value shown on the page is a cell's value; named only when it is in just one cell.
    const byValue = new Map<string, string[]>();
    for (const [ref, text] of cells) {
      const shown = text.startsWith("=") ? /\(([^)]*)\)$/.exec(text)?.[1] ?? "" : text;
      if (!shown) continue;
      const list = byValue.get(shown.trim()) ?? [];
      list.push(ref);
      byValue.set(shown.trim(), list);
    }
    return {
      page(_n, words) {
        return { words: words.map((w) => { const refs = byValue.get(w.s.trim()); return refs && refs.length === 1 ? { ...w, ref: refs[0] } : w; }), areas: [] };
      },
    };
  }
  return null;
}

/** What the person did between two versions of the file, whatever the kind. */
function describeFiles(kind: OfficeKind, before: Buffer, after: Buffer): string[] {
  if (kind === "xlsx") {
    const a = xlsxCells(before), b = xlsxCells(after);
    return a && b ? describeCells(a, b) : ["edited the workbook"];
  }
  const a = kind === "pptx" ? pptxParagraphs(before) : docxParagraphs(before);
  const b = kind === "pptx" ? pptxParagraphs(after) : docxParagraphs(after);
  return a && b ? describeChange(a, b, kind === "pptx" ? "deck" : "document") : [kind === "pptx" ? "edited the deck" : "edited the document"];
}

// ---------------------------------------------------------- on disk --

/**
 * The stem of this desk's files on disk. A desk written before there could be several windows is named for the
 * session alone (`abc.json`); it is read as this app's desk when the app is the one it holds, so a document that
 * was open when this changed does not vanish. From the next write it lives under its own name.
 */
function stemOf(session: DeskKey): string {
  if (slotOfKey(session) > 1 || fs.existsSync(path.join(DIR, `${session}.json`))) return session;
  const before = sessionOf(session);
  try {
    const meta = JSON.parse(fs.readFileSync(path.join(DIR, `${before}.json`), "utf8"));
    const kind: OfficeKind = meta.kind === "pptx" || meta.kind === "xlsx" || meta.kind === "docx" ? meta.kind : kindOfName(String(meta.name || ""));
    if (kind === kindOfKey(session)) return before;
  } catch {
    // Nothing was kept under the old name.
  }
  return session;
}

function load(session: DeskKey): Desk | null {
  if (desks.has(session)) return desks.get(session) ?? null;
  if (!isSessionId(sessionOf(session))) return null;
  try {
    const stem = stemOf(session);
    const meta = readJsonFile(path.join(DIR, `${stem}.json`)) as Record<string, any> | null | undefined;
    if (!meta) return null;
    const name = String(meta.name || "document.docx");
    const kind: OfficeKind = meta.kind === "pptx" || meta.kind === "xlsx" || meta.kind === "docx" ? meta.kind : kindOfName(name);
    const desk: Desk = {
      open: meta.open === true, kind, name, data: fs.readFileSync(path.join(DIR, `${stem}.${extOf(kind)}`)),
      working: typeof meta.working === "string" ? meta.working : null,
      source: typeof meta.source === "string" ? meta.source : null,
      outName: String(meta.outName || meta.name || "document.docx"),
      rev: Number(meta.rev) || 1, loadRev: Number(meta.loadRev) || 1, body: keptRev(meta.body), since: Number(meta.since) || Date.now(),
      news: Array.isArray(meta.news) ? meta.news.map(String) : [], problem: null,
      versions: Array.isArray(meta.versions) ? meta.versions : [], vseq: Number(meta.vseq) || 0, dirty: meta.dirty === true,
      log: Array.isArray(meta.log) ? meta.log : undefined, lseq: Number(meta.lseq) || undefined,
      ...(meta.writes === "person" ? { writes: "person" as const } : {}),
    };
    desks.set(session, desk);
    return desk;
  } catch {
    return null;
  }
}

const writing = new Later<DeskKey>(300, (session) => {
  const desk = desks.get(session);
  if (!desk) return;
  try {
    writeAtomic(path.join(DIR, `${session}.${extOf(desk.kind)}`), desk.data);
    const { data: _data, problem: _problem, pick: _pick, untold: _untold, ...meta } = desk;
    writeAtomic(path.join(DIR, `${session}.json`), JSON.stringify(meta));
  } catch (err) {
    console.warn(`[worddesk] ${session}: could not save the window: ${errorMessage(err)}`);
  }
});
const persist = (session: DeskKey) => writing.soon(session);

function forget(key: DeskKey) {
  engines.forget(key);
  dropPages(key);
  desks.delete(key);
  personSaveAt.delete(key);
  writing.drop(key);
  rewriting.drop(key);
}

/** Autora is stopping: what the editors' engines hold and their files have not yet. */
export const saveOfficeEngines = () => engines.saveAll();

/** A session that is deleted takes its windows with it. */
export function dropOfficeDesk(session: string) {
  for (const key of desksOf(session)) forget(key);
  extraSlots.delete(session);
  try {
    for (const f of fs.readdirSync(DIR)) {
      // `<session>-<kind>.` names a window's own files and can belong to no other session; the rest are the names
      // used before there could be more than one window.
      const mine = KIND.some((kind) => f.startsWith(`${session}-${kind}.`) || f.startsWith(`${session}-${kind}~`))
        || f === `${session}.json` || f.startsWith(`${session}.`);
      if (mine) fs.rmSync(path.join(DIR, f), { recursive: true, force: true });
    }
  } catch {
    // Nothing was kept.
  }
}

// ------------------------------------------------------------ versions --

const versionFile = (session: DeskKey, n: number, kind: OfficeKind) => path.join(DIR, `${session}.v${n}.${extOf(kind)}`);

/** Keep the document as it is now as a version the person can go back to. */
function snapshot(session: DeskKey, desk: Desk, label: string, by: "agent" | "person") {
  const n = ++desk.vseq;
  try {
    fs.mkdirSync(DIR, { recursive: true, mode: 0o700 });
    fs.writeFileSync(versionFile(session, n, desk.kind), desk.data, { mode: 0o600 });
  } catch (err) {
    console.warn(`[worddesk] ${session}: could not keep a version: ${errorMessage(err)}`);
  }
  desk.versions.push({ n, label: label.slice(0, 140), at: Date.now(), by, name: desk.name });
  desk.dirty = false;
  while (desk.versions.length > MAX_VERSIONS) {
    const old = desk.versions.shift();
    if (old) fs.rmSync(versionFile(session, old.n, desk.kind), { force: true });
  }
}

// ------------------------------------------------------ the command log --

const commandListeners: Array<(session: string, entry: OfficeCommand, piece: string) => void> = [];
/** Told of every command made on a chat's document, workbook or deck (the agent's edits, the person's, a revert) and the window it is in, for the event log. */
export function onOfficeCommand(fn: (session: string, entry: OfficeCommand, piece: string) => void) {
  commandListeners.push(fn);
}

/** Sheets, Slides and Pages all have a command log (commandlog.ts); a document's is a file diff, as the others are. */
const NOUN: Record<OfficeKind, string> = { xlsx: "workbook", pptx: "deck", docx: "document" };

/** The window a desk is in, as the canvas calls it: pages, pages~2, sheets, slides. */
const pieceOfKey = (key: DeskKey): string => `${{ docx: "pages", xlsx: "sheets", pptx: "slides" }[kindOfKey(key)]}${slotOfKey(key) > 1 ? `~${slotOfKey(key)}` : ""}`;

function record(key: DeskKey, desk: Desk, cmd: Omit<OfficeCommand, "n" | "rev">, run?: OfficeCommand | null) {
  desk.log ??= [];
  if (run) {
    // The same run of the person's typing: one command, said again from where it began.
    run.summary = cmd.summary || run.summary;
    run.at = cmd.at;
    run.rev = desk.rev;
    for (const fn of commandListeners) fn(sessionOf(key), run, pieceOfKey(key));
    return;
  }
  desk.lseq = (desk.lseq ?? 0) + 1;
  const entry = addCommand(desk.log, desk.lseq, { ...cmd, rev: desk.rev });
  for (const fn of commandListeners) fn(sessionOf(key), entry, pieceOfKey(key));
}

/** Which window the agent means when it names none: a workbook if one is open, else a deck, else a document. */
function logKind(session: string): OfficeKind {
  return (["xlsx", "pptx", "docx"] as const).find((k) => load(keyOf(session, k))?.open) ?? "xlsx";
}

/** The commands made on a chat's workbook or deck, oldest first; empty when there is none. */
export function officeCommands(session: string, kind: OfficeKind = "xlsx", slot = 1): OfficeCommand[] {
  return [...(load(keyOf(session, kind, slot))?.log ?? [])];
}

/** Go back to just before command n. A new change on top, so it can be undone; it is itself in the log. */
function revertOfficeCommand(session: string, n: number, who: "agent" | "person", kind: OfficeKind = "xlsx", slot = 1): string | null {
  const key = keyOf(session, kind, slot);
  const desk = load(key);
  if (!desk) return `There is no ${NOUN[kind]} open in the window.`;
  const cmd = desk.log?.find((c) => c.n === n);
  if (!cmd) return "That command is not in the log.";
  if (cmd.before === null) return `That command made the ${NOUN[kind]}; there is nothing before it to go back to.`;
  return restoreOfficeVersion(key, cmd.before, who, `went back to before command ${n} (${cmd.summary.slice(0, 80)})`);
}

/** The log in words, for the agent. */
function officeLogText(session: string, sinceRev = 0, kind: OfficeKind = "xlsx", slot = 1): string {
  return logText(load(keyOf(session, kind, slot))?.log ?? [], sinceRev, NOUN[kind]);
}

// ----------------------------------------- the file everyone else sees --

/** The file it was opened from, as it still is in Artifacts: opened and not changed, it needs no second file. */
const untouched = (desk: Desk) => Boolean(!desk.working && desk.source && readArtifact(desk.source)?.equals(desk.data));

/** Write the artifact again, soon: typing sends a few saves in a row. */
const rewriting = new Later<DeskKey>(600, writeArtifact, true);
const rewrite = (session: DeskKey) => rewriting.soon(session);

function writeArtifact(session: DeskKey) {
  const desk = desks.get(session);
  if (!desk) return;
  try {
    if (desk.data.byteLength > MAX_ARTIFACT_BYTES) throw new Error("the document has grown past the 50 MB an artifact may be");
    const keep = desk.working ? getArtifact(desk.working) : null;
    const art = saveArtifact({
      origin: "agent", name: keep?.name ?? desk.outName, data: desk.data, mime: MIME[desk.kind], session: sessionOf(session),
      note: `Edited in ${desk.kind === "docx" ? "Documents" : desk.kind === "xlsx" ? "Sheets" : "Slides"}`, app: desk.kind === "docx" ? "pages" : desk.kind === "xlsx" ? "sheets" : "slides",
    });
    desk.working = art.id;
    desk.problem = null;
  } catch (err) {
    desk.problem = `The file could not be updated: ${String(errorMessage(err)).split("\n")[0]}`;
  }
  persist(session);
  changed(session);
}

/** The document's bytes are new: by the person's hand on `page`, or in a way every open page takes up as it does the agent's change. */
function made(desk: Desk, page?: string | null) {
  sign(desk.body, page ?? null);
  moveOn(desk.body);
  desk.body.by = page === undefined ? "agent" : "person";
}

// ------------------------------ PowerPoint and Excel: the engine --

let tellPushed: (session: string, rev: number, channel: string, args: unknown, page: string) => void = () => undefined;
/** Who to tell when the engine sends an editor page something (server.ts forwards it to the window; `page` is the one it is for). */
export function onOfficePush(fn: (session: string, rev: number, channel: string, args: unknown, page: string) => void) {
  tellPushed = fn;
}

/** The engines behind the open decks and workbooks (./officeengine.ts). */
const engines = createOfficeEngines<DeskKey>({
  dir: DIR, desk: load, saved: personSaved, changed, thing: THING,
  pushed: (key, rev, channel, args, page) => tellPushed(sessionOf(key), rev, channel, args, page),
});

/**
 * The document in a window became `desk.data` other than by its editor's own save (the agent, a joined window, going back). A deck or workbook open
 * in its editor takes it where it is, so the slide or sheet they are on stays; only if that fails does the window load it again.
 */
function takenLive(key: DeskKey) {
  void engines.reloadLive(key).then((ok) => {
    const now = ok ? null : desks.get(key);
    if (!now) return;
    now.loadRev++;
    persist(key);
    changed(key);
  });
}

// --------------------------------------------------- what is shown --

/** The first version of a file the person began themselves (newfile.ts). */
export const BEGUN = "Started by you";

/** Still the blank file it was begun as: nothing has been written in it. */
const begun = (desk: Desk) => desk.versions.length === 1 && desk.versions[0]!.label === BEGUN && !desk.dirty;

/** A blank file put away as it was begun, not even named, leaves no empty file behind in Artifacts. */
const dropBlank = (desk: Desk): boolean =>
  Boolean(desk.working && begun(desk) && desk.versions[0]!.name === desk.name && deleteArtifact(desk.working));

/** One window's state, as the page reads it (one tab and one window on screen, per app): everything but the document itself. */
function windowOf(desk: Desk, slot: number) {
  return {
    // A phone opens it to work in, not as pictures of an empty page.
    ...(begun(desk) ? { begun: true } : {}),
    open: desk.open, kind: desk.kind, slot, name: desk.name, working: desk.working, source: desk.source, rev: desk.rev, loadRev: desk.loadRev,
    since: desk.since, problem: desk.problem, body: desk.body.rev, ...signedBy(desk.body), versions: desk.versions, writes: desk.writes === "person" ? "person" : "agent",
  };
}

/**
 * Every window this session has open beside the conversation, oldest first. More than one is normal: a Pages, a
 * Sheets and a Slides document each have their own, and the page shows a tab for each and keeps them all mounted.
 */
export function officeState(session: string) {
  const windows = desksOf(session)
    .map((key) => [key, load(key)] as const)
    .filter((pair): pair is readonly [DeskKey, Desk] => Boolean(pair[1] && pair[1].open))
    .sort((a, b) => a[1].since - b[1].since)
    .map(([key, desk]) => windowOf(desk, slotOfKey(key)));
  return { open: windows.length > 0, windows };
}

/** Which file a window holds (the artifact it was opened from, and the name it is kept under); null when it has none. */
export function officeFile(session: string, kind: OfficeKind, slot = 1): string | null {
  const desk = load(keyOf(session, kind, slot));
  return desk ? `${desk.source ?? ""}:${desk.outName}` : null;
}

export function officeData(session: string, kind: OfficeKind, slot = 1): Buffer | null {
  return load(keyOf(session, kind, slot))?.data ?? null;
}

// ------------------------------------------------- the agent's side --

/** A document in a window, as the agent's tools see it. `slot` says which window, when an app has more than one (Pages). */
export type OfficeSeen = { kind: OfficeKind; name: string; data: Buffer; working: string | null; source: string | null; outName: string; slot: number };

export interface OfficeHooks {
  /** The document the agent means when it names no file: the newest window open beside the conversation. */
  current(): OfficeSeen | null;
  /** The same, for one app: the window holding `file` (by artifact or name) when one does, else that app's newest open
      window, else its first. Null when that app has no window (or nothing in it). */
  at(kind: OfficeKind, file?: { id?: string | null; name?: string | null }): OfficeSeen | null;
  /** PowerPoint and Excel: wait for what the person has just done in the editor to reach the file, so `current()` has it. */
  settle(): Promise<void>;
  /** Show this document in the window for its own app, or carry on with it after the agent changed it. A document no window
      holds goes into the app's first window, replacing what is there, unless `beside` asks for a window of its own (Pages
      only; the others have one window each). Returns the slot it went into. */
  open(next: { name: string; data: Buffer; working: string | null; source: string | null; outName: string; label?: string; beside?: boolean; slot?: number }): number;
  /** Bring a window back if the person put it away: the agent is working on its document. */
  show(kind?: OfficeKind, slot?: number): void;
  /** What the person did in a window since the agent was last told, said once; "" when nothing. */
  news(kind?: OfficeKind, slot?: number): string;
  /** Sheets, Slides and Pages: the log of changes to the workbook, deck or document in the window, as the agent reads it (commandlog.ts). */
  commandLog(sinceRev?: number, kind?: OfficeKind, slot?: number): string;
  /** Sheets, Slides and Pages: the workbook, deck or document goes back to just before command n. Null when done, else why not. */
  revert(n: number, kind?: OfficeKind, slot?: number): string | null;
  /** Pages and Slides: who writes the open document's or deck's words. */
  writes(kind: OfficeKind, slot?: number): "person" | "agent";
  /** Pages: hand the words to the person or take them (the agent takes them only when asked; said to the person). */
  setWrites(kind: OfficeKind, who: "person" | "agent", by: "agent" | "person", slot?: number): string | null;
}

const seen = (desk: Desk, key: DeskKey): OfficeSeen => ({ kind: desk.kind, name: desk.name, data: desk.data, working: desk.working, source: desk.source, outName: desk.outName, slot: slotOfKey(key) });
/** Whether a desk holds this file: the artifact kept from it, the one it was opened from, or its name. */
const holds = (desk: Desk, file: { id?: string | null; name?: string | null }) =>
  Boolean((file.id && (desk.working === file.id || desk.source === file.id)) || (file.name && (desk.name === file.name || desk.outName === file.name)));

export function officeHooks(session: string): OfficeHooks {
  /** The window the person is most likely looking at: the one that changed last. */
  const newest = (): DeskKey | null => {
    const open = desksOf(session).map((key) => [key, load(key)] as const).filter(([, d]) => Boolean(d && d.open)) as [DeskKey, Desk][];
    return open.length ? open.reduce((a, b) => (b[1].since >= a[1].since ? b : a))[0] : null;
  };
  /** The desks of one app, with what each holds (those never opened left out). */
  const ofKind = (kind: OfficeKind) => slotsOf(session, kind).map((slot) => keyOf(session, kind, slot))
    .map((key) => [key, load(key)] as const).filter((pair): pair is readonly [DeskKey, Desk] => Boolean(pair[1]));
  /** Which window of an app is meant: the one holding the file, else the newest open one, else the first. */
  const keyFor = (kind: OfficeKind, file?: { id?: string | null; name?: string | null }, slot?: number): DeskKey => {
    if (slot !== undefined) return keyOf(session, kind, slot);
    const all = ofKind(kind);
    const holding = file ? all.find(([, d]) => d.open && holds(d, file)) ?? all.find(([, d]) => holds(d, file)) : undefined;
    if (holding) return holding[0];
    const open = all.filter(([, d]) => d.open);
    return open.length ? open.reduce((a, b) => (b[1].since >= a[1].since ? b : a))[0] : keyOf(session, kind);
  };
  return {
    async settle() {
      // Every engine, not just one: whichever document the agent goes on to read, what the person typed is in it.
      await Promise.all(desksOf(session).map((key) => engines.settle(key)));
    },
    current() {
      const key = newest();
      const desk = key ? load(key) : null;
      return key && desk ? seen(desk, key) : null;
    },
    at(kind, file) {
      const key = keyFor(kind, file);
      const desk = load(key);
      return desk ? seen(desk, key) : null;
    },
    open(next) {
      // The window is the one for the file's own app: a workbook opens in Autora Sheets whatever else is open. Of that app's
      // windows, the one that holds this file already; else a free one when it is to go beside the others; else the first.
      const kind = kindOfName(next.name);
      if (kind === "docx") next = { ...next, data: withStyles(next.data) };
      const all = ofKind(kind);
      const holding = all.find(([, d]) => holds(d, { id: next.working ?? next.source, name: next.name }) || (d.source !== null && d.source === next.source));
      let key = next.slot !== undefined ? keyOf(session, kind, next.slot) : holding?.[0] ?? keyOf(session, kind);
      if (next.slot === undefined && !holding && next.beside && SLOTTED.has(kind) && load(key)?.open) {
        const free = Array.from({ length: MAX_SLOTS }, (_, i) => i + 1).find((slot) => !load(keyOf(session, kind, slot))?.open);
        // Every window taken: the one looked at longest ago gives way.
        key = free !== undefined ? keyOf(session, kind, free)
          : all.filter(([, d]) => d.open).reduce((a, b) => (b[1].since < a[1].since ? b : a))[0];
      }
      const was = load(key);
      const carried = Boolean(was && ((was.working !== null && was.working === next.working) || was.name === next.name || (was.source !== null && was.source === next.source)));
      if (was && !carried) {
        dropBlank(was);
        for (const v of was.versions) fs.rmSync(versionFile(key, v.n, was.kind), { force: true });
      }
      // A deck or workbook the person has open is changed in place; only if that fails does the window load it again.
      const live = Boolean(was && carried && kind !== "docx" && was.open && engines.viewed(key));
      /* No replay: the window is not handed in-between files while a cursor pretends to type them; the file the
         operations made simply goes in. */
      const desk: Desk = {
        open: true, kind,
        name: next.name, data: next.data, working: next.working, source: next.source, outName: next.outName,
        rev: (was?.rev ?? 0) + 1, loadRev: (was?.loadRev ?? 0) + (live ? 0 : 1), body: { rev: Math.max(Date.now(), (was?.body.rev ?? 0) + 1), by: "agent" },
        since: carried && was ? was.since : Date.now(),
        news: was?.news ?? [], problem: null,
        versions: carried && was ? was.versions : [], vseq: carried && was ? was.vseq : 0, dirty: false,
        log: carried && was ? was.log : undefined, lseq: carried && was ? was.lseq : undefined,
        // Who writes stays with the document; another document starts as Autora's to write.
        ...(carried && was?.writes ? { writes: was.writes } : {}),
      };
      if (was && carried) {
        // What the person did so far is kept as a version before the agent's change goes on top.
        if (was.dirty || was.versions.length === 0) snapshot(key, was, was.versions.length === 0 ? "Opened" : "Your changes", was.versions.length === 0 ? "agent" : "person");
        desk.versions = was.versions;
        desk.vseq = was.vseq;
      }
      desks.set(key, desk);
      // What was there just before this change: the version the command is taken back to (null for a document just begun).
      const beforeV = was && carried && desk.vseq > 0 ? desk.vseq : null;
      snapshot(key, desk, next.label ?? (was && carried ? "Changed by Autora" : "Opened"), "agent");
      const said = was && carried ? describeFiles(kind, was.data, next.data) : [];
      // Shown again as it was (the agent opens what it just made): nothing was done to it, so its history says nothing.
      if (!(was && carried && next.data.equals(was.data))) record(key, desk, {
        who: "agent", name: was && carried ? "agent_edit" : "open", at: Date.now(), before: beforeV,
        summary: said.join(" and ") || next.label || (was && carried ? `changed the ${NOUN[kind]}` : `opened the ${NOUN[kind]}`),
      });
      if (kind !== "docx") engines.fileChanged(key, desk, desk.data);
      persist(key);
      changed(key);
      if (!desk.working && !untouched(desk)) rewrite(key);
      if (live) takenLive(key);
      return slotOfKey(key);
    },
    show(kind, slot) {
      const key = kind ? keyFor(kind, undefined, slot) : newest();
      const desk = key ? load(key) : null;
      if (!key || !desk || desk.open) return;
      desk.open = true;
      // Newest, so it takes the place beside the chat.
      desk.since = Date.now();
      persist(key);
      changed(key);
    },
    writes: (kind, slot) => (load(keyFor(kind, undefined, slot))?.writes === "person" ? "person" : "agent"),
    setWrites: (kind, who, by, slot) => setWrites(keyFor(kind, undefined, slot), who, by),
    commandLog: (sinceRev, kind, slot) => officeLogText(session, sinceRev, kind ?? logKind(session), slot ?? (kind ? slotOfKey(keyFor(kind)) : 1)),
    revert: (n, kind, slot) => revertOfficeCommand(session, n, "agent", kind ?? logKind(session), slot ?? (kind ? slotOfKey(keyFor(kind)) : 1)),
    news(kind, slot) {
      const key = kind ? keyFor(kind, undefined, slot) : newest();
      const desk = key ? load(key) : null;
      if (!key || !desk || desk.news.length === 0) return "";
      const told = newsLine(desk);
      desk.news = [];
      persist(key);
      return told;
    },
  };
}

function newsLine(desk: Desk): string {
  const list = desk.news.slice(-6);
  const more = desk.news.length - list.length;
  return (
    `Meanwhile, in the ${THING[desk.kind]} window, the person ${list.join("; then ")}${more > 0 ? `; and ${more} earlier change${more === 1 ? "" : "s"}` : ""}. ` +
    `${desk.working ? `The file (${desk.working}) has these changes in it` : "These are in the window"}: ` +
    "work with them, and do not undo what they did unless they ask."
  );
}

/**
 * For the start of a turn: that a document is open in a window beside the conversation -- one line for each, since
 * there can be more than one -- and what the person did there since the agent last heard. Null when none is open.
 */
export function officeBriefing(session: string): string | null {
  const lines: string[] = [];
  for (const key of desksOf(session)) {
    const desk = load(key);
    if (!desk || !desk.open) continue;
    lines.push(
      `${desk.name} is open in the ${THING[desk.kind]} window beside the conversation${desk.working ?? desk.source ? ` (artifact ${desk.working ?? desk.source})` : ""}. ` +
        (desk.kind === "docx"
          ? "The person can read it and type in it as you work, and what they type is saved as they go. office_edit on it is recorded as tracked changes " +
            "(unless you say track:false) that they accept or reject in the editor's Review tab; office_read, office_look and office_check read it as it is now."
          : "The person can look at it and edit it as you work, and what they change is saved as they go. office_edit on it changes the window's copy where they are; " +
            "office_read, office_look and office_check read it as it is now."),
    );
    if (desk.pick?.text && Date.now() - desk.pick.at < PICK_FRESH_MS) {
      const what = desk.kind === "xlsx" ? "the cells" : desk.kind === "pptx" ? "" : "these words";
      lines.push(`The person has picked ${what ? `${what} ` : ""}in ${desk.name}: ${desk.pick.text}.`);
    }
    if (desk.news.length) {
      lines.push(newsLine(desk));
      desk.news = [];
      persist(key);
    }
  }
  if (lines.length > 1) {
    lines.push("Each is in a window of its own with its own tab; office_read and office_edit work on the file you name, and one with no file named means the window that changed last.");
  }
  return lines.length ? lines.join(" ") : null;
}

// ------------------------------------------------ the person's side --

/** The editor saved: the document is what it sent. */
/** When the person's editor last sent a save of each window's document (not kept: only the last few seconds matter). */
const personSaveAt = new Map<DeskKey, number>();

/** Milliseconds since the person's editor last saved this window's document; Infinity when it has not. */
export function sincePersonSave(session: string, kind: OfficeKind): number {
  const at = personSaveAt.get(keyOf(session, kind));
  return at === undefined ? Infinity : Date.now() - at;
}

/**
 * A joined window's work changed, and this document shows it (server/officejoin.ts): the document becomes `data`. Not
 * the agent's change and not one the person typed here, so it goes in as itself: a version to go back to, a line in the
 * command log, a line the agent is told, and the open editor is handed the new document (a Pages window loads it where
 * it is, without being reopened). False when there is no such document, or the agent's hand is typing in it.
 */
export function joinedChange(session: string, kind: OfficeKind, data: Buffer, label: string, slot = 1): boolean {
  const key = keyOf(session, kind, slot);
  const desk = load(key);
  if (!desk || data.equals(desk.data)) return false;
  if (desk.dirty) snapshot(key, desk, "Your changes", "person");
  const beforeV = desk.vseq > 0 ? desk.vseq : null;
  desk.data = data;
  desk.rev++;
  made(desk);
  const live = desk.kind !== "docx" && desk.open && engines.viewed(key);
  if (!live) desk.loadRev++;
  if (desk.kind !== "docx") engines.fileChanged(key, desk);
  if (live) takenLive(key);
  desk.news.push(label);
  desk.news = desk.news.slice(-40);
  snapshot(key, desk, label, "person");
  record(key, desk, { who: "person", name: "linked", at: Date.now(), before: beforeV, summary: label });
  persist(key);
  changed(key);
  rewrite(key);
  return true;
}

/**
 * The person gave the document another name (the title in its window). The file keeps its kind: what they typed is the
 * name, and the extension is the app's own. The artifact kept from it is called the same, so the next save lands on it
 * and Artifacts shows what the window shows, and the agent is told, so it files and talks about the document by its name.
 * Returns the name it now has, or what is wrong with the one given.
 */
function renameDocument(key: DeskKey, wanted: unknown): { name: string } | { error: string } {
  const desk = load(key);
  if (!desk || !desk.open) return { error: "There is no document open in the window." };
  const stem = cleanName(String(wanted ?? ""), "")
    .replace(/\.(docx|pptx|xlsx)$/i, "")
    .replace(/[\\/:*?"<>|]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 100);
  if (!stem) return { error: "A name needs a word in it." };
  const name = `${stem}.${extOf(desk.kind)}`;
  if (name === desk.name) return { name };
  const before = desk.name;
  desk.name = name;
  desk.outName = name;
  // Not changed yet, the file is the one it was opened from.
  if (desk.working ?? desk.source) renameArtifact((desk.working ?? desk.source)!, name);
  desk.news.push(`renamed the document from ${before} to ${name}`);
  desk.news = desk.news.slice(-40);
  desk.rev++;
  persist(key);
  changed(key);
  return { name };
}

/** Who writes a Pages document's or a deck's words. Null when done, else why not. */
function setWrites(key: DeskKey, who: "person" | "agent", by: "agent" | "person"): string | null {
  const kind = kindOfKey(key);
  const desk = load(key);
  if (!desk || !desk.open) return "There is no document open in the window.";
  if (kind === "xlsx") return "A spreadsheet has no say over who writes it: only a Pages document or a deck does (answer 11).";
  const now = desk.writes === "person" ? "person" : "agent";
  if (now === who) return null;
  if (who === "person") desk.writes = "person";
  else delete desk.writes;
  if (by === "person") {
    desk.news.push(who === "person"
      ? kind === "pptx" ? "took the words of the deck back: they write them; you lay it out and style it, and suggest wording in the chat"
        : "took the words of the document back: they write it; you format and structure, and propose rewording only as tracked changes"
      : kind === "pptx" ? "let you write in the deck" : "let you write in the document");
    desk.news = desk.news.slice(-40);
  }
  desk.rev++;
  persist(key);
  changed(key);
  return null;
}

function personSaved(session: DeskKey, data: Buffer, page: string | null = null): string | null {
  personSaveAt.set(session, Date.now());
  const desk = load(session);
  if (!desk) return "There is no document open in the window.";
  if (!isOffice(data, desk.kind)) return `That is not a file ${THING[desk.kind]} opens.`;
  if (data.byteLength > MAX_ARTIFACT_BYTES) return "That file is over 50 MB.";
  // The editor may be holding the agent's typing: it is not the document, and must never replace it.
  if (data.equals(desk.data)) return null;
  const before = desk.data;
  const run = openPersonRun(desk.log ?? [], desk.dirty);
  const beforeV = desk.vseq > 0 ? desk.vseq : null;
  desk.data = data;
  made(desk, page);
  const said = describeFiles(desk.kind, before, data);
  if (said.length) {
    const more = desk.untold?.to === before && desk.news.at(-1) === desk.untold.line ? desk.untold : null;
    if (more) desk.news.pop();
    const from = more?.from ?? before;
    const line = (more ? describeFiles(desk.kind, from, data) : said).join(" and ");
    if (line) desk.news.push(line);
    desk.news = desk.news.slice(-40);
    desk.untold = line ? { from, to: data, line } : undefined;
    touched(session, "document", "edit", said.join(" and "));
  } else if (desk.untold?.to === before) desk.untold.to = data;
  desk.dirty = true;
  desk.rev++;
  if (said.length) {
    // A run of typing is one command: its account is redone from the version it began at, when that is still kept.
    let account = said.join(" and ");
    if (run?.before != null) {
      try {
        const start = fs.readFileSync(versionFile(session, run.before, desk.kind));
        account = describeFiles(desk.kind, start, data).join(" and ") || account;
      } catch { /* the first version is gone: the latest save's account stands */ }
    }
    record(session, desk, { who: "person", name: "person_edit", at: Date.now(), before: beforeV, summary: account }, run);
  }
  persist(session);
  changed(session);
  rewrite(session);
  return null;
}

/** Go back to an earlier version of the document: the present one is kept too, so nothing is lost. */
function restoreOfficeVersion(session: DeskKey, n: number, who: "agent" | "person" = "person", note?: string): string | null {
  const desk = load(session);
  if (!desk) return "There is no document open in the window.";
  const v = desk.versions.find((x) => x.n === n);
  let data: Buffer | null = null;
  try {
    data = v ? fs.readFileSync(versionFile(session, v.n, desk.kind)) : null;
  } catch {
    data = null;
  }
  if (!v || !data) return "That version is not there any more.";
  if (desk.dirty) snapshot(session, desk, "Your changes", "person");
  desk.data = data;
  desk.rev++;
  made(desk);
  const live = desk.kind !== "docx" && desk.open && engines.viewed(session);
  if (!live) desk.loadRev++;
  if (desk.kind !== "docx") engines.fileChanged(session, desk);
  if (live) takenLive(session);
  if (who === "person") desk.news.push(`went back to version ${v.n} (${v.label})`);
  const beforeV = desk.vseq > 0 ? desk.vseq : null;
  snapshot(session, desk, `Went back to version ${v.n}`, who);
  record(session, desk, { who, name: "revert", at: Date.now(), before: beforeV, summary: note ?? `went back to version ${v.n} (${v.label})` });
  persist(session);
  changed(session);
  rewrite(session);
  return null;
}

function officeVersionFile(session: DeskKey, n: number): { name: string; data: Buffer } | null {
  const desk = load(session);
  const v = desk?.versions.find((x) => x.n === n);
  if (!v) return null;
  try {
    return { name: v.name.replace(/\.(docx|pptx|xlsx)$/i, "") + `-v${v.n}.${extOf(desk!.kind)}`, data: fs.readFileSync(versionFile(session, v.n, desk!.kind)) };
  } catch {
    return null;
  }
}

/** Put one window away; it comes back the next time the agent works on a document of that app. */
function closeOffice(session: DeskKey) {
  const desk = load(session);
  if (!desk || !desk.open) return;
  desk.open = false;
  if (dropBlank(desk)) {
    forget(session);
    for (const f of fs.readdirSync(DIR)) if (f.startsWith(`${session}.`)) fs.rmSync(path.join(DIR, f), { recursive: true, force: true });
  }
  engines.stop(session);
  persist(session);
  changed(session);
}

// ----------------------------------------------------------- routes --

const rawBody = express.raw({ type: () => true, limit: MAX_ARTIFACT_BYTES + 1024 });

export function officeRoutes(app: Express, opts: { exists: (session: string) => boolean }) {
  for (const [piece, kind] of [["pages", "docx"], ["sheets", "xlsx"], ["slides", "pptx"]] as const) {
    keepsHistory(piece, {
      rows(session, slot) {
        const versions = new Set(load(keyOf(session, kind, slot))?.versions.map((v) => v.n));
        return historyRows(officeCommands(session, kind, slot), (c) => c.before !== null && versions.has(c.before),
          (c) => `/api/officedesk/${encodeURIComponent(session)}/version/${c.before}?kind=${kind}&slot=${slot}`);
      },
      back: (session, n, slot) => revertOfficeCommand(session, n, "person", kind, slot),
    });
  }
  const known = (req: Request, res: Response): string | null => {
    const id = String(req.params.session);
    if (!isSessionId(id) || !opts.exists(id)) {
      res.status(404).json({ error: "No such session." });
      return null;
    }
    return id;
  };

  app.get("/api/officedesk/:session", (req, res) => {
    const id = known(req, res);
    if (id) res.json(officeState(id));
  });

  /**
   * Which window a call is about: each is its own desk, and the page says which it means with `kind` (`?kind=xlsx`).
   * A call that does not say -- an older page, a hand-made one -- means the window that changed last.
   */
  const deskAt = (req: Request, res: Response, session: string): DeskKey | null => {
    const said = String(req.query.kind ?? "");
    const newest = (): DeskKey | null => {
      const open = desksOf(session).filter((k) => Boolean(load(k))).sort((a, b) => (load(b)?.since ?? 0) - (load(a)?.since ?? 0));
      return open[0] ?? null;
    };
    const key = KIND.includes(said as OfficeKind) ? keyOf(session, said as OfficeKind, slotFrom(req.query.slot)) : newest();
    if (!key || !load(key)) {
      res.status(404).json({ error: "There is no document open in the window." });
      return null;
    }
    return key;
  };

  /* The page saying which windows it has on screen (see server/windowseen.ts): no history, no log, nothing changed in a file. */
  app.post("/api/officedesk/:session/seen", express.json({ limit: "1kb" }), (req, res) => {
    const id = known(req, res);
    if (!id) return;
    const said = Array.isArray(req.body?.kinds) ? req.body.kinds : [req.body?.kind];
    for (const k of said) if (KIND.includes(k as OfficeKind)) markSeen(k as string, id);
    res.json({ ok: true });
  });

  app.get("/api/officedesk/:session/data", (req, res) => {
    const id = known(req, res);
    if (!id) return;
    const key = deskAt(req, res, id);
    if (!key) return;
    // Download: what has just been done in the editor is waited for, and the file goes out under its name.
    const out = req.query.download !== undefined;
    (out ? engines.settle(key).catch(() => undefined) : Promise.resolve()).then(() => {
      const desk = load(key);
      if (!desk) return res.status(404).json({ error: "There is no document open in the window." });
      res.setHeader("Content-Type", MIME[desk.kind]);
      res.setHeader("X-Office-Body", String(desk.body.rev));
      if (out) res.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(desk.name)}`);
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Content-Security-Policy", "sandbox");
      res.send(desk.data);
    }).catch(() => res.status(500).json({ error: "The document could not be read." }));
  });

  app.post("/api/officedesk/:session/save", rawBody, (req, res) => {
    const id = known(req, res);
    if (!id) return;
    const key = deskAt(req, res, id);
    if (!key) return;
    const page = pageOf(req), based = Number(req.query.body), desk = load(key);
    const why = desk ? stale(desk.body, Number.isFinite(based) && based > 0 ? based : null, page) : null;
    if (desk && why) return res.status(409).json(refused(why, "the document", desk.body.rev));
    const problem = personSaved(key, Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0), page);
    if (problem) return res.status(400).json({ error: problem });
    res.json({ ok: true, rev: load(key)?.rev ?? 0, body: load(key)?.body.rev ?? 0 });
  });

  /* The title in the window was edited: the document is called that from now on. */
  app.post("/api/officedesk/:session/rename", express.json({ limit: "2kb" }), (req, res) => {
    const id = known(req, res);
    if (!id) return;
    const key = deskAt(req, res, id);
    if (!key) return;
    const done = renameDocument(key, req.body?.name);
    if ("error" in done) return res.status(400).json(done);
    res.json({ ok: true, ...done });
  });

  /* Who writes the document's words, from the piece's menu (Autora, You write). */
  app.post("/api/officedesk/:session/writes", express.json({ limit: "1kb" }), (req, res) => {
    const id = known(req, res);
    if (!id) return;
    const key = deskAt(req, res, id);
    if (!key) return;
    const who = req.body?.writes;
    if (who !== "person" && who !== "agent") return res.status(400).json({ error: "writes is person or agent." });
    const problem = setWrites(key, who, "person");
    if (problem) return res.status(400).json({ error: problem });
    res.json({ ok: true, writes: who });
  });

  /* The person pressed Save (the window had the editor save first): the file in Artifacts is written now rather than in
     a moment, and kept as a version to go back to. The agent is not asked and not woken. */
  app.post("/api/officedesk/:session/keep", async (req, res) => {
    const id = known(req, res);
    if (!id) return;
    const key = deskAt(req, res, id);
    if (!key) return;
    if (engines.running(key)) {
      await engines.settle(key).catch(() => undefined);
    }
    const desk = load(key);
    if (!desk) return res.status(404).json({ error: "There is no document open." });
    rewriting.drop(key);
    const as = untouched(desk) ? desk.source : null;
    if (!as) { snapshot(key, desk, "Saved by you", "person"); writeArtifact(key); }
    const art = getArtifact(as ?? desk.working ?? "");
    if (!art) return res.status(500).json({ error: desk.problem ?? "The file could not be saved." });
    res.json({ artifact: art.id, name: art.name });
  });

  /* Duplicate, from the piece's File menu (S-W6, DO-2): the file as it is now, kept in Artifacts as "<name> copy". The window
     keeps the one it has open (one document per window), so the copy waits in Artifacts to be opened or sent. */
  app.post("/api/officedesk/:session/duplicate", async (req, res) => {
    const id = known(req, res);
    if (!id) return;
    const key = deskAt(req, res, id);
    if (!key) return;
    if (engines.running(key)) {
      await engines.settle(key).catch(() => undefined);
    }
    const desk = load(key);
    if (!desk) return res.status(404).json({ error: "There is no document open." });
    const ext = desk.kind;
    const base = (desk.name || desk.outName).replace(/\.(docx|xlsx|pptx)$/i, "").trim() || "document";
    const art = saveArtifact({
      origin: "user", name: cleanName(`${base} copy.${ext}`), data: desk.data, mime: MIME[desk.kind], session: sessionOf(key),
      note: `A copy of ${desk.name}`,
    });
    res.json({ artifact: art.id, name: art.name });
  });

  /* The menu's Save as PDF (docs/PANACEA-SPEC.md, S-W3): the document as its editor lays it out, made into a PDF in
     Artifacts beside it, and opened in the PDF window (tests/ui-office.test.ts, "File -> Export PDF"). What the engine has is
     written first, so the PDF is of what is on screen. The agent is not asked. */
  app.post("/api/officedesk/:session/pdf", async (req, res) => {
    const id = known(req, res);
    if (!id) return;
    const key = deskAt(req, res, id);
    if (!key) return;
    if (engines.running(key)) {
      await engines.settle(key).catch(() => undefined);
    }
    const desk = load(key);
    if (!desk) return res.status(404).json({ error: "There is no document open." });
    try {
      const pdf = await renderToPdf(desk.kind, desk.data, desk.name);
      const base = (desk.name || desk.outName).replace(/\.(docx|xlsx|pptx)$/i, "").trim() || "document";
      const art = saveArtifact({
        origin: "user", name: cleanName(`${base}.pdf`), data: pdf, mime: "application/pdf", session: sessionOf(key),
        note: `${desk.name} as a PDF`, keep: true,
      });
      // Never over work on another PDF open there (marks or objects not yet kept): that one stays, and this one waits in Artifacts.
      const session = sessionOf(key);
      const there = deskState(session);
      const busy = there.open && "name" in there && there.name !== art.name && ((there.items?.length ?? 0) > 0 || (there.marks?.length ?? 0) > 0);
      const opened = !busy;
      if (opened) deskHooks(session).open({ name: art.name, base: pdf, items: [], working: null, source: art.id, outName: art.name });
      res.json({ artifact: art.id, name: art.name, opened });
    } catch (err) {
      res.status(500).json({ error: String(errorMessage(err)).split("\n")[0] });
    }
  });

  /* The person is in the editor right now. Nothing changes in the file; the
     agent is simply asked to leave the document alone and work on something
     else. Sent every few seconds while they keep at it. */
  app.post("/api/officedesk/:session/presence", express.json({ limit: "2kb" }), (req, res) => {
    const id = known(req, res);
    if (!id) return;
    // A window that has been put away has nothing to say: the editor keeps posting for a moment after it closes.
    const said = String(req.query.kind ?? "");
    const key = KIND.includes(said as OfficeKind) ? keyOf(id, said as OfficeKind, slotFrom(req.query.slot)) : null;
    // The agent's own hand typing there (and its trailing saves) is not the person at work.
    const desk = key ? load(key) : null;
    if (key && desk) touched(key, "document", "edit", "is working in the document", { tell: false });
    res.json({ ok: true });
  });

  /* What the person has picked in the editor (words, cells, a box). Not a change to the file: remembered for a couple of minutes
     and told to the agent in its next briefing, so "make this bigger" means what they are looking at. */
  app.post("/api/officedesk/:session/pick", express.json({ limit: "2kb" }), (req, res) => {
    const id = known(req, res);
    if (!id) return;
    const said = String(req.query.kind ?? "");
    const key = KIND.includes(said as OfficeKind) ? keyOf(id, said as OfficeKind, slotFrom(req.query.slot)) : null;
    const desk = key ? load(key) : null;
    if (!desk || !desk.open) return res.json({ ok: true });
    const text = String(req.body?.text ?? "").replace(/\s+/g, " ").trim().slice(0, PICK_MAX);
    desk.pick = text ? { text, at: Date.now() } : undefined;
    res.json({ ok: true });
  });


  app.get("/api/officedesk/:session/version/:n", (req, res) => {
    const id = known(req, res);
    if (!id) return;
    const key = deskAt(req, res, id);
    if (!key) return;
    const f = officeVersionFile(key, Number(req.params.n));
    if (!f) return res.status(404).json({ error: "That version is not there any more." });
    res.setHeader("Content-Type", MIME[load(key)?.kind ?? "docx"]);
    res.setHeader("Content-Disposition", `attachment; filename="${f.name.replace(/[^\w. -]/g, "_")}"`);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Security-Policy", "sandbox");
    res.send(f.data);
  });

  /* The editor page's ipc, for the engines behind PowerPoint and Excel. `rev` says which load of the window
     the page is, so a page that has been replaced cannot reach the engine's new one. */
  /** Which load of the window is asking, on which page, and the revision of the document it has on the screen. */
  const once = new Once();
  const asked = (req: Request): [number, string, number] => [Number(req.query.rev) || 0, pageOf(req) ?? "", Number(req.query.body) || 0];
  const channelOk = (c: unknown): c is string => typeof c === "string" && /^[\w:.-]{1,80}$/.test(c) && !c.startsWith("autora:");
  /* A PowerPoint or Excel editor page has loaded: the file its engine has open (a deck's page opens it itself). */
  app.post("/api/officedesk/:session/page", async (req, res) => {
    const id = known(req, res);
    if (!id) return;
    const key = deskAt(req, res, id);
    if (!key) return;
    try {
      const { engine } = await engines.viewFor(key, ...asked(req));
      res.json({ path: engine.file, name: load(key)?.name ?? "document" });
    } catch (err) {
      res.status(500).json({ error: String(errorMessage(err)) });
    }
  });

  /* The deck or workbook was changed on another page, or while this one slept: this page's editor is handed it as it is now. */
  app.post("/api/officedesk/:session/follow", async (req, res) => {
    const id = known(req, res);
    const key = id && deskAt(req, res, id);
    if (!key) return;
    try {
      const body = load(key)?.body.rev ?? 0;
      await engines.follow(key, ...asked(req));
      res.json({ body });
    } catch (err) {
      res.status(500).json({ error: String(errorMessage(err)) });
    }
  });

  /* A file the person chose for a command, sent up before the call that needs it (officefiles.ts). */
  app.post("/api/officedesk/:session/file", rawBody, (req, res) => {
    const id = known(req, res);
    const key = id && deskAt(req, res, id);
    if (!key) return;
    if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ error: "That file is empty." });
    res.json({ file: keepChosen(engines.home(key), String(req.query.name ?? ""), req.body) });
  });

  app.post("/api/officedesk/:session/ipc", express.json({ limit: "80mb" }), async (req, res) => {
    const id = known(req, res);
    if (!id) return;
    const key = deskAt(req, res, id);
    if (!key) return;
    const { channel, args } = req.body ?? {};
    if (!channelOk(channel)) return res.status(400).json({ error: "Not a channel." });
    try {
      const { value, body } = await once.answer(key, req.get("X-Autora-Call"), async () => {
        const chosen = takeChosen(engines.home(key), req.body.files);
        try { return await engines.invoke(key, ...asked(req), channel, wire.dec(Array.isArray(args) ? args : []), chosen.files); } finally { chosen.done(); }
      });
      res.json({ value: wire.enc(value), body });
    } catch (err) {
      const now = load(key);
      if (err instanceof Overtaken && now) return res.status(409).json(refused(now.body.by === "agent" ? "agent" : "page", `the ${NOUN[now.kind]}`, now.body.rev));
      res.status(500).json({ error: String(errorMessage(err)) });
    }
  });

  app.post("/api/officedesk/:session/ipc-send", express.json({ limit: "80mb" }), async (req, res) => {
    const id = known(req, res);
    if (!id) return;
    const key = deskAt(req, res, id);
    if (!key) return;
    const { channel, args } = req.body ?? {};
    if (!channelOk(channel)) return res.status(400).json({ error: "Not a channel." });
    try {
      await engines.send(key, ...asked(req), channel, wire.dec(Array.isArray(args) ? args : []));
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: String(errorMessage(err)) });
    }
  });

  /* The document as pictures of its pages, for a phone: drawn once and kept by what the file holds (./officepages.ts).
     Asked again until it says ready; what was drawn before is offered meanwhile, marked out of date. */
  app.post("/api/officedesk/:session/pages", async (req, res) => {
    const id = known(req, res);
    if (!id) return;
    const key = deskAt(req, res, id);
    if (!key) return;
    const desk = load(key)!;
    await engines.settle(key);
    const now = load(key) ?? desk;
    const got = pagesFor(key, now.kind, now.name, now.data, () => locatorFor(now.kind, now.data), req.query.retry === "1");
    const stale = got.status === "ready" ? null : latestPages(key);
    res.json({
      kind: now.kind, name: now.name, status: got.status,
      ...(got.status === "ready" ? { hash: got.manifest.hash, pages: got.manifest.pages, total: got.manifest.total } : {}),
      ...(got.status === "failed" ? { error: got.error } : {}),
      ...(stale ? { stale: { hash: stale.hash, pages: stale.pages, total: stale.total } } : {}),
    });
  });

  app.get("/api/officedesk/:session/pages/:hash/:file", (req, res) => {
    const id = known(req, res);
    if (!id) return;
    const key = deskAt(req, res, id);
    if (!key) return;
    const m = /^(\d{1,3})\.(jpg|json)$/.exec(String(req.params.file));
    const data = m ? pageFile(key, String(req.params.hash), Number(m[1]), m[2] as "jpg" | "json", req.query.paper === "dark") : null;
    if (!m || !data) return res.status(404).json({ error: "That page is not there." });
    res.setHeader("Content-Type", m[2] === "jpg" ? "image/jpeg" : "application/json");
    res.setHeader("Cache-Control", "private, max-age=31536000, immutable");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Security-Policy", "sandbox");
    res.send(data);
  });

  app.post("/api/officedesk/:session/close", (req, res) => {
    const id = known(req, res);
    if (!id) return;
    const key = deskAt(req, res, id);
    if (!key) return;
    closeOffice(key);
    res.json({ ok: true });
  });
}

/**
 * The Office editors' own files. They run in a frame sandboxed without an
 * origin of its own (they open documents from anywhere), so this policy
 * repeats the frame's sandbox for anyone who opens the page directly, and the
 * files say any origin may read them: from inside the sandbox, they count as
 * another site's. Each editor is built as one page and asks the app for its
 * fonts, because requests from the frame carry no cookies and a login proxy in
 * front (Umbrel's) turns them away (office/vite/editor.mjs).
 */
export function serveOfficeEditors(app: Express, webDir: string) {
  app.use("/office-app", (_req, res, next) => {
    // The frame's sandbox, repeated, and only Autora may frame the page: another site would be the parent the editor answers.
    res.setHeader("Content-Security-Policy", "sandbox allow-scripts allow-downloads allow-modals allow-popups; frame-ancestors 'self'");
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("X-Content-Type-Options", "nosniff");
    next();
  }, squeezed(webDir, { revalidate: "private, no-cache" }), express.static(webDir, { fallthrough: false }));
}
