/**
 * The vocabulary the translators share: names written for machines turned into words for people. Kept plain on
 * purpose: a reader who does not program should recognise every word without a glossary.
 */

/** A name as words: playerSpeed, MAX_LIVES and on-ground all read as lower-case words. */
export function words(name: string): string {
  const known = GLOSSARY[name] ?? GLOSSARY[name.toLowerCase()];
  if (known) return known;
  const w = name
    .replace(/^[_$#@.]+/, "")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .replace(/[_\-.]+/g, " ")
    .trim();
  if (!w) return name;
  // An all-capitals name is shouting a constant, not an acronym.
  return w.split(/\s+/).map((part) => (/^[A-Z0-9]+$/.test(part) && part.length > 3) || /^[A-Z][a-z]/.test(part) ? part.toLowerCase() : part).join(" ");
}

/** Short names programmers use that mean something longer. */
const GLOSSARY: Record<string, string> = {
  vx: "speed across", vy: "speed up and down", dx: "step across", dy: "step up and down", dt: "time since the last frame",
  delta: "time since the last frame", fps: "frames per second", hp: "health", maxhp: "most health", btn: "button", el: "element",
  img: "picture", idx: "position", i: "count", j: "inner count", e: "the event", evt: "the event", err: "the problem",
  e_: "the event", cb: "what to do after", ctx: "the drawing area", msg: "message", req: "the request", res: "the response",
  cfg: "settings", config: "settings", opts: "options", args: "inputs", props: "inputs", src: "source", dst: "destination",
  len: "length", num: "number", str: "text", val: "value", obj: "thing", arr: "list", tmp: "scratch value", w: "width", h: "height",
  bg: "background", fg: "foreground", nav: "navigation", px: "pixels", ms: "milliseconds", url: "web address", uri: "web address",
  api: "API", id: "id", ui: "screen", db: "database", auth: "sign-in", init: "start up", btns: "buttons", self: "itself", this: "itself",
};

/** A unit as written in code, in words. */
export const UNIT_WORDS: Record<string, string> = {
  px: "pixels", s: "seconds", ms: "milliseconds", "%": "percent", em: "× the text size", rem: "× the page's text size",
  vh: "% of the screen's height", vw: "% of the screen's width", vmin: "% of the screen's smaller side", vmax: "% of the screen's larger side",
  deg: "degrees", rad: "radians", turn: "turns", fr: "shares of the space", pt: "points", ch: "character widths", x: "×", dpi: "dots per inch",
};

/** What each kind of page element is called, as a thing ("a button") and as many ("buttons"). */
const TAGS: Record<string, [string, string]> = {
  a: ["a link", "links"], button: ["a button", "buttons"], h1: ["a main heading", "main headings"], h2: ["a heading", "headings"],
  h3: ["a smaller heading", "smaller headings"], h4: ["a small heading", "small headings"], h5: ["a small heading", "small headings"],
  h6: ["a small heading", "small headings"], p: ["a paragraph", "paragraphs"], img: ["a picture", "pictures"], ul: ["a list", "lists"],
  ol: ["a numbered list", "numbered lists"], li: ["a list item", "list items"], input: ["an input box", "input boxes"],
  textarea: ["a text box", "text boxes"], select: ["a drop-down", "drop-downs"], option: ["a choice", "choices"], label: ["a label", "labels"],
  form: ["a form", "forms"], body: ["the whole page", "the whole page"], html: ["the page", "the page"], head: ["the page's details", "the page's details"],
  nav: ["a navigation bar", "navigation bars"], header: ["a header", "headers"], footer: ["a footer", "footers"], main: ["the main part", "main parts"],
  section: ["a section", "sections"], article: ["an article", "articles"], aside: ["a side panel", "side panels"], div: ["a box", "boxes"],
  span: ["a bit of text", "bits of text"], table: ["a table", "tables"], tr: ["a table row", "table rows"], td: ["a table cell", "table cells"],
  th: ["a table heading", "table headings"], thead: ["the table's head", "table heads"], tbody: ["the table's body", "table bodies"],
  svg: ["a drawing", "drawings"], canvas: ["a drawing area", "drawing areas"], video: ["a video", "videos"], audio: ["a sound", "sounds"],
  iframe: ["an embedded page", "embedded pages"], strong: ["bold text", "bold text"], b: ["bold text", "bold text"], em: ["slanted text", "slanted text"],
  i: ["slanted text", "slanted text"], small: ["small text", "small text"], code: ["code text", "code text"], pre: ["preformatted text", "preformatted text"],
  hr: ["a dividing line", "dividing lines"], br: ["a line break", "line breaks"], blockquote: ["a quotation", "quotations"],
  title: ["the tab's title", "titles"], meta: ["a detail about the page", "details about the page"], link: ["a linked file", "linked files"],
  script: ["a script", "scripts"], style: ["styles", "styles"], figure: ["a figure", "figures"], figcaption: ["a caption", "captions"],
  dialog: ["a pop-up", "pop-ups"], details: ["a fold-out", "fold-outs"], summary: ["the fold-out's title", "fold-out titles"],
  progress: ["a progress bar", "progress bars"], picture: ["a picture", "pictures"], source: ["a source", "sources"], path: ["a shape", "shapes"],
  circle: ["a circle", "circles"], rect: ["a rectangle", "rectangles"], g: ["a group", "groups"], "*": ["everything", "everything"],
};

export function tagNoun(tag: string, many = false): string {
  const t = TAGS[tag.toLowerCase()];
  if (t) return t[many ? 1 : 0];
  if (/^[A-Z]/.test(tag)) return `the “${tag}” part`;
  return many ? `“${tag}” elements` : `a “${tag}” element`;
}

/** What happens, for an event's name: "click" is "is clicked". */
const EVENTS: Record<string, string> = {
  click: "is clicked", dblclick: "is double-clicked", contextmenu: "is right-clicked", mousedown: "is pressed", mouseup: "is let go",
  mouseover: "has the pointer over it", mouseenter: "has the pointer over it", mouseleave: "loses the pointer", mousemove: "has the pointer moving over it",
  pointerdown: "is pressed", pointerup: "is let go", pointermove: "has the pointer moving over it", keydown: "gets a key pressed",
  keyup: "gets a key let go", keypress: "gets a key pressed", input: "is typed in", change: "is changed", submit: "is sent",
  focus: "gets focus", blur: "loses focus", load: "has loaded", DOMContentLoaded: "has loaded", scroll: "is scrolled", resize: "is resized",
  touchstart: "is touched", touchend: "is let go", wheel: "is scrolled with the wheel", drop: "has something dropped on it",
  dragstart: "starts being dragged", animationend: "finishes an animation", transitionend: "finishes a change", error: "fails",
  message: "gets a message", play: "starts playing", pause: "is paused", ended: "finishes playing", visibilitychange: "is shown or hidden",
};

export const eventWords = (name: string) => EVENTS[name] ?? `gets “${name}”`;

/** "Onclick" and React's onClick as the event they name. */
export function handlerEvent(attr: string): string | null {
  const m = /^on([A-Za-z]+)$/.exec(attr);
  if (!m) return null;
  return m[1].toLowerCase() === "doubleclick" ? "dblclick" : m[1].toLowerCase();
}

/** A comparison as words. */
export const COMPARE: Record<string, string> = {
  ">": "is more than", "<": "is less than", ">=": "is at least", "<=": "is at most", "==": "is", "===": "is", "!=": "is not", "!==": "is not",
  "&&": "and", "||": "or", "??": "or else", and: "and", or: "or", in: "is in", "not in": "is not in", is: "is", "is not": "is not",
};

export const ARITH: Record<string, string> = { "+": "plus", "-": "minus", "*": "times", "/": "divided by", "%": "remainder after dividing by", "**": "to the power of" };

export const capital = (s: string) => s ? s[0].toUpperCase() + s.slice(1) : s;

/** "a, b and c". */
export function list(items: string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/** A setting's name that looks like it holds a secret: its value is shown hidden until asked for. */
export const SECRETISH = /(secret|token|password|passwd|pwd|api[_-]?key|private[_-]?key|access[_-]?key|credential|auth)/i;
