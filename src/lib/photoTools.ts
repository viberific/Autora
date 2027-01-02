/**
 * The settings of the tool in hand in Images, for its menu (docs/PANACEA-SPEC.md, S-M3): the editor says what they are
 * (photo/overlay/tools.rs, `look`), this says which of them each tool has and in which words, and what to send back when one
 * changes. The keys are PhotoCraft's own; nothing it offers in its option bar is left out.
 */
import type { MenuControl } from "../components/panacea/MenuControls";
import { said } from "./photoMenu";

export interface PhotoWords {
  font: string; fontStyle: string; styles: string[]; size: number; color: string; align: string;
  line: number; tracking: number; underline: boolean; allCaps: boolean;
  /** Words on the picture have this look; false: it is what the next ones will have. */
  placed: boolean;
}
export interface PhotoTools {
  /** "t:Brush". */
  tool: string;
  options: Record<string, unknown>;
  brush: { size: number; hardness: number; opacity: number; flow: number; mode: string; pressureSize: boolean; pressureOpacity: boolean;
    smoothing: { amount: number }; mixer: { wet: number; load: number; mix: number; flow: number } };
  colour: string;
  /** What a new selection does with the one there is: 0 replaces it, 1 adds, 2 takes away, 3 keeps the overlap. */
  join: number;
  cropping: boolean; shaping: boolean; writing: boolean;
  /** Clone and Heal have a place to copy from. */
  source: boolean;
  words: PhotoWords | null;
  /** The picture's layers, the top one first; `now` is the one worked on. */
  layers?: { items: { id: number; name: string; depth: number; shown: boolean; on: boolean }[]; now: { id: number; name: string; opacity: number; blend: string; locked: boolean } | null; blends: string[] } | null;
  presets: { kind: string; now: string | null; groups: { name: string; items: { name: string; colours?: string[]; thumb?: string | null }[] }[] } | null;
}
interface ToolPanel { id: "words" | "tool"; label: string; controls: MenuControl[] }

const choice = (id: string, label: string, value: unknown, options: Record<string, string>): MenuControl =>
  ({ kind: "choice", id, label, value: String(value), options: Object.entries(options).map(([v, l]) => ({ value: v, label: l })) });

/** The blends worth a button; one the editor's own menus set shows beside them. */
const BLENDS: Record<string, string> = { Normal: "Normal", Multiply: "Multiply", Screen: "Screen", Overlay: "Overlay", SoftLight: "Soft light", Darken: "Darken", Lighten: "Lighten", Color: "Colour" };
const blend = (id: string, now: unknown): MenuControl => {
  const at = String(now);
  return choice(id, "Blend", at, at in BLENDS ? BLENDS : { ...BLENDS, [at]: at.replace(/(?!^)([A-Z])/g, (c) => ` ${c.toLowerCase()}`) });
};

const NAMES: Record<string, string> = {
  RectMarquee: "Rectangle selection", EllipseMarquee: "Ellipse selection", CustomShape: "Shape", EllipseShape: "Ellipse", SpotHealing: "Spot healing",
  Healing: "Healing", VerticalType: "Text", Type: "Text",
};
/** "t:MagicWand" as words: "Magic wand". */
const toolName = (id: string): string => {
  const key = id.replace(/^t:/, "");
  return NAMES[key] ?? key.replace(/(?!^)([A-Z])/g, (c) => ` ${c.toLowerCase()}`);
};

const SELECTING = ["RectMarquee", "EllipseMarquee", "Lasso", "PolygonLasso", "MagneticLasso", "MagicWand"];
/** The tools that work with a round tip of some size. */
const TIPPED = ["Brush", "Pencil", "MixerBrush", "Eraser", "BackgroundEraser", "SpotHealing", "Healing", "CloneStamp", "PatternStamp", "HistoryBrush",
  "Blur", "Sharpen", "Smudge", "Dodge", "Burn", "Sponge", "QuickSelection"];
