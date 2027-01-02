/**
 * An animation drawn on a canvas of the page's, and made into files: a video that is see-through where nothing is behind it, a picture of
 * one moment, and the pictures of one move for a game. All of it is drawn here, in the browser: the server has nothing that writes video.
 */
import { FPS, type Actor, type AnimState, type MoveKind } from "./anim";
import { boxOf, drawActor, inOrder, moveFrames, type Shape } from "./figures";

type Pictures = ReadonlyMap<string, HTMLImageElement>;

/** The person's own pictures among the cast, loaded; one that cannot be is left out. */
export async function picturesOf(actors: readonly Actor[]): Promise<Pictures> {
  const ids = [...new Set(actors.flatMap((a) => (a.artifact ? [a.artifact] : [])))];
  const got = await Promise.all(ids.map(async (id) => {
    const img = new Image();
    img.src = `/api/artifacts/${encodeURIComponent(id)}`;
    return img.decode().then(() => [id, img] as const, () => null);
  }));
  return new Map(got.filter((x) => x !== null));
}

function put(ctx: CanvasRenderingContext2D, shapes: readonly Shape[], pictures: Pictures): void {
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const s of shapes) {
    if ("picture" in s) {
      const img = pictures.get(s.picture);
      if (!img) continue;
      ctx.save();
      ctx.transform(...s.at);
      ctx.drawImage(img, 0, 0, s.w, s.h);
      ctx.restore();
      continue;
    }
    const path = new Path2D(s.d);
    if (s.fill) { ctx.fillStyle = s.fill; ctx.fill(path); }
    if (s.line) { ctx.strokeStyle = s.line; ctx.lineWidth = s.wide ?? 1; ctx.stroke(path); }
  }
}

/** One moment on the whole of `ctx`'s canvas. */
export function paint(ctx: CanvasRenderingContext2D, s: AnimState, t: number, pictures: Pictures): void {
  const { width, height } = ctx.canvas;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, width, height);
  if (s.back) { ctx.fillStyle = s.back; ctx.fillRect(0, 0, width, height); }
  ctx.setTransform(width / s.w, 0, 0, height / s.h, 0, 0);
  for (const a of inOrder(s)) put(ctx, drawActor(a, t), pictures);
}

function sheet(w: number, h: number): CanvasRenderingContext2D {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This browser could not make a picture to draw on.");
  return ctx;
}
const png = (ctx: CanvasRenderingContext2D) => new Promise<Blob>((resolve, reject) => ctx.canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("The picture could not be written."))), "image/png"));

export async function stillOf(s: AnimState, t: number): Promise<Blob> {
  const ctx = sheet(s.w, s.h);
  paint(ctx, s, Math.min(t, s.long), await picturesOf(s.actors));
  return png(ctx);
}

/** The pictures of one character doing one thing, all the same size with its feet in the same place; `across` puts them in one picture. */
export async function gamePictures(a: Actor, kind: MoveKind | "idle", count: number): Promise<{ w: number; h: number; seconds: number; each: () => Promise<Blob[]>; across: () => Promise<Blob> }> {
  const pictures = await picturesOf([a]);
  const { shapes, seconds } = moveFrames(a, kind, count);
  const box = boxOf(shapes.flat());
  if (!box) throw new Error("There is nothing to draw.");
  const x = Math.floor(box.x) - 1, y = Math.floor(box.y) - 1, w = Math.ceil(box.x + box.w) + 1 - x, h = Math.ceil(box.y + box.h) + 1 - y;
  const draw = (ctx: CanvasRenderingContext2D, i: number, left: number) => { ctx.setTransform(1, 0, 0, 1, left - x, -y); put(ctx, shapes[i]!, pictures); };
  return {
    w, h, seconds,
    each: () => Promise.all(shapes.map((_, i) => { const ctx = sheet(w, h); draw(ctx, i, 0); return png(ctx); })),
    across: () => { const ctx = sheet(w * count, h); for (let i = 0; i < count; i++) { ctx.save(); ctx.beginPath(); ctx.rect(i * w, 0, w, h); ctx.clip(); draw(ctx, i, i * w); ctx.restore(); } return png(ctx); },
  };
}

const KINDS = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm", "video/mp4"];

/** The whole of it as a video. It is recorded as it plays, so it takes as long as it lasts. */
export async function filmOf(s: AnimState): Promise<Blob> {
  const type = typeof MediaRecorder === "undefined" ? undefined : KINDS.find((k) => MediaRecorder.isTypeSupported(k));
  if (!type) throw new Error("This browser cannot write a video.");
  const pictures = await picturesOf(s.actors);
  const ctx = sheet(s.w, s.h);
  const track = ctx.canvas.captureStream(0).getVideoTracks()[0] as CanvasCaptureMediaStreamTrack;
  const recorder = new MediaRecorder(new MediaStream([track]), { mimeType: type, videoBitsPerSecond: Math.round(Math.max(2_000_000, s.w * s.h * FPS * 0.2)) });
  const parts: Blob[] = [];
  recorder.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
  const done = new Promise<void>((resolve, reject) => { recorder.onstop = () => resolve(); recorder.onerror = () => reject(new Error("The browser stopped writing the video.")); });
  recorder.start();
  const count = Math.max(1, Math.round(s.long * FPS)), began = performance.now();
  for (let i = 0; i <= count; i++) {
    const wait = began + (i * 1000) / FPS - performance.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    // Behind, as in a tab that is not looked at: the moment it is now, so that it lasts as long as it should.
    else i = Math.max(i, Math.min(count, Math.floor(((performance.now() - began) * FPS) / 1000)));
    paint(ctx, s, Math.min(i / FPS, s.long - 0.001), pictures);
    track.requestFrame();
  }
  await new Promise((r) => setTimeout(r, 120));
  recorder.stop();
  await done;
  track.stop();
  return new Blob(parts, { type: type.split(";")[0] });
}
