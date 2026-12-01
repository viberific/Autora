/**
 * Panacea's document engine: the model a document surface is made of, and everything done to it.
 *
 * A document is a ProseMirror document (a typed tree: blocks holding text carrying marks) in Panacea's own schema.
 * ProseMirror's model, state and transform packages touch no DOM, so the server and the page run this same code: a
 * change the person makes with a panel and one the agent makes with a tool are the same operation on the same tree.
 *
 * What panels see of it is a set of parameters read off the selection (`paramsFromState`): bold lights up when the
 * caret is in bold, the style says heading when it is in one. Setting one applies it to what is selected
 * (`applyParam`). That is the "controls follow the work" half of Panacea's engine (docs/PANACEA-ENGINE.md).
 *
 * Every block has an id, so the agent can address a paragraph rather than count to it. Shared by the server and the
 * page, so written without DOM or Node types.
 */
import { Fragment, Mark, Node as PMNode, Schema, type Attrs, type MarkType, type NodeSpec, type NodeType } from "prosemirror-model";
import { EditorState, Plugin, Selection, TextSelection, type Command, type Transaction } from "prosemirror-state";
import { lift, setBlockType, wrapIn } from "prosemirror-commands";
import { liftListItem, wrapInList } from "prosemirror-schema-list";
import type { Value } from "./atoms";
import type { ParamSpec } from "./surfaces";

// ------------------------------------------------------------------ the shape --

/** Who writes the words. In `guide` the agent formats and structures but writes none; in `agent` it writes, and it is undoable. */
export type DocMode = "guide" | "agent";

/**
 * A wording Autora proposes and the person accepts or waves away (a "ghost" edit): a rewording of one block, or removing it, with
 * the reason. It changes nothing until accepted, and accepting is the person's own edit. It is a rewording of what is there, never
 * new writing: no suggestion adds a block, and a reworded block is not much longer than the original (`suggestionProblem`).
 */
export interface Suggestion {
  id: string;
  block: string;
  kind: "replace" | "delete";
  /** The new words (replace). */
  text?: string;
  /** The block's words when this was suggested: a suggestion about words that have since changed is stale and not applied. */
  was: string;
  reason: string;
  at: number;
}

export const MAX_SUGGESTIONS = 20;

/** Why a suggestion cannot be made, or null. A rewording is about as long as what it rewords; new writing is not a suggestion. */
export function suggestionProblem(was: string, kind: string, text: unknown, reason: unknown): string | null {
  if (kind !== "replace" && kind !== "delete") return "A suggestion rewords a block (text) or proposes removing it (remove: true); it cannot add one.";
  if (typeof reason !== "string" || reason.trim().length < 3 || reason.length > 200) return "Give the reason, in a few words (up to 200 characters): the person decides by it.";
  if (kind === "replace") {
    if (typeof text !== "string" || !text.trim()) return "A rewording needs `text`: the block's words as you would have them.";
    if (text.length > Math.max(160, Math.round(was.length * 1.5))) return "That is more than a rewording: a suggestion is about as long as the block it rewords. Say what is weak in a comment-sized reason instead, and let them write it.";
    if (text === was) return "That is what it already says.";
  }
  return null;
}

/** A document surface's state: the tree as JSON, where the person's caret was, and who writes. */
export interface DocState {
  json: unknown;
  sel?: { anchor: number; head: number };
  /** With a caret and nothing selected, the marks the next typed text takes (Bold pressed, say); present only while set. */
  marks?: unknown[];
  mode: DocMode;
  /** Wordings Autora has proposed and the person has not yet answered. */
  suggestions?: Suggestion[];
}

const DOC_FONTS = ["Inter", "Georgia", "Source Serif", "IBM Plex Sans", "JetBrains Mono"];
const BLOCK_STYLES = ["paragraph", "h1", "h2", "h3", "quote", "code"] as const;
const ALIGNS = ["left", "center", "right", "justify"] as const;
const LISTS = ["none", "bullets", "numbers"] as const;
const DEFAULT_INK = "#1c1c1f";
/** A document larger than this (as JSON) is refused: the canvas travels whole to the server and back. */
const MAX_JSON = 1_500_000;
const WORDS_PER_MINUTE = 230;

const blockAttrs = { id: { default: "" }, align: { default: "left" } };
const idOnly = { id: { default: "" } };
const align = (a: unknown) => (a && a !== "left" ? `text-align:${String(a)}` : undefined);
/** What a pasted element offers, typed without the DOM so the server can compile this file. */
type Pasted = { style?: { textAlign?: string }; getAttribute?: (name: string) => string | null };

