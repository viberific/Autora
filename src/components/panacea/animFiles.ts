import { type Actor, type AnimState, type MoveKind } from "../../lib/panacea/anim";
import { filmOf, gamePictures, stillOf } from "../../lib/panacea/animFilm";
import type { Surface } from "../../lib/panacea/canvas";
import { animHands } from "./AnimView";

/** An animation as a file: the whole of it as a video, its picked move as one picture of its frames, or the moment on show. */
export async function animFile(s: Surface, anim: AnimState, as?: string): Promise<Blob> {
  if (as === "frame") return stillOf(anim, animHands(s.id)?.at ?? 0);
  if (!anim.actors.length) throw new Error("Nobody is on it yet.");
  if (as !== "sheet") return filmOf(anim);
  const who = anim.actors.find((a) => a.id === anim.sel) ?? anim.actors[0]!;
  return (await gamePictures(who, (who.moves.find((m) => m.id === anim.selMove) ?? who.moves[0])?.do ?? "idle", 12)).across();
}

interface Given { artifact: string; name: string; size: number; mime: string }

/** What Autora asked an export for, made here and handed to the server: one file, or a game's pictures one by one. */
export async function deliverAnim(base: string, s: Surface, anim: AnimState, args: Record<string, unknown>): Promise<{ files: Given[]; w?: number; h?: number; seconds?: number }> {
  const name = String(args.name ?? s.title);
  const send = async (blob: Blob, as: string): Promise<Given> => {
    const res = await fetch(`${base}/deliver?name=${encodeURIComponent(as)}`, { method: "POST", headers: { "Content-Type": blob.type }, body: blob });
    const body = (await res.json().catch(() => null)) as (Given & { error?: string }) | null;
    if (!res.ok || !body?.artifact) throw new Error(body?.error ?? `Autora answered ${res.status}`);
    return body;
  };
  if (args.format === "png") return { files: [await send(await stillOf(anim, typeof args.at === "number" ? args.at : 0), name)] };
  if (args.format !== "frames" && args.format !== "sheet") return { files: [await send(await filmOf(anim), name)] };
  const who = anim.actors.find((a): a is Actor => a.id === args.who);
  if (!who) throw new Error("That character is not on it.");
  const made = await gamePictures(who, args.move as MoveKind | "idle", Number(args.count) || 12);
  const size = { w: made.w, h: made.h, seconds: made.seconds };
  if (args.format === "sheet") return { files: [await send(await made.across(), name)], ...size };
  const files: Given[] = [];
  for (const [i, blob] of (await made.each()).entries()) files.push(await send(blob, `${name} ${String(i + 1).padStart(2, "0")}`));
  return { files, ...size };
}
