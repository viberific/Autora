/**
 * The Code page's translation: code read as plain English, every value tied to the exact characters it came from, and
 * changing a value rewriting only those characters.
 *
 *   npx tsx tests/codeenglish.test.ts
 */
import assert from "node:assert/strict";
import { colourHex, hashCode, lineAt, lineText, setValue, shownValue, type Translation, type Value } from "../src/lib/code/model";
import { languageOf, translate } from "../src/lib/code/translate";
import { hintsFor } from "../src/lib/code/hints";

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  try { await fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

/** Every line of the English, as text, for matching. */
const english = (t: Translation) => t.sections.flatMap((s) => [`# ${s.title}`, ...s.lines.map((l) => lineText(t, l.parts))]).join("\n");

/** The value with this text in the code, after a line matching `near`. */
function valueNear(t: Translation, src: string, raw: string, near?: RegExp): Value {
  const all = Object.values(t.values).filter((v) => v.raw === raw);
  if (!near) { assert.ok(all.length, `a value ${raw}`); return all[0]; }
  for (const s of t.sections) for (const l of s.lines) {
    if (!near.test(lineText(t, l.parts))) continue;
    const id = l.parts.find((p) => typeof p === "object" && "v" in p && t.values[p.v].raw === raw) as { v: string } | undefined;
    if (id) return t.values[id.v];
  }
  throw new Error(`no value ${raw} on a line like ${near}`);
}

/** No value points at the wrong characters: the guarantee every edit rests on. */
function spansHold(t: Translation, src: string) {
  for (const v of Object.values(t.values)) assert.equal(src.slice(v.from, v.to), v.raw, `value ${v.id} (${v.label}) is where it says`);
  for (const s of t.sections) for (const l of s.lines) assert.ok(l.from >= 0 && l.to <= src.length && l.from <= l.to, `line ${l.id} is inside the file`);
}

const CSS = `/* The cards */
.card:hover { border-radius: 8px; transition: all .3s ease-in-out; color: #ff0; margin: 0 auto; }
@keyframes spin { from { transform: rotate(0deg) } to { transform: rotate(360deg) } }
@media (max-width: 600px) { .card { display: flex; animation: spin 2s linear infinite; } }`;

const JSX = `import { useState } from "react";
// How fast things go
const SPEED = 300;
function jump(player) {
  if (player.onGround) { player.vy = -12.5; }
  setTimeout(() => land(player), 500);
}
export default function App() {
  const [count, setCount] = useState(0);
  return (
    <div className="card" style={{ width: 200 }}>
      <button onClick={() => setCount(count + 1)}>Add "one"</button>
    </div>
  );
}`;

const PY = `SPEED = 300
DEBUG = True
def hello(name, times=2):
    for i in range(times):
        print(f"Hello {name}!")
    if times > 3:
        time.sleep(1.5)
    app.run(port=8080)
`;

const HTML = `<!doctype html><html><head><title>My shop</title><style>.hero { padding: 40px }</style></head>
<body><nav id="top"><a href="/">Home</a></nav><p>Everything is <b>half</b> price &amp; more.</p>
<script>const PRICE = 9.99;</script></body></html>`;

await test("each file is read by the reader for its kind", () => {
  assert.equal(languageOf("src/App.tsx"), "tsx");
  assert.equal(languageOf("style.css"), "css");
  assert.equal(languageOf("game/player.gd"), "gdscript");
  assert.equal(languageOf(".env"), "env");
  assert.equal(languageOf(".env.local"), "env");
  assert.equal(languageOf("config.yml"), "yaml");
  assert.equal(languageOf("pyproject.toml"), "toml");
  assert.equal(languageOf("notes.md"), "text");
});

await test("styles read as what they style and what they do to it", () => {
  const t = translate("a.css", CSS);
  spansHold(t, CSS);
  const e = english(t);
  assert.match(e, /# Everything marked “card”, while the pointer is over it/);
  assert.match(e, /Corners rounded by \[8\] pixels/);
  assert.match(e, /Changes to anything animate over \[\.3\] seconds, \[ease-in-out\]/);
  assert.match(e, /# The “spin” animation/);
  assert.match(e, /It is turned \[360\] degrees/);
  assert.match(e, /On screens at most \[600\] pixels wide/);
  assert.match(e, /Plays the “spin” animation over \[2\] seconds/);
  assert.match(e, /The cards/, "a comment is kept as a note");
});

await test("a number changed in English changes only its digits, units and all", () => {
  const t = translate("a.css", CSS);
  const speed = valueNear(t, CSS, ".3", /animate/);
  assert.equal(speed.unit, "s");
  const out = setValue(CSS, speed, "0.5")!;
  assert.equal(out.text, CSS.replace(".3s", ".5s"), "written the way it was: no leading zero");
  assert.equal(out.delta, 0);
  assert.equal(setValue(CSS, speed, "fast"), null, "a number field takes numbers only");
  const turn = valueNear(t, CSS, "360", /turned/);
  assert.equal(setValue(CSS, turn, "720")!.text, CSS.replace("rotate(360deg)", "rotate(720deg)"));
});

await test("a length written as a bare 0 gets a unit when it becomes something else; a unitless one does not", () => {
  const src = "a { margin: 0; opacity: 0; }";
  const t = translate("a.css", src);
  const at = (needle: string) => Object.values(t.values).find((v) => v.kind === "number" && src.slice(v.from - needle.length, v.from) === needle)!;
  assert.equal(setValue(src, at("margin: "), "10")!.text, src.replace("margin: 0", "margin: 10px"));
  assert.equal(setValue(src, at("margin: "), "0")!.text, src, "still zero, still bare");
  assert.equal(setValue(src, at("opacity: "), "1")!.text, src.replace("opacity: 0", "opacity: 1"));
});

await test("a line's card says what its words mean and what each value controls, in plain words", () => {
  const css = ".card { border-radius: 16px; padding: 0; transition: transform 0.2s ease-out; }";
  const t = translate("a.css", css);
  const line = (re: RegExp) => t.sections.flatMap((s) => s.lines).find((l) => re.test(lineText(t, l.parts)))!;
  const corners = hintsFor(t, line(/Corners/));
  assert.ok(corners.some((h) => h.term === "The number" && /0 is square/.test(h.text) && /Pixels: dots on the screen/.test(h.text)), JSON.stringify(corners));
  assert.ok(corners.some((h) => /called “border radius”/.test(h.text)), "the code's own name is taught");
  assert.ok(hintsFor(t, line(/Space inside/)).some((h) => /Pixels/.test(h.text)), "a bare 0 still says what it will be measured in");
  assert.ok(!corners.some((h) => /Drag it|click to/.test(h.text)), "no instructions repeated on every value");
  const anim = hintsFor(t, line(/animate/));
  assert.ok(anim.some((h) => h.term === "Animation"));
  assert.ok(!anim.some((h) => /How fast it moves/.test(h.text)), "\"speeds up and slows down\" is not a speed");
  const js = "let score = 0;\nfunction win() {\n  if (score >= 100) {\n    alert(\"You win!\");\n  }\n}\n";
  const tj = translate("a.js", js);
  const jl = (re: RegExp) => tj.sections.flatMap((s) => s.lines).find((l) => re.test(lineText(tj, l.parts)))!;
  assert.equal(hintsFor(tj, jl(/^If/))[0].term, "If");
  assert.ok(hintsFor(tj, jl(/Pop up/)).some((h) => h.term === "Pop up a message"));
  const secret = translate(".env", "API_KEY=abc123\n");
  const sl = secret.sections[0].lines[0];
  assert.ok(hintsFor(secret, sl).some((h) => /never sent to the AI/.test(h.text)));
});

await test("a colour keeps how it was written: a short hex stays short, case and see-through are kept", () => {
  const t = translate("a.css", CSS);
  const c = valueNear(t, CSS, "#ff0");
  assert.equal(c.kind, "colour");
  assert.deepEqual(colourHex(c.raw), { hex: "#ffff00", alpha: 1 });
  assert.equal(setValue(CSS, c, "#00ff00")!.text, CSS.replace("#ff0", "#0f0"));
  assert.equal(setValue(CSS, c, "#123456")!.text, CSS.replace("#ff0", "#123456"));
  const rgba = "a { color: rgba(0, 0, 0, 0.5) }";
  const t2 = translate("b.css", rgba);
  const v = Object.values(t2.values)[0];
  assert.equal(setValue(rgba, v, "#ff0000")!.text, "a { color: rgba(255, 0, 0, 0.5) }");
});

await test("a choice offers the other words that fit, in plain English", () => {
  const t = translate("a.css", CSS);
  const easing = valueNear(t, CSS, "ease-in-out");
  assert.equal(easing.kind, "choice");
  assert.ok(easing.choices!.some((c) => c.value === "linear" && c.label === "steady"));
  const display = valueNear(t, CSS, "flex");
  assert.ok(display.choices!.some((c) => c.value === "grid"));
  assert.equal(setValue(CSS, display, "grid")!.text, CSS.replace("display: flex", "display: grid"));
});

await test("JavaScript and React read as steps and as the things on the screen", () => {
  const t = translate("App.jsx", JSX);
  spansHold(t, JSX);
  const e = english(t);
  assert.match(e, /Uses “useState” from “\[react\]”/);
  assert.match(e, /How fast things go\nSpeed is \[300\]/, "a comment stays with the line it is about");
  assert.match(e, /# How to jump \(given player\)/);
  assert.match(e, /If player's on ground:/);
  assert.match(e, /Set player's speed up and down to \[-12\.5\]/);
  assert.match(e, /After \[500\] milliseconds:\nRun land with player/);
  assert.match(e, /# The “App” part of the screen/);
  assert.match(e, /Remembers count, starting at \[0\]/);
  assert.match(e, /A box, marked “\[card\]”, holding:/);
  assert.match(e, /Width: \[200\] pixels/);
  assert.match(e, /A button, reading “\[Add "one"\]”/);
  assert.match(e, /When it is clicked: Change count to count plus \[1\]/);
});

await test("a negative number is one value, sign and all, and words typed in English are escaped for the code", () => {
  const t = translate("App.jsx", JSX);
  const vy = valueNear(t, JSX, "-12.5");
  assert.equal(setValue(JSX, vy, "-20")!.text, JSX.replace("-12.5", "-20"));
  const from = valueNear(t, JSX, "react");
  assert.equal(setValue(JSX, from, "pre\"act")!.text, JSX.replace("\"react\"", "\"pre\\\"act\""));
  const words = valueNear(t, JSX, "Add \"one\"");
  assert.equal(shownValue(words), "Add \"one\"");
  assert.equal(setValue(JSX, words, "Add <two>")!.text, JSX.replace("Add \"one\"", "Add &lt;two&gt;"));
});

await test("Python reads the same way, with its own yes and no", () => {
  const t = translate("app.py", PY);
  spansHold(t, PY);
  const e = english(t);
  assert.match(e, /Speed is \[300\]/);
  assert.match(e, /# How to hello \(given name and times\)/);
  assert.match(e, /Repeat times times:/);
  assert.match(e, /Show “\[Hello \]‹name›\[!\]”/);
  assert.match(e, /Wait \[1\.5\] seconds/);
  assert.match(e, /Run app's run with port \[8080\]/);
  const debug = valueNear(t, PY, "True");
  assert.equal(setValue(PY, debug, "false")!.text, PY.replace("DEBUG = True", "DEBUG = False"));
});

await test("a web page reads as its details, its parts and the styles and scripts inside it", () => {
  const t = translate("index.html", HTML);
  spansHold(t, HTML);
  const e = english(t);
  assert.match(e, /# About the page\nThe tab's title: “\[My shop\]”/);
  assert.match(e, /Space inside it: \[40\] pixels on every side/, "the style inside the page is read as styles");
  assert.match(e, /A navigation bar, named “\[top\]”, holding:\nA link, going to “\[\/\]”, reading “\[Home\]”/);
  assert.match(e, /The words “\[Everything is\]”\nBold text, reading “\[half\]”\nThe words “\[price & more\.\]”/, "words in the order written, entities read as what they are");
  assert.match(e, /Price is \[9\.99\]/, "the script inside the page is read as JavaScript");
  const amp = valueNear(t, HTML, "price &amp; more.");
  assert.equal(shownValue(amp), "price & more.");
  assert.equal(setValue(HTML, amp, "price & less.")!.text, HTML.replace("price &amp; more.", "price &amp; less."));
});

await test("settings files: every setting named, secrets marked, package.json in its own words", () => {
  const pkg = `{ "name": "shop", "port": 8080, "debug": true, "scripts": { "dev": "vite" }, "dependencies": { "react": "^18.2.0" } }`;
  const t = translate("package.json", pkg);
  spansHold(t, pkg);
  const e = english(t);
  assert.match(e, /It is called “\[shop\]”/);
  assert.match(e, /# Commands it can run\nThe “dev” command runs “\[vite\]”/);
  assert.match(e, /“react”, version “\[\^18\.2\.0\]”/);
  const yaml = "name: app\nport: 8080\n# The database\ndb:\n  host: localhost\n  debug: yes\n  password: \"hunter2\"\n";
  const y = translate("c.yml", yaml);
  spansHold(y, yaml);
  assert.match(english(y), /Port: \[8080\]/);
  assert.match(english(y), /# Database\nThe database\nHost: “\[localhost\]”/);
  const yes = valueNear(y, yaml, "yes");
  assert.equal(setValue(yaml, yes, "false")!.text, yaml.replace("debug: yes", "debug: no"), "YAML keeps its own spelling of yes and no");
  assert.ok(valueNear(y, yaml, "hunter2").secret, "a password is marked secret");
  const env = "# Keys\nAPI_KEY=abc123\nPORT=3000\nexport NAME=\"Shop\"\n";
  const v = translate(".env", env);
  spansHold(v, env);
  assert.ok(valueNear(v, env, "abc123").secret);
  assert.equal(valueNear(v, env, "3000").kind, "number");
  const toml = "[server]\nport = 8080 # the port\nname = \"x\"\n";
  const tm = translate("a.toml", toml);
  spansHold(tm, toml);
  assert.match(english(tm), /# Server\nPort: \[8080\]\nName: “\[x\]”/);
});

await test("a Godot script reads as what happens when, its exported values marked", () => {
  const gd = `extends CharacterBody2D
@export var speed = 300.0
const JUMP = -400.0
func _physics_process(delta):
\tif Input.is_action_just_pressed("jump") and is_on_floor():
\t\tvelocity.y = JUMP
\tvelocity.x += speed * 2
\tmove_and_slide()
`;
  const t = translate("player.gd", gd);
  spansHold(t, gd);
  const e = english(t);
  assert.match(e, /This is a 2D character/);
  assert.match(e, /Speed starts at \[300\.0\] \(it can be changed in the editor\)/);
  assert.match(e, /Jump is always \[-400\.0\]/);
  assert.match(e, /# Every physics step/);
  assert.match(e, /If the “\[jump\]” control is just pressed` and it is on the floor`:/);
  assert.match(e, /Set velocity's y to `JUMP`/);
  assert.match(e, /Add `speed \* `\[2\] to velocity's x/);
});

await test("anything else still has its values to change, and prose is its own words", () => {
  const t = translate("main.rs", "let speed = 3;\nprintln!(\"hi\");");
  spansHold(t, "let speed = 3;\nprintln!(\"hi\");");
  assert.equal(Object.values(t.values).length, 2);
  const md = translate("README.md", "# Shop\n\nA small shop.\n");
  assert.deepEqual(Object.values(md.values).map((v) => v.raw), ["Shop", "A small shop."]);
});

await test("the English follows the code's cursor to the innermost line, and broken code still reads", () => {
  const t = translate("App.jsx", JSX);
  const at = JSX.indexOf("-12.5");
  const found = lineAt(t, at)!;
  assert.match(lineText(t, found.line.parts), /Set player's speed up and down/);
  const broken = translate("x.js", "function ( { if (");
  assert.ok(broken.sections.length >= 0);
  const half = translate("y.css", ".a { color: ");
  spansHold(half, ".a { color: ");
});

await test("a section's fingerprint is the same for the same code and differs for different code", () => {
  assert.equal(hashCode("a { b: c }"), hashCode("a { b: c }"));
  assert.notEqual(hashCode("a { b: c }"), hashCode("a { b: d }"));
});

console.log(`\n${passed} passed`);
