/**
 * Styles in plain English: each rule says what it styles ("Buttons, while the pointer is over them") and each line what
 * it does to them ("Corners rounded by [8] pixels"), every number, colour and choice an editable value.
 */
import { parser } from "@lezer/css";
import type { SyntaxNode } from "@lezer/common";
import { Builder, COLOUR_NAMES, type Part, type Translation } from "./model";
import { child, kids, textOf } from "./tree";
import { capital, list, tagNoun, UNIT_WORDS, words } from "./words";

export function translateCss(src: string, offset = 0): Translation {
  const b = new Builder(src, offset);
  const top = parser.parse(src).topNode;
  let uses: SyntaxNode[] = [];
  const flushUses = () => {
    if (!uses.length) return;
    b.open("Uses styles from other files", "style", uses[0].from, uses[uses.length - 1].to);
    for (const u of uses) b.line(["Uses the styles in ", ...callLiteral(b, src, child(u, "CallLiteral", "StringLiteral"), "file")], u.from, u.to);
    b.close();
    uses = [];
  };
  for (const n of kids(top)) {
    if (n.name === "ImportStatement") { uses.push(n); continue; }
    flushUses();
    statement(b, src, n);
  }
  flushUses();
  return b.done("css");
}

/** Declarations alone (a style="" attribute), as lines in the builder's open section. */
export function styleLines(b: Builder, style: string, at: number, depth: number) {
  // Parsed as the inside of a rule; the two characters of the wrapper are taken off every position.
  const wrapped = `x{${style}}`;
  const inner = new Builder(wrapped, at - 2);
  inner.open("", "style", 0, wrapped.length);
  const block = child(child(parser.parse(wrapped).topNode, "RuleSet"), "Block");
  for (const d of kids(block)) if (d.name === "Declaration") declaration(inner, wrapped, d, 0);
  const t = inner.done("css");
  Object.assign(b.values, t.values);
  for (const l of t.sections[0]?.lines ?? []) b.line(l.parts, l.from - b.offset, l.to - b.offset, depth + l.depth);
}

