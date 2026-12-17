/**
 * Line-by-line readers, for code with no grammar here: GDScript (Godot's game scripts), read by indentation into what
 * happens when, and any other text, where each line keeps its code but every number, word in quotes and yes/no in it
 * is still a value to change.
 */
import { Builder, type Part, type Translation } from "./model";
import { capital, list, words } from "./words";

/** The literals on one line, as code with values between: the reading of last resort. */
function lineParts(b: Builder, text: string, at: number, label = "value", phrases = true): Part[] {
  const out: Part[] = [];
  const re = /\bInput\.is_action_(just_pressed|pressed|just_released)\(\s*("[^"\n]*"|'[^'\n]*')\s*\)|("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*')|(#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b)|(?<![\w.])(-?\d+(?:\.\d+)?)(?![\w.])|\b(true|false|True|False)\b/g;
  let last = 0;
  let m: RegExpExecArray | null;
  const push = (s: string) => { if (s) out.push({ code: phrases ? phrase(s) : s }); };
  while ((m = re.exec(text))) {
    push(text.slice(last, m.index));
    const from = at + m.index;
    if (m[1]) {
      // Godot's input check, said whole: "the “jump” control is just pressed".
      const q = from + m[0].indexOf(m[2]);
      out.push("the “", b.value({ kind: "text", from: q + 1, to: q + m[2].length - 1, label: "control", esc: "json", quote: m[2][0] }), `” control is ${m[1] === "pressed" ? "held" : m[1].replace("_", " ")}`);
    } else if (m[3]) out.push("“", b.value({ kind: "text", from: from + 1, to: from + m[3].length - 1, label, esc: m[3][0] === "\"" ? "json" : "plain", quote: m[3][0] }), "”");
    else if (m[4]) out.push(b.value({ kind: "colour", from, to: from + m[4].length, label }));
    else if (m[5]) out.push(b.value({ kind: "number", from, to: from + m[5].length, label }));
    else if (m[6]) out.push(b.value({ kind: "bool", from, to: from + m[6].length, label, bools: /^[TF]/.test(m[6]) ? ["True", "False"] : ["true", "false"] }));
    last = m.index + m[0].length;
  }
  push(text.slice(last));
  return out;
}

/** Godot's own words, said plainly, in a line's code. */
const PHRASES: [RegExp, string][] = [
  [/\bis_on_floor\(\)/g, "it is on the floor"], [/\bis_on_wall\(\)/g, "it is against a wall"], [/\bis_on_ceiling\(\)/g, "it is touching the ceiling"],
  [/\bmove_and_slide\(\)/g, "move, sliding along walls"], [/\bqueue_free\(\)/g, "remove itself"], [/\bget_tree\(\)\.reload_current_scene\(\)/g, "start the level again"],
  [/\bInput\.get_axis\(/g, "the direction held between ("], [/\bdelta\b/g, "the time since the last frame"], [/\bVector2\.ZERO\b/g, "no movement"],
  [/\bnot\b/g, "not"], [/\band\b/g, "and"], [/\bor\b/g, "or"],
];
const phrase = (s: string) => PHRASES.reduce((t, [re, w]) => t.replace(re, w), s);

const KINDS: Record<string, string> = {
  CharacterBody2D: "a 2D character", CharacterBody3D: "a 3D character", Node2D: "a 2D thing", Node3D: "a 3D thing", Area2D: "a 2D area that notices what touches it",
  Area3D: "a 3D area that notices what touches it", RigidBody2D: "a 2D object moved by physics", RigidBody3D: "a 3D object moved by physics",
  StaticBody2D: "a 2D wall or floor", Sprite2D: "a 2D picture", AnimatedSprite2D: "an animated 2D picture", Control: "a part of the screen",
  Node: "a thing", Camera2D: "a 2D camera", Label: "a label", Button: "a button", CanvasLayer: "a layer drawn over the game",
};

const CALLBACKS: Record<string, string> = {
  _ready: "When it starts", _process: "Every frame", _physics_process: "Every physics step", _input: "When there is input",
  _unhandled_input: "When there is input nothing else took", _enter_tree: "When it joins the game", _exit_tree: "When it leaves the game", _draw: "When it draws itself",
};

export function translateGdscript(src: string, offset = 0): Translation {
  const b = new Builder(src, offset);
  let at = 0;
  let inFunc = false;
  let notes: { from: number; to: number; text: string }[] = [];
  let open = false;
  const settings = () => { if (!inFunc && !open) { b.open("What it is, and the values it starts with", "setting", at, at); open = true; } };
  for (const raw of src.split("\n")) {
    const from = at, to = at + raw.length;
    at = to + 1;
    const line = raw.trim();
    if (!line) continue;
    const indent = raw.length - raw.trimStart().length;
    const lead = from + indent;
    const depth = Math.max(0, Math.round(raw.slice(0, indent).replace(/\t/g, "    ").length / 4) - 1);
    if (line.startsWith("#")) {
      const n = { from, to, text: line.replace(/^#+\s?/, "") };
      if (indent === 0) notes.push(n); else b.line([n.text], from, to, depth, "note");
      continue;
    }
    const flushNotes = () => { for (const n of notes) b.line([n.text], n.from, n.to, 0, "note"); notes = []; };
    let m: RegExpExecArray | null;
    if (indent === 0 && (m = /^(?:static\s+)?func\s+(\w+)\s*\(([^)]*)\)/.exec(line))) {
      inFunc = true; open = false;
      const params = list(m[2].split(",").map((p) => p.split(/[:=]/)[0].trim()).filter(Boolean).map(words));
      const signal = /^_on_(\w+?)_(body_entered|area_entered|pressed|timeout|body_exited|animation_finished)$/.exec(m[1]);
      const title = CALLBACKS[m[1]] ?? (signal ? `When ${words(signal[1])} ${({ body_entered: "is touched", area_entered: "is touched", pressed: "is pressed", timeout: "runs out", body_exited: "is let go", animation_finished: "finishes its animation" } as Record<string, string>)[signal[2]]}` : `How to ${words(m[1])}${params ? ` (given ${params})` : ""}`);
      b.open(title, "code", notes[0]?.from ?? from, to);
      flushNotes();
      continue;
    }
    if (indent === 0) {
      inFunc = false;
      settings();
      flushNotes();
      if ((m = /^extends\s+(\w+)/.exec(line))) { b.line([`This is ${KINDS[m[1]] ?? `a “${m[1]}”`}`], from, to, 0); continue; }
      if ((m = /^class_name\s+(\w+)/.exec(line))) { b.line([`Known everywhere as “${m[1]}”`], from, to, 0); continue; }
      if ((m = /^signal\s+(\w+)/.exec(line))) { b.line([`It can announce “${words(m[1])}”`], from, to, 0); continue; }
      if ((m = /^((?:@\w+(?:\([^)]*\))?\s+)*)(var|const)\s+(\w+)\s*(?::\s*\w+)?\s*:?=\s*(.+)$/.exec(line))) {
        const exp = /@export/.test(m[1]), ready = /@onready/.test(m[1]);
        const valueAt = lead + line.length - m[4].length;
        const node = /^\$(\S+)/.exec(m[4]);
        if (node) b.line([`${capital(words(m[3]))} is the “${node[1]}” node${ready ? ", once it is ready" : ""}`], from, to, 0);
        else b.line([`${capital(words(m[3]))} ${m[2] === "const" ? "is always" : "starts at"} `, ...lineParts(b, m[4], valueAt, words(m[3])), ...(exp ? [" (it can be changed in the editor)"] : [])], from, to, 0);
        continue;
      }
      if ((m = /^((?:@\w+\s+)*)var\s+(\w+)/.exec(line))) { b.line([`Makes room for ${words(m[2])}`], from, to, 0); continue; }
    }
    if (!open && !inFunc) settings();
    b.line(statement(b, line, lead), from, to, inFunc ? depth : 0, /:$/.test(line) ? "head" : undefined);
  }
  if (notes.length) { b.open("A note", "note", notes[0].from, notes[notes.length - 1].to); for (const n of notes) b.line([n.text], n.from, n.to, 0, "note"); }
  return b.done("gdscript");
}

function statement(b: Builder, line: string, at: number): Part[] {
  let m: RegExpExecArray | null;
  const rest = (s: string, label = "value") => lineParts(b, s, at + line.lastIndexOf(s), label);
  if ((m = /^if\s+(.+):$/.exec(line))) return ["If ", ...rest(m[1]), ":"];
  if ((m = /^elif\s+(.+):$/.exec(line))) return ["Otherwise, if ", ...rest(m[1]), ":"];
  if (/^else\s*:$/.test(line)) return ["Otherwise:"];
  if ((m = /^for\s+(\w+)\s+in\s+range\(([^,()]+)\):$/.exec(line))) return ["Repeat ", ...rest(m[2], "times"), " times:"];
  if ((m = /^for\s+(\w+)\s+in\s+(.+):$/.exec(line))) return [`For each ${words(m[1])} in `, ...rest(m[2]), ":"];
  if ((m = /^while\s+(.+):$/.exec(line))) return ["Keep repeating while ", ...rest(m[1]), ":"];
  if ((m = /^match\s+(.+):$/.exec(line))) return ["Depending on ", ...rest(m[1]), ":"];
  if ((m = /^return\s*(.*)$/.exec(line))) return m[1] ? ["Gives back ", ...rest(m[1])] : ["Stop here"];
  if (line === "pass") return ["Nothing to do here"];
  if ((m = /^await\s+get_tree\(\)\.create_timer\((.+)\)\.timeout$/.exec(line))) return ["Wait ", ...lineParts(b, m[1], at + line.indexOf(m[1]), "seconds"), " seconds"];
  if ((m = /^print\((.*)\)$/.exec(line))) return ["Show ", ...lineParts(b, m[1], at + 6, "shown")];
  if ((m = /^(?:emit_signal\(\s*"(\w+)"|(\w+)\.emit\()/.exec(line))) return [`Announce “${words(m[1] ?? m[2])}”`];
  if ((m = /^\$(\w+)\.play\(\s*"([^"]*)"\s*\)$/.exec(line))) {
    const i = line.indexOf("\"") + 1;
    return ["Play the “", b.value({ kind: "text", from: at + i, to: at + i + m[2].length, label: "animation", esc: "json", quote: "\"" }), `” animation on ${words(m[1])}`];
  }
  if ((m = /^([\w.$]+)\s*([+\-*/]?=)\s*(.+)$/.exec(line))) {
    const target = m[1].startsWith("$") ? `the “${m[1].slice(1)}” node` : m[1].split(".").map(words).join("'s ");
    const label = words(m[1].split(".").pop() ?? m[1]);
    const v = rest(m[3], label);
    switch (m[2]) {
      case "+=": return ["Add ", ...v, ` to ${target}`];
      case "-=": return ["Take ", ...v, ` away from ${target}`];
      case "*=": return [`Multiply ${target} by `, ...v];
      case "/=": return [`Divide ${target} by `, ...v];
      default: return [`Set ${target} to `, ...v];
    }
  }
  const p = rest(line);
  return p.length === 1 && typeof p[0] === "object" && "code" in p[0] && p[0].code !== line ? [capital(p[0].code)] : p;
}

/** Any other text: each paragraph a line of code with its values, or, for prose, the words themselves to edit. */
export function translateText(src: string, prose: boolean, offset = 0): Translation {
  const b = new Builder(src, offset);
  b.open(prose ? "The words" : "The file", prose ? "note" : "code", 0, src.length);
  let at = 0;
  for (const raw of src.split("\n")) {
    const from = at, to = at + raw.length;
    at = to + 1;
    if (!raw.trim()) continue;
    const lead = raw.length - raw.trimStart().length;
    const trail = raw.length - raw.trimEnd().length;
    if (prose) {
      const heading = /^(#{1,6})\s+/.exec(raw.trimStart());
      const skip = heading ? heading[0].length : 0;
      b.line([b.value({ kind: "text", from: from + lead + skip, to: to - trail, label: heading ? "heading" : "words", esc: "plain" })], from, to, heading ? 0 : 1, heading ? "head" : undefined);
    } else b.line(lineParts(b, raw.trim(), from + lead, "value", false), from, to, Math.min(6, Math.floor(lead / 2)));
  }
  return b.done("text");
}