const nodes: Record<string, NodeSpec> = {
  doc: { content: "block+", attrs: { font: { default: DOC_FONTS[0] }, size: { default: 11 }, leading: { default: 1.5 } } },
  paragraph: {
    group: "block", content: "inline*", attrs: blockAttrs,
    parseDOM: [{ tag: "p", getAttrs: (d) => ({ align: (d as Pasted).style?.textAlign || "left" }) }],
    toDOM: (n) => ["p", { "data-id": n.attrs.id, style: align(n.attrs.align) }, 0],
  },
  heading: {
    group: "block", content: "inline*", defining: true, attrs: { ...blockAttrs, level: { default: 1 } },
    parseDOM: [1, 2, 3, 4, 5, 6].map((level) => ({ tag: `h${level}`, getAttrs: () => ({ level }) })),
    toDOM: (n) => [`h${n.attrs.level}`, { "data-id": n.attrs.id, style: align(n.attrs.align) }, 0],
  },
  blockquote: {
    group: "block", content: "block+", defining: true, attrs: idOnly,
    parseDOM: [{ tag: "blockquote" }], toDOM: (n) => ["blockquote", { "data-id": n.attrs.id }, 0],
  },
  code_block: {
    group: "block", content: "text*", marks: "", code: true, defining: true, attrs: idOnly,
    parseDOM: [{ tag: "pre", preserveWhitespace: "full" }], toDOM: (n) => ["pre", { "data-id": n.attrs.id }, ["code", 0]],
  },
  bullet_list: { group: "block", content: "list_item+", attrs: idOnly, parseDOM: [{ tag: "ul" }], toDOM: (n) => ["ul", { "data-id": n.attrs.id }, 0] },
  ordered_list: { group: "block", content: "list_item+", attrs: idOnly, parseDOM: [{ tag: "ol" }], toDOM: (n) => ["ol", { "data-id": n.attrs.id }, 0] },
  list_item: { content: "paragraph block*", defining: true, attrs: idOnly, parseDOM: [{ tag: "li" }], toDOM: (n) => ["li", { "data-id": n.attrs.id }, 0] },
  horizontal_rule: { group: "block", attrs: idOnly, parseDOM: [{ tag: "hr" }], toDOM: (n) => ["hr", { "data-id": n.attrs.id }] },
  text: { group: "inline" },
  hard_break: { group: "inline", inline: true, selectable: false, parseDOM: [{ tag: "br" }], toDOM: () => ["br"] },
};

export const schema = new Schema({
  nodes,
  marks: {
    link: {
      attrs: { href: { default: "" } }, inclusive: false,
      parseDOM: [{ tag: "a[href]", getAttrs: (d) => ({ href: (d as Pasted).getAttribute?.("href") ?? "" }) }],
      toDOM: (m) => ["a", { href: m.attrs.href }, 0],
    },
    em: { parseDOM: [{ tag: "i" }, { tag: "em" }], toDOM: () => ["em", 0] },
    strong: { parseDOM: [{ tag: "b" }, { tag: "strong" }], toDOM: () => ["strong", 0] },
    underline: { parseDOM: [{ tag: "u" }], toDOM: () => ["u", 0] },
    strike: { parseDOM: [{ tag: "s" }, { tag: "del" }], toDOM: () => ["s", 0] },
    code: { parseDOM: [{ tag: "code" }], toDOM: () => ["code", 0] },
    ink: { attrs: { color: { default: DEFAULT_INK } }, toDOM: (m) => ["span", { style: `color:${m.attrs.color}` }, 0] },
  },
});

const T = schema.nodes as Record<string, NodeType>;
const M = schema.marks as Record<string, MarkType>;

// ------------------------------------------------------------------------ ids --

let counter = 0;
/** An id for a block: short, and not going to repeat in a document. */
function newId(): string {
  counter = (counter + 1) % 46656;
  return `b${Date.now().toString(36).slice(-4)}${counter.toString(36).padStart(2, "0")}${Math.floor(Math.random() * 36).toString(36)}`;
}

/** A transaction giving an id to every block that has none (or shares one), or null when they all have. */
function ensureIds(state: EditorState): Transaction | null {
  const seen = new Set<string>();
  const fixes: Array<{ pos: number; attrs: Attrs }> = [];
  state.doc.descendants((node, pos) => {
    if (!node.type.spec.attrs || !("id" in node.type.spec.attrs)) return;
    const id = String(node.attrs.id ?? "");
    if (id && !seen.has(id)) { seen.add(id); return; }
    const fresh = newId();
    seen.add(fresh);
    fixes.push({ pos, attrs: { ...node.attrs, id: fresh } });
  });
  if (!fixes.length) return null;
  const tr = state.tr;
  for (const f of fixes) tr.setNodeMarkup(f.pos, undefined, f.attrs);
  return tr;
}

/** The plugin the editing view runs, so a block the person makes (Enter, a paste) gets its id. */
export const idPlugin = new Plugin({ appendTransaction: (trs, _old, state) => (trs.some((t) => t.docChanged) ? ensureIds(state) : null) });

// ------------------------------------------------------------------- building --

const p = (content?: Fragment | PMNode[], attrs: Attrs = {}) => T.paragraph!.create(attrs, content);

/** A link a document may hold: the web, mail or a phone number, never script. */
export function safeHref(href: string): boolean {
  return /^(https?:\/\/|mailto:|tel:)\S+$/i.test(href.trim());
}

/**
 * Inline text with the marks of `**bold**`, `*italic*`, `~~struck~~`, `` `code` `` and `[a link](https://…)` read, as nodes.
 * The marks of the text around a link (bold link text) are kept on it.
 */
