/**
 * Settings files in plain English: every setting a named, editable value. JSON and YAML are read by their grammars,
 * TOML, .env and INI line by line. A setting whose name looks like it holds a secret is marked so the page shows it
 * hidden until asked, and the server never sends such a file to a model (server/codepage.ts).
 */
import { parser as jsonParser } from "@lezer/json";
import { parser as yamlParser } from "@lezer/yaml";
import type { SyntaxNode } from "@lezer/common";
import { Builder, type Part, type Translation } from "./model";
import { child, children, kids, textOf } from "./tree";
import { capital, SECRETISH, words } from "./words";

// --------------------------------------------------------------------- JSON --

const PACKAGE_SECTIONS: Record<string, string> = {
  scripts: "Commands it can run", dependencies: "What it is built with", devDependencies: "What it is built with, while it is being made",
  peerDependencies: "What it needs alongside it", engines: "What it runs on", compilerOptions: "How it is turned into JavaScript",
};

export function translateJson(src: string, path = "", offset = 0): Translation {
  const b = new Builder(src, offset);
  const top = kids(jsonParser.parse(src).topNode).find((k) => k.name !== "⚠");
  const pkg = /(^|\/)package\.json$/.test(path);
  if (top?.name === "Object") {
    const props = children(top, "Property");
    let run: SyntaxNode[] = [];
    const flush = () => {
      if (!run.length) return;
      b.open(pkg ? "About it" : "Settings", "setting", run[0].from, run[run.length - 1].to);
      for (const p of run) jsonProperty(b, src, p, 0, pkg ? "package" : "");
      b.close();
      run = [];
    };
    for (const p of props) {
      const v = kids(p).at(-1);
      if (v && (v.name === "Object" || v.name === "Array")) {
        flush();
        const key = keyOf(src, p);
        b.open(PACKAGE_SECTIONS[key] ?? capital(words(key)), "setting", p.from, p.to);
        jsonChildren(b, src, v, 0, pkg ? key : "");
        b.close();
      } else run.push(p);
    }
    flush();
  } else if (top) {
    b.open("The data", "setting", top.from, top.to);
    jsonChildren(b, src, top, 0, "");
    b.close();
  }
  return b.done("json");
}

const keyOf = (src: string, p: SyntaxNode) => textOf(src, child(p, "PropertyName")).replace(/^"|"$/g, "");

function jsonChildren(b: Builder, src: string, v: SyntaxNode, depth: number, kind: string) {
  if (v.name === "Object") for (const p of children(v, "Property")) jsonProperty(b, src, p, depth, kind);
  else if (v.name === "Array") {
    for (const [i, item] of kids(v).filter((k) => !["[", "]", ","].includes(k.name)).entries()) {
      if (item.name === "Object" || item.name === "Array") {
        b.line([`Item ${i + 1}:`], item.from, item.from + 1, depth, "head");
        jsonChildren(b, src, item, depth + 1, "");
      } else b.line([`Item ${i + 1}: `, ...jsonValue(b, src, item, `item ${i + 1}`)], item.from, item.to, depth);
    }
  }
}

function jsonProperty(b: Builder, src: string, p: SyntaxNode, depth: number, kind: string) {
  const key = keyOf(src, p);
  const v = kids(p).at(-1);
  if (!v) return;
  if (v.name === "Object" || v.name === "Array") {
    b.line([`${capital(words(key))}:`], p.from, v.from + 1, depth, "head");
    jsonChildren(b, src, v, depth + 1, "");
    return;
  }
  const value = jsonValue(b, src, v, words(key), SECRETISH.test(key));
  if (kind === "scripts") b.line([`The “${key}” command runs `, ...value], p.from, p.to, depth);
  else if (/[dD]ependencies$/.test(kind)) b.line([`“${key}”, version `, ...value], p.from, p.to, depth);
  else if (kind === "package" && key === "name") b.line(["It is called ", ...value], p.from, p.to, depth);
  else if (kind === "package" && key === "version") b.line(["Its version is ", ...value], p.from, p.to, depth);
  else b.line([`${capital(words(key))}: `, ...value], p.from, p.to, depth);
}

