/**
 * What Autora adds to a picture between the editor saying what is in it and the engine drawing it: clips coming in and going out
 * (../transitions.ts), and light and colour (../adjust.ts). The engine moves, fades, masks and blurs; nothing else can be asked of it. So a
 * transition is made of those, and light and colour are drawn on the picture before it is handed over (plain/grade.ts); or, for a layer over
 * everything, on what the engine has drawn up to there, which then goes back in under the rest.
 *
 * The scene is made by the editor's scene-builder (marked in vite.config.ts): `dressed` there lengthens a clip that has another coming in over
 * it and remembers which node is whose.
 */
import { buildGaussianBlurPasses } from "@/effects/definitions/blur";
import type { AnyBaseNode } from "@/services/renderer/nodes/base-node";
import type { FrameDescriptor, FrameItemDescriptor, TextureCanvasDrawFn, TextureUploadDescriptor } from "@/services/renderer/compositor/types";
import type { TimelineElement } from "@/timeline";
import { TICKS_PER_SECOND } from "@/wasm";
import { ADJUST_PASS, type Grade } from "../adjust";
import { lookAt, planned, type Look, type Plan } from "../transitions";
import { drawGraded } from "./grade";
import { holds, pictureIn } from "./pictures";

const plans = new WeakMap<object, Plan>();

/** One track's clips, for the scene to be made of; each node made for one is remembered with what that clip does. */
export function* dressed(elements: TimelineElement[], nodes: AnyBaseNode[]): Generator<TimelineElement> {
  const plan = planned(elements as Array<TimelineElement & { id: string }>, Number(TICKS_PER_SECOND));
  for (const element of plan.clips) {
    const before = nodes.length, its = plan.plans.get(element.id);
    yield element;
    if (its) for (const node of nodes.slice(before)) plans.set(node, its);
  }
}

type Layer = Extract<FrameItemDescriptor, { type: "layer" }>;
type Pass = Layer["effectPassGroups"][number][number];
export interface Dressed { frame: FrameDescriptor; textures: TextureUploadDescriptor[]; steps: Array<{
  items: FrameItemDescriptor[];
  /** Light and colour over everything drawn up to there. */
  over: Grade[];
}> }

const keyOf = (grades: Grade[]) => JSON.stringify(grades);
const gradesIn = (groups: Pass[][]) => groups.flat().filter((p) => p.shader === ADJUST_PASS).map((p) => p.uniforms as unknown as Grade);
const others = (groups: Pass[][]): Pass[][] => groups.map((g) => g.filter((p) => p.shader !== ADJUST_PASS)).filter((g) => g.length);

const SOFT = 0.06;
/** The part of the picture that shows, white on nothing, with a soft edge. The clip that goes is whole under the soft edge of the one that comes. */
function drawPart(ctx: Parameters<TextureCanvasDrawFn>[0], part: NonNullable<Look["part"]>, width: number, height: number): void {
  const edge = part.gone * (1 + SOFT) - (part.hides ? SOFT : 0), none = "rgba(255, 255, 255, 0)";
  let fill: CanvasGradient;
  if (part.shape === "circle") fill = ctx.createRadialGradient(width / 2, height / 2, 0, width / 2, height / 2, Math.hypot(width, height) / 2);
  else {
    const line = { left: [0, 0, width, 0], right: [width, 0, 0, 0], top: [0, 0, 0, height], bottom: [0, height, 0, 0] }[part.from] as [number, number, number, number];
    fill = ctx.createLinearGradient(...line);
  }
  const at = (n: number) => Math.min(1, Math.max(0, n));
  fill.addColorStop(at(edge - SOFT), part.hides ? none : "white");
  fill.addColorStop(at(edge), part.hides ? "white" : none);
  ctx.fillStyle = fill;
  ctx.fillRect(0, 0, width, height);
}

/** A layer as it looks at this moment of its transition. */
function look(layer: Layer, at: Look, frame: FrameDescriptor, textures: Map<string, TextureUploadDescriptor>): Layer {
  const { width, height } = frame, t = layer.transform, { part } = at;
  const moved: Layer = {
    ...layer, opacity: layer.opacity * at.opacity,
    transform: {
      // Made larger from the middle of the picture, not each clip from its own.
      ...t, width: t.width * at.scale, height: t.height * at.scale,
      centerX: width / 2 + (t.centerX - width / 2) * at.scale + at.x * width, centerY: height / 2 + (t.centerY - height / 2) * at.scale + at.y * height,
    },
  };
  const sigma = at.blur * width * 0.02;
  if (at.blur > 0.01) moved.effectPassGroups = [...layer.effectPassGroups, buildGaussianBlurPasses({ sigmaX: sigma, sigmaY: sigma })];
  const has = layer.mask && textures.get(layer.mask.textureId), own = has?.kind === "rendered" ? has : null;
  const still = at.x === 0 && at.y === 0 && at.scale === 1;
  if (!part && (!own || still)) return moved;
  // A clip with a shape of its own keeps it, and the shape goes where the clip goes: it is drawn on the whole picture, not on the clip.
  const id = `${layer.textureId}:part`, inverted = !!layer.mask?.inverted && !part;
  const draw: TextureCanvasDrawFn = (ctx) => {
    if (part) drawPart(ctx, part, width, height);
    if (!own) return;
    const shape = new OffscreenCanvas(width, height), on = shape.getContext("2d");
    if (!on) return;
    own.draw(on);
    ctx.save();
    if (part) ctx.globalCompositeOperation = layer.mask?.inverted ? "destination-out" : "destination-in";
    ctx.drawImage(shape, width / 2 * (1 - at.scale) + at.x * width, height / 2 * (1 - at.scale) + at.y * height, width * at.scale, height * at.scale);
    ctx.restore();
  };
  const contentHash = `part:${JSON.stringify([part, at.x, at.y, at.scale, width, height, own?.contentHash, layer.mask?.inverted])}`;
  textures.set(id, { kind: "rendered", id, contentHash, width, height, draw });
  return { ...moved, mask: { textureId: id, feather: layer.mask?.feather ?? 0, inverted } };
}

