/**
 * What Settings -> Appearance may put on the page.
 *
 * The sizes, the column width and the corner widgets all arrive from a file
 * or a request, so each one is only ever used if it is one of the known names:
 * a hand-edited settings file, or a server one release behind, must fall back
 * to something the stylesheet understands rather than to a missing number --
 * which is what an undefined --ts would be.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  DEFAULT_APPEARANCE, clockNight, dockCount, iconScale, saneAppearance, textScale, themeForMode,
} from "../src/lib/theme";
import { mergeAppearance } from "../server/state";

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

test("the page's own first lines pick the theme the app then picks, whatever the hour and wherever the look is kept", () => {
  const html = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const script = /<script>([\s\S]*?)<\/script>/.exec(html)![1]!;
  const first = (stamped: string, kept: string | null, hour: number) => {
    const metas: Record<string, { content: string }> = { 'meta[name="autora-look"]': { content: stamped }, 'meta[name="theme-color"]': { content: "" } };
    const dataset: Record<string, string> = {};
    const page = { querySelector: (q: string) => metas[q], documentElement: { dataset } };
    new Function("document", "localStorage", "Date", script)(page, { getItem: () => kept }, class { getHours() { return hour; } });
    return dataset.theme;
  };
  for (const mode of ["light", "dark", "auto"] as const) for (const hour of [0, 6, 7, 12, 18, 19, 23]) {
    const theme = themeForMode(mode, clockNight(new Date(2026, 5, 1, hour)));
    assert.equal(first(JSON.stringify({ mode }), JSON.stringify({ mode: "dark" }), hour), theme, `stamped ${mode} at ${hour}`);
    assert.equal(first("", JSON.stringify({ mode }), hour), theme, `kept ${mode} at ${hour}`);
  }
  assert.equal(first("", null, 12), themeForMode("auto", false));
});

test("nothing at all gives the defaults", () => {
  const a = saneAppearance(undefined);
  assert.equal(a.mode, "auto");
  assert.ok(a.theme === "charcoal" || a.theme === "sandstone");
  assert.equal(a.text, "default");
  assert.equal(a.icons, "default");
  assert.equal(a.column, "comfort");
  assert.equal(dockCount(a.dock), 0);
});

test("an older payload, with only a theme in it, keeps the other choices and migrates the theme", () => {
  // "ember" is a retired theme: it becomes the default mode (auto), so the
  // device's own preference decides, and the font beside it is kept.
  const a = saneAppearance({ theme: "ember", font: "mono" });
  assert.equal(a.mode, "auto");
  assert.equal(a.font, "mono");
  // and everything the old payload never had comes back usable
  assert.equal(a.text, DEFAULT_APPEARANCE.text);
  assert.deepEqual(a.dock, DEFAULT_APPEARANCE.dock);
});

test("a mode is what picks the theme, and auto follows the local clock", () => {
  assert.equal(themeForMode("dark", false), "charcoal");
  assert.equal(themeForMode("light", true), "sandstone");
  assert.equal(themeForMode("auto", true), "charcoal");
  assert.equal(themeForMode("auto", false), "sandstone");
  assert.equal(saneAppearance({ mode: "light" }).theme, "sandstone");
  assert.equal(saneAppearance({ mode: "dark" }).theme, "charcoal");
  // 11am is Sandstone, 11pm is Charcoal, and the edges are 7am and 7pm
  assert.equal(themeForMode("auto", clockNight(new Date(2026, 11, 17, 11, 0))), "sandstone");
  assert.equal(themeForMode("auto", clockNight(new Date(2026, 11, 17, 23, 0))), "charcoal");
  assert.equal(themeForMode("auto", clockNight(new Date(2026, 11, 17, 6, 59))), "charcoal");
  assert.equal(themeForMode("auto", clockNight(new Date(2026, 11, 17, 7, 0))), "sandstone");
  assert.equal(themeForMode("auto", clockNight(new Date(2026, 11, 17, 19, 0))), "charcoal");
});

test("junk is refused rather than passed on", () => {
  const a = saneAppearance({
    theme: "chartreuse", mode: "sepia", font: 7, text: "huge", icons: {}, column: null,
    dock: { tl: "weather", tr: "usage" },
  });
  assert.equal(a.mode, "auto");
  assert.ok(a.theme === "charcoal" || a.theme === "sandstone");
  assert.equal(a.font, "inter");
  assert.equal(a.text, "default");
  assert.equal(a.icons, "default");
  assert.equal(a.column, "comfort");
  assert.equal(a.dock.tl, "none");
  assert.equal(a.dock.tr, "usage");
});

test("the scales are numbers the stylesheet can multiply by", () => {
  assert.equal(textScale("default"), 1);
  assert.ok(textScale("largest") > textScale("large"));
  assert.ok(textScale("largest") > textScale("default"));
  assert.ok(textScale("small") < 1);
  assert.equal(iconScale("default"), 1);
  assert.ok(iconScale("largest") > iconScale("large"));
});

test("the server keeps the sizes and the corners too, and merges the corners", () => {
  const into = {
    theme: "charcoal" as const, mode: "auto" as const, font: "inter" as const,
    text: "default" as const, icons: "default" as const, column: "comfort" as const,
    dock: { tl: "none" as const, tr: "none" as const, bl: "none" as const, br: "none" as const },
  };
  mergeAppearance(into as any, {
    text: "large", column: "wide", dock: { tl: "system", br: "sessions" },
  });
  assert.equal(into.text, "large");
  assert.equal(into.column, "wide");
  assert.equal(into.dock.tl, "system");
  assert.equal(into.dock.br, "sessions");
  // the corners not mentioned are left alone, so one can be cleared on its own
  mergeAppearance(into as any, { dock: { tl: "none" } });
  assert.equal(into.dock.tl, "none");
  assert.equal(into.dock.br, "sessions");
  // and nonsense changes nothing
  mergeAppearance(into as any, { text: "enormous", dock: { tr: "weather" } });
  assert.equal(into.text, "large");
  assert.equal(into.dock.tr, "none");
});

test("a saved old theme migrates to auto, and a mode picks the theme", () => {
  const into: any = {
    theme: "charcoal", mode: "auto", font: "inter",
    text: "default", icons: "default", column: "comfort",
    dock: { tl: "none", tr: "none", bl: "none", br: "none" },
  };
  // an old settings file: violet, no mode at all
  mergeAppearance(into, { theme: "violet" });
  assert.equal(into.mode, "auto");
  assert.equal(into.theme, "charcoal");
  // a mode wins over a stale theme id
  mergeAppearance(into, { mode: "light", theme: "violet" });
  assert.equal(into.mode, "light");
  assert.equal(into.theme, "sandstone");
  mergeAppearance(into, { mode: "dark" });
  assert.equal(into.theme, "charcoal");
  // a theme with no mode beside it still maps to the matching mode
  mergeAppearance(into, { theme: "sandstone" });
  assert.equal(into.mode, "light");
});

console.log(`\n${passed} checks passed`);
