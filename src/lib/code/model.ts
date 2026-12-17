/**
 * The Code page's translation of a file: the code as English the person can read and change.
 *
 * A file becomes sections (a style rule, a function, a part of the page, a group of settings), each a list of lines in
 * plain English. A line's words can hold values: the numbers, colours, words, switches and choices that are really in
 * the code, each tied to the exact characters it came from. Changing a value rewrites those characters and nothing
 * else (setValue), so an edit on the English side is the same edit a programmer would make by hand.
 *
 * Built by a parser, never by a model: the same file always reads the same way, instantly and for free. The model only
 * adds the one-line "what this part does" over a section (server/codepage.ts), and rewrites a part when the person
 * rewrites its English.
 */

export type ValueKind = "number" | "colour" | "text" | "bool" | "choice";

/** How a text value is written back, so a quote or an angle bracket typed in English stays the person's words. */
export type Escape = "js" | "py" | "json" | "html" | "attr" | "css" | "yaml" | "plain";

export interface Value {
  id: string;
  kind: ValueKind;
  /** The exact characters it came from (for text, inside its quotes). */
  from: number;
  to: number;
  raw: string;
  /** What it is, in English: "corner rounding", "speed". */
  label: string;
  /** A number's unit as written ("px") and in words ("pixels"). */
  unit?: string;
  unitWords?: string;
  choices?: { value: string; label: string }[];
  esc?: Escape;
  /** The quote a text value sits in, so a quote typed in it is escaped. */
  quote?: string;
  /** A secret-looking setting: shown hidden until asked for. */
  secret?: boolean;
  /** Python and YAML spell yes and no their own way. */
  bools?: [string, string];
  /** The unit a length written as a bare 0 takes when it becomes another number (CSS: "0" to "10px"). */
  bare?: string;
}

/** A piece of a line: words, a value, or a bit of code that has no plainer reading. */
export type Part = string | { v: string } | { code: string };

export type LineKind = "say" | "note" | "head";

export interface Line {
  id: string;
  from: number;
  to: number;
  depth: number;
  parts: Part[];
  kind?: LineKind;
}

export interface Section {
  id: string;
  from: number;
  to: number;
  /** The parser's own name for it: "Every “card”", "jump (given player)". */
  title: string;
  /** What kind of thing it is, for its colour: style, page, code, setting, animation, note. */
  kind: SectionKind;
  lines: Line[];
}

export type SectionKind = "style" | "page" | "code" | "setting" | "animation" | "note";

export interface Translation {
  lang: Lang;
  sections: Section[];
  values: Record<string, Value>;
}

export type Lang = "css" | "html" | "js" | "ts" | "jsx" | "tsx" | "python" | "json" | "yaml" | "toml" | "env" | "gdscript" | "text";

/** Collects sections, lines and values while a translator walks a file. */
export class Builder {
  readonly sections: Section[] = [];
  readonly values: Record<string, Value> = {};
  private n = 0;
  private section: Section | null = null;
  constructor(readonly src: string, readonly offset = 0) {}

  open(title: string, kind: SectionKind, from: number, to: number): Section {
    const s: Section = { id: `s${this.sections.length}`, title, kind, from: from + this.offset, to: to + this.offset, lines: [] };
    this.sections.push(s);
    this.section = s;
    return s;
  }

  /** A line in the open section (one is opened for it when none is). */
  line(parts: Part[], from: number, to: number, depth = 0, kind?: LineKind): Line {
    if (!this.section) this.open("The rest", "code", from, to);
    const s = this.section!;
    const l: Line = { id: `${s.id}l${s.lines.length}`, from: from + this.offset, to: to + this.offset, depth, parts: tidy(parts), ...(kind ? { kind } : {}) };
    s.lines.push(l);
    s.from = Math.min(s.from, l.from);
    s.to = Math.max(s.to, l.to);
    return l;
  }

  value(v: Omit<Value, "id" | "from" | "to" | "raw"> & { from: number; to: number }): { v: string } {
    const id = `v${this.offset}_${this.n++}`;
    const from = v.from + this.offset, to = v.to + this.offset;
    this.values[id] = { ...v, id, from, to, raw: this.src.slice(v.from, v.to) };
    return { v: id };
  }

  /** Another builder's work (an embedded style or script), already offset, joined to this one. */
  adopt(t: { sections: Section[]; values: Record<string, Value> }) {
    for (const s of t.sections) {
      const id = `s${this.sections.length}`;
      this.sections.push({ ...s, id, lines: s.lines.map((l, i) => ({ ...l, id: `${id}l${i}` })) });
    }
    Object.assign(this.values, t.values);
    this.section = null;
  }

  close() { this.section = null; }

