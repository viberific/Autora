/**
 * JavaScript, TypeScript and React in plain English. Each top-level piece is a section (the values it starts with,
 * how to jump, the "App" part of the screen, when the "go" button is clicked), its statements lines read as steps
 * ("If the player is on the ground:", "Set the player's speed up and down to [-12.5]", "After [500] milliseconds:"),
 * and a component's screen as the things on it ("A button reading “[Add one]”"). Every number, word, yes/no and colour
 * in the code is a value, wherever it sits, so even a line with no plainer reading can still be changed.
 */
import { parser } from "@lezer/javascript";
import type { SyntaxNode } from "@lezer/common";
import { Builder, COLOUR_NAMES, type Lang, type Part, type Translation } from "./model";
import { cssLabel } from "./css";
import { child, children, kids, textOf } from "./tree";
import { ARITH, capital, COMPARE, eventWords, handlerEvent, list, tagNoun, words } from "./words";

type Ctx = { b: Builder; src: string };

export function translateJs(src: string, lang: Lang = "js", offset = 0): Translation {
  const dialect = lang === "ts" ? "ts" : lang === "tsx" ? "jsx ts" : "jsx";
  const b = new Builder(src, offset);
  const c: Ctx = { b, src };
  const top = parser.configure({ dialect }).parse(src).topNode;
  const items = kids(top);
  let notes: SyntaxNode[] = [];
  let run: { kind: "uses" | "values" | "steps"; items: { n: SyntaxNode; notes: SyntaxNode[] }[] } | null = null;

  const flush = () => {
    if (!run) return;
    const { kind, items: got } = run;
    run = null;
    const first = got[0], last = got[got.length - 1];
    b.open(kind === "uses" ? "What it uses" : kind === "values" ? "Values it starts with" : "What it does when it starts", kind === "values" ? "setting" : "code", first.notes[0]?.from ?? first.n.from, last.n.to);
    for (const { n, notes: own } of got) {
      takeNotes(c, own);
      if (kind === "uses") importLine(c, n); else statement(c, n, 0);
    }
    b.close();
  };

  for (const n0 of items) {
    if (n0.name === "LineComment" || n0.name === "BlockComment") { notes.push(n0); continue; }
    if (n0.name === "⚠") continue;
    // export only shares a piece with other files: the piece is what is read.
    const n = n0.name === "ExportDeclaration" ? (kids(n0).find((k) => /Declaration$/.test(k.name)) ?? n0) : n0;
    const kind = n.name === "ImportDeclaration" ? "uses" : isValueDeclaration(c, n) ? "values" : isPiece(c, n) ? null : "steps";
    if (kind && !(kind === "steps" && listenerCall(c, n))) {
      if (run && run.kind !== kind) flush();
      run ??= { kind, items: [] };
      run.items.push({ n, notes });
      notes = [];
      continue;
    }
    flush();
    piece(c, n, notes);
    notes = [];
  }
  flush();
  if (notes.length) { b.open("A note", "note", notes[0].from, notes[notes.length - 1].to); takeNotes(c, notes); b.close(); }
  return b.done(lang);
}

function takeNotes(c: Ctx, notes: SyntaxNode[]) {
  for (const n of notes) c.b.line([comment(textOf(c.src, n))], n.from, n.to, 0, "note");
}

const comment = (t: string) => t.replace(/^\/\/+\s?|^\/\*+|\*+\/$/g, "").replace(/^\s*\*\s?/gm, "").trim();

/** A const or let holding only plain values: one of the file's settings. */
function isValueDeclaration(c: Ctx, n: SyntaxNode): boolean {
  if (n.name !== "VariableDeclaration") return false;
  return kids(n).every((k) => !/^(ArrowFunction|FunctionExpression|ClassExpression|JSXElement)$/.test(k.name)) && !/useState|useRef|useEffect/.test(textOf(c.src, n));
}

/** A function, component, class or type: a section of its own. */
function isPiece(c: Ctx, n: SyntaxNode): boolean {
  if (/^(FunctionDeclaration|ClassDeclaration|InterfaceDeclaration|TypeAliasDeclaration|EnumDeclaration)$/.test(n.name)) return true;
  return n.name === "VariableDeclaration" && kids(n).some((k) => /^(ArrowFunction|FunctionExpression|ClassExpression)$/.test(k.name));
}

function piece(c: Ctx, n: SyntaxNode, notes: SyntaxNode[]) {
  const { b, src } = c;
  const from = notes.length ? notes[0].from : n.from;
  switch (n.name) {
    case "FunctionDeclaration": {
      const name = textOf(src, child(n, "VariableDefinition"));
      b.open(functionTitle(c, name, child(n, "ParamList"), n), isComponent(c, name, n) ? "page" : "code", from, n.to);
      takeNotes(c, notes);
      body(c, child(n, "Block"), 0);
      break;
    }
    case "VariableDeclaration": {
      const name = textOf(src, child(n, "VariableDefinition"));
      const fn = kids(n).find((k) => /^(ArrowFunction|FunctionExpression)$/.test(k.name));
      const cls = child(n, "ClassExpression");
      if (cls) { classPiece(c, cls, name, from, notes); return; }
      b.open(functionTitle(c, name, child(fn, "ParamList"), fn!), isComponent(c, name, fn!) ? "page" : "code", from, n.to);
      takeNotes(c, notes);
      fnBody(c, fn!, 0);
      break;
    }
    case "ClassDeclaration": classPiece(c, n, textOf(src, child(n, "VariableDefinition")), from, notes); return;
    case "InterfaceDeclaration": case "TypeAliasDeclaration": {
      const name = textOf(src, child(n, "TypeDefinition"));
      b.open(`The shape of a “${name}”`, "setting", from, n.to);
      takeNotes(c, notes);
      const obj = child(n, "ObjectType");
      if (obj) for (const p of children(obj, "PropertyType")) {
        const key = textOf(src, child(p, "PropertyDefinition"));
        const type = kids(p).filter((k) => !["PropertyDefinition", ":", "?", "Optional"].includes(k.name)).pop();
        b.line([`${capital(words(key))} is ${typeWords(src, type)}${textOf(src, p).includes("?") ? " (it may be missing)" : ""}`], p.from, p.to, 0);
      }
      else b.line([`A “${name}” is `, { code: textOf(src, kids(n).pop()) }], n.from, n.to, 0);
      break;
    }
    case "EnumDeclaration": {
      b.open(`The choices for “${textOf(src, child(n, "TypeDefinition"))}”`, "setting", from, n.to);
      takeNotes(c, notes);
      b.line([{ code: textOf(src, n).slice(0, 200) }], n.from, n.to, 0);
      break;
    }
    default: {
      const l = listenerCall(c, n);
      b.open(l ? capital(l) : "A step", "code", from, n.to);
      takeNotes(c, notes);
      statement(c, n, 0);
    }
  }
  b.close();
}

