/**
 * Talk mode's two layers: what is said, and what is only shown.
 *
 * A spoken turn answers with a line or two out loud, and folds the whole written answer under it (turn.agent.detail,
 * drawn as "more" under the reply and never spoken). These decide which a piece of writing can be: said just as it is,
 * or shown, with something shorter said for it.
 */

/** As long as a line said for an answer runs: about two short sentences, ten seconds or so out loud. */
const SAID_CHARS = 280;

/** Writing that is not for the ear: a heading, a list, a quote or a table at the start of a line, code, a link. */
const WRITTEN = /^\s*(#{1,6}\s|[-*+]\s|\d+[.)]\s|>|\|)|`|\]\(|https?:\/\//m;

/** Sentence ends: a stop, then space and what starts a sentence. A decimal (8.5) or "e.g. this" is not one. */
const SENTENCE_END = /(?<=[.!?])["')\]]?\s+(?=["'(]?[A-Z0-9])/;

function sentencesOf(text: string): string[] {
  return text.split(SENTENCE_END).map((s) => s.trim()).filter(Boolean);
}

/** Whether a reply can be said out loud just as it was written: one or two plain sentences, with nothing that is
    there to be read (a list, code, a link) and no paragraph break. */
export function sayableAsIs(text: string): boolean {
  const clean = text.trim();
  if (!clean || clean.length > SAID_CHARS) return false;
  if (/\n\s*\n/.test(clean) || WRITTEN.test(clean)) return false;
  return sentencesOf(clean.replace(/\s+/g, " ")).length <= 2;
}

/**
 * The first sentence or two of a written answer, as plain words: what is said for it when nothing better is to hand
 * (the voice did not answer). Lists become sentences, code and links their words, and a line cut short ends in an
 * ellipsis rather than mid-word.
 */
export function leadOf(text: string): string {
  const prose = text
    .replace(/```[\s\S]*?(```|$)/g, " ")
    .split("\n")
    .map((line) => line.replace(/^\s*(#{1,6}\s+|[-*+]\s+|\d+[.)]\s+|>\s*)/, "").trim())
    .filter((line) => line && !line.startsWith("|"))
    .map((line) => (/[.!?:;]$/.test(line) ? line : `${line}.`))
    .join(" ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[`*_]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
  /* A line that only leads in ("Here is what I found:") runs on into the line after it, since a colon ends no
     sentence: what is said is never just the lead-in. */
  let out = "";
  for (const [i, sentence] of sentencesOf(prose).entries()) {
    const next = out ? `${out} ${sentence}` : sentence;
    if (i >= 2 || (out && next.length > SAID_CHARS)) break;
    out = next;
  }
  if (out.length <= SAID_CHARS) return out;
  const cut = out.slice(0, SAID_CHARS);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), SAID_CHARS / 2)).replace(/[,;:\s]+$/, "")}…`;
}
