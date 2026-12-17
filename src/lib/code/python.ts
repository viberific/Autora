/**
 * Python in plain English, read the way the JavaScript reader reads: the values a script starts with, each function as
 * the steps it takes, each class as what one of its things is, and every number, word and yes/no an editable value.
 */
import { parser } from "@lezer/python";
import type { SyntaxNode } from "@lezer/common";
import { Builder, type Part, type Translation } from "./model";
import { child, children, kids, textOf } from "./tree";
import { ARITH, capital, COMPARE, list, words } from "./words";

type Ctx = { b: Builder; src: string };
const BOOLS: [string, string] = ["True", "False"];

export function translatePython(src: string, offset = 0): Translation {
  const b = new Builder(src, offset);
  const c: Ctx = { b, src };
  let notes: SyntaxNode[] = [];
  let run: { kind: "uses" | "values" | "steps"; items: { n: SyntaxNode; notes: SyntaxNode[] }[] } | null = null;
  const flush = () => {
    if (!run) return;
    const { kind, items } = run;
    run = null;
    b.open(kind === "uses" ? "What it uses" : kind === "values" ? "Values it starts with" : "What it does when it runs", kind === "values" ? "setting" : "code", items[0].notes[0]?.from ?? items[0].n.from, items[items.length - 1].n.to);
    for (const { n, notes: own } of items) { takeNotes(c, own, 0); statement(c, n, 0); }
    b.close();
  };
  for (const n of kids(parser.parse(src).topNode)) {
    if (n.name === "Comment") { notes.push(n); continue; }
    const piece = /^(FunctionDefinition|ClassDefinition|DecoratedStatement)$/.test(n.name) || isMain(c, n);
    const kind = piece ? null : /^Import/.test(n.name) ? "uses" : n.name === "AssignStatement" && plainValue(c, n) ? "values" : "steps";
    if (kind) {
      if (run && run.kind !== kind) flush();
      run ??= { kind, items: [] };
      run.items.push({ n, notes });
      notes = [];
      continue;
    }
    flush();
    pieceOf(c, n, notes);
    notes = [];
  }
  flush();
  if (notes.length) { b.open("A note", "note", notes[0].from, notes[notes.length - 1].to); takeNotes(c, notes, 0); b.close(); }
  return b.done("python");
}

