/** How the page talks to the server: a refusal is never taken for data, and words for Autora go one way, which gives them back when they do not arrive. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

let passed = 0;
function test(name: string, fn: () => void) { fn(); passed += 1; console.log(`  ok  ${name}`); }

const files = fs.readdirSync("src", { recursive: true, encoding: "utf8" }).filter((f) => /\.tsx?$/.test(f)).map((f) => ({ f, text: fs.readFileSync(path.join("src", f), "utf8") }));

test("a plain read goes through readJson (lib/poll.ts): `fetch(url).then((r) => r.json())` set the server's error as the list and broke the page", () => {
  const bare = files.flatMap(({ f, text }) => [...text.matchAll(/(?<![.\w])fetch\(([^(){},]|\([^()]*\)|\{[^{}]*\})*\)\s*\.then\(\((\w+)\) => \2\.json\(\)\)/g)].map((m) => `${f}: ${m[0].slice(0, 90)}`));
  assert.deepEqual(bare, []);
});

test("words for Autora from a menu, a card or a widget go through sendWords (lib/sendWords.ts), which gives them back when they are lost", () => {
  const own = files.filter(({ f, text }) => !/^(App\.tsx|lib[\\/]sendWords\.ts)$/.test(f) && /\/message`/.test(text)).map(({ f }) => f);
  assert.deepEqual(own, []);
});

console.log(`\n${passed} passed`);