function statement(b: Builder, src: string, n: SyntaxNode, depth = 0, inSection = false) {
  switch (n.name) {
    case "Comment":
      if (!inSection) b.open("A note", "note", n.from, n.to);
      b.line([commentText(textOf(src, n))], n.from, n.to, depth, "note");
      if (!inSection) b.close();
      return;
    case "RuleSet": {
      const sel = selectorList(src, n);
      const block = child(n, "Block");
      if (!inSection) b.open(capital(sel), "style", n.from, n.to);
      else b.line([capital(sel)], n.from, block ? block.from : n.to, depth, "head");
      for (const d of kids(block)) inner(b, src, d, inSection ? depth + 1 : depth);
      if (!inSection) b.close();
      return;
    }
    case "MediaStatement": case "SupportsStatement": case "ContainerStatement": {
      const block = child(n, "Block");
      const query = kids(n).filter((k) => k.from !== block?.from && !/^(media|supports|container|AtKeyword)$/.test(k.name));
      const title = n.name === "MediaStatement" ? media(b, src, query) : [`When the browser supports ${query.map((q) => textOf(src, q)).join(" ")}`];
      b.open(b.plain(title), "style", n.from, n.to);
      b.line(title, n.from, block ? block.from : n.to, depth, "head");
      for (const r of kids(block)) if (r.name !== "{" && r.name !== "}") statement(b, src, r, depth + 1, true);
      b.close();
      return;
    }
    case "KeyframesStatement": {
      const name = textOf(src, child(n, "KeyframeName"));
      b.open(`The “${name}” animation`, "animation", n.from, n.to);
      const listNode = child(n, "KeyframeList");
      let at: SyntaxNode | null = null;
      for (const k of kids(listNode)) {
        if (k.name === "KeyframeSelector") { at = k; continue; }
        if (k.name === "Block" && at) {
          b.line(keyframeAt(b, src, at), at.from, k.from, depth, "head");
          for (const d of kids(k)) inner(b, src, d, depth + 1);
          at = null;
        }
      }
      b.close();
      return;
    }
    case "AtRule": {
      const word = textOf(src, n).split(/[\s{;]/)[0];
      if (word === "@font-face") {
        b.open("A font", "style", n.from, n.to);
        for (const d of kids(child(n, "Block"))) inner(b, src, d, depth);
      } else {
        b.open(`The ${word.slice(1)} rule`, "style", n.from, n.to);
        b.line([{ code: textOf(src, n).slice(0, 120) }], n.from, n.to, depth);
      }
      b.close();
      return;
    }
    default:
      if (n.name === "⚠" || n.to - n.from === 0) return;
      if (!inSection) b.open("Something the reader cannot follow", "style", n.from, n.to);
      b.line([{ code: textOf(src, n).slice(0, 160) }], n.from, n.to, depth);
      if (!inSection) b.close();
  }
}

/** What is inside a rule's braces: declarations, comments, and (nested CSS) rules. */
function inner(b: Builder, src: string, d: SyntaxNode, depth: number) {
  if (d.name === "Declaration") declaration(b, src, d, depth);
  else if (d.name === "Comment") b.line([commentText(textOf(src, d))], d.from, d.to, depth, "note");
  else if (d.name === "RuleSet") statement(b, src, d, depth, true);
}

const commentText = (c: string) => c.replace(/^\/\*+|\*+\/$/g, "").replace(/^\s*\*\s?/gm, "").trim();

// -------------------------------------------------------------- selectors --

function selectorList(src: string, rule: SyntaxNode): string {
  const sels = kids(rule).filter((k) => k.name !== "Block" && k.name !== ",");
  return list(sels.map((s) => selector(src, s)));
}

const PSEUDO: Record<string, string> = {
  hover: "while the pointer is over it", active: "while it is pressed", focus: "while it is focused", "focus-visible": "while it is focused from the keyboard",
  "focus-within": "while something in it is focused", visited: "once visited", disabled: "while it is switched off", enabled: "while it can be used",
  checked: "while it is ticked", "first-child": "when it comes first", "last-child": "when it comes last", "only-child": "when it is on its own",
  empty: "when it is empty", invalid: "while what is typed is not right", valid: "while what is typed is right", required: "when it must be filled in",
  "placeholder-shown": "while it shows its hint", root: "", target: "when the address points to it", "first-of-type": "when it is the first of its kind",
  "last-of-type": "when it is the last of its kind",
};

const PSEUDO_ELEMENT: Record<string, string> = {
  before: "the decoration before", after: "the decoration after", placeholder: "the hint text in", selection: "selected text in",
  "first-letter": "the first letter of", "first-line": "the first line of", marker: "the bullet of", backdrop: "the shade behind",
};

function selector(src: string, n: SyntaxNode): string {
  const k = kids(n);
  switch (n.name) {
    case "TagSelector": return tagNoun(textOf(src, n), true);
    case "UniversalSelector": return "everything";
    case "ClassSelector": {
      const name = `“${textOf(src, child(n, "ClassName"))}”`;
      const base = k[0] && k[0].name !== "." ? k[0] : null;
      return base ? `${selector(src, base)} marked ${name}` : `everything marked ${name}`;
    }
    case "IdSelector": {
      const id = textOf(src, child(n, "IdName")).replace(/^#/, "");
      const base = k[0] && k[0].name !== "IdName" ? k[0] : null;
      return base ? `the one of ${selector(src, base)} named “${id}”` : `the one named “${id}”`;
    }
    case "PseudoClassSelector": {
      const base = k[0] && k[0].name !== ":" && k[0].name !== "::" ? k[0] : null;
      const name = textOf(src, child(n, "PseudoClassName"));
      const args = child(n, "ArgList");
      const baseWords = base ? selector(src, base) : "";
      if (textOf(src, n).includes("::") || PSEUDO_ELEMENT[name]) return `${PSEUDO_ELEMENT[name] ?? `the ${words(name)} of`} ${baseWords || "everything"}`;
      if (name === "root") return base ? baseWords : "the whole page";
      if (name === "not" && args) return `${baseWords || "everything"} except ${textOf(src, args).slice(1, -1)}`;
      if (name === "nth-child" && args) return `${baseWords || "everything"} at place ${textOf(src, args).slice(1, -1)} in line`;
      return `${baseWords || "everything"}, ${PSEUDO[name] ?? `when it is ${words(name)}`}`;
    }
    case "DescendantSelector": return `${selector(src, k[k.length - 1])} inside ${selector(src, k[0])}`;
    case "ChildSelector": return `${selector(src, k[k.length - 1])} directly inside ${selector(src, k[0])}`;
    case "SiblingSelector": return `${selector(src, k[k.length - 1])} just after ${selector(src, k[0])}`;
    case "AttributeSelector": {
      const base = k[0] && k[0].name !== "[" ? k[0] : null;
      const inside = textOf(src, n).replace(/^[^[]*\[|\]$/g, "");
      const m = /^([\w-]+)\s*[*^$|~]?=\s*["']?([^"']*)["']?$/.exec(inside);
      const what = m ? `whose ${words(m[1])} is “${m[2]}”` : `with ${words(inside)}`;
      return `${base ? selector(src, base) : "everything"} ${what}`;
    }
    default: return `“${textOf(src, n)}”`;
  }
}

function media(b: Builder, src: string, query: SyntaxNode[]): Part[] {
  const out: Part[] = ["On "];
  const feature = (q: SyntaxNode): Part[] => {
    if (q.name === "KeywordQuery") {
      const w = textOf(src, q);
      return [w === "print" ? "paper (when printed)" : w === "screen" ? "screens" : w];
    }
    if (q.name === "BinaryQuery") {
      const k = kids(q);
      return [...feature(k[0]), ` ${textOf(src, k[1])} `, ...feature(k[2])];
    }
    if (q.name === "FeatureQuery") {
      const name = textOf(src, child(q, "FeatureName"));
      const num = child(q, "NumberLiteral");
      const val = child(q, "ValueName");
      const v = num ? number(b, src, num, words(name)) : [];
      switch (name) {
        case "max-width": return ["screens at most ", ...v, " wide"];
        case "min-width": return ["screens at least ", ...v, " wide"];
        case "max-height": return ["screens at most ", ...v, " tall"];
        case "min-height": return ["screens at least ", ...v, " tall"];
        case "prefers-color-scheme": return [`devices set to ${textOf(src, val)} mode`];
        case "orientation": return [`screens held ${textOf(src, val) === "portrait" ? "upright" : "sideways"}`];
        case "prefers-reduced-motion": return ["devices set to less motion"];
        case "hover": return [textOf(src, val) === "none" ? "touch screens" : "devices with a pointer"];
        default: return [`${words(name)} ${textOf(src, num ?? val)}`];
      }
    }
    return [textOf(src, q)];
  };
  for (const q of query) {
    if (q.name === ",") out.push(", or ");
    else out.push(...feature(q));
  }
  return out;
}

function keyframeAt(b: Builder, src: string, sel: SyntaxNode): Part[] {
  const out: Part[] = [];
  for (const k of kids(sel)) {
    if (k.name === ",") { out.push(" and "); continue; }
    const t = textOf(src, k);
    if (t === "from") out.push("At the start");
    else if (t === "to") out.push("At the end");
    else if (k.name === "NumberLiteral") out.push("At ", ...number(b, src, k, "point in the animation"), " of the way");
    else out.push(`At ${t}`);
  }
  return out.length ? out : [`At ${textOf(src, sel)}`];
}

// ------------------------------------------------------------ declarations --

const EASING = [
  { value: "ease", label: "smooth" }, { value: "linear", label: "steady" }, { value: "ease-in", label: "starts slow" },
  { value: "ease-out", label: "ends slow" }, { value: "ease-in-out", label: "starts and ends slow" },
];

const CHOICES: Record<string, { value: string; label: string }[]> = {
  display: [
    { value: "block", label: "on its own line" }, { value: "inline", label: "in the line of text" }, { value: "inline-block", label: "in the line, with a size" },
    { value: "flex", label: "its contents in a row or column" }, { value: "inline-flex", label: "in the line, contents in a row" },
    { value: "grid", label: "its contents in a grid" }, { value: "none", label: "hidden" }, { value: "contents", label: "only its contents" },
  ],
  position: [
    { value: "static", label: "where it falls" }, { value: "relative", label: "nudged from where it falls" }, { value: "absolute", label: "placed inside its container" },
    { value: "fixed", label: "fixed on the screen" }, { value: "sticky", label: "sticks while scrolling" },
  ],
  "text-align": [{ value: "left", label: "left" }, { value: "center", label: "centre" }, { value: "right", label: "right" }, { value: "justify", label: "both edges" }, { value: "start", label: "start" }, { value: "end", label: "end" }],
  "flex-direction": [{ value: "row", label: "in a row" }, { value: "column", label: "in a column" }, { value: "row-reverse", label: "in a row, backwards" }, { value: "column-reverse", label: "in a column, upwards" }],
  "justify-content": [
    { value: "flex-start", label: "at the start" }, { value: "start", label: "at the start" }, { value: "center", label: "in the middle" }, { value: "flex-end", label: "at the end" },
    { value: "end", label: "at the end" }, { value: "space-between", label: "spread out to the edges" }, { value: "space-around", label: "spread out with space around" }, { value: "space-evenly", label: "evenly spaced" },
  ],
  "align-items": [{ value: "stretch", label: "stretched to fit" }, { value: "flex-start", label: "at the start" }, { value: "start", label: "at the start" }, { value: "center", label: "in the middle" }, { value: "flex-end", label: "at the end" }, { value: "end", label: "at the end" }, { value: "baseline", label: "on the text's line" }],
  cursor: [
    { value: "pointer", label: "a pointing hand" }, { value: "default", label: "an arrow" }, { value: "text", label: "a text bar" }, { value: "move", label: "a move cross" },
    { value: "not-allowed", label: "a no-entry sign" }, { value: "grab", label: "an open hand" }, { value: "grabbing", label: "a closed hand" }, { value: "crosshair", label: "a cross" }, { value: "wait", label: "a spinner" },
  ],
  overflow: [{ value: "visible", label: "shown" }, { value: "hidden", label: "cut off" }, { value: "scroll", label: "scrolls" }, { value: "auto", label: "scrolls when needed" }, { value: "clip", label: "cut off" }],
  "font-weight": [
    { value: "normal", label: "normal" }, { value: "bold", label: "bold" }, { value: "lighter", label: "lighter" }, { value: "bolder", label: "bolder" },
    ...["100", "200", "300", "400", "500", "600", "700", "800", "900"].map((w) => ({ value: w, label: w })),
  ],
  "font-style": [{ value: "normal", label: "upright" }, { value: "italic", label: "slanted" }],
  visibility: [{ value: "visible", label: "shown" }, { value: "hidden", label: "hidden (keeps its space)" }],
  "text-transform": [{ value: "none", label: "as typed" }, { value: "uppercase", label: "CAPITALS" }, { value: "lowercase", label: "small letters" }, { value: "capitalize", label: "First Letters Big" }],
  "white-space": [{ value: "normal", label: "wraps" }, { value: "nowrap", label: "never wraps" }, { value: "pre", label: "kept as typed" }, { value: "pre-wrap", label: "kept as typed, wraps" }],
  "object-fit": [{ value: "cover", label: "fills, cropping the edges" }, { value: "contain", label: "fits whole" }, { value: "fill", label: "stretched" }, { value: "none", label: "its own size" }],
  "flex-wrap": [{ value: "nowrap", label: "one line" }, { value: "wrap", label: "wraps onto new lines" }, { value: "wrap-reverse", label: "wraps upwards" }],
  "pointer-events": [{ value: "auto", label: "takes clicks" }, { value: "none", label: "clicks go through it" }],
  "user-select": [{ value: "auto", label: "can be selected" }, { value: "none", label: "cannot be selected" }, { value: "text", label: "text can be selected" }, { value: "all", label: "selected all at once" }],
  "box-sizing": [{ value: "content-box", label: "size without border and padding" }, { value: "border-box", label: "size includes border and padding" }],
  "text-decoration": [{ value: "none", label: "none" }, { value: "underline", label: "underlined" }, { value: "line-through", label: "struck through" }, { value: "overline", label: "line above" }],
  "border-style": [{ value: "solid", label: "solid" }, { value: "dashed", label: "dashed" }, { value: "dotted", label: "dotted" }, { value: "double", label: "double" }, { value: "none", label: "none" }],
  "transition-timing-function": EASING, "animation-timing-function": EASING,
  "animation-direction": [{ value: "normal", label: "forwards" }, { value: "reverse", label: "backwards" }, { value: "alternate", label: "back and forth" }, { value: "alternate-reverse", label: "back and forth, starting backwards" }],
  "animation-fill-mode": [{ value: "none", label: "goes back after" }, { value: "forwards", label: "stays at the end" }, { value: "backwards", label: "starts at the start" }, { value: "both", label: "both" }],
  "scroll-behavior": [{ value: "auto", label: "jumps" }, { value: "smooth", label: "glides" }],
  float: [{ value: "none", label: "none" }, { value: "left", label: "left" }, { value: "right", label: "right" }],
};

const LABELS: Record<string, string> = {
  color: "Text colour", background: "Background", "background-color": "Background colour", "background-image": "Background picture",
  "background-size": "Background picture size", "background-position": "Background picture placed", width: "Width", height: "Height",
  "min-width": "At least this wide", "max-width": "At most this wide", "min-height": "At least this tall", "max-height": "At most this tall",
  "margin-top": "Space above it", "margin-bottom": "Space below it", "margin-left": "Space to its left", "margin-right": "Space to its right",
  "padding-top": "Space inside, at the top", "padding-bottom": "Space inside, at the bottom", "padding-left": "Space inside, on the left",
  "padding-right": "Space inside, on the right", "border-radius": "Corners rounded by ", border: "Border", "border-top": "Border on top",
  "border-bottom": "Border underneath", "border-left": "Border on the left", "border-right": "Border on the right", "border-color": "Border colour",
  "border-width": "Border thickness", "border-style": "Border style", "font-size": "Text size", "font-weight": "Text weight",
  "font-family": "Font", "font-style": "Text style", "line-height": "Line spacing", "letter-spacing": "Space between letters",
  "text-align": "Text lines up on the ", opacity: "Opacity (1 is solid, 0 invisible)", "z-index": "Stacking order (higher is in front)",
  display: "Shows ", position: "Placed ", top: "From the top", left: "From the left", right: "From the right", bottom: "From the bottom",
  inset: "Distance from each edge", gap: "Gap between items", "row-gap": "Gap between rows", "column-gap": "Gap between columns",
  "flex-direction": "Lays its contents out ", "justify-content": "Contents sit ", "align-items": "Contents line up ", "align-self": "Lines itself up ",
  cursor: "The pointer becomes ", "box-shadow": "Shadow", "text-shadow": "Text shadow", overflow: "What does not fit is ",
  "overflow-x": "What does not fit across is ", "overflow-y": "What does not fit down is ", "text-decoration": "Text decoration",
  "text-transform": "Letters", "grid-template-columns": "Columns", "grid-template-rows": "Rows", flex: "Share of the space",
  "flex-wrap": "Items", "flex-grow": "Grows by ", "flex-shrink": "Shrinks by ", "object-fit": "Picture", "white-space": "Text",
  visibility: "It is ", "pointer-events": "It ", "user-select": "Text", filter: "Filter", "backdrop-filter": "Effect behind it",
  outline: "Outline", "list-style": "List markers", "aspect-ratio": "Shape (width / height)", "box-sizing": "Its size: ",
  "transition-duration": "Changes take ", "transition-delay": "Changes wait ", "transition-timing-function": "Changes ", "transition-property": "What changes smoothly",
  "animation-name": "Plays the animation ", "animation-duration": "The animation lasts ", "animation-delay": "The animation waits ",
  "animation-iteration-count": "The animation plays ", "animation-timing-function": "The animation ", "animation-direction": "The animation plays ",
  "animation-fill-mode": "When it ends, it ", "content": "Shows the text ", "scroll-behavior": "Scrolling", float: "Floats to the ",
  "max-inline-size": "At most this wide", "accent-color": "Accent colour", fill: "Fill colour", stroke: "Outline colour", "stroke-width": "Outline thickness",
};

/** How a style property is said at the start of its line: "Corners rounded by ", "Text colour". */
export function cssLabel(prop: string): string {
  return LABELS[prop] ?? capital(words(prop));
}

function declaration(b: Builder, src: string, d: SyntaxNode, depth: number) {
  const nameNode = child(d, "PropertyName", "VariableName");
  if (!nameNode) return;
  const prop = textOf(src, nameNode).toLowerCase();
  const vals = kids(d).filter((k) => k.from !== nameNode.from && k.name !== ":" && k.name !== "Important");
  const important = child(d, "Important") ? [" (and it always wins)"] : [];
  let parts: Part[];
  if (nameNode.name === "VariableName") parts = [`The setting “${words(prop.replace(/^--/, ""))}”: `, ...values(b, src, vals, prop)];
  else if (prop === "transition") parts = ["Changes ", ...transition(b, src, vals)];
  else if (prop === "animation") parts = animation(b, src, vals);
  else if (prop === "transform") parts = ["It is ", ...transform(b, src, vals)];
  else if (prop === "box-shadow" || prop === "text-shadow") parts = [prop === "box-shadow" ? "Shadow: " : "Text shadow: ", ...shadow(b, src, vals)];
  else if (prop === "margin" || prop === "padding") parts = box(b, src, vals, prop === "margin" ? "Space around it" : "Space inside it", prop);
  else if (prop === "animation-iteration-count" && vals.length === 1 && textOf(src, vals[0]) === "infinite") parts = ["The animation plays ", ...choiceOf(b, src, vals[0], [{ value: "infinite", label: "forever" }], "times played")];
  else {
    const label = LABELS[prop];
    parts = [label ? (label.endsWith(" ") ? label : `${label}: `) : `${capital(words(prop))}: `, ...values(b, src, vals, prop)];
  }
  b.line([...parts, ...important], d.from, d.to, depth);
}

/** A value list read left to right: numbers, colours and choices become values, the rest stays as words. */
function values(b: Builder, src: string, vals: SyntaxNode[], prop: string): Part[] {
  const out: Part[] = [];
  const choices = CHOICES[prop];
  for (const [i, v] of vals.entries()) {
    if (i > 0 && v.name !== "," && vals[i - 1].name !== ",") out.push(" ");
    out.push(...valuePart(b, src, v, prop, vals.length === 1 ? choices : undefined));
  }
  return out;
}

function valuePart(b: Builder, src: string, v: SyntaxNode, prop: string, choices?: { value: string; label: string }[]): Part[] {
  const t = textOf(src, v);
  switch (v.name) {
    case "NumberLiteral": return number(b, src, v, words(prop));
    case "ColorLiteral": return [b.value({ kind: "colour", from: v.from, to: v.to, label: words(prop) })];
    case "StringLiteral": return ["“", b.value({ kind: "text", from: v.from + 1, to: v.to - 1, label: words(prop), esc: "css", quote: t[0] }), "”"];
    case "ValueName":
      if (COLOUR_NAMES.has(t.toLowerCase())) return [b.value({ kind: "colour", from: v.from, to: v.to, label: words(prop) })];
      if (choices) return choiceOf(b, src, v, choices, words(prop));
      return [KEYWORDS[t] ?? t];
    case "CallExpression": {
      const callee = textOf(src, child(v, "Callee"));
      if (/^(rgba?|hsla?)$/.test(callee)) return [b.value({ kind: "colour", from: v.from, to: v.to, label: words(prop) })];
      if (callee === "var") return [`the setting “${words(textOf(src, child(v, "ArgList")).replace(/^\(\s*--|\s*\)$/g, "").split(",")[0])}”`];
      const args = kids(child(v, "ArgList")).filter((k) => k.name !== "(" && k.name !== ")");
      const inner: Part[] = [];
      for (const [i, a] of args.entries()) {
        if (a.name === ",") { inner.push(", "); continue; }
        if (i > 0 && args[i - 1].name !== ",") inner.push(" ");
        if (a.name === "BinaryExpression") inner.push(...kids(a).flatMap((k) => k.name === "BinOp" ? [` ${textOf(src, k)} `] : valuePart(b, src, k, prop)));
        else inner.push(...valuePart(b, src, a, prop));
      }
      if (callee === "calc") return ["(", ...inner, ")"];
      if (callee === "linear-gradient") return ["a fade (", ...inner, ")"];
      if (callee === "radial-gradient") return ["a round fade (", ...inner, ")"];
      return [`${callee}(`, ...inner, ")"];
    }
    case "CallLiteral": return callLiteral(b, src, v, words(prop));
    case ",": return [", "];
    case "BinaryExpression": return kids(v).flatMap((k) => k.name === "BinOp" ? [` ${textOf(src, k)} `] : valuePart(b, src, k, prop));
    default: return [{ code: t }];
  }
}

const KEYWORDS: Record<string, string> = {
  auto: "automatic", none: "none", inherit: "the same as its container", initial: "the default", transparent: "see-through", solid: "solid",
  "sans-serif": "a plain font", serif: "a font with feet", monospace: "a typewriter font", "no-repeat": "once", cover: "covering it", contain: "fitting inside",
  center: "centre", bold: "bold", infinite: "forever",
};

/** Properties whose numbers have no unit: a zero there stays a bare number when it changes. */
const UNITLESS = /opacity|z.?index|line.?height|flex|order|font.?weight|weight|scale|zoom|count|ratio|columns|tab.?size|times|point in/i;

function number(b: Builder, src: string, n: SyntaxNode, label: string, bare = UNITLESS.test(label) ? undefined : "px"): Part[] {
  const unit = child(n, "Unit");
  const u = unit ? textOf(src, unit) : "";
  const to = unit ? unit.from : n.to;
  // A length written as a bare 0 needs a unit once it is anything else ("margin: 10" is not CSS).
  const zero = !u && Number(textOf(src, n)) === 0 && bare ? { bare } : {};
  const value = b.value({ kind: "number", from: n.from, to, label, ...zero, ...(u ? { unit: u, unitWords: UNIT_WORDS[u] ?? u } : {}) });
  if (!u) return [value];
  const w = UNIT_WORDS[u] ?? u;
  return [value, /^[%×]/.test(w) ? w : ` ${w}`];
}

function choiceOf(b: Builder, src: string, v: SyntaxNode, choices: { value: string; label: string }[], label: string): Part[] {
  const t = textOf(src, v);
  const all = choices.some((c) => c.value === t) ? choices : [...choices, { value: t, label: t }];
  return [b.value({ kind: "choice", from: v.from, to: v.to, label, choices: all })];
}

function callLiteral(b: Builder, src: string, n: SyntaxNode | null, label: string): Part[] {
  if (!n) return [];
  const s = child(n, "StringLiteral");
  if (s) return ["“", b.value({ kind: "text", from: s.from + 1, to: s.to - 1, label, esc: "css", quote: textOf(src, s)[0] }), "”"];
  const p = child(n, "ParenthesizedContent");
  if (p) return ["“", b.value({ kind: "text", from: p.from, to: p.to, label, esc: "plain" }), "”"];
  if (n.name === "StringLiteral") return ["“", b.value({ kind: "text", from: n.from + 1, to: n.to - 1, label, esc: "css", quote: textOf(src, n)[0] }), "”"];
  return [{ code: textOf(src, n) }];
}

/** "Changes animate over [0.3] seconds, starting and ending slow." One sentence per comma-separated transition. */
function transition(b: Builder, src: string, vals: SyntaxNode[]): Part[] {
  const groups = split(vals);
  const out: Part[] = [];
  for (const [gi, g] of groups.entries()) {
    if (gi > 0) out.push("; and ");
    let times = 0;
    const what: Part[] = [], rest: Part[] = [];
    for (const v of g) {
      const t = textOf(src, v);
      if (v.name === "NumberLiteral" && /m?s$/.test(t)) {
        rest.push(times === 0 ? " over " : ", after waiting ", ...number(b, src, v, times === 0 ? "how long the change takes" : "how long it waits", "s"));
        times += 1;
      } else if (v.name === "ValueName" && EASING.some((e) => e.value === t)) {
        rest.push(", ", ...choiceOf(b, src, v, EASING, "how it speeds up and slows down"));
      } else if (v.name === "ValueName") {
        what.push(t === "all" ? "to anything" : `to ${words(t)}`);
      } else rest.push(" ", ...valuePart(b, src, v, "transition"));
    }
    out.push(...(what.length ? what : ["to anything"]), " animate", ...rest);
  }
  return out;
}

function animation(b: Builder, src: string, vals: SyntaxNode[]): Part[] {
  const out: Part[] = [];
  for (const [gi, g] of split(vals).entries()) {
    if (gi > 0) out.push("; and ");
    let times = 0;
    const name: Part[] = [], rest: Part[] = [];
    for (const v of g) {
      const t = textOf(src, v);
      if (v.name === "NumberLiteral" && /m?s$/.test(t)) {
        rest.push(times === 0 ? " over " : ", after waiting ", ...number(b, src, v, times === 0 ? "how long the animation lasts" : "how long it waits", "s"));
        times += 1;
      } else if (v.name === "NumberLiteral") rest.push(", ", ...number(b, src, v, "times it plays"), " times");
      else if (v.name === "ValueName" && EASING.some((e) => e.value === t)) rest.push(", ", ...choiceOf(b, src, v, EASING, "how it speeds up and slows down"));
      else if (t === "infinite") rest.push(", ", ...choiceOf(b, src, v, [{ value: "infinite", label: "forever" }], "times it plays"));
      else if (CHOICES["animation-direction"].some((c) => c.value === t) && t !== "normal") rest.push(", ", ...choiceOf(b, src, v, CHOICES["animation-direction"], "direction"));
      else if (CHOICES["animation-fill-mode"].some((c) => c.value === t) && t !== "none") rest.push(", and ", ...choiceOf(b, src, v, CHOICES["animation-fill-mode"], "what happens at the end"));
      else if (t === "paused") rest.push(", paused");
      else if (v.name === "ValueName") name.push(`the “${t}” animation`);
      else rest.push(" ", ...valuePart(b, src, v, "animation"));
    }
    out.push("Plays ", ...(name.length ? name : ["an animation"]), ...rest);
  }
  return out;
}

function transform(b: Builder, src: string, vals: SyntaxNode[]): Part[] {
  const out: Part[] = [];
  for (const [i, v] of vals.entries()) {
    if (i > 0) out.push(", then ");
    if (v.name !== "CallExpression") { out.push(...valuePart(b, src, v, "transform")); continue; }
    const fn = textOf(src, child(v, "Callee"));
    const args = kids(child(v, "ArgList")).filter((k) => !["(", ")", ","].includes(k.name));
    const a = (i2: number, label: string) => args[i2] ? valuePart(b, src, args[i2], label) : [];
    switch (fn) {
      case "rotate": case "rotateZ": out.push("turned ", ...a(0, "how far it turns")); break;
      case "rotateX": out.push("tipped forward ", ...a(0, "how far it tips")); break;
      case "rotateY": out.push("turned sideways ", ...a(0, "how far it turns")); break;
      case "scale": out.push("sized to ", ...a(0, "size"), args[1] ? " across and " : "×", ...(args[1] ? [...a(1, "height"), " down"] : [])); break;
      case "scaleX": out.push("stretched across to ", ...a(0, "width"), "×"); break;
      case "scaleY": out.push("stretched down to ", ...a(0, "height"), "×"); break;
      case "translate": out.push("moved ", ...a(0, "across"), " across", ...(args[1] ? [" and ", ...a(1, "down"), " down"] : [])); break;
      case "translateX": out.push("moved ", ...a(0, "across"), " across"); break;
      case "translateY": out.push("moved ", ...a(0, "down"), " down"); break;
      case "skew": case "skewX": out.push("slanted ", ...a(0, "slant")); break;
      default: out.push(...valuePart(b, src, v, "transform"));
    }
  }
  return out;
}

const SIDES: Record<number, string[]> = {
  1: ["on every side"], 2: ["on top and bottom", "on the sides"], 3: ["on top", "on the sides", "at the bottom"], 4: ["on top", "on the right", "at the bottom", "on the left"],
};

function box(b: Builder, src: string, vals: SyntaxNode[], label: string, prop: string): Part[] {
  const sides = SIDES[vals.length];
  if (!sides) return [`${label}: `, ...values(b, src, vals, prop)];
  const out: Part[] = [`${label}: `];
  for (const [i, v] of vals.entries()) {
    if (i > 0) out.push(i === vals.length - 1 ? " and " : ", ");
    out.push(...valuePart(b, src, v, `${words(prop)} ${sides[i]}`), ` ${sides[i]}`);
  }
  return out;
}

/** "[0] across, [2] down, blurred by [4], in [colour]", one per comma. */
function shadow(b: Builder, src: string, vals: SyntaxNode[]): Part[] {
  const out: Part[] = [];
  const names = ["across", "down", "blurred by", "spread by"];
  for (const [gi, g] of split(vals).entries()) {
    if (gi > 0) out.push("; and ");
    let n = 0;
    const bits: Part[][] = [];
    for (const v of g) {
      const t = textOf(src, v);
      if (v.name === "NumberLiteral" && n < 4) {
        const nm = names[n++];
        const num = number(b, src, v, `shadow ${nm}`);
        bits.push(nm === "across" || nm === "down" ? [...num, ` ${nm}`] : [`${nm} `, ...num]);
      } else if (t === "inset") bits.push(["inside"]);
      else if (t === "none") bits.push(["none"]);
      else bits.push(["in ", ...valuePart(b, src, v, "shadow colour")]);
    }
    bits.forEach((bit, i) => out.push(...(i ? [", "] : []), ...bit));
  }
  return out;
}

function split(vals: SyntaxNode[]): SyntaxNode[][] {
  const groups: SyntaxNode[][] = [[]];
  for (const v of vals) { if (v.name === ",") groups.push([]); else groups[groups.length - 1].push(v); }
  return groups.filter((g) => g.length);
}