  /** Parts as plain words, values as they are written, for a section's title. */
  plain(parts: Part[]): string {
    return parts.map((p) => typeof p === "string" ? p : "v" in p ? this.values[p.v]?.raw ?? "" : p.code).join("");
  }

  done(lang: Lang): Translation {
    return { lang, sections: this.sections.filter((s) => s.lines.length > 0), values: this.values };
  }
}

/** Joins neighbouring words and drops empty ones, so a line is as few parts as it can be. */
function tidy(parts: Part[]): Part[] {
  const out: Part[] = [];
  for (const p of parts) {
    if (p === "") continue;
    const last = out[out.length - 1];
    if (typeof p === "string" && typeof last === "string") out[out.length - 1] = last + p;
    else out.push(p);
  }
  if (typeof out[0] === "string") out[0] = out[0].replace(/^\s+/, "");
  return out;
}

// ------------------------------------------------------------------ editing --

/** The characters a value is written as, for what the person chose. Null when it cannot be (not a number). */
function encodeValue(v: Value, input: string): string | null {
  switch (v.kind) {
    case "number": {
      const t = input.trim().replace(/,/g, ".");
      if (!/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(t)) return null;
      // Written the way the code wrote it: ".3" stays without its leading zero when it had none.
      let s = String(Number(t));
      if (/^-?\./.test(v.raw)) s = s.replace(/^(-?)0\./, "$1.");
      if (/^\+/.test(v.raw) && !s.startsWith("-")) s = `+${s}`;
      if (v.bare && !v.unit && Number(s) !== 0) s += v.bare;
      return s;
    }
    case "bool": {
      const yes = /^(true|yes|on|1)$/i.test(input.trim());
      const [t, f] = v.bools ?? ["true", "false"];
      return yes ? t : f;
    }
    case "colour": return colourFor(v.raw, input);
    case "choice": return input;
    case "text": return escapeText(input, v.esc ?? "plain", v);
  }
}

/** The file with one value changed, and how far everything after it moved. */
export function setValue(text: string, v: Value, input: string): { text: string; delta: number } | null {
  const enc = encodeValue(v, input);
  if (enc === null || text.slice(v.from, v.to) !== v.raw) return null;
  return { text: text.slice(0, v.from) + enc + text.slice(v.to), delta: enc.length - (v.to - v.from) };
}

