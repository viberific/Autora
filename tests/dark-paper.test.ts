/**
 * Dark paper (src/lib/darkPaper.ts; docs/PANACEA-SPEC.md, S-W1a): what a PDF's page becomes while pages are dark, worked out on plain
 * pixels. White is the paper, black is white, a colour keeps its hue, a photo is left alone to its very edge, and a chart, a scan and a
 * page that is dark of its own are each told apart from it.
 *
 *   npx tsx tests/dark-paper.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { DARK_PAPER, darkPaperKit } from "../src/lib/darkPaper";

let passed = 0;
function test(name: string, fn: () => void) {
  try { fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}
const { darken, lookOf, isDrawing } = darkPaperKit();

type RGBA = [number, number, number, number?];
/** A picture `w` by `h`, each pixel as `at` says. */
function picture(w: number, h: number, at: (x: number, y: number) => RGBA): Uint8ClampedArray {
  const px = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const [r, g, b, a = 255] = at(x, y); px.set([r, g, b, a], (y * w + x) * 4); }
  return px;
}
const dark = (r: number, g: number, b: number) => { const px = picture(1, 1, () => [r, g, b]); darken(px, null); return [px[0]!, px[1]!, px[2]!]; };
const hue = ([r, g, b]: number[]) => { const max = Math.max(r!, g!, b!), min = Math.min(r!, g!, b!), d = max - min; return d === 0 ? null : (((max === r ? (g! - b!) / d : max === g ? 2 + (b! - r!) / d : 4 + (r! - g!) / d) * 60) + 360) % 360; };
const lightness = ([r, g, b]: number[]) => (0.2126 * r! + 0.7152 * g! + 0.0722 * b!) / 255;
/** The slow drift of colour a photo is made of, with a little grain: the same every run. */
const photo = (x: number, y: number): RGBA => { const grain = ((x * 73 + y * 151) % 11) - 5; return [120 + 70 * Math.sin(x / 19) + grain, 100 + 60 * Math.sin((x + y) / 23) + grain, 90 + 50 * Math.cos(y / 17) + grain]; };
const PAPER = [0x1b, 0x1c, 0x1f];

