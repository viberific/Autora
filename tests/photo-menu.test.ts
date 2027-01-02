/**
 * Images' menu (src/lib/photoMenu.ts, src/lib/photoTools.ts): where each of the editor's tools and commands goes and what it is
 * called, which settings each tool has, and what is told to the editor when one changes.
 *
 *   npx tsx tests/photo-menu.test.ts
 */
import assert from "node:assert/strict";
import { photoGroups, said, type PhotoEntry } from "../src/lib/photoMenu";
import { layerChange, layerControls, toolChange, toolPanels, type PhotoTools } from "../src/lib/photoTools";

let passed = 0;
function test(name: string, fn: () => void) { fn(); passed += 1; console.log(`  ok  ${name}`); }

const it = (id: string, label: string, section: string, enabled = true): PhotoEntry => ({ id, label, section, enabled });
const ITEMS: PhotoEntry[] = [
  it("t:Move", "Move", "Move and crop"), it("t:Lasso", "Lasso", "Selection tools"), it("t:Brush", "Brush", "Paint"), it("t:Patch", "Patch", "Retouch"),
  it("t:Type", "Horizontal Type", "Type and shapes"), it("t:Pen", "Pen", "Type and shapes"), it("t:Polygon", "Polygon", "Type and shapes"),
  it("t:Eyedropper", "Eyedropper", "Look and measure"),
  it("c:select.deselect", "Deselect", "Select"), it("c:select.modify.feather", "Feather", "Select › Modify"), it("c:edit.freeTransform", "Free Transform", "Edit"),
  it("c:edit.fill", "Fill", "Edit"), it("c:image.imageSize", "Image Size", "Image"), it("c:image.adjustments.colorBalance", "Color Balance", "Image › Adjustments"),
  it("c:image.mode.grayscale", "Grayscale", "Image › Mode", false), it("c:filter.blur.gaussianBlur", "Gaussian Blur…", "Filter › Blur"),
  it("c:layer.arrange.bringToFront", "Bring to Front", "Layer › Arrange"), it("c:layer.new.layer", "Layer", "Layer › New"),
  it("c:layer.align.verticalCenters", "Vertical Centers", "Layer › Align"), it("c:type.warpText", "Warp Text", "Type"),
  it("c:type.panels.character", "Character Panel", "Type › Panels"), it("c:view.screenMode.standard", "Standard Screen Mode", "View › Screen Mode"),
  it("c:view.zoomIn", "Zoom In", "View"), it("c:view.fitOnScreen", "Fit on Screen", "View"), it("c:edit.preferences.general", "Settings", "Edit › Preferences"),
  it("c:help.about", "About PhotoCraft", "Help"), it("c:plugin.install", "Install Plug-in", "Filter › Plug-ins"),
];
const flat = (items = ITEMS) => photoGroups(items).flatMap((g) => [...g.rows.map((r) => ({ at: g.label as string, ...r })), ...g.subs.flatMap((s) => s.rows.map((r) => ({ at: `${g.label} › ${s.label}`, ...r })))]);

test("every tool and command is in one place, in the words the rest of Autora uses", () => {
  const at = Object.fromEntries(flat().map((r) => [r.id, `${r.at}: ${r.label}`]));
  assert.equal(at["t:Type"], "Text and shapes: Text");
  assert.equal(at["c:image.adjustments.colorBalance"], "Image › Adjust: Colour balance");
  assert.equal(at["c:filter.blur.gaussianBlur"], "Filter › Blur: Gaussian blur");
  assert.equal(at["c:layer.align.verticalCenters"], "Layers › Line up: Vertical centres");
  assert.equal(at["c:layer.arrange.bringToFront"], "Layers › Order: Bring to front");
  assert.equal(at["c:edit.freeTransform"], "Move and select › Turn and reshape: Free transform");
  assert.equal(at["c:select.deselect"], "Move and select: Deselect", "with a selection, letting it go is close at hand");
  assert.equal(at["c:type.warpText"], "Text and shapes › More for text: Warp text");
  assert.equal(said("", "RGB Color"), "RGB colour", "a name in capitals keeps them");
});

test("what cannot be used is not there: greyed commands, the editor's own panels and preferences, and zooming (S-M6, S-M10)", () => {
  const ids = new Set(flat().map((r) => r.id));
  for (const gone of ["c:image.mode.grayscale", "c:type.panels.character", "c:view.screenMode.standard", "c:view.zoomIn", "c:edit.preferences.general", "c:help.about", "c:plugin.install"]) assert.ok(!ids.has(gone), gone);
  assert.ok(ids.has("c:view.fitOnScreen"));
});

test("the lists under a group come in one order, whatever order the editor sends them", () => {
  const subs = photoGroups([...ITEMS].reverse()).find((g) => g.label === "Layers")!.subs.map((s) => s.label);
  assert.deepEqual(subs, ["New", "Order", "Line up"]);
});

const look = (tool: string, more: Partial<PhotoTools> = {}): PhotoTools => ({
  tool, options: { tolerance: 32, contiguous: true, anti_alias: true, sample_all_layers: false, gradient_style: "linear", gradient_blend_mode: "HardLight", marquee_style: "normal", marquee_width: 1, marquee_height: 1, feather: 0, eyedropper_size: 1, eyedropper_sample: "all", polygon_sides: 5, shape_fill: true, stroke_width: 0 },
  brush: { size: 30, hardness: 1, opacity: 1, flow: 1, mode: "Normal", pressureSize: false, pressureOpacity: false, smoothing: { amount: 0.1 }, mixer: { wet: 0.5, load: 0.5, mix: 0.5, flow: 1 } },
  colour: "#000000", join: 0, cropping: false, shaping: false, writing: false, source: false, words: null, presets: null, ...more,
});
const ids = (t: PhotoTools, panel = "tool") => toolPanels(t).find((p) => p.id === panel)?.controls.map((c) => ("id" in c ? c.id : c.kind)) ?? [];