function inline(text: string, marks: readonly Mark[] = []): PMNode[] {
  const out: PMNode[] = [];
  const re = /(\[[^\]\n]+\]\([^)\s]+\)|\*\*[^*]+\*\*|~~[^~]+~~|\*[^*\s][^*]*\*|`[^`]+`)/g;
  let last = 0;
  const plain = (s: string) => { if (s) out.push(schema.text(s, marks)); };
  const add = (mark: Mark) => [...marks.filter((m) => m.type !== mark.type), mark];
  for (const m of text.matchAll(re)) {
    plain(text.slice(last, m.index));
    const tok = m[0];
    if (tok.startsWith("[")) {
      const link = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(tok)!;
      if (safeHref(link[2]!)) out.push(...inline(link[1]!, add(M.link!.create({ href: link[2] }))));
      else out.push(...inline(link[1]!, marks));
    }
    else if (tok.startsWith("**")) out.push(...inline(tok.slice(2, -2), add(M.strong!.create())));
    else if (tok.startsWith("~~")) out.push(...inline(tok.slice(2, -2), add(M.strike!.create())));
    else if (tok.startsWith("`")) out.push(schema.text(tok.slice(1, -1), add(M.code!.create())));
    else out.push(...inline(tok.slice(1, -1), add(M.em!.create())));
    last = (m.index ?? 0) + tok.length;
  }
  plain(text.slice(last));
  return out;
}

/** Blocks from text: headings (#), bullets (- * +), numbers (1.), quotes (>), fenced code, and paragraphs between blank lines. */
function blocksFromText(text: string): PMNode[] {
  const out: PMNode[] = [];
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  let para: string[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  const flushPara = () => { if (para.length) out.push(p(inline(para.join(" ")))); para = []; };
  const flushList = () => {
    if (!list) return;
    out.push(T[list.ordered ? "ordered_list" : "bullet_list"]!.create(null, list.items.map((t) => T.list_item!.create(null, p(inline(t))))));
    list = null;
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (/^```/.test(line)) {
      flushPara(); flushList();
      const code: string[] = [];
      for (i++; i < lines.length && !/^```/.test(lines[i]!); i++) code.push(lines[i]!);
      out.push(T.code_block!.create(null, code.length ? schema.text(code.join("\n")) : undefined));
      continue;
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    const bullet = /^\s*[-*+]\s+(.*)$/.exec(line);
    const number = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    const quote = /^>\s?(.*)$/.exec(line);
    if (heading) { flushPara(); flushList(); out.push(T.heading!.create({ level: Math.min(3, heading[1]!.length) }, inline(heading[2]!.trim()))); }
    else if (/^\s*(-{3,}|_{3,}|\*{3,})\s*$/.test(line)) { flushPara(); flushList(); out.push(T.horizontal_rule!.create()); }
    else if (bullet || number) {
      flushPara();
      const ordered = !bullet;
      if (list && list.ordered !== ordered) flushList();
      list ??= { ordered, items: [] };
      list.items.push((bullet ?? number)![1]!.trim());
    }
    else if (quote) { flushPara(); flushList(); out.push(T.blockquote!.create(null, p(inline(quote[1]!)))); }
    else if (!line.trim()) { flushPara(); flushList(); }
    else { flushList(); para.push(line.trim()); }
  }
  flushPara(); flushList();
  return out;
}

const withIds = (state: EditorState): EditorState => {
  const tr = ensureIds(state);
  return tr ? state.apply(tr) : state;
};

/** The state a document surface holds: a tree and a selection, with every block given an id. */
function build(doc: PMNode, sel?: DocState["sel"], marks?: unknown[]): EditorState {
  const state = EditorState.create({ doc });
  const placed = withIds(sel ? state.apply(state.tr.setSelection(clampSelection(doc, sel))) : state);
  // Set last: a step (the ids above) clears them.
  return marks && placed.selection.empty ? placed.apply(placed.tr.setStoredMarks(marks.map((m) => Mark.fromJSON(schema, m)))) : placed;
}

function clampSelection(doc: PMNode, sel: { anchor: number; head: number }): Selection {
  const at = (n: number) => doc.resolve(Math.max(0, Math.min(doc.content.size, Math.floor(n))));
  return TextSelection.between(at(sel.anchor), at(sel.head));
}

/** A new document, blank or from text; the agent's tool and a dropped `.md` or `.txt` use it. */
export function createDoc(text = "", mode: DocMode = "guide"): DocState {
  const blocks = text.trim() ? blocksFromText(text) : [];
  const doc = T.doc!.create(null, blocks.length ? blocks : [p()]);
  return docStateOf(build(doc), mode);
}

/** The surface's state read back from anywhere (disk, the page), checked and repaired; null when it is not a document. */
export function readDocState(raw: unknown): DocState | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  try {
    if (JSON.stringify(r.json ?? null).length > MAX_JSON) return null;
    const doc = PMNode.fromJSON(schema, r.json);
    doc.check();
    const sel = r.sel && typeof r.sel === "object" ? (r.sel as Record<string, unknown>) : null;
    const anchor = sel && Number.isFinite(sel.anchor) ? Number(sel.anchor) : undefined;
    const head = sel && Number.isFinite(sel.head) ? Number(sel.head) : undefined;
    const marks = Array.isArray(r.marks) ? r.marks.slice(0, 8) : undefined;
    marks?.forEach((m) => Mark.fromJSON(schema, m));
    const suggestions = readSuggestions(r.suggestions);
    return docStateOf(build(doc, anchor !== undefined && head !== undefined ? { anchor, head } : undefined, marks), r.mode === "agent" ? "agent" : "guide", suggestions);
  } catch {
    return null;
  }
}