test("one dark paper everywhere: in PDFs, documents, sheets, and a phone's pages", () => {
  assert.equal(DARK_PAPER, "#1b1c1f");
  assert.deepEqual(dark(255, 255, 255), PAPER);
  const css = fs.readFileSync("src/styles/01-foundation.css", "utf8");
  assert.equal(/--dark-paper:\s*(#[0-9a-f]{6})/i.exec(css)?.[1], DARK_PAPER, "the page's token");
  const editors = fs.readdirSync("office/patches").filter((f) => /dark/.test(f));
  assert.equal(editors.length, 3, "Sheets' ground, the charts on it and the document editor's page");
  for (const patch of editors) assert.ok(fs.readFileSync(`office/patches/${patch}`, "utf8").includes(DARK_PAPER), patch);
});

test("black is white, and what is between is in order: the lighter it was, the darker it is", () => {
  assert.deepEqual(dark(0, 0, 0), [255, 255, 255]);
  const greys = Array.from({ length: 18 }, (_, i) => lightness(dark(i * 15, i * 15, i * 15)));
  for (let i = 1; i < greys.length; i++) assert.ok(greys[i]! < greys[i - 1]!, `grey ${i * 15}`);
});

test("a colour keeps its hue and can be read on the paper", () => {
  for (const [name, r, g, b] of [["red", 192, 0, 0], ["dark blue", 31, 56, 100], ["green", 0, 110, 50], ["purple", 112, 48, 160], ["brown", 130, 70, 20]] as const) {
    const out = dark(r, g, b), off = Math.abs(hue(out)! - hue([r, g, b])!);
    assert.ok(Math.min(off, 360 - off) < 12, `${name}: hue ${hue([r, g, b])!.toFixed(0)} is ${hue(out)!.toFixed(0)}`);
    assert.ok(lightness(out) > 0.33, `${name} is light enough: ${out.join(",")}`);
  }
});

test("a photo on the page is left as it is, and its soft edge has no light rim", () => {
  // A brown photo that fades out over a white page: what pdf.js draws is the two together, and `over` is the photo alone.
  const w = 64, fade = (x: number) => (x < 24 ? 255 : x >= 40 ? 0 : Math.round(255 - ((x - 24) / 16) * 255)), ink = [150, 90, 50];
  const over = picture(w, 1, (x) => [ink[0]!, ink[1]!, ink[2]!, fade(x)]);
  const page = picture(w, 1, (x) => { const a = fade(x) / 255; return [ink[0]! * a + 255 * (1 - a), ink[1]! * a + 255 * (1 - a), ink[2]! * a + 255 * (1 - a)]; });
  darken(page, over);
  for (let x = 0; x < w; x++) {
    const got = [page[x * 4]!, page[x * 4 + 1]!, page[x * 4 + 2]!], a = fade(x) / 255;
    if (a === 1) assert.deepEqual(got, ink, `inside, at ${x}`);
    for (let c = 0; c < 3; c++) assert.ok(Math.abs(got[c]! - (ink[c]! * a + PAPER[c]! * (1 - a))) <= 6, `at ${x} (${a.toFixed(2)}): ${got.join(",")}`);
  }
});

test("a chart, words and a logo on nothing go dark with the page; a photo does not", () => {
  const chart = picture(200, 150, (x, y) => (x > 30 && x < 60 && y > 60 && y < 130 ? [68, 114, 196] : x > 90 && x < 120 && y > 30 && y < 130 ? [237, 125, 49] : y === 130 ? [90, 90, 90] : [255, 255, 255]));
  const words = picture(200, 60, (x, y) => (y % 12 < 7 && (x * 7 + y * 3) % 11 < 3 ? [20, 20, 20] : [255, 255, 255]));
  const logo = picture(80, 80, (x, y) => (Math.hypot(x - 40, y - 40) < 28 ? [0, 90, 160, 255] : [0, 0, 0, 0]));
  assert.equal(isDrawing(chart, 200, 150), true, "a chart");
  assert.equal(isDrawing(words, 200, 60), true, "words");
  assert.equal(isDrawing(logo, 80, 80), true, "a logo on nothing");
  assert.equal(isDrawing(picture(200, 150, photo), 200, 150), false, "a photo");
  assert.equal(isDrawing(picture(200, 150, (x, y) => (x < 90 ? [255, 255, 255] : photo(x, y))), 200, 150), false, "a photo with a wide white margin");
});

test("a scan goes dark whole, a page with a photo on it all but the photo, and a page dark of its own not at all", () => {
  const W = 220, H = 300;
  const ink = (x: number, y: number) => x > 20 && x < 200 && y > 20 && y < 280 && y % 12 < 5 && (x * 5 + y) % 7 < 3;
  const words = (x: number, y: number): RGBA => (ink(x, y) ? [25, 25, 25] : [255, 255, 255]);
  const everywhere = picture(W, H, (x, y) => (ink(x, y) ? [40, 38, 36] : [236, 232, 222]));
  assert.equal(lookOf(picture(W, H, words), null, W, H), "but", "words only");
  assert.equal(lookOf(everywhere, everywhere, W, H), "all", "a scan: the picture is the page");
  const inside = (x: number, y: number) => x > 40 && x < 180 && y > 60 && y < 200;
  assert.equal(lookOf(picture(W, H, (x, y) => (inside(x, y) ? photo(x, y) : words(x, y))), picture(W, H, (x, y) => (inside(x, y) ? photo(x, y) : [0, 0, 0, 0])), W, H), "but", "a photo among words");
  assert.equal(lookOf(picture(W, H, (x, y) => (ink(x, y) ? [255, 255, 255] : [13, 26, 64])), null, W, H), "none", "light words on a dark ground");
  const whole = picture(W, H, photo);
  assert.equal(lookOf(whole, whole, W, H), "none", "one photo over the whole page");
});

test("it stands on its own: it runs from its own text, as the page the server draws in has it", () => {
  const again = new Function(`const __name = (f) => f; return (${String(darkPaperKit)})();`)() as ReturnType<typeof darkPaperKit>;
  const px = picture(2, 1, (x) => (x ? [0, 0, 0] : [255, 255, 255]));
  again.darken(px, null);
  assert.deepEqual([...px], [...PAPER, 255, 255, 255, 255, 255]);
});

console.log(`\n${passed} passed`);