test("each tool has its own settings, under its name, and a tool with none has no entry", () => {
  assert.deepEqual(toolPanels(look("t:MagicWand")).map((p) => p.label), ["Magic wand settings"]);
  assert.deepEqual(ids(look("t:MagicWand")), ["join", "o:tolerance", "o:contiguous", "o:anti_alias", "o:sample_all_layers"]);
  assert.ok(ids(look("t:Polygon")).includes("o:polygon_sides"));
  assert.deepEqual(ids(look("t:Brush")).slice(0, 5), ["colour", "b:size", "b:hardness", "b:opacity", "b:flow"]);
  assert.deepEqual(toolPanels(look("t:Hand")), []);
  assert.deepEqual(ids(look("t:Crop")).includes("do:crop"), false);
  assert.deepEqual(ids(look("t:Crop", { cropping: true })).slice(0, 2), ["do:crop", "do:uncrop"], "a crop is kept or put away without a keyboard");
});

test("a value the editor's own menus set is among the choices, though it is not one of the usual ones", () => {
  const blend = toolPanels(look("t:Gradient"))[0].controls.find((c) => "id" in c && c.id === "o:gradient_blend_mode");
  assert.ok(blend?.kind === "choice" && blend.options.some((o) => o.value === "HardLight" && o.label === "Hard light"));
});

test("the words' look is there with words to set, before the tool's own settings", () => {
  const words = { font: "Lora", fontStyle: "Regular", styles: ["Regular", "Bold"], size: 48, color: "#112233", align: "left", line: 1.2, tracking: 0, underline: false, allCaps: false, placed: true };
  const t = look("t:Move", { words });
  assert.equal(toolPanels(t)[0].id, "words");
  assert.deepEqual(ids(t, "words").slice(0, 5), ["font", "fontStyle", "size", "color", "align"]);
  assert.ok(!ids(look("t:Type", { words: { ...words, placed: false } }), "words").includes("line"), "what the next words will have: no spacing of lines not there yet");
});

test("a change is told in the editor's own keys, with a number where it keeps one", () => {
  const t = look("t:Brush");
  assert.deepEqual(toolChange(t, "tool", "b:mixer.wet", 0.3, null), { brush: { mixer: { wet: 0.3 } } });
  assert.deepEqual(toolChange(t, "tool", "o:eyedropper_size", "5", null), { options: { eyedropper_size: 5 } });
  assert.deepEqual(toolChange(t, "tool", "o:gradient_style", "radial", null), { options: { gradient_style: "radial" } });
  assert.deepEqual(toolChange(t, "tool", "join", "2", null), { join: 2 });
  assert.deepEqual(toolChange(t, "words", "font", "Lora", null), { words: { font: "Lora" } });
  assert.deepEqual(toolChange(t, "tool", "do:source", undefined, { x: 4, y: 5 }), { do: "source", at: [4, 5] });
  assert.equal(toolChange(t, "tool", "do:source", undefined, null), null, "opened from the handle there is no place to copy from");
  assert.deepEqual(toolChange(t, "tool", "o:marquee_style", "fixedSize", null), { options: { marquee_style: "fixedSize", marquee_width: 600, marquee_height: 400 } });
});

test("the layers are in the menu, the top one first, with what the picked one is set to", () => {
  assert.equal(layerControls(look("t:Move")), null, "no picture, no layers");
  const layers = { items: [{ id: 3, name: "Sky", depth: 0, shown: true, on: true }, { id: 1, name: "Ground", depth: 1, shown: false, on: false }], now: { id: 3, name: "Sky", opacity: 0.5, blend: "Soft Light", locked: false }, blends: ["Normal", "Soft Light"] };
  const c = layerControls(look("t:Move", { layers }))!;
  const list = c.find((x) => x.kind === "list");
  assert.ok(list?.kind === "list" && list.items.map((i) => `${i.depth}${i.label}:${i.actions![0].label}`).join() === "0Sky:Hide,1Ground:Show");
  assert.ok(c.some((x) => x.kind === "choice" && x.value === "Soft Light" && x.options[1].label === "Soft light"));
  assert.deepEqual(layerChange("l:list", { value: "1", action: "show" }), { layer: { layer: 1, visible: true } });
  assert.deepEqual(layerChange("l:list", { value: "1", extend: true }), { layer: { do: "pick", id: 1, more: true } });
  assert.deepEqual(layerChange("l:opacity", 0.2), { layer: { opacity: 0.2 } });
  assert.deepEqual(layerChange("l:up", undefined), { layer: { do: "up" } });
});

test("a shape and a pattern come with a small picture beside the name", () => {
  const presets = { kind: "shape", now: "Star", groups: [{ name: "", items: [{ name: "Star", thumb: "data:image/png;base64,AAAA" }] }] };
  const c = toolPanels(look("t:CustomShape", { presets }))[0].controls.find((x) => x.kind === "list");
  assert.ok(c?.kind === "list" && c.items[0].thumb === "data:image/png;base64,AAAA");
});

console.log(`\n${passed} passed`);
