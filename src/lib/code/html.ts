/**
 * A web page in plain English: its details (the tab's title, the files it uses), then each part of the page as the
 * things on it ("A navigation bar, holding: A link, reading “[Home]”, going to “[/]”"). Styles and scripts written
 * inside the page are read by their own translators and take their place among the sections.
 */
import { parser } from "@lezer/html";
import type { SyntaxNode } from "@lezer/common";
import { Builder, type Part, type Translation } from "./model";
import { styleLines, translateCss } from "./css";
import { translateJs } from "./js";
import { child, children, kids, textOf } from "./tree";
import { capital, eventWords, handlerEvent, tagNoun, words } from "./words";

type Ctx = { b: Builder; src: string };

export function translateHtml(src: string, offset = 0): Translation {
  const b = new Builder(src, offset);
  const c: Ctx = { b, src };
  const doc = parser.parse(src).topNode;
  for (const n of kids(doc)) top(c, n);
  return b.done("html");
}

function tagOf(src: string, el: SyntaxNode): string {
  return textOf(src, child(child(el, "OpenTag", "SelfClosingTag"), "TagName")).toLowerCase();
}

function attrs(src: string, el: SyntaxNode): { name: string; node: SyntaxNode; value: SyntaxNode | null }[] {
  return children(child(el, "OpenTag", "SelfClosingTag"), "Attribute").map((a) => ({
    name: textOf(src, child(a, "AttributeName")),
    node: a,
    value: child(a, "AttributeValue", "UnquotedAttributeValue"),
  }));
}