const PAINTING = ["Brush", "Pencil", "MixerBrush", "Eraser"];
const SHAPES = ["Rectangle", "EllipseShape", "Triangle", "Polygon", "Line", "CustomShape"];

/** What the menu shows: the words' look when there are words to set, and the settings of the tool in hand. */
export function toolPanels(t: PhotoTools): ToolPanel[] {
  const out: ToolPanel[] = [];
  const w = t.words;
  if (w) {
    out.push({ id: "words", label: "Text", controls: [
      ...(t.writing ? [{ kind: "button", id: "do:write", label: "Done writing" } as const] : []),
      { kind: "typeface", id: "font", label: "Typeface", value: w.font },
      ...(w.styles.length > 1 ? [choice("fontStyle", "Style", w.fontStyle, Object.fromEntries(w.styles.map((s) => [s, s])))] : []),
      { kind: "slider", id: "size", label: "Size", value: Math.round(w.size), min: 6, max: Math.max(400, Math.round(w.size)), step: 1, log: true },
      { kind: "colour", id: "color", label: "Colour", value: w.color },
      choice("align", "Align", w.align, { left: "Left", center: "Centre", right: "Right" }),
      ...(w.placed ? [
        { kind: "slider", id: "line", label: "Line spacing", value: w.line, min: 0.7, max: 3, step: 0.05 } as const,
        { kind: "slider", id: "tracking", label: "Letter spacing", value: Math.round(w.tracking), min: -100, max: 500, step: 5 } as const,
        { kind: "toggle", id: "underline", label: "Underline", value: w.underline } as const,
        { kind: "toggle", id: "allCaps", label: "All capitals", value: w.allCaps } as const,
      ] : []),
    ] });
  }
  const tool = t.tool.replace(/^t:/, ""), o = t.options, b = t.brush;
  const is = (...names: string[]) => names.includes(tool);
  const num = (key: string, label: string, min: number, max: number, extra: { step?: number; unit?: string; log?: boolean } = {}): MenuControl =>
    ({ kind: "slider", id: `o:${key}`, label, value: Number(o[key] ?? min), min, max: Math.max(max, Number(o[key] ?? 0)), step: extra.step ?? 1, unit: extra.unit, log: extra.log });
  const flag = (key: string, label: string): MenuControl => ({ kind: "toggle", id: `o:${key}`, label, value: o[key] === true });
  const pick = (key: string, label: string, options: Record<string, string>) => choice(`o:${key}`, label, o[key] ?? "", options);
  const part = (key: string, label: string, value: number): MenuControl => ({ kind: "slider", id: `b:${key}`, label, value, min: 0, max: 1, step: 0.01, percent: true });
  const c: MenuControl[] = [];

  if (t.cropping) c.push({ kind: "button", id: "do:crop", label: "Crop to the frame" }, { kind: "button", id: "do:uncrop", label: "Put the frame away" });
  if (t.shaping) c.push({ kind: "button", id: "do:shape", label: "Keep this shape" }, { kind: "button", id: "do:unshape", label: "Back to how it was" });
  if (is("Healing", "CloneStamp")) c.push({ kind: "button", id: "do:source", label: t.source ? "Copy from here instead" : "Copy from here", hint: "Alt+click does the same" });
  if (is(...PAINTING, "PaintBucket", "Pen", "Eyedropper", ...SHAPES) && !is("Eraser")) c.push({ kind: "colour", id: "colour", label: "Colour", value: t.colour });
  if (is(...TIPPED)) c.push({ kind: "slider", id: "b:size", label: "Size", value: Math.round(b.size), min: 1, max: 2500, step: 1, unit: "px", log: true });
  if (is(...TIPPED) && !is("Pencil", "QuickSelection")) c.push(part("hardness", "Hardness", b.hardness));
  if (is("Brush", "Pencil", "Eraser")) c.push(part("opacity", "Opacity", b.opacity));
  if (is("Brush", "Eraser")) c.push(part("flow", "Flow", b.flow));
  if (is("MixerBrush")) c.push(part("mixer.wet", "Wet", b.mixer.wet), part("mixer.load", "Load", b.mixer.load), part("mixer.mix", "Mix", b.mixer.mix), part("mixer.flow", "Flow", b.mixer.flow));
  if (is("Brush", "Pencil", "Eraser")) c.push(part("smoothing.amount", "Smoothing", b.smoothing.amount));
  if (is("Brush", "Pencil")) c.push(blend("b:mode", b.mode));
  if (is("Pencil")) c.push(flag("pencil_auto_erase", "Rub out over its own colour"));

  if (is(...SELECTING)) c.push(choice("join", "The next selection", t.join, { 0: "Starts again", 1: "Adds", 2: "Takes away", 3: "Keeps the overlap" }));
  if (is("RectMarquee", "EllipseMarquee")) {
    c.push(pick("marquee_style", "Shape", { normal: "Any", fixedRatio: "Fixed shape", fixedSize: "Fixed size" }));
    if (o.marquee_style !== "normal") {
      const unit = o.marquee_style === "fixedSize" ? "px" : undefined;
      for (const [key, label] of [["marquee_width", "Width"], ["marquee_height", "Height"]]) c.push({ kind: "number", id: `o:${key}`, label, value: Number(o[key]), min: unit ? 1 : 0.001, max: unit ? 300_000 : 999, unit });
    }
  }
  if (is("MagicWand", "PaintBucket", "MagicEraser")) c.push(num("tolerance", "How alike", 0, 255), flag("contiguous", "Only what touches"));
  if (is("MagneticLasso")) c.push(num("magnetic_width", "Reach", 1, 256, { unit: "px" }), num("magnetic_contrast", "Edge contrast", 1, 100, { unit: "%" }), num("magnetic_frequency", "Points", 0, 100), flag("magnetic_pressure", "Pen pressure sets the reach"));
  if (is("RectMarquee", "EllipseMarquee", "Lasso", "PolygonLasso", "MagneticLasso")) c.push(num("feather", "Soft edge", 0, 250, { unit: "px" }));
  if (is("EllipseMarquee", "Lasso", "PolygonLasso", "MagneticLasso", "MagicWand", "PaintBucket", "MagicEraser")) c.push(flag("anti_alias", "Smooth edge"));
  if (is("QuickSelection")) c.push(flag("enhance_edge", "Find the edge better"));
  if (is("MagicWand", "PaintBucket", "MagicEraser", "QuickSelection", "ObjectSelection", "SpotHealing", "ContentAwareMove", "Blur", "Sharpen", "Smudge")) c.push(flag("sample_all_layers", "Look at every layer"));

  if (is("Crop")) c.push(pick("crop_ratio", "Shape", { "": "Any", original: "As it is", "1:1": "Square", "4:5": "4:5", "5:7": "5:7", "2:3": "2:3", "3:2": "3:2", "16:9": "16:9", "9:16": "9:16", ...(o.crop_ratio ? { [String(o.crop_ratio)]: String(o.crop_ratio) === "original" ? "As it is" : String(o.crop_ratio) === "1:1" ? "Square" : String(o.crop_ratio) } : {}) }), flag("crop_delete", "Throw away what is cut off"));
  if (is("Move")) c.push(flag("move_auto_select", "A press picks the layer"), pick("move_target", "It picks", { layer: "The layer", group: "Its group" }), flag("move_show_transform", "Show its box"));

  if (is("PaintBucket", "Gradient")) c.push(num("fill_opacity", "Opacity", 1, 100, { unit: "%" }));
  if (is("PaintBucket")) c.push(flag("bucket_fill_pattern", "Fill with a pattern"));
  if (is("MagicEraser")) c.push(num("magic_eraser_opacity", "Opacity", 1, 100, { unit: "%" }));
  if (is("BackgroundEraser")) c.push(num("bg_tolerance", "How alike", 0, 100, { unit: "%" }), pick("bg_sampling", "Rubs out", { continuous: "What it passes over", once: "Where it began", backgroundSwatch: "The background colour" }),
    pick("bg_limits", "Where", { discontiguous: "Everywhere", contiguous: "What touches", findEdges: "Up to edges" }), flag("bg_protect_fg", "Keep the colour in hand"));
  if (is("Gradient")) c.push(pick("gradient_style", "Shape", { linear: "Straight", radial: "Round", angle: "Around", reflected: "Mirrored", diamond: "Diamond" }), flag("gradient_reverse", "The other way round"),
    blend("o:gradient_blend_mode", o.gradient_blend_mode), flag("gradient_dither", "Smooth the bands"), flag("gradient_classic", "Paint it into the layer"));

  if (is("SpotHealing")) c.push(pick("spot_type", "Mends by", { contentAware: "What is around", createTexture: "A new texture", proximityMatch: "The nearest match" }));
  if (is("Healing", "CloneStamp")) c.push(flag("clone_aligned", "Keep the distance"), pick("clone_sample", "Copies from", { current: "This layer", currentAndBelow: "This and below", all: "Every layer" }));
  if (is("PatternStamp")) c.push(flag("pattern_stamp_aligned", "Keep the pattern in line"), flag("pattern_stamp_impressionist", "Like a painter"), num("pattern_stamp_scale", "Pattern size", 1, 1000, { unit: "%", log: true }), num("pattern_stamp_angle", "Pattern turn", -180, 180, { unit: "°" }));
  if (is("Patch")) c.push(pick("patch_mode", "Dragging", { source: "Mends the selection", destination: "Copies it there" }));
  if (is("ContentAwareMove")) c.push(pick("cam_mode", "Dragging", { move: "Moves it", extend: "Extends it" }), num("cam_structure", "Structure", 1, 7), num("cam_color", "Colour match", 0, 10));
  if (is("RedEye")) c.push(num("red_eye_pupil_size", "Pupil size", 1, 100), num("red_eye_darken", "Darken", 0, 100));
  if (is("Dodge", "Burn")) c.push(pick("tone_range", "Works on", { shadows: "Shadows", midtones: "Midtones", highlights: "Highlights" }), num("exposure", "Strength", 1, 100, { unit: "%" }), flag("protect_tones", "Protect the tones"));
  if (is("Sponge")) c.push(pick("sponge_mode", "Colour", { desaturate: "Less", saturate: "More" }), flag("vibrance", "Gently"));
  if (is("Blur", "Sharpen", "Smudge")) c.push(num("strength", "Strength", 1, 100, { unit: "%" }));
  if (is("Sharpen")) c.push(flag("protect_detail", "Protect detail"));
  if (is("Smudge")) c.push(flag("finger_painting", "Start with the colour in hand"));

  if (is(...SHAPES)) c.push(flag("shape_fill", "Filled"), num("stroke_width", "Outline", 0, 288, { unit: "px" }));
  if (is("Rectangle")) c.push(num("corner_radius", "Round corners", 0, 500, { unit: "px" }));
  if (is("Polygon")) c.push(num("polygon_sides", "Sides", 3, 24));
  if (is("Line")) c.push(num("line_weight", "Thickness", 1, 200, { unit: "px" }));
  if (is("Pen")) c.push(pick("vector_mode", "Draws", { path: "A path", shape: "A shape" }));
  if (is("Eyedropper")) c.push(pick("eyedropper_size", "Reads", { 1: "One dot", 3: "3 × 3", 5: "5 × 5", 11: "11 × 11", 31: "31 × 31", 51: "51 × 51", 101: "101 × 101" }),
    pick("eyedropper_sample", "From", { all: "What shows", current: "This layer", currentAndBelow: "This and below", allNoAdjustments: "What shows, no adjustments", currentAndBelowNoAdjustments: "This and below, no adjustments" }), flag("eyedropper_ring", "Show the ring"));
  if (is("Zoom")) c.push(flag("zoom_scrubby", "Drag to zoom"));
  if (is("Brush", "Pencil", "Eraser")) c.push({ kind: "toggle", id: "b:pressureSize", label: "Pen pressure sets size", value: b.pressureSize }, { kind: "toggle", id: "b:pressureOpacity", label: "Pen pressure sets opacity", value: b.pressureOpacity });

  const p = t.presets;
  if (p && p.groups.some((g) => g.items.length) && !(is("PaintBucket") && o.bucket_fill_pattern !== true)) {
    const label = { gradient: "Colours", shape: "Which shape", pattern: "Pattern", brush: "Brushes" }[p.kind] ?? "Presets";
    c.push({ kind: "list", id: "preset", label, items: p.groups.flatMap((g) => g.items.map((it) => ({ value: it.name, label: said("", it.name), detail: g.name ? said("", g.name) : undefined, colours: it.colours, thumb: it.thumb ?? undefined, on: it.name === p.now }))).slice(0, 200) });
  }
  if (c.length) out.push({ id: "tool", label: `${toolName(t.tool)} settings`, controls: c });
  return out;
}