const isMain = (c: Ctx, n: SyntaxNode) => n.name === "IfStatement" && /__name__\s*==\s*["']__main__["']/.test(textOf(c.src, n).split("\n")[0]);

function plainValue(c: Ctx, n: SyntaxNode): boolean {
  return !kids(n).some((k) => k.name === "CallExpression" || k.name === "LambdaExpression");
}

function takeNotes(c: Ctx, notes: SyntaxNode[], depth: number) {
  for (const n of notes) c.b.line([textOf(c.src, n).replace(/^#+\s?/, "")], n.from, n.to, depth, "note");
}

function pieceOf(c: Ctx, n: SyntaxNode, notes: SyntaxNode[]) {
  const { b, src } = c;
  const from = notes[0]?.from ?? n.from;
  if (isMain(c, n)) {
    b.open("When this file is run by itself", "code", from, n.to);
    takeNotes(c, notes, 0);
    block(c, child(n, "Body"), 0);
    b.close();
    return;
  }
  let fn = n, heads: Part[][] = [];
  if (n.name === "DecoratedStatement") {
    heads = children(n, "Decorator").map((d) => decorator(c, d));
    fn = child(n, "FunctionDefinition", "ClassDefinition") ?? n;
  }
  const name = textOf(src, child(fn, "VariableName"));
  if (fn.name === "ClassDefinition") {
    const base = kids(child(fn, "ArgList")).filter((k) => k.name === "VariableName").map((k) => textOf(src, k));
    b.open(`What a “${name}” is${base.length ? ` (a kind of ${list(base)})` : ""}`, "code", from, n.to);
    takeNotes(c, notes, 0);
    for (const s of kids(child(fn, "Body"))) {
      if (s.name === ":") continue;
      if (s.name === "FunctionDefinition" || s.name === "DecoratedStatement") {
        const f = s.name === "FunctionDefinition" ? s : child(s, "FunctionDefinition")!;
        const m = textOf(src, child(f, "VariableName"));
        const p = params(c, child(f, "ParamList"));
        const head = m === "__init__" ? "When one is made" : m === "__str__" || m === "__repr__" ? "How one is written out" : `How it does “${words(m)}”`;
        b.line([`${head}${p ? ` (given ${p})` : ""}:`], s.from, child(f, "Body")?.from ?? s.to, 0, "head");
        block(c, child(f, "Body"), 1);
      } else if (s.name === "AssignStatement") {
        b.line([`Each one's ${words(textOf(src, kids(s)[0]))} starts at `, ...expr(c, kids(s).at(-1), words(textOf(src, kids(s)[0])))], s.from, s.to, 0);
      } else statement(c, s, 0);
    }
    b.close();
    return;
  }
  const route = heads.find((h) => h.length && typeof h[0] === "string" && h[0].startsWith("When someone"));
  const p = params(c, child(fn, "ParamList"));
  b.open(route ? b.plain(route) : `How to ${words(name)}${p ? ` (given ${p})` : ""}`, "code", from, n.to);
  takeNotes(c, notes, 0);
  for (const [i, h] of heads.entries()) b.line(h, children(n, "Decorator")[i].from, children(n, "Decorator")[i].to, 0);
  block(c, child(fn, "Body"), 0);
  b.close();
}

function decorator(c: Ctx, d: SyntaxNode): Part[] {
  const t = textOf(c.src, d).trim();
  const m = /\.(route|get|post|put|delete|patch)\s*\(/.exec(t);
  const s = child(child(d, "ArgList"), "String");
  if (m && s) {
    const method = m[1] === "route" ? "visits" : m[1] === "get" ? "visits" : `sends a ${m[1].toUpperCase()} to`;
    return [`When someone ${method} `, ...str(c, s, "address")];
  }
  return [`Wrapped by ${t.slice(1)}`];
}

function params(c: Ctx, p: SyntaxNode | null): string {
  return list(kids(p).filter((k) => k.name === "VariableName").map((k) => textOf(c.src, k)).filter((n) => n !== "self" && n !== "cls").map(words));
}

function block(c: Ctx, body: SyntaxNode | null, depth: number) {
  for (const s of kids(body)) if (s.name !== ":") statement(c, s, depth);
}

function statement(c: Ctx, n: SyntaxNode, depth: number) {
  const { b, src } = c;
  switch (n.name) {
    case "Comment": b.line([textOf(src, n).replace(/^#+\s?/, "")], n.from, n.to, depth, "note"); return;
    case "ImportStatement": {
      const names = children(n, "VariableName").map((k) => textOf(src, k));
      const from = kids(n)[0].name === "from";
      b.line(from ? [`Uses ${list(names.slice(1).map((x) => `“${x}”`))} from “${names[0]}”`] : [`Uses ${list(names.map((x) => `“${x}”`))}`], n.from, n.to, depth);
      return;
    }
    case "AssignStatement": {
      const k = kids(n);
      const targets = k.filter((x, i) => k[i + 1]?.name === "AssignOp");
      const value = k.at(-1)!;
      const name = textOf(src, targets[0]);
      const label = words(name.split(".").pop() ?? name);
      b.line([depth === 0 && !name.includes(".") && !name.includes("[") ? `${capital(words(name))} is ` : "Set ", ...(depth === 0 && !name.includes(".") && !name.includes("[") ? [] : [...expr(c, targets[0], ""), " to "]), ...expr(c, value, label)], n.from, n.to, depth);
      return;
    }
    case "UpdateStatement": {
      const [l, op, r] = [kids(n)[0], textOf(src, kids(n)[1]), kids(n).at(-1)!];
      const label = words(textOf(src, l).split(".").pop() ?? "");
      const parts: Part[] = op === "+=" ? ["Add ", ...expr(c, r, label), " to ", ...expr(c, l, "")]
        : op === "-=" ? ["Take ", ...expr(c, r, label), " away from ", ...expr(c, l, "")]
        : op === "*=" ? ["Multiply ", ...expr(c, l, ""), " by ", ...expr(c, r, label)]
        : op === "/=" ? ["Divide ", ...expr(c, l, ""), " by ", ...expr(c, r, label)]
        : ["Change ", ...expr(c, l, ""), ` (${op}) `, ...expr(c, r, label)];
      b.line(parts, n.from, n.to, depth);
      return;
    }
    case "ExpressionStatement": {
      const e = kids(n)[0];
      if (e?.name === "CallExpression") b.line(call(c, e, true), n.from, n.to, depth);
      else if (e?.name === "String" && depth >= 0) b.line([textOf(src, e).replace(/^[rubf]*("""|'''|"|')|("""|'''|"|')$/gi, "").trim()], n.from, n.to, depth, "note");
      else b.line(expr(c, e, "value"), n.from, n.to, depth);
      return;
    }
    case "IfStatement": {
      const k = kids(n);
      let i = 0;
      while (i < k.length) {
        const kw = textOf(src, k[i]);
        if (kw === "if" || kw === "elif") {
          const cond = k[i + 1], body = k[i + 2];
          b.line([kw === "if" ? "If " : "Otherwise, if ", ...expr(c, cond, "condition"), ":"], k[i].from, body?.from ?? n.to, depth, "head");
          block(c, body, depth + 1);
          i += 3;
        } else if (kw === "else") {
          b.line(["Otherwise:"], k[i].from, k[i + 1]?.from ?? n.to, depth, "head");
          block(c, k[i + 1], depth + 1);
          i += 2;
        } else i += 1;
      }
      return;
    }
    case "ForStatement": {
      const k = kids(n);
      const inAt = k.findIndex((x) => x.name === "in");
      const target = k.slice(1, inAt).map((x) => textOf(src, x)).filter((x) => x !== ",").join(", ");
      const over = k[inAt + 1];
      const body = child(n, "Body");
      // for i in range(10): "Repeat [10] times".
      if (over?.name === "CallExpression" && textOf(src, kids(over)[0]) === "range") {
        const args = kids(child(over, "ArgList")).filter((x) => !["(", ")", ","].includes(x.name));
        if (args.length === 1) b.line(["Repeat ", ...expr(c, args[0], "times"), " times:"], n.from, body?.from ?? n.to, depth, "head");
        else b.line([`Count ${words(target)} from `, ...expr(c, args[0], "first"), " up to before ", ...expr(c, args[1], "last"), ...(args[2] ? [", in steps of ", ...expr(c, args[2], "step")] : []), ":"], n.from, body?.from ?? n.to, depth, "head");
      } else b.line([`For each ${words(target)} in `, ...expr(c, over, "list"), ":"], n.from, body?.from ?? n.to, depth, "head");
      block(c, body, depth + 1);
      return;
    }
    case "WhileStatement": {
      const body = child(n, "Body");
      const cond = kids(n)[1];
      b.line([textOf(src, cond) === "True" ? "Keep repeating forever:" : "Keep repeating while ", ...(textOf(src, cond) === "True" ? [] : [...expr(c, cond, "condition"), ":"])], n.from, body?.from ?? n.to, depth, "head");
      block(c, body, depth + 1);
      return;
    }
    case "ReturnStatement": {
      const e = kids(n)[1];
      b.line(e ? ["Gives back ", ...expr(c, e, "result")] : ["Stop here"], n.from, n.to, depth);
      return;
    }
    case "TryStatement": {
      for (const [i, k] of kids(n).entries()) {
        const kw = k.name;
        if (kw === "try") b.line(["Try this:"], k.from, kids(n)[i + 1]?.from ?? k.to, depth, "head");
        else if (kw === "except") {
          const what = kids(n).slice(i + 1).find((x) => x.name === "VariableName" || x.name === "Body");
          b.line([what?.name === "VariableName" ? `If it fails with ${words(textOf(src, what))}:` : "If it goes wrong:"], k.from, k.to, depth, "head");
        } else if (kw === "finally") b.line(["Either way, afterwards:"], k.from, k.to, depth, "head");
        else if (kw === "else") b.line(["If nothing went wrong:"], k.from, k.to, depth, "head");
        else if (kw === "Body") block(c, k, depth + 1);
      }
      return;
    }
    case "WithStatement": {
      const k = kids(n);
      const what = k[1];
      const asAt = k.findIndex((x) => x.name === "as");
      const body = child(n, "Body");
      b.line(["With ", ...expr(c, what, ""), ...(asAt >= 0 ? [` (called ${words(textOf(src, k[asAt + 1]))})`] : []), ":"], n.from, body?.from ?? n.to, depth, "head");
      block(c, body, depth + 1);
      return;
    }
    case "FunctionDefinition": case "DecoratedStatement": {
      const f = n.name === "FunctionDefinition" ? n : child(n, "FunctionDefinition") ?? n;
      const p = params(c, child(f, "ParamList"));
      b.line([`How to ${words(textOf(src, child(f, "VariableName")))}${p ? ` (given ${p})` : ""}:`], n.from, child(f, "Body")?.from ?? n.to, depth, "head");
      block(c, child(f, "Body"), depth + 1);
      return;
    }
    case "PassStatement": b.line(["Nothing to do here"], n.from, n.to, depth); return;
    case "BreakStatement": b.line(["Stop repeating"], n.from, n.to, depth); return;
    case "ContinueStatement": b.line(["Skip to the next one"], n.from, n.to, depth); return;
    case "RaiseStatement": b.line(["Stop with the problem ", ...expr(c, kids(n)[1], "problem")], n.from, n.to, depth); return;
    case "GlobalStatement": case "NonlocalStatement": b.line([`Uses ${list(children(n, "VariableName").map((x) => words(textOf(src, x))))} from outside`], n.from, n.to, depth); return;
    case "AssertStatement": b.line(["Makes sure ", ...expr(c, kids(n)[1], "condition")], n.from, n.to, depth); return;
    case "Body": block(c, n, depth); return;
    case "ClassDefinition": b.line([`A kind of thing called “${textOf(src, child(n, "VariableName"))}”`], n.from, n.to, depth); return;
    case "⚠": return;
    default: b.line(code(c, n), n.from, n.to, depth);
  }
}

function str(c: Ctx, n: SyntaxNode, label: string): Part[] {
  const t = textOf(c.src, n);
  const m = /^([rRbBuUfF]*)("""|'''|"|')/.exec(t);
  if (!m) return [{ code: t }];
  const open = m[0].length, close = m[2].length;
  if (/r/i.test(m[1])) return ["“", c.b.value({ kind: "text", from: n.from + open, to: n.to - close, label, esc: "plain" }), "”"];
  return ["“", c.b.value({ kind: "text", from: n.from + open, to: n.to - close, label, esc: "py", quote: m[2][0] }), "”"];
}

const CALLS: Record<string, (a: (i: number, l?: string) => Part[], all: () => Part[]) => Part[]> = {
  print: (_, all) => ["Show ", ...all()],
  input: (a) => ["what the person types when asked ", ...a(0, "question")],
  "time.sleep": (a) => ["Wait ", ...a(0, "seconds"), " seconds"],
  sleep: (a) => ["Wait ", ...a(0, "seconds"), " seconds"],
  len: (a) => ["the number of items in ", ...a(0)],
  int: (a) => [...a(0), " as a whole number"],
  float: (a) => [...a(0), " as a number"],
  str: (a) => [...a(0), " as text"],
  open: (a) => ["the file ", ...a(0, "file")],
  range: (a, all) => ["the numbers in ", ...all()],
  "random.randint": (a) => ["a random whole number from ", ...a(0, "lowest"), " to ", ...a(1, "highest")],
  "random.random": () => ["a random number between 0 and 1"],
  "random.choice": (a) => ["a random one of ", ...a(0)],
  "math.sqrt": (a) => ["the square root of ", ...a(0)],
  round: (a) => [...a(0), ", rounded"],
  abs: (a) => ["the size of ", ...a(0)],
  min: (_, all) => ["the smallest of ", ...all()],
  max: (_, all) => ["the largest of ", ...all()],
  sum: (a) => ["the total of ", ...a(0)],
  sorted: (a) => [...a(0), ", sorted"],
  "json.dumps": (a) => [...a(0), " as text"],
  "json.loads": (a) => [...a(0), " read back from text"],
  "requests.get": (a) => ["what comes back from ", ...a(0, "web address")],
  "requests.post": (a) => ["what comes back from sending to ", ...a(0, "web address")],
  "os.getenv": (a) => ["the setting ", ...a(0, "setting name"), " from the computer"],
  "os.environ.get": (a) => ["the setting ", ...a(0, "setting name"), " from the computer"],
};

function call(c: Ctx, n: SyntaxNode, step: boolean): Part[] {
  const { src } = c;
  const callee = kids(n)[0];
  const name = textOf(src, callee);
  // Each argument: a value, or a named one (port=8080), which reads as "port [8080]".
  const raw = kids(child(n, "ArgList")).filter((k) => !["(", ")"].includes(k.name));
  const groups: SyntaxNode[][] = [[]];
  for (const k of raw) { if (k.name === ",") groups.push([]); else groups[groups.length - 1].push(k); }
  const args = groups.filter((g) => g.length === 1).map((g) => g[0]);
  const named = groups.filter((g) => g.length === 3 && g[1].name === "AssignOp");
  const fnLabel = words(name.split(".").pop() ?? name);
  const a = (i: number, l = fnLabel) => args[i] ? expr(c, args[i], l) : [];
  const all = () => [
    ...args.flatMap((x, i) => [...(i ? [", "] : []), ...expr(c, x, fnLabel)]),
    ...named.flatMap((g, i) => [...(i || args.length ? [", "] : []), `${words(textOf(src, g[0]))} `, ...expr(c, g[2], words(textOf(src, g[0])))]),
  ];
  const known = CALLS[name];
  if (known) { const p = known(a, all); return step && typeof p[0] === "string" ? p : step ? ["Work out ", ...p] : p; }
  const hasArgs = args.length > 0 || named.length > 0;
  if (callee.name === "MemberExpression") {
    const obj = kids(callee)[0], prop = textOf(src, child(callee, "PropertyName"));
    const on = expr(c, obj, "");
    switch (prop) {
      case "append": return ["Add ", ...all(), " to the end of ", ...on];
      case "remove": return ["Take ", ...all(), " out of ", ...on];
      case "pop": return ["the last item, taken off ", ...on];
      case "get": return ["the ", ...a(0, "key"), " in ", ...on, ...(args[1] ? [", or ", ...a(1, "default")] : [])];
      case "read": return ["what is in ", ...on];
      case "write": return ["Write ", ...a(0, "what is written"), " into ", ...on];
      case "split": return [...on, " split", ...(args[0] ? [" at ", ...a(0, "where to split")] : [" into words"])];
      case "join": return [...a(0), " joined with ", ...on];
      case "strip": return [...on, " without spaces at the ends"];
      case "lower": return [...on, " in small letters"];
      case "upper": return [...on, " in capitals"];
      case "format": return [...on, " filled in with ", ...all()];
    }
    return [step ? "Run " : "the result of ", ...on, `'s ${words(prop)}`, ...(hasArgs ? [" with ", ...all()] : [])];
  }
  return [step ? "Run " : "the result of ", words(name), ...(hasArgs ? [" with ", ...all()] : [])];
}

function expr(c: Ctx, n: SyntaxNode | null | undefined, label: string): Part[] {
  if (!n) return [];
  const { b, src } = c;
  const t = textOf(src, n);
  switch (n.name) {
    case "Number": return [b.value({ kind: "number", from: n.from, to: n.to, label: label || "number" })];
    case "String": return str(c, n, label || "words");
    case "FormatString": {
      const out: Part[] = ["“"];
      const m = /^([rRbBuUfF]*)("""|'''|"|')/.exec(t)!;
      let at = n.from + m[0].length;
      const end = n.to - m[2].length;
      for (const r of children(n, "FormatReplacement")) {
        if (r.from > at) out.push(b.value({ kind: "text", from: at, to: r.from, label: label || "words", esc: "py", quote: m[2][0] }));
        out.push("‹", ...expr(c, kids(r).find((x) => x.name !== "{" && x.name !== "}"), label), "›");
        at = r.to;
      }
      if (end > at) out.push(b.value({ kind: "text", from: at, to: end, label: label || "words", esc: "py", quote: m[2][0] }));
      out.push("”");
      return out;
    }
    case "Boolean": return [b.value({ kind: "bool", from: n.from, to: n.to, label: label || "yes or no", bools: BOOLS })];
    case "None": return ["nothing"];
    case "VariableName": return [t === "self" ? "itself" : words(t)];
    case "MemberExpression": {
      const k = kids(n);
      const prop = child(n, "PropertyName");
      if (prop) return textOf(src, k[0]) === "self" ? [`its ${words(textOf(src, prop))}`] : [...expr(c, k[0], ""), `'s ${words(textOf(src, prop))}`];
      const idx = k.find((x, i) => i > 0 && x.name !== "[" && x.name !== "]");
      return ["the ", ...expr(c, idx, "key"), " of ", ...expr(c, k[0], "")];
    }
    case "CallExpression": return call(c, n, false);
    case "ParenthesizedExpression": return expr(c, kids(n).find((k) => k.name !== "(" && k.name !== ")"), label);
    case "UnaryExpression": {
      const op = textOf(src, kids(n)[0]);
      const arg = kids(n)[1];
      if (op === "-" && arg?.name === "Number") return [b.value({ kind: "number", from: n.from, to: n.to, label: label || "number" })];
      if (op === "not") return ["not ", ...expr(c, arg, label)];
      return [op, ...expr(c, arg, label)];
    }
    case "BinaryExpression": {
      const k = kids(n);
      const l = k[0], r = k.at(-1)!;
      const op = k.slice(1, -1).map((x) => textOf(src, x)).join(" ");
      const w = COMPARE[op] ?? ARITH[op] ?? (op === "//" ? "divided by (whole)" : op);
      const sideLabel = label || words(textOf(src, l).split(".").pop() ?? "");
      return [...expr(c, l, sideLabel), ` ${w} `, ...expr(c, r, sideLabel)];
    }
    case "ConditionalExpression": {
      const k = kids(n).filter((x) => x.name !== "if" && x.name !== "else");
      return [...expr(c, k[0], label), " if ", ...expr(c, k[1], "condition"), ", otherwise ", ...expr(c, k[2], label)];
    }
    case "ArrayExpression": case "TupleExpression": case "SetExpression": {
      const items = kids(n).filter((k) => !["[", "]", "(", ")", "{", "}", ","].includes(k.name));
      if (!items.length) return ["an empty list"];
      return ["a list of ", ...items.flatMap((x, i) => [...(i ? [", "] : []), ...expr(c, x, label ? `${label} item` : "item")])];
    }
    case "DictionaryExpression": {
      const k = kids(n).filter((x) => !["{", "}", ","].includes(x.name));
      if (!k.length) return ["an empty group"];
      const out: Part[] = ["a group with "];
      for (let i = 0; i + 2 < k.length + 1; i += 3) {
        const key = k[i], val = k[i + 2];
        if (!key || !val) break;
        const kw = key.name === "String" ? textOf(src, key).slice(1, -1) : textOf(src, key);
        out.push(...(i ? [", "] : []), `${words(kw)} `, ...expr(c, val, words(kw)));
      }
      return out;
    }
    case "LambdaExpression": return ["doing ", ...expr(c, kids(n).at(-1), label)];
    case "AwaitExpression": return [...expr(c, kids(n).at(-1), label), " (once it arrives)"];
    default: return code(c, n);
  }
}

function code(c: Ctx, n: SyntaxNode): Part[] {
  const out: Part[] = [];
  let at = n.from;
  const walk = (x: SyntaxNode) => {
    if (x.name === "Number" || x.name === "String" || x.name === "Boolean") {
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
