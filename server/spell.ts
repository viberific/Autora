/**
 * What a misspelt word in a document was meant to be (docs/PANACEA-SPEC.md S-K1, Review: spelling).
 *
 * The browser underlines the word, but keeps what it would suggest to its own right-click menu, which a piece's menu takes the place
 * of (S-M1). So the menu asks here. English only: what is around the word says whether it is, and in any other language nothing is
 * suggested rather than nonsense. A word either British or American English has is right.
 */
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import type { Express } from "express";

interface Speller { correct(word: string): boolean; suggest(word: string): string[] }
// From where the app stands: the server is one bundled file, which does not know its own address (as in pdfrender.ts).
const require = createRequire(path.join(process.cwd(), "package.json"));
let spellers: Speller[] | null = null;

/** The dictionaries, read the first time a word is asked about (about 50 MB, a fifth of a second). */
function dictionaries(): Speller[] {
  if (spellers) return spellers;
  const nspell = require("nspell") as (aff: Buffer, dic: Buffer) => Speller;
  spellers = [require.resolve("dictionary-en"), require.resolve("dictionary-en-gb")].map((file) => {
    const at = path.dirname(file);
    return nspell(fs.readFileSync(path.join(at, "index.aff")), fs.readFileSync(path.join(at, "index.dic")));
  });
  return spellers;
}

const WORD = /^\p{L}[\p{L}'’-]*$/u;
const plain = (w: string) => w.replace(/’/g, "'").replace(/^'+|'+$/g, "");
const right = (w: string) => dictionaries().some((d) => d.correct(w));
const letters = (w: string) => [...w.toLowerCase()].sort().join("");
/** Whether `less` is `more` with letters left out. */
const within = (less: string, more: string) => { let i = 0; for (const c of more) if (c === less[i]) i += 1; return i === less.length; };
/** How far a suggestion is from what was typed: letters in another order, then one left out or doubled, then another in its place. */
function unlike(was: string, is: string): number {
  const a = was.toLowerCase(), b = is.toLowerCase();
  return (letters(a) === letters(b) ? 0 : within(a, b) || within(b, a) ? 1 : 10) + (a[0] === b[0] ? 0 : 3) + Math.abs(a.length - b.length);
}

/**
 * At most three words `word` was probably meant to be; empty when it is right, when it is not a word to judge (initials, a code), or
 * when the words `near` it are not English.
 */
export function suggestions(word: string, near = ""): string[] {
  const typed = plain(word.slice(0, 60));
  if (typed.length < 3 || !WORD.test(typed) || typed === typed.toUpperCase() || right(typed)) return [];
  const around = near.slice(0, 2000).split(/[^\p{L}'’-]+/u).map(plain).filter((w) => w.length > 1 && w !== typed).slice(0, 60);
  if (around.length > 2 && around.filter(right).length < around.length * 0.6) return [];
  const all = [...new Set(dictionaries().flatMap((d) => d.suggest(typed)))];
  return all.map((s, i) => ({ s, i, by: unlike(typed, s) })).sort((a, b) => a.by - b.by || a.i - b.i).slice(0, 3).map((x) => x.s);
}

export function spellRoutes(app: Express): void {
  // A question, not a change; posted so that what a person wrote is in no address and no log.
  app.post("/api/spell", (req, res) => {
    const { word, near } = (req.body ?? {}) as { word?: unknown; near?: unknown };
    if (typeof word !== "string") return res.status(400).json({ error: "Which word?" });
    res.json({ suggestions: suggestions(word, typeof near === "string" ? near : "") });
  });
}