/** The layers, in the menu: which there are, which one is worked on and how it mixes. Null with no picture. */
export function layerControls(t: PhotoTools): MenuControl[] | null {
  const l = t.layers;
  if (!l?.items.length) return null;
  const c: MenuControl[] = [{ kind: "list", id: "l:list", label: "Layers, the top one first", items: l.items.map((it) => ({ value: String(it.id), label: it.name, depth: it.depth, on: it.on,
    actions: [{ id: it.shown ? "hide" : "show", label: it.shown ? "Hide" : "Show", on: !it.shown }] })) },
    { kind: "button", id: "l:new", label: "New layer" }];
  if (l.now) c.push({ kind: "heading", text: l.now.name },
    { kind: "text", id: "l:name", label: "Name", value: l.now.name },
    { kind: "slider", id: "l:opacity", label: "Opacity", value: l.now.opacity, min: 0, max: 1, step: 0.01, percent: true },
    { kind: "toggle", id: "l:locked", label: "Locked", value: l.now.locked },
    { kind: "button", id: "l:up", label: "Move up" }, { kind: "button", id: "l:down", label: "Move down" }, { kind: "button", id: "l:delete", label: "Delete", danger: true },
    { kind: "choice", id: "l:blend", label: "Blend", value: l.now.blend, options: l.blends.map((b) => ({ value: b, label: b.charAt(0) + b.slice(1).toLowerCase() })) });
  return c;
}

