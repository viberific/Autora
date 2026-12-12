/**
 * A message from a document's own menu: what the person typed in Ask Autora (or the menu's launcher) in an open Pages, Sheets,
 * Slides or PDF window, with what they had picked there. The window sends it as
 *
 *   [Autora Pages: the picked words, shortened] make it shorter
 *   <selection before="…words just before" after="words just after…">
 *   the picked words, whole
 *   </selection>
 *
 * (OfficeWindow.tsx, SpectraWindow.tsx). The model used to be given exactly that and nothing else: no word on what the block
 * meant, so it went looking through the document, and as often as not rewrote the whole of it (Brian, 2026-12-12: "the
 * highlighted word doesn't seem to be the target, but rather the whole doc"; "the quick changes to a doc aren't quick"). The
 * note here says what the picked words are for, and how small and quick the change is meant to be.
 */

export type DocApp = "Pages" | "Sheets" | "Slides" | "PDF";

export interface DocAsk {
  app: DocApp;
  /** What the window put in the brackets: the picked words shortened, a cell range, or nothing. */
  range: string;
  /** What the person typed. */
  instruction: string;
  /** What was picked, whole; empty when nothing was. */
  picked: string;
  /** A few words either side of the pick, so the right one of several alike is found. */
  before: string;
  after: string;
}

const HEAD = /^\[Autora (Pages|Sheets|Slides|PDF)(?::\s?([^\]\n]*))?\]\s?/;
const SELECTION = /\n?<selection((?:\s+\w+="[^"]*")*)\s*>\n?([\s\S]*?)\n?<\/selection>\s*$/;
const ATTR = /(\w+)="([^"]*)"/g;

/** The parts of a message from a document's menu; null for any other message. */
export function parseDocAsk(text: string): DocAsk | null {
  const head = HEAD.exec(String(text ?? ""));
  if (!head) return null;
  let rest = text.slice(head[0].length);
  let picked = "", before = "", after = "";
  const sel = SELECTION.exec(rest);
  if (sel) {
    rest = rest.slice(0, sel.index);
    picked = sel[2];
    for (const [, name, value] of sel[1].matchAll(ATTR)) {
      if (name === "before") before = value;
      else if (name === "after") after = value;
    }
  }
  return { app: head[1] as DocApp, range: (head[2] ?? "").trim(), instruction: rest.trim(), picked: picked.trim(), before, after };
}

/** A pick shown to the model: whole when short, its two ends when long (the whole is in the message itself). */
const quote = (s: string, max = 300) => {
  const flat = s.replace(/\s+/g, " ").trim();
  return flat.length <= max ? flat : `${flat.slice(0, max / 2)} … ${flat.slice(-max / 2)}`;
};

const QUICK =
  "This is a small change asked for beside the page, and the person is watching for it: be quick. Skip office_guide when you " +
  "know the operation and office_check after it, make the change in as few calls as you can (one office_edit where one will " +
  "do), and answer in one short sentence.";

/** What the model is told about a message from a document's menu, for this turn only. */
export function docAskNote(ask: DocAsk): string {
  const where = `the Autora ${ask.app} window`;
  if (ask.app === "Pages" || ask.app === "PDF") {
    if (!ask.picked) {
      return `The person's message comes from the menu in ${where} with no words picked, so it is about the whole document. ${QUICK}`;
    }
    const around = ask.before || ask.after
      ? ` They sit${ask.before ? ` just after "${quote(ask.before, 80)}"` : ""}${ask.before && ask.after ? " and" : ""}${ask.after ? ` just before "${quote(ask.after, 80)}"` : ""}; where the same words appear more than once, it is that place.`
      : "";
    const change = ask.app === "Pages"
      ? "Change those words and nothing else: find the block that holds them (office_read with a small range, not the whole " +
        "document, when you do not already know it), and make one office_edit that changes only them there, with track:false so " +
        "the change is in at once (unless the document is set so the person writes it, when office_edit puts it in tracked)."
      : "Change those words and nothing else.";
    return (
      `The person's message comes from the menu in ${where}, about the words they picked there (the <selection> in the message): ` +
      `"${quote(ask.picked)}".${around} ${change} Leave every other word, paragraph and page of the document exactly as it is: ` +
      "do not rewrite, reorder or reflow the rest of it. If the message asks something about the words rather than for a " +
      `change, answer it and change nothing. ${QUICK}`
    );
  }
  if (ask.app === "Sheets") {
    return ask.range
      ? `The person's message comes from the menu in ${where}, about the cells they picked there: ${ask.range}. Change those cells and nothing else, unless the message says otherwise. ${QUICK}`
      : `The person's message comes from the menu in ${where} with nothing picked, so it is about the sheet. ${QUICK}`;
  }
  return ask.range
    ? `The person's message comes from the menu in ${where}, about what they picked on the slide (${ask.range}). Change that and nothing else, unless the message says otherwise. ${QUICK}`
    : `The person's message comes from the menu in ${where} with nothing picked, so it is about the deck. ${QUICK}`;
}
