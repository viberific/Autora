/**
 * The design tokens are the only vocabulary the stylesheet speaks.
 *
 * src/styles.css grew to ~7,700 lines written by many hands, and drifted: 19 font
 * sizes with half-steps, 70 radii that were no token's, a dozen durations that
 * nobody could tell apart, the status colours written out as literals (so a
 * theme could not change them), and tokens used that nothing defined (a card
 * whose background was silently transparent). docs/DESIGN.md says what to use
 * instead; this test says when someone has not.
 *
 *   npx tsx tests/tokens.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { SCREENS } from "../src/lib/screen";
import { stylesheet } from "./stylesheet";

const root = path.resolve(import.meta.dirname ?? path.dirname(new URL(import.meta.url).pathname), "..");
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");

let passed = 0;
function test(name: string, fn: () => void) {
  try {
    fn();
    passed += 1;
    console.log(`  ok  ${name}`);
  } catch (err) {
    console.error(`  FAIL ${name}`);
    throw err;
  }
}

const css = stylesheet();
const rail = read("src/rail.css");

/** The stylesheet without the block that defines the tokens and the block of themes (which are literals by nature). */
function body(text: string): string {
  const rootAt = text.indexOf(":root {");
  const rootEnd = text.indexOf("\n}\n", rootAt) + 3;
  const themes = text.indexOf("   Themes\n");
  const themesStart = text.lastIndexOf("/* ====", themes);
  const themesEnd = text.indexOf("/* Fonts. The monospace face");
  assert.ok(rootAt >= 0 && themes >= 0 && themesEnd > themesStart, "the stylesheet's layout changed: update this test");
  return (text.slice(0, rootAt) + text.slice(rootEnd, themesStart) + text.slice(themesEnd)).replace(/\/\*[\s\S]*?\*\//g, "");
}
const rules = body(css);

const lines = (text: string, re: RegExp) =>
  text.split("\n").map((l, i) => ({ l, i: i + 1 })).filter(({ l }) => re.test(l)).map(({ l, i }) => `${i}: ${l.trim().slice(0, 110)}`);

test("font sizes are the type scale, not calc(Npx * var(--ts))", () => {
  const bad = lines(rules, /font-size:\s*calc\(\s*[\d.]+px\s*\*\s*var\(--ts/);
  assert.deepEqual(bad, [], "use var(--fs-2xs … --fs-4xl)");
  const used = new Set([...rules.matchAll(/var\(--(fs-[a-z0-9]+)\)/g)].map((m) => m[1]));
  const defined = new Set([...css.matchAll(/--(fs-[a-z0-9]+):/g)].map((m) => m[1]));
  for (const u of used) assert.ok(defined.has(u), `--${u} is used but not defined`);
});

test("radii are tokens (or a circle, a hairline, or a device bezel)", () => {
  const bad: string[] = [];
  for (const m of rules.matchAll(/border(?:-[a-z]+)*-radius:\s*([^;}]+)/g)) {
    const v = m[1].replace(/var\([^)]*\)/g, "").replace(/!important/, "");
    for (const px of v.matchAll(/(\d+(?:\.\d+)?)px/g)) {
      if (![1, 2, 30].includes(Number(px[1]))) bad.push(m[0]);
    }
  }
  assert.deepEqual([...new Set(bad)], [], "use var(--r-2xs … --r-xl, --r-pill)");
});

test("words on a themed ground are in a themed colour", () => {
  // Pale code on the light theme's sand could not be read: a fixed colour needs a ground of its own, in the same rule.
  const bad: string[] = [];
  for (const m of rules.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const ink = m[2].match(/(?:^|[;\s])color:\s*#([0-9a-f]{6})\b/i)?.[1];
    if (!ink || /background(?:-color)?:\s*(?:#|rgba?\(\s*\d)/.test(m[2]) || /\.is-vendor/.test(m[1])) continue; // A vendor's mark is in its own colour.
    bad.push(`${m[1].trim()}: #${ink}`);
  }
  assert.deepEqual(bad, [], "use var(--text), var(--text-2)…");
});

test("durations and curves are the motion tokens", () => {
  const bad: string[] = [];
  for (const m of rules.matchAll(/(?<![\w-])(transition|animation):\s*([^;{}]+)/g)) {
    for (const item of m[2].split(/,(?![^(]*\))/)) {
      if (/infinite|steps\(|linear/.test(item)) continue;       // ambient loops and spinners keep their own tempo
      const time = /var\(--dur-/.test(item) ? null : item.match(/(?:^|\s)(\d*\.?\d+)(ms|s)\b/);   // a delay after a token is fine
      if (time) {
        const s = Number(time[1]) / (time[2] === "ms" ? 1000 : 1);
        if (s > 0 && s < 0.5) bad.push(`${m[1]}: ${item.trim()}`);
      }
      if (/(?:^|\s)(ease|ease-out|ease-in-out|ease-in)(?:\s|$)/.test(item)) bad.push(`${m[1]}: ${item.trim()}`);
    }
  }
  assert.deepEqual([...new Set(bad)], [], "use var(--dur-1 | --dur-2 | --dur-3) and var(--ease | --ease-spring)");
});

test("status colours come from the tokens, so a theme can change them", () => {
  const hex = lines(rules, /#(34d399|fb7185|fbbf24|f87171|6ee7b7|7c5cff|8b7cf6|6a58e0)\b/i);
  assert.deepEqual(hex, [], "use var(--live / --danger / --warn / --accent …)");
  const rgb = lines(rules, /rgba?\(\s*(52,\s*211,\s*153|251,\s*113,\s*133|251,\s*191,\s*36|110,\s*91,\s*255|124,\s*92,\s*255)\b/);
  assert.deepEqual(rgb, [], "use rgba(var(--live-rgb | --danger-rgb | --warn-rgb | --accent-rgb), a)");
});

test("every var(--token) is defined somewhere (or given a fallback)", () => {
  const files = [css, rail, ...walk("src").filter((f) => f.endsWith(".tsx") || f.endsWith(".ts")).map(read)].join("\n");
  const defined = new Set([...files.matchAll(/(--[a-zA-Z0-9-]+)\s*:/g)].map((m) => m[1]));
  // Set per element by script or by a parent rule, read with a fallback or not at all when unset.
  const local = new Set(["--attention", "--bar", "--beat", "--bw", "--fx", "--fy", "--head", "--quarter", "--zoom", "--level", "--fill",
    "--flow-size", "--composer-h", "--composer-l", "--composer-w", "--rail-w", "--pt-r"]);
  const missing = new Set<string>();
  for (const m of files.matchAll(/var\((--[a-zA-Z0-9-]+)\s*\)/g)) {
    if (!defined.has(m[1]) && !local.has(m[1]) && !m[1].startsWith("--tw-")) missing.add(m[1]);
  }
  // lib/widget.ts styles a sandboxed frame with its own palette: --surface and --muted are defined there.
  assert.deepEqual([...missing].filter((n) => !["--surface", "--muted"].includes(n)), []);
  // A fallback hides a name that was mistyped or never made: the rule looks right and does not follow the theme.
  const code = walk("src").filter((f) => f.endsWith(".tsx") || f.endsWith(".ts")).map(read).join("\n");
  const guessed = [...new Set([...rules.matchAll(/var\((--[a-zA-Z0-9-]+)\s*,/g)].map((m) => m[1]!))].filter((n) => !defined.has(n) && !code.includes(n));
  assert.deepEqual(guessed, [], "nothing ever sets these: use a token that exists");
  assert.ok(!/var\(--surface\)/.test(rules), "--surface is the widget frame's, not the app's: use --s1 / --s2");
});

test("the sandboxed editors take their palette from the page", () => {
  for (const f of ["office/shim/common.js", "office/shim/docs.js", "office/shim/sheets.js", "office/shim/slides.js"]) {
    const text = read(f);
    assert.ok(/var\(--autora-accent,/.test(text) || f.endsWith("sheets.js") || f.endsWith("slides.js"), `${f}: accent is not themed`);
    assert.ok(!/:\s*#6e5bff\s*!important/i.test(text), `${f}: the accent is a bare literal`);
    assert.ok(!/:\s*#0e1016\s*!important/i.test(text), `${f}: the surface is a bare literal`);
  }
  assert.ok(/autora:theme/.test(read("office/shim/common.js")), "the Office frame does not listen for the page's theme");
  assert.ok(/autora:theme/.test(read("spectra-editor/src/autora/host.ts")), "the PDF frame does not listen for the page's theme");
  assert.ok(/useFrameTheme/.test(read("src/components/SpectraWindow.tsx")) && /useFrameTheme/.test(read("src/components/OfficeWindow.tsx")));
});

test("fields share one focus ring", () => {
  const stray = lines(rules, /:focus(?:-visible)?\s*\{\s*outline:\s*none;\s*border-color:\s*var\(--accent-line\);\s*\}/);
  assert.deepEqual(stray, [], "add the selector to the shared text-field focus rule instead");
});

test("a phone is the same question everywhere: src/lib/screen.ts's, as `@media (--phone)` in a stylesheet and usePhone() in a component", () => {
  /* Rules written as "on a phone" once used 639px and 700px, so between 640 and 700 the page disagreed with itself
     about whether it was on one. A width near the phone's that is not it is the drift this catches. */
  const near = (n: number) => n >= 600 && n <= 720;
  const odd: string[] = [];
  const sheets = walk("src").filter((f) => f.endsWith(".css"));
  for (const file of sheets) for (const m of read(file).matchAll(/@media[^{]*\((max|min)-width:\s*(\d+)px\)/g)) {
    // Written out it would miss a phone on its side, which is as wide as a small tablet.
    if (near(Number(m[2]))) odd.push(`${file}: ${m[0]}`);
  }
  for (const file of walk("src").filter((f) => /\.tsx?$/.test(f))) {
    for (const m of read(file).matchAll(/matchMedia\(\s*["'`]\((max|min)-width:\s*(\d+)px\)/g)) {
      if (near(Number(m[2]))) odd.push(`${file}: ${m[0]}`);
    }
  }
  assert.deepEqual(odd, [], "use @media (--phone), or usePhone() in a component");
  for (const file of sheets) for (const m of read(file).matchAll(/@media[^{]*?\((--[\w-]+)\)/g)) assert.ok(SCREENS[m[1]!], `${file}: ${m[1]} is not one of src/lib/screen.ts's`);
  assert.match(SCREENS["--phone"]!, /^\(max-width: 680px\), /);
});

test("a button that is only an X is a btn-x, or a window's full-size btn icon ghost", () => {
  /* The small closes were nine classes that each wrote out the same round, borderless X (docs/REVIEW.md U7). These
     differ on purpose, each for the reason given. */
  const onPurpose: Record<string, string> = {
    "attach-drop": "the corner badge on an attachment, red when it would remove it",
    "chat-agent-off": "tinted with the pill of the agent it leaves",
    "rail-icon-btn": "one of the rail's own buttons",
    "kweb-close": "on the knowledge web's dark overlay",
    "immersive-close": "on the immersive chat's dark overlay",
    "shot-tool": "a tool in the browser's or the app's bar, beside the others",
    "app-icon": "a tool in the app window's bar, beside the others",
    "live-bar-exit": "the live bar's own way out",
    "task-mark": "a mark on a task (this did not go well), not a close",
  };
  const odd: string[] = [];
  /* Panacea's handles are styled by the handle they sit in (docs/PANACEA-SPEC.md: no title bars, a handle on hover). */
  for (const file of walk("src").filter((f) => f.endsWith(".tsx") && !f.includes(`${path.sep}panacea${path.sep}`))) {
    for (const m of read(file).matchAll(/<button\b((?:=>|[^>])*)>\s*<IconX\b[^>]*\/>\s*<\/button>/g)) {
      const cls = /className=(?:"([^"]*)"|\{`([^`]*)`\})/.exec(m[1]);
      const names = (cls?.[1] ?? cls?.[2] ?? "").split(/\s+/);
      if (names.includes("btn-x") || (names.includes("btn") && names.includes("icon"))) continue;
      if (names.some((n) => n in onPurpose)) continue;
      odd.push(`${file}: ${cls?.[0] ?? "a button with no class"}`);
    }
  }
  assert.deepEqual(odd, [], "make it a btn-x (docs/DESIGN.md, Buttons), or say here why it differs");
  assert.match(css, /:where\(\.btn-x\)/);
});

function walk(dir: string): string[] {
  return fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]);
}

console.log(`${passed} passed`);