export function stateOf(d: DocState): EditorState {
  return build(PMNode.fromJSON(schema, d.json), d.sel, d.marks);
}

/** Suggestions as they arrive from disk or the page: only well-formed ones, at most the limit. */
function readSuggestions(raw: unknown): Suggestion[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const ok = raw
    .filter((x): x is Suggestion => !!x && typeof x === "object" && typeof (x as Suggestion).id === "string" && typeof (x as Suggestion).block === "string" && ((x as Suggestion).kind === "replace" || (x as Suggestion).kind === "delete") && typeof (x as Suggestion).was === "string" && typeof (x as Suggestion).reason === "string")
    .map((x) => ({ id: x.id.slice(0, 40), block: x.block.slice(0, 40), kind: x.kind, ...(typeof x.text === "string" ? { text: x.text.slice(0, 4000) } : {}), was: x.was.slice(0, 4000), reason: x.reason.slice(0, 200), at: Number(x.at) || 0 }))
    .slice(0, MAX_SUGGESTIONS);
  return ok.length ? ok : undefined;
}

export function docStateOf(state: EditorState, mode: DocMode, suggestions?: Suggestion[]): DocState {
  return {
    json: state.doc.toJSON(),
    sel: { anchor: state.selection.anchor, head: state.selection.head },
    ...(state.storedMarks ? { marks: state.storedMarks.map((m) => m.toJSON()) } : {}),
    mode,
    ...(suggestions?.length ? { suggestions } : {}),
  };
}

// -------------------------------------------------------------------- reading --

export function plainText(doc: PMNode): string {
  return doc.textBetween(0, doc.content.size, "\n\n", "\n");
}

export function wordCount(doc: PMNode): number {
  return plainText(doc).split(/\s+/).filter(Boolean).length;
}

/** What a block is called to the agent. */
function labelOf(node: PMNode, pos: number, doc: PMNode): string {
  if (node.type === T.heading) return `h${Math.min(3, node.attrs.level as number)}`;
  if (node.type === T.code_block) return "code";
  const $ = doc.resolve(pos);
  for (let d = $.depth; d > 0; d--) {
    const t = $.node(d).type;
    if (t === T.bullet_list) return "bullet";
    if (t === T.ordered_list) return "number";
    if (t === T.blockquote) return "quote";
  }
  return "p";
}

interface BlockInfo {
  id: string;
  kind: string;
  /** Its words, plain. */
  text: string;
  /** Its words with their marks as Markdown: what the agent reads, so a rewrite it sends back keeps them. */
  md: string;
}

/** Every block that holds text, in order, with the id the agent addresses it by. */
export function blocksOf(doc: PMNode): BlockInfo[] {
  const out: BlockInfo[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return;
    out.push({ id: String(node.attrs.id ?? ""), kind: labelOf(node, pos, doc), text: node.textContent, md: inlineMd(node) });
  });
  return out;
}

/** Where a text block's words are (start and end inside it), by its id; null when it is not there. */
export function blockRange(doc: PMNode, id: string): { from: number; to: number } | null {
  let out: { from: number; to: number } | null = null;
  doc.descendants((node, pos) => {
    if (out) return false;
    if (node.isTextblock && String(node.attrs.id ?? "") === id) { out = { from: pos + 1, to: pos + 1 + node.content.size }; return false; }
    return true;
  });
  return out;
}

/**
 * Where the person is in the document, for the agent: the block their caret is in, and the words they have selected (so
 * "make this bold" can be done to those words with format and match). Null when there is nothing to say.
 */
export function selectionNote(state: EditorState): string | null {
  const { $from, from, to, empty } = state.selection;
  const block = $from.parent.isTextblock && $from.parent.attrs.id ? String($from.parent.attrs.id) : "";
  if (empty) return block ? `The person's caret is in [${block}].` : null;
  const words = state.doc.textBetween(from, to, " / ", " ").trim();
  if (!words) return null;
  const shown = words.length > 300 ? `${words.slice(0, 297)}…` : words;
  return `The person has selected ${JSON.stringify(shown)}${block ? `, starting in [${block}]` : ""}: "this" means those words (format them with match, or panacea_set "@doc.bold" applies to their selection).`;
}

/** The headings, in order: the outline. */
export function outlineOf(doc: PMNode): Array<{ id: string; level: number; text: string }> {
  const out: Array<{ id: string; level: number; text: string }> = [];
  doc.descendants((node) => {
    if (node.type === T.heading) out.push({ id: String(node.attrs.id), level: Math.min(3, node.attrs.level as number), text: node.textContent });
  });
  return out;
}

