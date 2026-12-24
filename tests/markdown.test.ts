/**
 * A reply's Markdown, as models write it (src/components/Markdown.tsx): lists inside lists, code and paragraphs inside a step, blank lines
 * between the items, columns set to the right, a pipe inside a cell. What it does not know it shows as it was written.
 *
 *   npx tsx tests/markdown.test.ts
 */
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Markdown } from "../src/components/Markdown";

let passed = 0;
function test(name: string, fn: () => void) {
  try { fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}
/** The reply as it is drawn, without the box round it. */
const draw = (text: string) => renderToStaticMarkup(createElement(Markdown, { text })).replace(/^<div class="md">|<\/div>$/g, "");
/** Its shape: tags and words, no attributes but a list's start and a cell's side, and a code block as what is in it. */
const shape = (text: string) => draw(text)
  .replace(/<div class="md-code">.*?<pre><code>(.*?)<\/code><\/pre><\/div>/gs, "<pre>$1</pre>")
  .replace(/<(\w+)((?: [\w-]+="[^"]*")*)>/g, (_, tag: string, attrs: string) => `<${tag}${(attrs.match(/ (?:start="(?!1")\d+"|data-side="\w+")/g) ?? []).join("")}>`);

test("a list inside a list is one, under the item it belongs to", () => {
  assert.equal(shape("- a\n  - b\n  - c\n- d"), "<ul><li>a<ul><li>b</li><li>c</li></ul></li><li>d</li></ul>");
  assert.equal(shape("1. **Heating.** Cold after 20:00:\n   - on at 17:00\n   - or blankets\n2. Lights"),
    "<ol><li><strong>Heating.</strong> Cold after 20:00:<ul><li>on at 17:00</li><li>or blankets</li></ul></li><li>Lights</li></ol>");
  assert.equal(shape("1. a\n  - b\n    - c"), "<ol><li>a<ul><li>b<ul><li>c</li></ul></li></ul></li></ol>", "however few spaces it was set in by");
  assert.equal(shape("- a\n\t- b"), "<ul><li>a<ul><li>b</li></ul></li></ul>", "or with a tab");
  assert.equal(shape("- a\n  1. b\n  2. c"), "<ul><li>a<ol><li>b</li><li>c</li></ol></li></ul>");
});

test("a blank line between items does not end the list, and a number is not counted again", () => {
  assert.equal(shape("1. a\n\n2. b\n\n3. c"), "<ol><li>a</li><li>b</li><li>c</li></ol>");
  assert.equal(shape("- a\n\n- b\n\nAfter."), "<ul><li>a</li><li>b</li></ul><p>After.</p>");
  assert.equal(shape("3. c\n4. d"), '<ol start="3"><li>c</li><li>d</li></ol>');
  assert.equal(shape("- a\n1. b"), "<ul><li>a</li></ul><ol><li>b</li></ol>");
});

test("a step keeps its code, its paragraphs and its table", () => {
  assert.equal(shape("1. Install it:\n   ```bash\n   npm ci\n     --quiet\n   ```\n2. Run it"),
    "<ol><li>Install it:<pre>npm ci\n  --quiet</pre></li><li>Run it</li></ol>");
  assert.equal(shape("1. One\n\n   More of one.\n\n   - and a list\n\n2. Two"), "<ol><li>One<p>More of one.</p><ul><li>and a list</li></ul></li><li>Two</li></ol>");
  assert.equal(shape("- a line\n  that goes on"), "<ul><li>a line<br/>that goes on</li></ul>");
});

test("a step to do is ticked or not, with its words kept together", () => {
  const html = draw("- [x] **Buy** the licence\n- [ ] Turn on the heating\n  - at 17:00");
  assert.equal((html.match(/is-task/g) ?? []).length, 2);
  assert.equal((html.match(/md-check on/g) ?? []).length, 1);
  assert.match(html, /<div class="md-task"><strong>Buy<\/strong> the licence<\/div>/);
  assert.match(html, /<div class="md-task">Turn on the heating<ul><li>at 17:00<\/li><\/ul><\/div>/);
});

test("a table's columns stand on the side they were given, and a pipe can be in a cell", () => {
  assert.equal(shape("| What | Chairs | |\n|:--|--:|:-:|\n| Film | 45 | x |"),
    '<div><table><thead><tr><th>What</th><th data-side="right">Chairs</th><th data-side="center"></th></tr></thead><tbody><tr><td>Film</td><td data-side="right">45</td><td data-side="center">x</td></tr></tbody></table></div>');
  assert.match(draw("| a | b |\n|---|---|\n| x \\| y | `p | q` |"), /<td>x \| y<\/td><td><code>p \| q<\/code><\/td>/);
  assert.match(draw("| a | b |\n|---|---|\n| one |"), /<td>one<\/td><td><\/td>/, "a short row still has its cells");
});

test("a table straight after a line of text is a table", () => {
  assert.equal(shape("Here:\n| a |\n|---|\n| 1 |"), "<p>Here:</p><div><table><thead><tr><th>a</th></tr></thead><tbody><tr><td>1</td></tr></tbody></table></div>");
});

test("emphasis inside emphasis, and a mark that was written to be seen", () => {
  assert.equal(shape("***both***"), "<p><strong><em>both</em></strong></p>");
  assert.equal(shape("**bold with *leaning* words**"), "<p><strong>bold with <em>leaning</em> words</strong></p>");
  assert.equal(shape("2 \\* 3 \\* 4 and a\\_b"), "<p>2 * 3 * 4 and a_b</p>");
  assert.equal(shape("C:\\Users\\ida and `a\\*b`"), "<p>C:\\Users\\ida and <code>a\\*b</code></p>");
});

test("half a reply is drawn as far as it has come", () => {
  assert.equal(shape("- a\n  - "), "<ul><li>a<ul><li></li></ul></li></ul>");
  assert.equal(shape("1. a\n   ```js\n   let x"), "<ol><li>a<pre>let x</pre></li></ol>");
  assert.equal(shape("**not yet"), "<p>**not yet</p>");
  assert.equal(shape("---"), "<hr/>");
});

console.log(`\n${passed} passed`);