/** What a clip's canvas with light and colour on it was last drawn from. */
const graded = new Map<string, { canvas: OffscreenCanvas; of: object; key: string }>();
function gradedTexture(texture: TextureUploadDescriptor, grades: Grade[]): TextureUploadDescriptor {
  const { id, width, height } = texture, key = keyOf(grades);
  if (texture.kind === "rendered") {
    return { ...texture, contentHash: `${texture.contentHash}:${key}`, draw: (ctx) => {
      texture.draw(ctx);
      drawGraded(ctx.canvas as OffscreenCanvas, copyOf(ctx.canvas, width, height), grades);
    } };
  }
  const of = pictureIn(texture.source);
  let have = graded.get(id);
  if (!have || have.canvas.width !== width || have.canvas.height !== height) graded.set(id, (have = { canvas: new OffscreenCanvas(width, height), of: {}, key: "" }));
  if (have.of !== of || have.key !== key) {
    drawGraded(have.canvas, texture.source as TexImageSource & CanvasImageSource, grades);
    have.of = of; have.key = key;
    holds(have.canvas, {});
  }
  return { ...texture, source: have.canvas };
}
function copyOf(source: CanvasImageSource, width: number, height: number): OffscreenCanvas {
  const copy = new OffscreenCanvas(width, height);
  copy.getContext("2d")?.drawImage(source, 0, 0, width, height);
  return copy;
}

/** The picture of one moment with what Autora adds, in the steps the engine draws it in: one, unless light and colour lie over some of it. */
export function dress({ frame, textures }: { frame: FrameDescriptor; textures: TextureUploadDescriptor[] }, scene: AnyBaseNode, time: number): Dressed {
  const all = new Map(textures.map((t) => [t.id, t])), steps: Dressed["steps"] = [{ items: [], over: [] }];
  for (const item of frame.items) {
    const step = steps[steps.length - 1]!;
    if (item.type === "sceneEffect") {
      step.over = gradesIn(item.effectPassGroups);
      if (step.over.length) steps.push({ items: [], over: [] }); else step.items.push(item);
      continue;
    }
    // A layer's texture is named by the place of its node in the scene: "root:3:source".
    const node = scene.children[Number(item.textureId.split(":")[1])];
    // An effect at rest has nothing to draw, and the engine throws on a list of nothing.
    let layer: Layer = { ...item, effectPassGroups: others(item.effectPassGroups) };
    const grades = gradesIn(item.effectPassGroups), texture = all.get(layer.textureId);
    if (grades.length && texture) all.set(texture.id, gradedTexture(texture, grades));
    const plan = node && plans.get(node), at = plan && lookAt(plan, time);
    if (at) layer = look(layer, at, frame, all);
    step.items.push(layer);
  }
  for (const id of graded.keys()) if (!all.has(id)) graded.delete(id);
  return { frame, textures: [...all.values()], steps };
}

const overs: OffscreenCanvas[] = [];
/** Has the engine draw it, step by step. */
export function drawSteps({ frame, steps, textures }: Dressed, engine: { syncTextures(t: TextureUploadDescriptor[]): void; render(f: FrameDescriptor): void; getCanvas(): HTMLCanvasElement }): void {
  const used: TextureUploadDescriptor[] = [];
  let under: FrameItemDescriptor[] = [];
  steps.forEach(({ items, over }, i) => {
    engine.syncTextures([...textures, ...used]);
    engine.render({ ...frame, items: [...under, ...items] });
    if (!over.length) return;
    const { width, height } = frame;
    let canvas = overs[i];
    if (!canvas || canvas.width !== width || canvas.height !== height) canvas = overs[i] = new OffscreenCanvas(width, height);
    drawGraded(canvas, copyOf(engine.getCanvas(), width, height), over);
    holds(canvas, {});
    const id = `autora:over:${i}`;
    used.push({ kind: "external", id, source: canvas, width, height });
    under = [{ type: "layer", textureId: id, transform: { centerX: width / 2, centerY: height / 2, width, height, rotationDegrees: 0, flipX: false, flipY: false }, opacity: 1, blendMode: "normal", effectPassGroups: [], mask: null }];
  });
}