/** A block's words as Markdown: bold, italic, struck, code and links written the way `inline` reads them back. */
function inlineMd(node: PMNode): string {
  if (node.type === T.code_block) return node.textContent;
  let s = "";
  node.forEach((child) => {
    let t = child.text ?? (child.type === T.hard_break ? "  \n" : "");
    if (child.marks.some((m) => m.type === M.code)) t = `\`${t}\``;
    if (child.marks.some((m) => m.type === M.strike)) t = `~~${t}~~`;
    if (child.marks.some((m) => m.type === M.strong)) t = `**${t}**`;
    if (child.marks.some((m) => m.type === M.em)) t = `*${t}*`;
    const link = child.marks.find((m) => m.type === M.link);
    if (link) t = `[${t}](${String(link.attrs.href)})`;
    s += t;
  });
  return s;
}

/** The document as Markdown. */
export function toMarkdown(doc: PMNode): string {
  const block = (node: PMNode, prefix = ""): string[] => {
    if (node.type === T.heading) return [`${"#".repeat(node.attrs.level as number)} ${inlineMd(node)}`];
    if (node.type === T.paragraph) return [prefix + inlineMd(node)];
    if (node.type === T.code_block) return ["```", node.textContent, "```"];
    if (node.type === T.horizontal_rule) return ["---"];
    if (node.type === T.blockquote) { const lines: string[] = []; node.forEach((c) => lines.push(...block(c).map((l) => `> ${l}`))); return lines; }
    if (node.type === T.bullet_list || node.type === T.ordered_list) {
      const lines: string[] = [];
      let n = 1;
      node.forEach((item) => {
        const mark = node.type === T.bullet_list ? "- " : `${n++}. `;
        item.forEach((c, _o, i) => lines.push(...block(c, i === 0 ? mark : "  ")));
      });
      return lines;
    }
    return [];
  };
  const parts: string[] = [];
  doc.forEach((n) => parts.push(block(n).join("\n")));
  return parts.join("\n\n");
}

// ----------------------------------------------------------------- parameters --

const choice = (name: string, label: string, options: readonly string[], def: string, extra: Partial<ParamSpec> = {}): ParamSpec =>
  ({ name, kind: "choice", label, options: [...options], default: def, ...extra });
const flag = (name: string, label: string): ParamSpec => ({ name, kind: "bool", label, default: false });

/** What a document surface lets a control change. The first group follows the selection; then the whole document; then what is only read off it. */
export const DOC_PARAMS: ParamSpec[] = [
  choice("block", "Style", BLOCK_STYLES, "paragraph"),
  choice("align", "Align", ALIGNS, "left"),
  flag("bold", "Bold"), flag("italic", "Italic"), flag("underline", "Underline"), flag("strike", "Strikethrough"), flag("code", "Code"),
  choice("list", "List", LISTS, "none"),
  { name: "ink", kind: "color", label: "Text colour", default: DEFAULT_INK },
  choice("font", "Font", DOC_FONTS, DOC_FONTS[0]!),
  { name: "size", kind: "number", label: "Size", min: 8, max: 32, step: 1, unit: "pt", default: 11 },
  { name: "leading", kind: "number", label: "Line height", min: 1, max: 2.5, step: 0.05, default: 1.5 },
  { name: "words", kind: "number", label: "Words", default: 0, derived: true },
  { name: "characters", kind: "number", label: "Characters", default: 0, derived: true },
  { name: "minutes", kind: "number", label: "Minutes to read", default: 0, step: 0.1, derived: true },
];

/** Where the selection is: the block holding it, whether that is in a quote, and the innermost list around it. */
function whereIs(state: EditorState): { parent: PMNode; quote: boolean; list: (typeof LISTS)[number]; listDepth: number } {
  const { $from } = state.selection;
  let quote = false;
  let list: (typeof LISTS)[number] = "none";
  let listDepth = 0;
  for (let d = $from.depth; d > 0; d--) {
    const t = $from.node(d).type;
    if (t === T.blockquote) quote = true;
    if (list === "none" && (t === T.bullet_list || t === T.ordered_list)) { list = t === T.bullet_list ? "bullets" : "numbers"; listDepth = d; }
  }
  return { parent: $from.parent, quote, list, listDepth };
}

function marksHere(state: EditorState, type: MarkType): { on: boolean; attrs?: Attrs } {
  const { from, to, empty, $from } = state.selection;
  if (empty) {
    const m = (state.storedMarks ?? $from.marks()).find((x) => x.type === type);
    return { on: !!m, attrs: m?.attrs };
  }
  // On only when every piece of text selected carries it: partly bold is not bold, and pressing Bold makes all of it bold.
  let found: Attrs | undefined;
  let all = true;
  let any = false;
  state.doc.nodesBetween(from, to, (node) => {
    if (!node.isText) return;
    any = true;
    const m = node.marks.find((x) => x.type === type);
    if (!m) all = false;
    else found ??= m.attrs;
  });
  return { on: any && all, attrs: found };
}