function jsonValue(b: Builder, src: string, v: SyntaxNode, label: string, secret = false): Part[] {
  switch (v.name) {
    case "String": {
      const inside = textOf(src, v).slice(1, -1);
      if (/^#[0-9a-f]{3,8}$/i.test(inside)) return [b.value({ kind: "colour", from: v.from + 1, to: v.to - 1, label })];
      return ["“", b.value({ kind: "text", from: v.from + 1, to: v.to - 1, label, esc: "json", quote: "\"", ...(secret ? { secret } : {}) }), "”"];
    }
    case "Number": return [b.value({ kind: "number", from: v.from, to: v.to, label })];
    case "True": case "False": return [b.value({ kind: "bool", from: v.from, to: v.to, label })];
    case "Null": return ["nothing"];
    default: return [{ code: textOf(src, v) }];
  }
}

// --------------------------------------------------------------------- YAML --

export function translateYaml(src: string, offset = 0): Translation {
  const b = new Builder(src, offset);
  const doc = kids(yamlParser.parse(src).topNode);
  for (const d of doc) {
    const map = kids(d).find((k) => k.name === "BlockMapping" || k.name === "FlowMapping");
    if (!map) {
      const seq = kids(d).find((k) => /Sequence$/.test(k.name));
      if (seq) { b.open("The list", "setting", seq.from, seq.to); yamlChildren(b, src, seq, 0); b.close(); }
      continue;
    }
    let run: SyntaxNode[] = [];
    let notes: SyntaxNode[] = [];
    const flush = () => {
      if (!run.length) return;
      b.open("Settings", "setting", run[0].from, run[run.length - 1].to);
      for (const p of run) yamlPair(b, src, p, 0);
      b.close();
      run = [];
    };
    for (const k of kids(map)) {
      if (k.name === "Comment") { notes.push(k); continue; }
      if (k.name !== "Pair") continue;
      const v = kids(k).at(-1);
      const nested = v && /Mapping|Sequence/.test(v.name);
      if (nested) {
        flush();
        b.open(capital(words(yamlKey(src, k))), "setting", notes[0]?.from ?? k.from, k.to);
        for (const n of notes) b.line([textOf(src, n).replace(/^#\s?/, "")], n.from, n.to, 0, "note");
        yamlChildren(b, src, v, 0);
        b.close();
      } else {
        if (notes.length && run.length === 0) b.open("Settings", "setting", notes[0].from, k.to);
        for (const n of notes) b.line([textOf(src, n).replace(/^#\s?/, "")], n.from, n.to, 0, "note");
        run.push(k);
      }
      notes = [];
    }
    flush();
  }
  return b.done("yaml");
}

const yamlKey = (src: string, p: SyntaxNode) => textOf(src, child(p, "Key")).replace(/^["']|["']$/g, "");

function yamlChildren(b: Builder, src: string, v: SyntaxNode, depth: number) {
  if (/Mapping/.test(v.name)) {
    for (const k of kids(v)) {
      if (k.name === "Pair") yamlPair(b, src, k, depth);
      else if (k.name === "Comment") b.line([textOf(src, k).replace(/^#\s?/, "")], k.from, k.to, depth, "note");
    }
    return;
  }
  let i = 0;
  for (const item of kids(v)) {
    if (item.name === "Comment") { b.line([textOf(src, item).replace(/^#\s?/, "")], item.from, item.to, depth, "note"); continue; }
    if (item.name !== "Item" && !/Literal|Mapping|Sequence/.test(item.name)) continue;
    i += 1;
    const inner = item.name === "Item" ? kids(item).find((k) => k.name !== "-") : item;
    if (inner && /Mapping|Sequence/.test(inner.name)) {
      b.line([`Item ${i}:`], item.from, inner.from, depth, "head");
      yamlChildren(b, src, inner, depth + 1);
    } else b.line([`Item ${i}: `, ...yamlValue(b, src, inner, `item ${i}`)], item.from, item.to, depth);
  }
}

function yamlPair(b: Builder, src: string, p: SyntaxNode, depth: number) {
  const key = yamlKey(src, p);
  const v = kids(p).filter((k) => k.name !== "Key" && k.name !== ":").at(-1);
  if (v && /Mapping|Sequence/.test(v.name)) {
    b.line([`${capital(words(key))}:`], p.from, v.from, depth, "head");
    yamlChildren(b, src, v, depth + 1);
    return;
  }
  b.line([`${capital(words(key))}: `, ...(v ? yamlValue(b, src, v, words(key), SECRETISH.test(key)) : ["nothing"])], p.from, p.to, depth);
}

function yamlValue(b: Builder, src: string, v: SyntaxNode | undefined, label: string, secret = false): Part[] {
  if (!v) return ["nothing"];
  const t = textOf(src, v);
  if (v.name === "QuotedLiteral") return ["“", b.value({ kind: "text", from: v.from + 1, to: v.to - 1, label, esc: "yaml", quote: t[0], ...(secret ? { secret } : {}) }), "”"];
  if (/^-?\d+(\.\d+)?$/.test(t)) return [b.value({ kind: "number", from: v.from, to: v.to, label })];
  if (/^(true|false|yes|no|on|off)$/i.test(t)) {
    const lower = t.toLowerCase();
    const pair: [string, string] = lower === "yes" || lower === "no" ? ["yes", "no"] : lower === "on" || lower === "off" ? ["on", "off"] : ["true", "false"];
    return [b.value({ kind: "bool", from: v.from, to: v.to, label, bools: pair })];
  }
  if (/^(null|~)$/.test(t)) return ["nothing"];
  if (/^#[0-9a-f]{3,8}$/i.test(t)) return [b.value({ kind: "colour", from: v.from, to: v.to, label })];
  if (v.name === "Literal") return ["“", b.value({ kind: "text", from: v.from, to: v.to, label, esc: "yaml", ...(secret ? { secret } : {}) }), "”"];
  return [{ code: t }];
}

// ---------------------------------------------------- TOML, .env, INI: lines --

/** `key = value` files: TOML and INI. */
export function translateToml(src: string, offset = 0): Translation {
  const b = new Builder(src, offset);
  let at = 0;
  let open = false;
  for (const raw of src.split("\n")) {
    const from = at, to = at + raw.length;
    at = to + 1;
    const line = raw.trim();
    if (!line) continue;
    const lead = raw.length - raw.trimStart().length;
    if (/^[#;]/.test(line)) {
      if (!open) { b.open("Settings", "setting", from, to); open = true; }
      b.line([line.replace(/^[#;]+\s?/, "")], from, to, 0, "note");
      continue;
    }
    const sec = /^\[\[?\s*([^\]]+?)\s*\]\]?$/.exec(line);
    if (sec) { b.open(capital(words(sec[1].split(".").pop() ?? sec[1])), "setting", from, to); open = true; continue; }
    const kv = /^([\w.\-"']+)\s*[=:]\s*(.*)$/.exec(line);
    if (!open) { b.open("Settings", "setting", from, to); open = true; }
    if (!kv) { b.line([{ code: line }], from, to, 0); continue; }
    const key = kv[1].replace(/^["']|["']$/g, "");
    const valueAt = from + lead + line.indexOf(kv[2], kv[1].length);
    b.line([`${capital(words(key))}: `, ...lineValue(b, src, kv[2], valueAt, words(key), SECRETISH.test(key))], from, to, 0);
  }
  return b.done("toml");
}

/** `.env` files: KEY=value, one setting a line. */
export function translateEnv(src: string, offset = 0): Translation {
  const b = new Builder(src, offset);
  let at = 0;
  b.open("Settings for the computer it runs on", "setting", 0, src.length);
  for (const raw of src.split("\n")) {
    const from = at, to = at + raw.length;
    at = to + 1;
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith("#")) { b.line([line.replace(/^#+\s?/, "")], from, to, 0, "note"); continue; }
    const kv = /^(?:export\s+)?([A-Za-z_][\w.]*)\s*=\s*(.*)$/.exec(line);
    if (!kv) { b.line([{ code: line }], from, to, 0); continue; }
    const lead = raw.length - raw.trimStart().length;
    const valueAt = from + lead + line.length - kv[2].length;
    b.line([`${capital(words(kv[1]))}: `, ...lineValue(b, src, kv[2], valueAt, words(kv[1]), SECRETISH.test(kv[1]), true)], from, to, 0);
  }
  return b.done("env");
}

/** A value written after `=` on one line: a quoted word, a number, a yes/no, or bare words. */
function lineValue(b: Builder, src: string, text: string, at: number, label: string, secret: boolean, bareIsText = false): Part[] {
  const t = text.replace(/\s+[#;].*$/, "").trimEnd();
  const s = secret ? { secret } : {};
  if (/^".*"$/.test(t)) return ["“", b.value({ kind: "text", from: at + 1, to: at + t.length - 1, label, esc: "json", quote: "\"", ...s }), "”"];
  if (/^'.*'$/.test(t)) return ["“", b.value({ kind: "text", from: at + 1, to: at + t.length - 1, label, esc: "plain", ...s }), "”"];
  if (/^-?\d+(\.\d+)?$/.test(t)) return [b.value({ kind: "number", from: at, to: at + t.length, label, ...s })];
  if (/^(true|false)$/i.test(t)) return [b.value({ kind: "bool", from: at, to: at + t.length, label })];
  if (bareIsText || /^[^[{]/.test(t)) return t ? ["“", b.value({ kind: "text", from: at, to: at + t.length, label, esc: "plain", ...s }), "”"] : ["nothing"];
  return [{ code: t }];
}