function attrText(src: string, el: SyntaxNode, name: string): string {
  const a = attrs(src, el).find((x) => x.name.toLowerCase() === name);
  return a?.value ? textOf(src, a.value).replace(/^["']|["']$/g, "") : "";
}

function top(c: Ctx, n: SyntaxNode) {
  const { b, src } = c;
  if (n.name === "Comment") {
    b.open("A note", "note", n.from, n.to);
    b.line([note(textOf(src, n))], n.from, n.to, 0, "note");
    b.close();
    return;
  }
  if (n.name !== "Element") {
    if (n.name === "Text" && textOf(src, n).trim()) { b.open("Words on the page", "page", n.from, n.to); b.line(["The words ", ...text(c, n)], n.from, n.to, 0); b.close(); }
    return;
  }
  const tag = tagOf(src, n);
  if (tag === "html") { for (const k of kids(n)) top(c, k); return; }
  if (tag === "head") { head(c, n); return; }
  if (tag === "body") {
    for (const k of kids(n)) {
      if (k.name === "Element") {
        const t = tagOf(src, k);
        if (t === "script" || t === "style") { embedded(c, k, t); continue; }
        b.open(capital(name(c, k)), "page", k.from, k.to);
        element(c, k, 0);
        b.close();
      } else top(c, k);
    }
    return;
  }
  if (tag === "script" || tag === "style") { embedded(c, n, tag); return; }
  b.open(capital(name(c, n)), "page", n.from, n.to);
  element(c, n, 0);
  b.close();
}

/** What a part of the page is called, for its section: its kind and what marks it out. */
function name(c: Ctx, el: SyntaxNode): string {
  const tag = tagOf(c.src, el);
  const id = attrText(c.src, el, "id"), cls = attrText(c.src, el, "class").split(/\s+/)[0];
  const noun = tagNoun(tag);
  if (id) return `${noun} named “${id}”`;
  if (cls) return `${noun} marked “${cls}”`;
  return noun;
}

const note = (t: string) => t.replace(/^<!--|-->$/g, "").trim();

function head(c: Ctx, n: SyntaxNode) {
  const { b, src } = c;
  b.open("About the page", "page", n.from, n.to);
  for (const k of kids(n)) {
    if (k.name === "Comment") { b.line([note(textOf(src, k))], k.from, k.to, 0, "note"); continue; }
    if (k.name !== "Element") continue;
    const tag = tagOf(src, k);
    if (tag === "style" || tag === "script" && !attrText(src, k, "src")) { embedded(c, k, tag); b.open("About the page (continued)", "page", k.to, k.to); continue; }
    switch (tag) {
      case "title": {
        const t = child(k, "Text");
        b.line(["The tab's title: ", ...(t ? text(c, t) : ["(none)"])], k.from, k.to, 0);
        break;
      }
      case "meta": {
        const nm = attrText(src, k, "name").toLowerCase();
        if (attrText(src, k, "charset")) b.line(["Written in the usual characters"], k.from, k.to, 0);
        else if (nm === "viewport") b.line(["Fits itself to phone screens"], k.from, k.to, 0);
        else if (nm === "description") b.line(["Described to search engines as ", ...attrValue(c, k, "content", "description")], k.from, k.to, 0);
        else if (nm === "theme-color") b.line(["The phone's bar is coloured ", ...attrValue(c, k, "content", "bar colour", true)], k.from, k.to, 0);
        else b.line([`A detail, ${words(nm || attrText(src, k, "property") || "about the page")}: `, ...attrValue(c, k, "content", "detail")], k.from, k.to, 0);
        break;
      }
      case "link": {
        const rel = attrText(src, k, "rel");
        if (rel === "stylesheet") b.line(["Uses the styles in ", ...attrValue(c, k, "href", "file")], k.from, k.to, 0);
        else if (/icon/.test(rel)) b.line(["The tab's icon is ", ...attrValue(c, k, "href", "icon file")], k.from, k.to, 0);
        else if (rel === "manifest") b.line(["Installs as an app using ", ...attrValue(c, k, "href", "file")], k.from, k.to, 0);
        else b.line([`Links to ${words(rel || "a file")}: `, ...attrValue(c, k, "href", "file")], k.from, k.to, 0);
        break;
      }
      case "script": b.line(["Uses the script ", ...attrValue(c, k, "src", "file")], k.from, k.to, 0); break;
      default: element(c, k, 0);
    }
  }
  b.close();
}

function attrValue(c: Ctx, el: SyntaxNode, name: string, label: string, colour = false): Part[] {
  const a = attrs(c.src, el).find((x) => x.name.toLowerCase() === name);
  if (!a?.value) return ["(none)"];
  const v = a.value;
  const quoted = /^["']/.test(textOf(c.src, v));
  const from = quoted ? v.from + 1 : v.from, to = quoted ? v.to - 1 : v.to;
  if (colour) return [c.b.value({ kind: "colour", from, to, label })];
  return ["“", c.b.value({ kind: "text", from, to, label, esc: "attr" }), "”"];
}

/** A style or script written inside the page: read by its own translator, its sections joined to the page's. */
function embedded(c: Ctx, el: SyntaxNode, tag: string) {
  const body = child(el, tag === "style" ? "StyleText" : "ScriptText");
  c.b.close();
  if (!body) return;
  const inner = textOf(c.src, body);
  const type = attrText(c.src, el, "type");
  if (tag === "style") c.b.adopt(translateCss(inner, c.b.offset + body.from));
  else if (!type || /javascript|module/.test(type)) c.b.adopt(translateJs(inner, "js", c.b.offset + body.from));
}

function text(c: Ctx, t: SyntaxNode): Part[] {
  const raw = textOf(c.src, t);
  const lead = raw.length - raw.trimStart().length;
  const trail = raw.length - raw.trimEnd().length;
  return ["“", c.b.value({ kind: "text", from: t.from + lead, to: t.to - trail, label: "words shown", esc: "html" }), "”"];
}

/** An element's contents in written order: each stretch of words (text and entities together), each element, each note. */
function contents(c: Ctx, el: SyntaxNode): Array<{ run: { from: number; to: number } } | { node: SyntaxNode }> {
  const out: Array<{ run: { from: number; to: number } } | { node: SyntaxNode }> = [];
  for (const k of kids(el)) {
    if (k.name === "Text" || k.name === "EntityReference" || k.name === "CharacterReference") {
      const last = out[out.length - 1];
      if (last && "run" in last && last.run.to === k.from) last.run.to = k.to; else out.push({ run: { from: k.from, to: k.to } });
    } else if (k.name === "Element" || k.name === "Comment") out.push({ node: k });
  }
  return out.filter((x) => !("run" in x) || c.src.slice(x.run.from, x.run.to).trim());
}

function runText(c: Ctx, r: { from: number; to: number }): Part[] {
  const raw = c.src.slice(r.from, r.to);
  const lead = raw.length - raw.trimStart().length;
  const trail = raw.length - raw.trimEnd().length;
  return ["“", c.b.value({ kind: "text", from: r.from + lead, to: r.to - trail, label: "words shown", esc: "html" }), "”"];
}

function element(c: Ctx, el: SyntaxNode, depth: number) {
  const { b, src } = c;
  const tag = tagOf(src, el);
  if (tag === "script" || tag === "style") { embedded(c, el, tag); return; }
  const head: Part[] = [capital(tagNoun(tag))];
  const later: Array<() => void> = [];
  for (const a of attrs(src, el)) {
    const nm = a.name.toLowerCase();
    const event = handlerEvent(nm);
    if (event) { later.push(() => b.line([`When it ${eventWords(event)}, run `, { code: a.value ? textOf(src, a.value).replace(/^["']|["']$/g, "") : "" }], a.node.from, a.node.to, depth + 1)); continue; }
    if (nm === "style" && a.value) {
      const quoted = /^["']/.test(textOf(src, a.value));
      later.push(() => {
        b.line(["Its look:"], a.node.from, a.node.to, depth + 1, "head");
        styleLines(b, textOf(src, a.value!).slice(quoted ? 1 : 0, quoted ? -1 : undefined), a.value!.from + (quoted ? 1 : 0), depth + 2);
      });
      continue;
    }
    head.push(...attribute(c, el, nm, a.value));
  }
  const inside = contents(c, el);
  const open = child(el, "OpenTag", "SelfClosingTag")!;
  const only = inside[0];
  if (inside.length === 1 && "run" in only) {
    b.line([...head, ", reading ", ...runText(c, only.run)], el.from, el.to, depth);
    for (const l of later) l();
    return;
  }
  const holds = inside.length > 0;
  b.line(holds ? [...head, ", holding:"] : head, el.from, holds ? open.to : el.to, depth, holds ? "head" : undefined);
  for (const l of later) l();
  for (const x of inside) {
    if ("run" in x) b.line(["The words ", ...runText(c, x.run)], x.run.from, x.run.to, depth + 1);
    else if (x.node.name === "Element") element(c, x.node, depth + 1);
    else b.line([note(textOf(src, x.node))], x.node.from, x.node.to, depth + 1, "note");
  }
}

function attribute(c: Ctx, el: SyntaxNode, name: string, val: SyntaxNode | null): Part[] {
  const { b, src } = c;
  const value = (label: string): Part[] => {
    if (!val) return [];
    const quoted = /^["']/.test(textOf(src, val));
    return ["“", b.value({ kind: "text", from: quoted ? val.from + 1 : val.from, to: quoted ? val.to - 1 : val.to, label, esc: "attr" }), "”"];
  };
  const num = (label: string, unit: string): Part[] => {
    if (!val) return [];
    const quoted = /^["']/.test(textOf(src, val));
    const raw = textOf(src, val).replace(/^["']|["']$/g, "");
    if (!/^\d+(\.\d+)?$/.test(raw)) return value(label);
    return [b.value({ kind: "number", from: quoted ? val.from + 1 : val.from, to: quoted ? val.to - 1 : val.to, label, unit: "px", unitWords: "pixels" }), unit];
  };
  if (!val) return [`, ${ALONE[name] ?? words(name)}`];
  switch (name) {
    case "class": return [", marked ", ...value("marks")];
    case "id": return [", named ", ...value("name")];
    case "src": return [", showing ", ...value("picture or file")];
    case "href": return [", going to ", ...value("where it goes")];
    case "alt": return [", described as ", ...value("description")];
    case "placeholder": return [", hinting ", ...value("hint")];
    case "title": return [", with the tip ", ...value("tip")];
    case "type": return [", of the kind ", ...value("kind")];
    case "value": return [", holding ", ...value("what it holds")];
    case "for": return [", for ", ...value("which box it labels")];
    case "name": return [", called ", ...value("name")];
    case "target": return textOf(src, val).includes("_blank") ? [", opening in a new tab"] : [];
    case "width": return [", ", ...num("width", " pixels wide")];
    case "height": return [", ", ...num("height", " pixels tall")];
    case "lang": return [", in the language ", ...value("language")];
    case "action": return [", sent to ", ...value("where it is sent")];
    case "method": return [", sent by ", ...value("how it is sent")];
    case "rel": case "charset": case "crossorigin": case "integrity": return [];
    default: return [`, with ${words(name.replace(/^(data|aria)-/, ""))} `, ...value(words(name))];
  }
}

const ALONE: Record<string, string> = {
  disabled: "switched off", checked: "ticked", required: "needed", autofocus: "focused first", hidden: "hidden", multiple: "taking several",
  controls: "with play controls", autoplay: "playing by itself", loop: "playing over and over", muted: "with no sound", defer: "loaded last", async: "loaded alongside",
  readonly: "read-only", selected: "chosen", open: "open",
};