/** The parameters at the selection: what the panels show. */
export function paramsFromState(state: EditorState): Record<string, Value> {
  const { parent, quote, list } = whereIs(state);
  const block = parent.type === T.heading ? `h${Math.min(3, parent.attrs.level as number)}` : parent.type === T.code_block ? "code" : quote ? "quote" : "paragraph";
  const words = wordCount(state.doc);
  const characters = plainText(state.doc).length;
  const ink = marksHere(state, M.ink!);
  return {
    block,
    align: (ALIGNS as readonly string[]).includes(parent.attrs.align as string) ? (parent.attrs.align as string) : "left",
    bold: marksHere(state, M.strong!).on,
    italic: marksHere(state, M.em!).on,
    underline: marksHere(state, M.underline!).on,
    strike: marksHere(state, M.strike!).on,
    code: marksHere(state, M.code!).on,
    list,
    ink: ink.on ? String(ink.attrs?.color ?? DEFAULT_INK) : DEFAULT_INK,
    font: String(state.doc.attrs.font),
    size: Number(state.doc.attrs.size),
    leading: Number(state.doc.attrs.leading),
    words,
    characters,
    minutes: Math.round((words / WORDS_PER_MINUTE) * 10) / 10,
  };
}

function run(state: EditorState, cmd: Command): EditorState | null {
  const out: { state: EditorState | null } = { state: null };
  const ok = cmd(state, (tr) => { out.state = state.apply(tr); });
  return ok ? out.state : null;
}

/** Turn a mark on or off over the selection (or, at a caret, for what is typed next). */
function setMark(state: EditorState, type: MarkType, on: boolean, attrs?: Attrs): EditorState {
  const { from, to, empty } = state.selection;
  if (empty) return state.apply(on ? state.tr.addStoredMark(type.create(attrs)) : state.tr.removeStoredMark(type));
  return state.apply(on ? state.tr.addMark(from, to, type.create(attrs)) : state.tr.removeMark(from, to, type));
}

/**
 * Apply a parameter to the selection (or to the whole document, for the font, size and line height). Returns the state
 * after, or null when there is nothing to do or the value is not one it takes.
 */