function classPiece(c: Ctx, n: SyntaxNode, name: string, from: number, notes: SyntaxNode[]) {
  const { b, src } = c;
  const ext = kids(n).find((k, i, all) => all[i - 1]?.name === "extends");
  b.open(`What a “${name}” is${ext ? ` (a kind of ${textOf(src, ext)})` : ""}`, "code", from, n.to);
  takeNotes(c, notes);
  for (const m of kids(child(n, "ClassBody"))) {
    if (m.name === "PropertyDeclaration") {
      const key = textOf(src, child(m, "PropertyDefinition"));
      const value = kids(m).at(-1);
      if (value && value.name !== "PropertyDefinition") b.line([`Each one's ${words(key)} starts at `, ...expr(c, value, words(key))], m.from, m.to, 0);
      else b.line([`Each one has a ${words(key)}`], m.from, m.to, 0);
    } else if (m.name === "MethodDeclaration") {
      const key = textOf(src, child(m, "PropertyDefinition"));
      const params = paramWords(c, child(m, "ParamList"));
      const head = key === "constructor" ? "When one is made" : `How it ${words(key)}s`.replace(/ss$/, "s");
      const block = child(m, "Block");
      b.line([`${head}${params ? ` (given ${params})` : ""}:`], m.from, block ? block.from : m.to, 0, "head");
      body(c, block, 1);
    } else if (m.name === "LineComment" || m.name === "BlockComment") b.line([comment(textOf(src, m))], m.from, m.to, 0, "note");
  }
}

function functionTitle(c: Ctx, name: string, params: SyntaxNode | null, fn: SyntaxNode): string {
  if (isComponent(c, name, fn)) return `The “${name}” part of the screen`;
  const p = paramWords(c, params);
  if (/^(on|handle)[A-Z]/.test(name)) return `What happens ${words(name.replace(/^(on|handle)/, "")).replace(/^/, "on ")}${p ? ` (given ${p})` : ""}`;
  return `How to ${words(name)}${p ? ` (given ${p})` : ""}`;
}

const isComponent = (c: Ctx, name: string, fn: SyntaxNode) => /^[A-Z]/.test(name) && /<[A-Za-z>]/.test(textOf(c.src, fn));

function paramWords(c: Ctx, params: SyntaxNode | null): string {
  const names = kids(params).filter((k) => !["(", ")", ","].includes(k.name)).map((k) => {
    if (k.name === "ObjectPattern") return list(kids(k).filter((p) => p.name === "PatternProperty" || p.name === "PropertyName" || p.name === "VariableDefinition").map((p) => words(textOf(c.src, p).split(/[:=]/)[0].trim())));
    return words(textOf(c.src, k).split(/[:=]/)[0].trim());
  });
  return list(names.filter(Boolean));
}

function importLine(c: Ctx, n: SyntaxNode) {
  const { b, src } = c;
  const from = child(n, "String");
  const names: string[] = [];
  const find = (x: SyntaxNode) => { for (const k of kids(x)) { if (k.name === "VariableDefinition") names.push(`“${textOf(src, k)}”`); else if (k.name !== "String") find(k); } };
  find(n);
  const what = from ? ["“", b.value({ kind: "text", from: from.from + 1, to: from.to - 1, label: "where it comes from", esc: "js", quote: textOf(src, from)[0] }), "”"] : [];
  if (!names.length) b.line(["Uses the file ", ...what], n.from, n.to, 0);
  else b.line([`Uses ${list(names)} from `, ...what], n.from, n.to, 0);
}