/** What a value says now, for its field: a text's escapes undone, a number as it reads. */
export function shownValue(v: Value): string {
  if (v.kind !== "text") return v.raw;
  switch (v.esc) {
    case "js": case "json": case "py":
      return v.raw.replace(/\\(u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|.)/g, (_, c: string) => {
        if (c[0] === "u" && c.length === 5) return String.fromCharCode(parseInt(c.slice(1), 16));
        if (c[0] === "x" && c.length === 3) return String.fromCharCode(parseInt(c.slice(1), 16));
        return ({ n: "\n", t: "\t", r: "\r", "0": "\0" } as Record<string, string>)[c] ?? c;
      });
    case "html": case "attr":
      return v.raw.replace(/&(lt|gt|amp|quot|#39|apos|nbsp);/g, (_, e: string) => ({ lt: "<", gt: ">", amp: "&", quot: "\"", "#39": "'", apos: "'", nbsp: "\u00a0" } as Record<string, string>)[e]);
    default: return v.raw;
  }
}

function escapeText(s: string, esc: Escape, v: Value): string {
  switch (esc) {
    case "js": case "py": case "json": {
      const q = v.quote ?? "\"";
      let out = s.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/\t/g, "\\t");
      if (q !== "`") out = out.split(q).join(`\\${q}`);
      else out = out.replace(/`/g, "\\`").replace(/\$\{/g, "\\${");
      return out;
    }
    case "html": return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    case "attr": return s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
    case "css": return s.replace(/\\/g, "\\\\").replace(/"/g, "\\\"").replace(/'/g, "\\'");
    case "yaml": return v.quote === "'" ? s.replace(/'/g, "''") : v.quote ? JSON.stringify(s).slice(1, -1) : s;
    default: return s;
  }
}

// ------------------------------------------------------------------ colours --

const NAMED: Record<string, string> = {
  black: "#000000", white: "#ffffff", red: "#ff0000", green: "#008000", blue: "#0000ff", yellow: "#ffff00", orange: "#ffa500",
  purple: "#800080", pink: "#ffc0cb", gray: "#808080", grey: "#808080", silver: "#c0c0c0", navy: "#000080", teal: "#008080",
  maroon: "#800000", olive: "#808000", lime: "#00ff00", aqua: "#00ffff", cyan: "#00ffff", fuchsia: "#ff00ff", magenta: "#ff00ff",
  gold: "#ffd700", brown: "#a52a2a", coral: "#ff7f50", crimson: "#dc143c", indigo: "#4b0082", violet: "#ee82ee", tomato: "#ff6347",
  salmon: "#fa8072", khaki: "#f0e68c", beige: "#f5f5dc", ivory: "#fffff0", lavender: "#e6e6fa", tan: "#d2b48c", turquoise: "#40e0d0",
  skyblue: "#87ceeb", steelblue: "#4682b4", slategray: "#708090", darkgray: "#a9a9a9", lightgray: "#d3d3d3", whitesmoke: "#f5f5f5",
  transparent: "#00000000", rebeccapurple: "#663399", hotpink: "#ff69b4", royalblue: "#4169e1", seagreen: "#2e8b57", firebrick: "#b22222",
};

export const COLOUR_NAMES = new Set(Object.keys(NAMED));

/** A colour as #rrggbb (and its opacity) for the picker, from however the code wrote it. */
export function colourHex(raw: string): { hex: string; alpha: number } | null {
  const s = raw.trim().toLowerCase();
  if (NAMED[s]) return { hex: NAMED[s].slice(0, 7), alpha: NAMED[s].length > 7 ? 0 : 1 };
  let m = /^#([0-9a-f]{3,8})$/.exec(s);
  if (m) {
    let h = m[1];
    if (h.length === 3 || h.length === 4) h = h.split("").map((c) => c + c).join("");
    if (h.length !== 6 && h.length !== 8) return null;
    return { hex: `#${h.slice(0, 6)}`, alpha: h.length === 8 ? parseInt(h.slice(6), 16) / 255 : 1 };
  }
  m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)$/.exec(s);
  if (m) {
    const hex = `#${[m[1], m[2], m[3]].map((n) => Math.max(0, Math.min(255, Math.round(Number(n)))).toString(16).padStart(2, "0")).join("")}`;
    return { hex, alpha: m[4] === undefined ? 1 : m[4].endsWith("%") ? Number(m[4].slice(0, -1)) / 100 : Number(m[4]) };
  }
  m = /^hsla?\(\s*([\d.]+)(?:deg)?[\s,]+([\d.]+)%[\s,]+([\d.]+)%(?:[\s,/]+([\d.]+%?))?\s*\)$/.exec(s);
  if (m) {
    const [h, sat, l] = [Number(m[1]) / 360, Number(m[2]) / 100, Number(m[3]) / 100];
    const f = (n: number) => { const k = (n + h * 12) % 12; const a = sat * Math.min(l, 1 - l); return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
    const hex = `#${[f(0), f(8), f(4)].map((x) => Math.round(x * 255).toString(16).padStart(2, "0")).join("")}`;
    return { hex, alpha: m[4] === undefined ? 1 : m[4].endsWith("%") ? Number(m[4].slice(0, -1)) / 100 : Number(m[4]) };
  }
  return null;
}

/** A picked #rrggbb written in the code's own way: a short hex stays short where it can, a see-through colour keeps its see-through. */
function colourFor(raw: string, picked: string): string | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(picked.trim());
  if (!m) return null;
  const hex = m[1].toLowerCase();
  const was = colourHex(raw);
  const upper = /[A-F]/.test(raw);
  if (was && was.alpha < 1) {
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
    if (/^#/.test(raw.trim())) return `#${hex}${Math.round(was.alpha * 255).toString(16).padStart(2, "0")}`;
    return `rgba(${r}, ${g}, ${b}, ${Number(was.alpha.toFixed(3))})`;
  }
  if (/^#[0-9a-f]{3}$/i.test(raw.trim()) && hex[0] === hex[1] && hex[2] === hex[3] && hex[4] === hex[5]) {
    const short = `#${hex[0]}${hex[2]}${hex[4]}`;
    return upper ? short.toUpperCase() : short;
  }
  return upper ? `#${hex.toUpperCase()}` : `#${hex}`;
}

// --------------------------------------------------------------- reading --

/** The words a section's or line's parts read as, values in their current form, for search, tests and the model. */
export function lineText(t: Translation, parts: Part[]): string {
  return parts.map((p) => typeof p === "string" ? p : "v" in p ? `[${shownValue(t.values[p.v])}]` : `\`${p.code}\``).join("");
}

/** The innermost line at a place in the code, for following the code's cursor on the English side. */
export function lineAt(t: Translation, pos: number): { section: Section; line: Line } | null {
  let best: { section: Section; line: Line } | null = null;
  for (const s of t.sections) {
    if (pos < s.from || pos > s.to) continue;
    for (const l of s.lines) {
      if (pos >= l.from && pos <= l.to && (!best || l.to - l.from <= best.line.to - best.line.from)) best = { section: s, line: l };
    }
  }
  return best;
}

/** A short fingerprint of some code, the same in the browser and on the server, to key a section's summary by. */
export function hashCode(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36) + s.length.toString(36);
}