export function applyParam(state: EditorState, name: string, value: Value): EditorState | null {
  const now = paramsFromState(state)[name];
  switch (name) {
    case "block": {
      if (typeof value !== "string" || !(BLOCK_STYLES as readonly string[]).includes(value) || value === now) return null;
      const here = whereIs(state);
      if (value === "quote") return run(state, wrapIn(T.blockquote!));
      // The block keeps its id (what the agent and the agent's hand address it by) and its alignment.
      const keep = { id: here.parent.attrs.id ?? null, align: here.parent.attrs.align ?? "left" };
      const set = value === "paragraph" ? setBlockType(T.paragraph!, keep) : value === "code" ? setBlockType(T.code_block!, { id: keep.id }) : setBlockType(T.heading!, { ...keep, level: Number(value.slice(1)) });
      // Another style from inside a quote leaves the quote first.
      const base = here.quote && now === "quote" ? run(state, lift) : state;
      return base ? (run(base, set) ?? (base === state ? null : base)) : null;
    }
    case "align": {
      if (typeof value !== "string" || !(ALIGNS as readonly string[]).includes(value) || value === now) return null;
      const { from, to } = state.selection;
      const tr = state.tr;
      state.doc.nodesBetween(from, to, (node, pos) => {
        if (node.type.spec.attrs && "align" in node.type.spec.attrs) tr.setNodeMarkup(pos, undefined, { ...node.attrs, align: value });
      });
      return tr.docChanged ? state.apply(tr) : null;
    }
    case "bold": case "italic": case "underline": case "strike": case "code": {
      if (typeof value !== "boolean" || value === now) return null;
      const type = { bold: M.strong, italic: M.em, underline: M.underline, strike: M.strike, code: M.code }[name]!;
      return setMark(state, type, value);
    }
    case "ink": {
      if (typeof value !== "string" || !/^#[0-9a-f]{6}$/i.test(value) || value.toLowerCase() === String(now).toLowerCase()) return null;
      return setMark(state, M.ink!, value.toLowerCase() !== DEFAULT_INK, { color: value.toLowerCase() });
    }
    case "list": {
      if (typeof value !== "string" || !(LISTS as readonly string[]).includes(value) || value === now) return null;
      const here = whereIs(state);
      if (value === "none") {
        let s: EditorState | null = state;
        // A nested item takes more than one lift to leave every list.
        for (let i = 0; i < 8 && s && paramsFromState(s).list !== "none"; i++) s = run(s, liftListItem(T.list_item!));
        return s && paramsFromState(s).list === "none" ? s : null;
      }
      const type = value === "bullets" ? T.bullet_list! : T.ordered_list!;
      if (here.list !== "none") {
        const pos = state.selection.$from.before(here.listDepth);
        return state.apply(state.tr.setNodeMarkup(pos, type, state.doc.nodeAt(pos)!.attrs));
      }
      return run(state, wrapInList(type));
    }
    case "font": {
      if (typeof value !== "string" || !DOC_FONTS.includes(value) || value === now) return null;
      return state.apply(state.tr.setDocAttribute("font", value));
    }
    case "size": case "leading": {
      const spec = DOC_PARAMS.find((x) => x.name === name)!;
      if (typeof value !== "number" || !Number.isFinite(value)) return null;
      const v = Math.min(spec.max!, Math.max(spec.min!, value));
      return v === now ? null : state.apply(state.tr.setDocAttribute(name, v));
    }
    default:
      return null;
  }
}

// ------------------------------------------------------------ the agent's hands --

function blockPos(doc: PMNode, id: string): { node: PMNode; pos: number } | null {
  let found: { node: PMNode; pos: number } | null = null;
  doc.descendants((node, pos) => {
    if (!found && id && node.attrs?.id === id) found = { node, pos };
    return found ? false : undefined;
  });
  return found;
}

/** What applies to a whole block, so cannot be given to a phrase inside one. */
const WHOLE_BLOCK = new Set(["block", "align", "list"]);
const INLINE = new Set(["bold", "italic", "underline", "strike", "code", "ink", "link"]);

/** Where `phrase` occurs in a block of text, as document positions; it may cross marks but not leave the block. */
function phraseRanges(node: PMNode, start: number, phrase: string): Array<{ from: number; to: number }> {
  const text = node.textContent;
  const out: Array<{ from: number; to: number }> = [];
  if (!phrase || node.childCount === 0) return out;
  // Inline nodes other than text (a line break) count one position and no characters: map characters to positions.
  const posOf: number[] = [];
  let pos = start;
  node.forEach((child) => {
    if (child.isText) for (let i = 0; i < child.text!.length; i++) posOf.push(pos + i);
    pos += child.nodeSize;
  });
  posOf.push(pos);
  for (let i = text.indexOf(phrase); i >= 0; i = text.indexOf(phrase, i + phrase.length)) out.push({ from: posOf[i]!, to: posOf[i + phrase.length - 1]! + 1 });
  return out;
}

/**
 * Select the text of one block (or each place `phrase` occurs in it), apply a parameter to it, and put the person's
 * selection back. A value it already has is no change and no error. `link` (an address, or "" to take it off) is the
 * agent's only: no panel sets one.
 */
export function formatBlock(state: EditorState, id: string, name: string, value: Value, phrase?: string): EditorState | string {
  const hit = blockPos(state.doc, id);
  if (!hit) return `There is no block ${id}.`;
  const start = hit.pos + 1;
  const end = hit.pos + hit.node.nodeSize - 1;
  if (phrase !== undefined && WHOLE_BLOCK.has(name)) return `${name} applies to the whole block ${id}: leave out \`match\`.`;
  if (phrase !== undefined && !INLINE.has(name)) return `${name} cannot be set on a phrase.`;
  if ((phrase !== undefined || name === "link") && !hit.node.isTextblock) return `${id} is not a block of text.`;
  const ranges = phrase !== undefined ? phraseRanges(hit.node, start, phrase) : [{ from: start, to: Math.max(start, end) }];
  if (!ranges.length) return `"${phrase}" is not in ${id}${phrase ? "" : " (match is the words to format)"}. Its words are: ${JSON.stringify(hit.node.textContent.slice(0, 200))}.`;
  let next = state;
  if (name === "link") {
    if (typeof value !== "string" || (value.trim() !== "" && !safeHref(value))) return `A link is an address starting https://, http://, mailto: or tel: ("" takes one off), not ${JSON.stringify(value)}.`;
    const tr = state.tr;
    for (const r of ranges) {
      if (value.trim()) tr.addMark(r.from, r.to, M.link!.create({ href: value.trim() }));
      else tr.removeMark(r.from, r.to, M.link!);
    }
    next = state.apply(tr);
  } else {
    for (const r of ranges) {
      const selected = next.apply(next.tr.setSelection(TextSelection.between(next.doc.resolve(r.from), next.doc.resolve(r.to))));
      const applied = applyParam(selected, name, value);
      if (applied) { next = applied; continue; }
      // Nothing to do because it already is so: that is not a mistake to report.
      const now = paramsFromState(selected)[name];
      if (now === undefined || DOC_PARAMS.find((p) => p.name === name)?.derived || JSON.stringify(now).toLowerCase() !== JSON.stringify(value).toLowerCase()) {
        return `${name} cannot be set to ${JSON.stringify(value)} on ${id}.`;
      }
    }
  }
  return withIds(next.apply(next.tr.setSelection(clampSelection(next.doc, { anchor: state.selection.anchor, head: state.selection.head }))));
}

/**
 * The stretch of the document a block moves as: a heading with its section (up to the next heading as high or higher),
 * an item of a list on its own, or the top-level block holding it.
 */
function unitOf(doc: PMNode, id: string): { from: number; to: number; item: boolean; section: boolean; listPos?: number } | null {
  const hit = blockPos(doc, id);
  if (!hit) return null;
  const $ = doc.resolve(hit.pos);
  if ($.depth >= 2 && $.parent.type === T.list_item && $.index() === 0) {
    const list = $.node($.depth - 1);
    if (list.childCount > 1) return { from: $.before($.depth), to: $.after($.depth), item: true, section: false, listPos: $.before($.depth - 1) };
    return { from: $.before($.depth - 1), to: $.after($.depth - 1), item: false, section: false };
  }
  const top = $.depth === 0 ? hit.pos : $.before(1);
  const node = doc.nodeAt(top)!;
  if (node.type === T.heading) {
    const level = node.attrs.level as number;
    let to = top + node.nodeSize;
    for (let i = doc.resolve(top).index(0) + 1; i < doc.childCount; i++) {
      const next = doc.child(i);
      if (next.type === T.heading && (next.attrs.level as number) <= level) break;
      to += next.nodeSize;
    }
    return { from: top, to, item: false, section: true };
  }
  return { from: top, to: top + node.nodeSize, item: false, section: false };
}

/**
 * Move a block to just after or before another, changing no words (so it is structure, allowed whoever writes). A heading
 * takes its section with it, and after a heading it goes after that heading's section; an item of a list moves within
 * its list, or out of it as a list of its own. The moved blocks keep their ids.
 */
export function moveBlock(state: EditorState, id: string, where: { after?: string; before?: string }): EditorState | string {
  const target = where.after ?? where.before;
  if (!target || (where.after && where.before)) return "Say where it goes: `after` or `before` a block id (one of them).";
  const doc = state.doc;
  const unit = unitOf(doc, id);
  if (!unit) return `There is no block ${id}.`;
  const dest = unitOf(doc, target);
  if (!dest) return `There is no block ${target}.`;
  let at: number;
  let content = doc.slice(unit.from, unit.to).content;
  if (unit.item && dest.item && dest.listPos === unit.listPos) at = where.after ? dest.to : dest.from;
  else {
    // A section or a block goes between top-level blocks: after a heading means after what it heads only when a section moves.
    const destHit = blockPos(doc, target)!;
    const $d = doc.resolve(destHit.pos);
    const top = $d.depth === 0 ? destHit.pos : $d.before(1);
    const topNode = doc.nodeAt(top)!;
    at = where.before ? (dest.section ? dest.from : top) : dest.section && unit.section ? dest.to : top + topNode.nodeSize;
    if (unit.item) {
      const list = doc.nodeAt(unit.listPos!)!;
      content = Fragment.from(list.type.create(null, content));
    }
  }
  if (at > unit.from && at < unit.to) return `${id} cannot move into itself: ${target} is part of what moves with it.`;
  if (at === unit.from || at === unit.to) return state;
  const tr = state.tr.delete(unit.from, unit.to);
  tr.insert(tr.mapping.map(at), content);
  return withIds(state.apply(tr));
}

/** Replace the words of a text block (Markdown marks read). Marks on the old words go with them. */
export function replaceBlockText(state: EditorState, id: string, text: string): EditorState | string {
  const hit = blockPos(state.doc, id);
  if (!hit) return `There is no block ${id}.`;
  if (!hit.node.isTextblock) return `${id} is not a block of text.`;
  const from = hit.pos + 1;
  const to = hit.pos + hit.node.nodeSize - 1;
  const content = hit.node.type === T.code_block ? (text ? [schema.text(text)] : []) : inline(text.replace(/\n+/g, " "));
  return state.apply(state.tr.replaceWith(from, to, content));
}

/** Insert Markdown as blocks at the top level, after the block holding `afterId` (or at the start when null). */
export function insertBlocks(state: EditorState, afterId: string | null, markdown: string): EditorState | string {
  const blocks = blocksFromText(markdown);
  if (!blocks.length) return "There was nothing to insert.";
  let at = 0;
  if (afterId) {
    const hit = blockPos(state.doc, afterId);
    if (!hit) return `There is no block ${afterId}.`;
    const $ = state.doc.resolve(hit.pos);
    at = $.depth === 0 ? hit.pos + hit.node.nodeSize : $.after(1);
  }
  return withIds(state.apply(state.tr.insert(at, Fragment.from(blocks))));
}

/** Take a block of text away, with the list item or list it leaves empty; a document is never left with nothing in it. */
export function deleteBlock(state: EditorState, id: string): EditorState | string {
  const hit = blockPos(state.doc, id);
  if (!hit) return `There is no block ${id}.`;
  const $ = state.doc.resolve(hit.pos);
  let from = hit.pos;
  let to = hit.pos + hit.node.nodeSize;
  // A list item holding only this block goes whole, and its list with it when it was the last.
  if ($.parent.type === T.list_item && $.parent.childCount === 1) {
    const list = $.node($.depth - 1);
    const itemFrom = $.before($.depth);
    if (list.childCount === 1) { from = $.before($.depth - 1); to = $.after($.depth - 1); }
    else { from = itemFrom; to = $.after($.depth); }
  }
  const tr = state.tr.delete(from, to);
  if (tr.doc.childCount === 0) tr.insert(0, p());
  return withIds(state.apply(tr));
}

/** A block, as the agent reads it. */
export function listing(doc: PMNode, full = false): string {
  return blocksOf(doc).map((b) => `[${b.id}] ${b.kind} ${JSON.stringify(full || b.md.length <= 140 ? b.md : `${b.md.slice(0, 137)}…`)}`).join("\n");
}