/** What to tell the editor when something of the layers' changed. */
export function layerChange(id: string, value: unknown): Record<string, unknown> {
  const what = id.slice(2);
  if (what === "list") {
    const v = value as { value: string; action?: string; extend?: boolean };
    return { layer: v.action ? { layer: Number(v.value), visible: v.action === "show" } : { do: "pick", id: Number(v.value), more: !!v.extend } };
  }
  return { layer: ["new", "delete", "up", "down"].includes(what) ? { do: what } : { [what]: value } };
}

/** What to tell the editor when `id` became `value`; `at` is where the menu was opened, for "Copy from here". */
export function toolChange(t: PhotoTools, panel: ToolPanel["id"], id: string, value: unknown, at: { x: number; y: number } | null): Record<string, unknown> | null {
  if (id.startsWith("do:")) return id === "do:source" ? (at ? { do: "source", at: [at.x, at.y] } : null) : { do: id.slice(3) };
  if (panel === "words") return { words: { [id]: value } };
  if (id === "colour") return { colour: value };
  if (id === "join") return { join: Number(value) };
  if (id === "preset") return { preset: (value as { value: string }).value };
  if (id.startsWith("b:")) return { brush: id.slice(2).split(".").reduceRight<unknown>((v, k) => ({ [k]: v }), value) as Record<string, unknown> };
  const key = id.replace(/^o:/, "");
  if (key === "marquee_style") return { options: { marquee_style: value, ...(value === "fixedSize" ? { marquee_width: 600, marquee_height: 400 } : { marquee_width: 1, marquee_height: 1 }) } };
  // A choice's value is words; the editor keeps this one as a number.
  return { options: { [key]: typeof t.options[key] === "number" ? Number(value) : value } };
}