function typeWords(src: string, t: SyntaxNode | null | undefined): string {
  const s = textOf(src, t).trim();
  const simple: Record<string, string> = { string: "text", number: "a number", boolean: "yes or no", any: "anything", unknown: "anything", void: "nothing", null: "nothing", undefined: "nothing" };
  if (simple[s]) return simple[s];
  if (/\[\]$/.test(s)) return `a list of ${(simple[s.slice(0, -2)] ?? s.slice(0, -2)).replace(/^a /, "")}s`.replace(/xts$/, "xt").replace(/(yes or no)s$/, "$1 answers");
  if (/^("[^"]*"|'[^']*')(\s*\|\s*("[^"]*"|'[^']*'))+$/.test(s)) return `one of ${list(s.split("|").map((x) => `“${x.trim().slice(1, -1)}”`))}`;
  return `a ${s}`;
}

// --------------------------------------------------------------- statements --

function body(c: Ctx, block: SyntaxNode | null, depth: number) {
  for (const s of kids(block)) if (s.name !== "{" && s.name !== "}") statement(c, s, depth);
}

/** A function's steps. A callback's one expression (`() => land(player)`) is a step, not something given back. */
function fnBody(c: Ctx, fn: SyntaxNode, depth: number, callback = false) {
  const block = child(fn, "Block");
  if (block) { body(c, block, depth); return; }
  const last = kids(fn).at(-1);
  if (!last || last.name === "Arrow") return;
  if (callback && !/^JSX/.test(unwrap(last).name)) expressionStatement(c, last, last, depth);
  else returns(c, last, last.from, last.to, depth);
}

function returns(c: Ctx, e: SyntaxNode, from: number, to: number, depth: number) {
  const j = unwrap(e);
  if (/^JSX/.test(j.name)) { c.b.line(["Shows:"], from, j.from, depth, "head"); jsx(c, j, depth + 1); }
  else c.b.line(["Gives back ", ...expr(c, e, "result")], from, to, depth);
}

const unwrap = (n: SyntaxNode): SyntaxNode => n.name === "ParenthesizedExpression" ? unwrap(kids(n).find((k) => k.name !== "(" && k.name !== ")") ?? n) : n;

function statement(c: Ctx, n: SyntaxNode, depth: number) {
  const { b, src } = c;
  switch (n.name) {
    case "LineComment": case "BlockComment": b.line([comment(textOf(src, n))], n.from, n.to, depth, "note"); return;
    case "ExportDeclaration": { const d = kids(n).find((k) => /Declaration$/.test(k.name)); if (d) statement(c, d, depth); return; }
    case "VariableDeclaration": declaration(c, n, depth); return;
    case "FunctionDeclaration": {
      const name = textOf(src, child(n, "VariableDefinition"));
      const block = child(n, "Block");
      const p = paramWords(c, child(n, "ParamList"));
      b.line([`How to ${words(name)}${p ? ` (given ${p})` : ""}:`], n.from, block ? block.from : n.to, depth, "head");
      body(c, block, depth + 1);
      return;
    }
    case "ClassDeclaration": b.line([`A kind of thing called “${textOf(src, child(n, "VariableDefinition"))}”`], n.from, n.to, depth); return;
    case "ExpressionStatement": {
      const e = kids(n).find((k) => k.name !== ";");
      if (e) expressionStatement(c, e, n, depth);
      return;
    }
    case "IfStatement": ifStatement(c, n, depth, false); return;
    case "ForStatement": {
      const spec = child(n, "ForSpec", "ForOfSpec", "ForInSpec");
      const block = kids(n).at(-1)!;
      b.line(forHead(c, spec), n.from, block.from, depth, "head");
      inner(c, block, depth + 1);
      return;
    }
    case "WhileStatement": case "DoStatement": {
      const cond = child(n, "ParenthesizedExpression");
      const block = kids(n).find((k) => k.name === "Block" || /Statement$/.test(k.name));
      b.line([n.name === "DoStatement" ? "Do this, and keep repeating while " : "Keep repeating while ", ...cond_(c, cond), ":"], n.from, block?.from ?? n.to, depth, "head");
      inner(c, block ?? null, depth + 1);
      return;
    }
    case "ReturnStatement": {
      const e = kids(n).find((k) => k.name !== "return" && k.name !== ";");
      if (!e) b.line(["Stop here"], n.from, n.to, depth);
      else returns(c, e, n.from, n.to, depth);
      return;
    }
    case "Block": body(c, n, depth); return;
    case "TryStatement": {
      const blocks = kids(n);
      const first = child(n, "Block");
      b.line(["Try this:"], n.from, first?.from ?? n.to, depth, "head");
      body(c, first, depth + 1);
      for (const k of blocks) {
        if (k.name === "CatchClause") {
          const blk = child(k, "Block");
          b.line(["If something goes wrong:"], k.from, blk?.from ?? k.to, depth, "head");
          body(c, blk, depth + 1);
        } else if (k.name === "FinallyClause") {
          const blk = child(k, "Block");
          b.line(["Either way, afterwards:"], k.from, blk?.from ?? k.to, depth, "head");
          body(c, blk, depth + 1);
        }
      }
      return;
    }
    case "SwitchStatement": {
      const on = child(n, "ParenthesizedExpression");
      const sb = child(n, "SwitchBody");
      b.line(["Depending on ", ...expr(c, on, "choice"), ":"], n.from, sb?.from ?? n.to, depth, "head");
      for (const k of kids(sb)) {
        if (k.name === "CaseLabel") b.line(["When it is ", ...expr(c, kids(k).find((x) => x.name !== "case" && x.name !== ":"), "case"), ":"], k.from, k.to, depth + 1, "head");
        else if (k.name === "DefaultLabel") b.line(["Anything else:"], k.from, k.to, depth + 1, "head");
        else if (k.name !== "{" && k.name !== "}") statement(c, k, depth + 2);
      }
      return;
    }
    case "BreakStatement": b.line(["Stop here and go on after"], n.from, n.to, depth); return;
    case "ContinueStatement": b.line(["Skip to the next one"], n.from, n.to, depth); return;
    case "ThrowStatement": b.line(["Stop with the problem ", ...expr(c, kids(n).find((k) => k.name !== "throw" && k.name !== ";"), "problem")], n.from, n.to, depth); return;
    case "ImportDeclaration": importLine(c, n); return;
    case "InterfaceDeclaration": case "TypeAliasDeclaration": b.line([`The shape of a “${textOf(src, child(n, "TypeDefinition"))}”`], n.from, n.to, depth); return;
    case ";": case "⚠": return;
    default: b.line(code(c, n), n.from, n.to, depth);
  }
}

/** A statement that may be a block or a single statement, under a head line. */
function inner(c: Ctx, n: SyntaxNode | null, depth: number) {
  if (!n) return;
  if (n.name === "Block") body(c, n, depth);
  else statement(c, n, depth);
}

function ifStatement(c: Ctx, n: SyntaxNode, depth: number, otherwise: boolean) {
  const { b } = c;
  const cond = child(n, "ParenthesizedExpression");
  const k = kids(n);
  const elseAt = k.findIndex((x) => x.name === "else");
  const then = k.slice(0, elseAt < 0 ? undefined : elseAt).filter((x) => x.name !== "if" && x !== cond && x.from !== cond?.from).at(-1) ?? null;
  b.line([otherwise ? "Otherwise, if " : "If ", ...cond_(c, cond), ":"], n.from, then?.from ?? n.to, depth, "head");
  inner(c, then, depth + 1);
  if (elseAt >= 0) {
    const alt = k[elseAt + 1];
    if (alt?.name === "IfStatement") ifStatement(c, alt, depth, true);
    else if (alt) {
      b.line(["Otherwise:"], k[elseAt].from, alt.from, depth, "head");
      inner(c, alt, depth + 1);
    }
  }
}

function cond_(c: Ctx, n: SyntaxNode | null | undefined): Part[] {
  return n ? expr(c, unwrap(n), "condition") : [];
}

function forHead(c: Ctx, spec: SyntaxNode | null): Part[] {
  const { src } = c;
  if (!spec) return ["Repeat:"];
  if (spec.name === "ForOfSpec" || spec.name === "ForInSpec") {
    const name = textOf(src, child(spec, "VariableDefinition", "ArrayPattern", "ObjectPattern"));
    const over = kids(spec).filter((k) => !["(", ")", "const", "let", "var", "of", "in", "VariableDefinition", "ArrayPattern", "ObjectPattern"].includes(k.name)).at(-1);
    return spec.name === "ForOfSpec"
      ? [`For each ${words(name)} in `, ...expr(c, over, "list"), ":"]
      : [`For each name ${words(name)} in `, ...expr(c, over, "group"), ":"];
  }
  // for (let i = 0; i < N; i++): "Repeat N times", the common case, with N to change.
  const decl = child(spec, "VariableDeclaration");
  const test = child(spec, "BinaryExpression");
  const step = kids(spec).find((k) => k.name === "PostfixExpression" || k.name === "UpdateExpression" || k.name === "AssignmentExpression");
  const start = decl ? kids(decl).find((k) => k.name === "Number") : null;
  const op = test ? textOf(src, child(test, "CompareOp")) : "";
  const limit = test ? kids(test).at(-1) : null;
  if (decl && start && textOf(src, start) === "0" && op === "<" && step && /\+\+|\+= ?1\b/.test(textOf(src, step))) {
    const v = textOf(src, child(decl, "VariableDefinition"));
    return ["Repeat ", ...expr(c, limit, "times"), ` times, counting ${v === "i" || v === "j" ? "" : `${words(v)} `}from `, ...expr(c, start, "first count"), ":"];
  }
  return ["Repeat while ", ...expr(c, test, "condition"), ":"];
}

function declaration(c: Ctx, n: SyntaxNode, depth: number) {
  const { b, src } = c;
  const kind = textOf(src, kids(n)[0]);
  const k = kids(n);
  for (let i = 0; i < k.length; i++) {
    const target = k[i];
    if (!/^(VariableDefinition|ArrayPattern|ObjectPattern)$/.test(target.name)) continue;
    let j = i + 1;
    while (j < k.length && k[j].name === "TypeAnnotation") j++;
    const init = k[j]?.name === "Equals" ? k[j + 1] : null;
    const end = init ?? target;
    const name = textOf(src, target);
    if (!init) { b.line([`Makes room for ${words(name)}`], target.from, target.to, depth); continue; }
    const u = unwrap(init);
    // const [count, setCount] = useState(0): what the screen keeps and redraws on.
    const hook = u.name === "CallExpression" ? textOf(src, kids(u)[0]) : "";
    if (target.name === "ArrayPattern" && /^(React\.)?useState$/.test(hook)) {
      const first = child(target, "VariableDefinition");
      b.line([`Remembers ${words(textOf(src, first))}, starting at `, ...expr(c, child(child(u, "ArgList"), ...EXPR_NAMES), words(textOf(src, first)))], target.from, end.to, depth);
    } else if (/^(React\.)?useRef$/.test(hook)) {
      b.line([`Keeps hold of ${words(name)}, starting at `, ...expr(c, child(child(u, "ArgList"), ...EXPR_NAMES), words(name))], target.from, end.to, depth);
    } else if (/^(React\.)?useEffect$/.test(hook) || /^(React\.)?use(Memo|Callback)$/.test(hook)) {
      b.line([`${capital(words(name))} is worked out from `, ...code(c, u)], target.from, end.to, depth);
    } else if (/^(ArrowFunction|FunctionExpression)$/.test(u.name)) {
      const p = paramWords(c, child(u, "ParamList"));
      b.line([`How to ${words(name)}${p ? ` (given ${p})` : ""}:`], target.from, child(u, "Block")?.from ?? u.from, depth, "head");
      fnBody(c, u, depth + 1);
    } else if (u.name === "ObjectExpression" && depth === 0) {
      b.line([`${capital(words(name))} holds:`], target.from, u.from, depth, "head");
      objectLines(c, u, depth + 1);
    } else {
      b.line([`${capital(words(name))} ${kind === "const" ? "is" : "starts at"} `, ...expr(c, init, words(name))], target.from, end.to, depth);
    }
    i = j;
  }
}

function objectLines(c: Ctx, obj: SyntaxNode, depth: number) {
  for (const p of children(obj, "Property", "LineComment", "BlockComment")) {
    if (p.name !== "Property") { c.b.line([comment(textOf(c.src, p))], p.from, p.to, depth, "note"); continue; }
    const key = textOf(c.src, child(p, "PropertyDefinition", "PropertyName", "String")).replace(/^["']|["']$/g, "");
    const value = kids(p).at(-1);
    if (!value || value.name === "PropertyDefinition") { c.b.line([capital(words(key))], p.from, p.to, depth); continue; }
    if (value.name === "ObjectExpression") {
      c.b.line([`${capital(words(key))}:`], p.from, value.from, depth, "head");
      objectLines(c, value, depth + 1);
    } else c.b.line([`${capital(words(key))}: `, ...expr(c, value, words(key))], p.from, p.to, depth);
  }
}

function expressionStatement(c: Ctx, e: SyntaxNode, stmt: SyntaxNode, depth: number) {
  const { b, src } = c;
  const u = e.name === "AwaitExpression" ? kids(e).at(-1)! : e;
  const waits = e.name === "AwaitExpression" ? ", and wait for it" : "";
  if (u.name === "AssignmentExpression") {
    const [left, op, right] = [kids(u)[0], kids(u)[1], kids(u).at(-1)!];
    const o = textOf(src, op);
    const l = target(c, left);
    const label = words(textOf(src, left).split(".").pop() ?? "");
    const r = () => expr(c, right, label);
    const parts: Part[] = o === "=" ? ["Set ", ...l, " to ", ...r()]
      : o === "+=" ? ["Add ", ...r(), " to ", ...l]
      : o === "-=" ? ["Take ", ...r(), " away from ", ...l]
      : o === "*=" ? ["Multiply ", ...l, " by ", ...r()]
      : o === "/=" ? ["Divide ", ...l, " by ", ...r()]
      : o === "||=" || o === "??=" ? ["If ", ...l, " is empty, set it to ", ...r()]
      : ["Change ", ...l, ` (${o}) `, ...r()];
    b.line(parts, stmt.from, stmt.to, depth);
    return;
  }
  if (u.name === "PostfixExpression" || u.name === "UnaryExpression") {
    const t = textOf(src, u);
    if (/\+\+/.test(t)) { b.line(["Add 1 to ", ...target(c, kids(u).find((k) => k.name !== "ArithOp")!)], stmt.from, stmt.to, depth); return; }
    if (/--/.test(t)) { b.line(["Take 1 away from ", ...target(c, kids(u).find((k) => k.name !== "ArithOp")!)], stmt.from, stmt.to, depth); return; }
  }
  if (u.name === "CallExpression") {
    const call = callStatement(c, u);
    if (call) {
      b.line([...call.head, waits ? waits : "", ...(call.body ? [":"] : [])], stmt.from, call.body ? call.body.from : stmt.to, depth, call.body ? "head" : undefined);
      if (call.body) fnBody(c, call.body, depth + 1, true);
      return;
    }
  }
  b.line([...expr(c, e, "value")], stmt.from, stmt.to, depth);
}

/** "When the “go” button is clicked", for a top-level listener: its section's title. */
function listenerCall(c: Ctx, n: SyntaxNode): string | null {
  if (n.name !== "ExpressionStatement") return null;
  const call = kids(n)[0];
  if (call?.name !== "CallExpression") return null;
  const callee = kids(call)[0];
  if (callee?.name !== "MemberExpression" || textOf(c.src, child(callee, "PropertyName")) !== "addEventListener") return null;
  const args = argsOf(call);
  const ev = args[0] && /^String$/.test(args[0].name) ? textOf(c.src, args[0]).slice(1, -1) : "something";
  return `when ${plain(c, kids(callee)[0])} ${eventWords(ev)}`;
}

function plain(c: Ctx, n: SyntaxNode): string {
  const parts = expr(c, n, "");
  return parts.map((p) => typeof p === "string" ? p : "v" in p ? c.b.values[p.v]?.raw ?? "" : p.code).join("");
}

const EXPR_NAMES = ["Number", "String", "TemplateString", "BooleanLiteral", "VariableName", "MemberExpression", "CallExpression", "ArrayExpression", "ObjectExpression", "ArrowFunction", "FunctionExpression", "BinaryExpression", "UnaryExpression", "ParenthesizedExpression", "ConditionalExpression", "NewExpression", "null", "JSXElement", "AwaitExpression", "RegExp", "this"];

const argsOf = (call: SyntaxNode) => kids(child(call, "ArgList")).filter((k) => !["(", ")", ","].includes(k.name));

/** Calls with a plain reading as a step, some with steps of their own under them (a timer's, a listener's). */
function callStatement(c: Ctx, call: SyntaxNode): { head: Part[]; body?: SyntaxNode } | null {
  const { src } = c;
  const callee = kids(call)[0];
  const name = textOf(src, callee);
  const args = argsOf(call);
  const fnArg = args.find((a) => a.name === "ArrowFunction" || a.name === "FunctionExpression");
  const prop = callee.name === "MemberExpression" ? textOf(src, child(callee, "PropertyName")) : name;
  const obj = callee.name === "MemberExpression" ? kids(callee)[0] : null;
  switch (prop) {
    case "setTimeout": return { head: ["After ", ...expr(c, args[1], "wait"), " milliseconds", ...(fnArg ? [] : [", run ", ...expr(c, args[0], "")])], body: fnArg };
    case "setInterval": return { head: ["Every ", ...expr(c, args[1], "time between"), " milliseconds", ...(fnArg ? [] : [", run ", ...expr(c, args[0], "")])], body: fnArg };
    case "requestAnimationFrame": return { head: ["On the next frame", ...(fnArg ? [] : [", run ", ...expr(c, args[0], "")])], body: fnArg };
    case "addEventListener": {
      const ev = args[0]?.name === "String" ? textOf(src, args[0]).slice(1, -1) : "";
      return { head: ["When ", ...(obj ? expr(c, obj, "") : ["it"]), ` ${ev ? eventWords(ev) : "gets something"}`, ...(fnArg ? [] : [", run ", ...expr(c, args[1], "")])], body: fnArg };
    }
    case "forEach": return obj ? { head: [`For each ${words(textOf(src, child(child(fnArg, "ParamList"), "VariableDefinition")) || "one")} in `, ...expr(c, obj, "list")], body: fnArg } : null;
    case "useEffect": return { head: [args[1] && textOf(src, args[1]) === "[]" ? "When it first appears" : args[1] ? ["When it appears, and whenever ", list(kids(args[1]).filter((k) => k.name !== "[" && k.name !== "]" && k.name !== ",").map((k) => words(textOf(src, k)))), " changes"].join("") : "Every time it is drawn"], body: fnArg };
  }
  return { head: callWords(c, call, true) };
}

/** A call as words: known ones read as what they do, any other as "run “name” with ...". */
function callWords(c: Ctx, call: SyntaxNode, asStep: boolean): Part[] {
  const { src } = c;
  const callee = kids(call)[0];
  const name = textOf(src, callee);
  const args = argsOf(call);
  const prop = callee.name === "MemberExpression" ? textOf(src, child(callee, "PropertyName")) : name;
  const obj = callee.name === "MemberExpression" ? kids(callee)[0] : null;
  const a = (i: number, label = words(prop)) => args[i] ? expr(c, args[i], label) : [];
  const all = (label = words(prop)) => args.flatMap((x, i) => [...(i ? [", "] : []), ...expr(c, x, label)]);
  const on = obj ? expr(c, obj, "") : [];
  switch (name) {
    case "console.log": case "console.info": case "console.debug": return ["Note in the console: ", ...all("note")];
    case "console.warn": case "console.error": return ["Warn in the console: ", ...all("warning")];
    case "alert": case "window.alert": return ["Pop up a message saying ", ...a(0, "message")];
    case "confirm": case "window.confirm": return ["the person's yes or no to ", ...a(0, "question")];
    case "prompt": case "window.prompt": return ["what the person types when asked ", ...a(0, "question")];
    case "fetch": return [asStep ? "Fetch " : "what comes back from ", ...a(0, "web address")];
    case "document.querySelector": case "document.getElementById": return ["the element ", ...a(0, "which element")];
    case "document.querySelectorAll": return ["every element ", ...a(0, "which elements")];
    case "document.createElement": return ["a new ", ...a(0, "kind of element"), " element"];
    case "Math.random": return ["a random number between 0 and 1"];
    case "Math.floor": return [...a(0), ", rounded down"];
    case "Math.ceil": return [...a(0), ", rounded up"];
    case "Math.round": return [...a(0), ", rounded"];
    case "Math.abs": return ["the size of ", ...a(0)];
    case "Math.min": return ["the smallest of ", ...all()];
    case "Math.max": return ["the largest of ", ...all()];
    case "Math.sqrt": return ["the square root of ", ...a(0)];
    case "JSON.stringify": return [...a(0), " as text"];
    case "JSON.parse": return [...a(0), " read back from text"];
    case "localStorage.setItem": return [asStep ? "Remember " : "remembering ", ...a(1, "what to remember"), " under the name ", ...a(0, "name it is kept under")];
    case "localStorage.getItem": return ["what was remembered as ", ...a(0, "name it is kept under")];
    case "localStorage.removeItem": return ["Forget what was remembered as ", ...a(0, "name it is kept under")];
    case "Number": case "parseInt": case "parseFloat": return [...a(0), " as a number"];
    case "String": return [...a(0), " as text"];
  }
  if (/^set[A-Z]/.test(name) && !obj) return [asStep ? "Change " : "changing ", words(name.slice(3)), " to ", ...a(0, words(name.slice(3)))];
  if (obj) switch (prop) {
    case "push": return [asStep ? "Add " : "adding ", ...all("item"), " to the end of ", ...on];
    case "pop": return ["the last item, taken off ", ...on];
    case "shift": return ["the first item, taken off ", ...on];
    case "unshift": return ["Add ", ...all("item"), " to the start of ", ...on];
    case "map": return [...on, ", each turned into ", ...a(0)];
    case "filter": return [...on, ", keeping only those where ", ...a(0)];
    case "find": return ["the first of ", ...on, " where ", ...a(0)];
    case "includes": return [...on, " includes ", ...a(0)];
    case "join": return [...on, " joined with ", ...a(0, "between them")];
    case "split": return [...on, " split at ", ...a(0, "where to split")];
    case "toFixed": return [...on, " with ", ...a(0, "decimal places"), " decimal places"];
    case "querySelector": return ["the element ", ...a(0, "which element"), " inside ", ...on];
    case "appendChild": case "append": return [asStep ? "Put " : "putting ", ...all(), " inside ", ...on];
    case "remove": if (!args.length) return [asStep ? "Remove " : "removing ", ...on]; break;
    case "focus": return [asStep ? "Put the focus on " : "focusing ", ...on];
    case "preventDefault": return ["Stop the browser doing its usual thing"];
    case "stopPropagation": return ["Keep it from reaching anything else"];
    case "play": return ["Play ", ...on];
    case "pause": return ["Pause ", ...on];
    case "json": return [...on, " read as data"];
    case "then": return [...on, ", then ", ...a(0)];
  }
  if (obj && /^classList$/.test(textOf(src, child(kids(callee)[0], "PropertyName")))) {
    const el = expr(c, kids(kids(callee)[0])[0], "");
    if (prop === "add") return ["Mark ", ...el, " as ", ...a(0, "mark")];
    if (prop === "remove") return ["Unmark ", ...el, " as ", ...a(0, "mark")];
    if (prop === "toggle") return ["Switch ", ...el, "'s ", ...a(0, "mark"), " mark on or off"];
    if (prop === "contains") return [...el, " is marked ", ...a(0, "mark")];
  }
  const who = obj ? [...on, `'s ${words(prop)}`] : [words(prop)];
  return [asStep ? "Run " : "the result of ", ...who, ...(args.length ? [" with ", ...all(`${words(prop)} input`)] : [])];
}

/** The thing a step changes, as words: "the player's speed", "count". */
function target(c: Ctx, n: SyntaxNode): Part[] {
  return expr(c, n, "");
}

// -------------------------------------------------------------- expressions --

function expr(c: Ctx, n: SyntaxNode | null | undefined, label: string): Part[] {
  if (!n) return [];
  const { b, src } = c;
  const t = textOf(src, n);
  switch (n.name) {
    case "Number": return [b.value({ kind: "number", from: n.from, to: n.to, label: label || "number" })];
    case "String": {
      const inside = t.slice(1, -1);
      if (/^#[0-9a-f]{3,8}$/i.test(inside) || /^(rgba?|hsla?)\(/.test(inside) || COLOUR_NAMES.has(inside.toLowerCase()) && /colou?r|background|fill|stroke/i.test(label)) {
        return [b.value({ kind: "colour", from: n.from + 1, to: n.to - 1, label: label || "colour" })];
      }
      return ["“", b.value({ kind: "text", from: n.from + 1, to: n.to - 1, label: label || "words", esc: "js", quote: t[0] }), "”"];
    }
    case "TemplateString": return template(c, n, label);
    case "BooleanLiteral": return [b.value({ kind: "bool", from: n.from, to: n.to, label: label || "yes or no" })];
    case "null": return ["nothing"];
    case "this": return ["itself"];
    case "VariableName": case "VariableDefinition": return [t === "undefined" ? "nothing" : words(t)];
    case "ParenthesizedExpression": return expr(c, unwrap(n), label);
    case "MemberExpression": {
      const k = kids(n);
      const prop = child(n, "PropertyName");
      if (prop) {
        const p = textOf(src, prop);
        if (p === "length") return ["the number of ", ...expr(c, k[0], "")];
        if (k[0].name === "this") return [`its ${words(p)}`];
        if (textOf(src, k[0]) === "Math" && p === "PI") return ["π"];
        return [...expr(c, k[0], ""), `'s ${words(p)}`];
      }
      const idx = k.find((x, i) => i > 0 && x.name !== "[" && x.name !== "]" && x.name !== "?.");
      return ["item ", ...expr(c, idx, "position"), " of ", ...expr(c, k[0], "")];
    }
    case "CallExpression": return callWords(c, n, false);
    case "NewExpression": {
      const cls = kids(n)[1];
      const args = argsOf(n);
      if (textOf(src, cls) === "Date") return [args.length ? "the date " : "the time now", ...args.flatMap((a) => expr(c, a, "date"))];
      return [`a new ${textOf(src, cls)}`, ...(args.length ? [" made from ", ...args.flatMap((a, i) => [...(i ? [", "] : []), ...expr(c, a, "input")])] : [])];
    }
    case "UnaryExpression": {
      const op = textOf(src, kids(n)[0]);
      const arg = kids(n)[1];
      if (op === "-" && arg?.name === "Number") return [b.value({ kind: "number", from: n.from, to: n.to, label: label || "number" })];
      if (op === "!") return ["not ", ...expr(c, arg, label)];
      if (op === "typeof") return ["the kind of ", ...expr(c, arg, label)];
      return [op, ...expr(c, arg, label)];
    }
    case "BinaryExpression": {
      const [l, op, r] = [kids(n)[0], kids(n)[1], kids(n)[2]];
      const o = textOf(src, op);
      const w = COMPARE[o] ?? ARITH[o] ?? (o === "instanceof" ? "is a" : o);
      const sideLabel = label || (l?.name === "VariableName" || l?.name === "MemberExpression" ? words(textOf(src, l).split(".").pop() ?? "") : "");
      return [...expr(c, l, sideLabel), ` ${w} `, ...expr(c, r, sideLabel)];
    }
    case "ConditionalExpression": {
      const k = kids(n).filter((x) => x.name !== "LogicOp" && x.name !== "?" && x.name !== ":");
      return [...expr(c, k[1], label), " if ", ...expr(c, k[0], "condition"), ", otherwise ", ...expr(c, k[2], label)];
    }
    case "ArrayExpression": {
      const items = kids(n).filter((k) => !["[", "]", ","].includes(k.name));
      if (!items.length) return ["an empty list"];
      return ["a list of ", ...items.flatMap((x, i) => [...(i ? [", "] : []), ...expr(c, x, label ? `${label} item` : "item")])];
    }
    case "ObjectExpression": {
      const props = children(n, "Property");
      if (!props.length) return ["an empty group"];
      return ["a group with ", ...props.flatMap((p, i) => {
        const key = textOf(src, child(p, "PropertyDefinition", "PropertyName", "String")).replace(/^["']|["']$/g, "");
        const v = kids(p).at(-1);
        const own = !v || v.name === "PropertyDefinition";
        return [...(i ? [", "] : []), words(key), ...(own ? [] : [" ", ...expr(c, v, words(key))])];
      })];
    }
    case "ArrowFunction": case "FunctionExpression": {
      const block = child(n, "Block");
      if (!block) return ["doing ", ...expr(c, kids(n).at(-1), label)];
      const steps = kids(block).filter((k) => k.name !== "{" && k.name !== "}");
      if (steps.length === 1 && steps[0].name === "ExpressionStatement") return ["doing ", ...expr(c, kids(steps[0])[0], label)];
      return code(c, n);
    }
    case "AwaitExpression": return [...expr(c, kids(n).at(-1), label), " (once it arrives)"];
    case "AssignmentExpression": return ["setting ", ...expr(c, kids(n)[0], ""), " to ", ...expr(c, kids(n).at(-1), label)];
    case "PostfixExpression": return [...expr(c, kids(n)[0], label), /\+\+/.test(t) ? " (then add 1)" : " (then take 1)"];
    case "JSXElement": return [`the screen part ${jsxName(src, n)}`];
    case "RegExp": return ["the pattern ", { code: t }];
    default: return code(c, n);
  }
}

function template(c: Ctx, n: SyntaxNode, label: string): Part[] {
  const out: Part[] = ["“"];
  let at = n.from + 1;
  for (const k of children(n, "Interpolation")) {
    if (k.from > at) out.push(c.b.value({ kind: "text", from: at, to: k.from, label: label || "words", esc: "js", quote: "`" }));
    const inner = kids(k).find((x) => x.name !== "InterpolationStart" && x.name !== "InterpolationEnd");
    out.push("‹", ...expr(c, inner, label), "›");
    at = k.to;
  }
  if (n.to - 1 > at) out.push(c.b.value({ kind: "text", from: at, to: n.to - 1, label: label || "words", esc: "js", quote: "`" }));
  out.push("”");
  return out;
}

/** Code with no plainer reading: shown as code, but every value in it still a value. */
function code(c: Ctx, n: SyntaxNode): Part[] {
  const out: Part[] = [];
  let at = n.from;
  const walk = (x: SyntaxNode) => {
    if (x.name === "Number" || x.name === "String" || x.name === "BooleanLiteral" || (x.name === "UnaryExpression" && /^-\s*\d/.test(textOf(c.src, x)))) {
      if (x.from > at) out.push({ code: c.src.slice(at, x.from) });
      out.push(...expr(c, x, "value").filter((p) => p !== "“" && p !== "”"));
      at = x.to;
      return;
    }
    for (const k of kids(x)) walk(k);
  };
  walk(n);
  if (n.to > at) out.push({ code: c.src.slice(at, n.to) });
  return out.map((p) => typeof p === "object" && "code" in p ? { code: p.code.replace(/\s+/g, " ") } : p);
}

// ---------------------------------------------------------------------- JSX --

function jsxName(src: string, el: SyntaxNode): string {
  const open = child(el, "JSXOpenTag", "JSXSelfClosingTag");
  const id = child(open, "JSXBuiltin", "JSXIdentifier", "JSXMemberExpression", "JSXNamespacedName");
  return id ? textOf(src, id) : "";
}

const PIXEL_KEYS = /^(width|height|top|left|right|bottom|margin|padding|gap|fontSize|borderRadius|borderWidth|minWidth|maxWidth|minHeight|maxHeight|inset|lineHeightPx)/;

function jsx(c: Ctx, el: SyntaxNode, depth: number) {
  const { b, src } = c;
  if (el.name === "JSXFragment" || (el.name === "JSXElement" && child(el, "JSXFragmentTag"))) {
    for (const k of kids(el)) if (/^JSX(Element|Text|Escape|Fragment)$/.test(k.name)) jsxChild(c, k, depth);
    return;
  }
  if (el.name !== "JSXElement") { jsxChild(c, el, depth); return; }
  const open = child(el, "JSXOpenTag", "JSXSelfClosingTag");
  const tag = jsxName(src, el);
  const content = kids(el).filter((k) => /^JSX(Element|Text|Escape|Fragment)$/.test(k.name) && !(k.name === "JSXText" && !textOf(src, k).trim()));
  const head: Part[] = [capital(tagNoun(tag))];
  const later: Array<() => void> = [];
  for (const a of children(open, "JSXAttribute", "JSXSpreadAttribute")) {
    if (a.name === "JSXSpreadAttribute") { head.push(", with everything in ", ...expr(c, kids(a).find((k) => !["{", "}", "Spread"].includes(k.name) && !textOf(src, k).startsWith("...")) ?? a, "")); continue; }
    const name = textOf(src, child(a, "JSXIdentifier", "JSXNamespacedName"));
    const val = child(a, "JSXAttributeValue", "JSXEscape");
    const event = handlerEvent(name);
    if (name === "key" || name === "ref") continue;
    if (event && val?.name === "JSXEscape") {
      const fn = kids(val).find((k) => k.name !== "{" && k.name !== "}");
      later.push(() => {
        const u = fn ? unwrap(fn) : null;
        if (u && /^(ArrowFunction|FunctionExpression)$/.test(u.name) && child(u, "Block")) {
          b.line([`When it ${eventWords(event)}:`], a.from, a.to, depth + 1, "head");
          fnBody(c, u, depth + 2, true);
        } else if (u && /^(ArrowFunction|FunctionExpression)$/.test(u.name)) {
          const last = kids(u).at(-1)!;
          const step = last.name === "CallExpression" ? callStatement(c, last)?.head ?? expr(c, last, "") : expr(c, last, "");
          b.line([`When it ${eventWords(event)}: `, ...step], a.from, a.to, depth + 1);
        } else b.line([`When it ${eventWords(event)}, run `, ...expr(c, fn, "")], a.from, a.to, depth + 1);
      });
      continue;
    }
    if (name === "style" && val?.name === "JSXEscape") {
      const obj = kids(val).find((k) => k.name === "ObjectExpression");
      if (obj) {
        later.push(() => {
          b.line(["Its look:"], a.from, obj.from, depth + 1, "head");
          for (const p of children(obj, "Property")) {
            const key = textOf(src, child(p, "PropertyDefinition", "PropertyName", "String")).replace(/^["']|["']$/g, "");
            const v = kids(p).at(-1)!;
            const parts = expr(c, v, words(key));
            if (v.name === "Number" && PIXEL_KEYS.test(key)) {
              const id = (parts[0] as { v: string }).v;
              Object.assign(b.values[id], { unit: "px", unitWords: "pixels" });
              parts.push(" pixels");
            }
            const label = cssLabel(key.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`));
            b.line([label.endsWith(" ") ? label : `${label}: `, ...parts], p.from, p.to, depth + 2);
          }
        });
        continue;
      }
    }
    head.push(...attribute(c, name, val));
  }
  // A thing with only words in it reads in one line: "A button reading “Save”".
  if (content.length === 1 && content[0].name === "JSXText") {
    head.push(", reading ", ...jsxText(c, content[0]));
    b.line(head, el.from, el.to, depth);
    for (const l of later) l();
    return;
  }
  b.line(content.length ? [...head, ", holding:"] : head, el.from, content.length ? (content[0].from) : el.to, depth, content.length ? "head" : undefined);
  for (const l of later) l();
  for (const k of content) jsxChild(c, k, depth + 1);
}

function attribute(c: Ctx, name: string, val: SyntaxNode | null): Part[] {
  const { b, src } = c;
  const text = (label: string): Part[] => {
    if (!val) return [];
    if (val.name === "JSXAttributeValue") {
      const t = textOf(src, val);
      return ["“", b.value({ kind: "text", from: val.from + 1, to: val.to - 1, label, esc: "attr", quote: t[0] }), "”"];
    }
    return expr(c, kids(val).find((k) => k.name !== "{" && k.name !== "}"), label);
  };
  if (!val) return [`, ${ATTR_ALONE[name] ?? words(name)}`];
  switch (name) {
    case "className": case "class": return [", marked ", ...text("marks")];
    case "id": return [", named ", ...text("name")];
    case "src": return [", showing ", ...text("picture or file")];
    case "href": case "to": return [", going to ", ...text("where it goes")];
    case "alt": return [", described as ", ...text("description")];
    case "placeholder": return [", hinting ", ...text("hint")];
    case "title": return [", with the tip ", ...text("tip")];
    case "type": return [", of the kind ", ...text("kind")];
    case "value": case "defaultValue": return [", holding ", ...text("what it holds")];
    case "disabled": return [", switched off when ", ...text("switched off")];
    case "width": return [", ", ...text("width"), " wide"];
    case "height": return [", ", ...text("height"), " tall"];
    default: return [`, with ${words(name)} `, ...text(words(name))];
  }
}

const ATTR_ALONE: Record<string, string> = { disabled: "switched off", checked: "ticked", required: "needed", autoFocus: "focused first", hidden: "hidden", multiple: "taking several" };

function jsxText(c: Ctx, t: SyntaxNode): Part[] {
  const raw = textOf(c.src, t);
  const lead = raw.length - raw.trimStart().length;
  const trail = raw.length - raw.trimEnd().length;
  return ["“", c.b.value({ kind: "text", from: t.from + lead, to: t.to - trail, label: "words shown", esc: "html" }), "”"];
}

function jsxChild(c: Ctx, k: SyntaxNode, depth: number) {
  const { b, src } = c;
  if (k.name === "JSXText") { b.line(["The words ", ...jsxText(c, k)], k.from, k.to, depth); return; }
  if (k.name === "JSXElement" || k.name === "JSXFragment") { jsx(c, k, depth); return; }
  if (k.name !== "JSXEscape") return;
  const e = kids(k).find((x) => x.name !== "{" && x.name !== "}");
  if (!e) return;
  const u = unwrap(e);
  // {ok && <Thing/>}: shown only when.
  if (u.name === "BinaryExpression" && textOf(src, kids(u)[1]) === "&&" && /^JSX/.test(unwrap(kids(u)[2]).name)) {
    b.line(["Only when ", ...expr(c, kids(u)[0], "condition"), ":"], k.from, kids(u)[2].from, depth, "head");
    jsx(c, unwrap(kids(u)[2]), depth + 1);
    return;
  }
  // {items.map(item => <Li/>)}: one for each.
  if (u.name === "CallExpression" && kids(u)[0].name === "MemberExpression" && textOf(src, child(kids(u)[0], "PropertyName")) === "map") {
    const fn = argsOf(u)[0];
    const param = textOf(src, child(child(fn, "ParamList"), "VariableDefinition")) || textOf(src, kids(fn ?? u)[0]);
    const body = fn ? (child(fn, "Block") ? kids(child(fn, "Block")).find((s) => s.name === "ReturnStatement") : kids(fn).at(-1)) : null;
    const el = body ? unwrap(body.name === "ReturnStatement" ? kids(body)[1] ?? body : body) : null;
    b.line([`For each ${words(param)} in `, ...expr(c, kids(kids(u)[0])[0], "list"), ":"], k.from, el?.from ?? k.to, depth, "head");
    if (el && /^JSX/.test(el.name)) jsx(c, el, depth + 1);
    return;
  }
  if (u.name === "ConditionalExpression") {
    const parts = kids(u).filter((x) => x.name !== "LogicOp" && x.name !== "?" && x.name !== ":");
    b.line(["If ", ...expr(c, parts[0], "condition"), ":"], k.from, parts[1].from, depth, "head");
    if (/^JSX/.test(unwrap(parts[1]).name)) jsx(c, unwrap(parts[1]), depth + 1); else b.line(["Shows ", ...expr(c, parts[1], "")], parts[1].from, parts[1].to, depth + 1);
    b.line(["Otherwise:"], parts[1].to, parts[2].from, depth, "head");
    if (/^JSX/.test(unwrap(parts[2]).name)) jsx(c, unwrap(parts[2]), depth + 1); else b.line(["Shows ", ...expr(c, parts[2], "")], parts[2].from, parts[2].to, depth + 1);
    return;
  }
  if (e.name === "BlockComment") return;
  b.line(["Shows ", ...expr(c, e, "shown")], k.from, k.to, depth);
}
