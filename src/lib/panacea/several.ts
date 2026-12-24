/**
 * Several picked pieces put in order together (docs/PANACEA-SPEC.md, S-C5a): lined up by their left or top edges, or in rows
 * (Tidy). They stay where they are as a group, from its top-left corner, and ones that would then lie on each other are moved
 * along until they do not (S-C5).
 */
import type { WorkBox } from "../workspaceViewport";
import { GRID } from "./grid";
import { tidy } from "./windows";

export type Arrange = "left" | "top" | "tidy";

export function arranged(boxes: ReadonlyArray<WorkBox & { id: string }>, how: Arrange): Map<string, { x: number; y: number }> {
  const left = Math.min(...boxes.map((b) => b.x)), top = Math.min(...boxes.map((b) => b.y));
  if (how === "tidy") {
    const area = boxes.reduce((sum, b) => sum + b.w * b.h, 0);
    return new Map(tidy([...boxes], { x: left, y: top, width: Math.max(...boxes.map((b) => b.w), Math.sqrt(area) * 1.8) }));
  }
  const at = new Map<string, { x: number; y: number }>(), gap = GRID * 3;
  let next = -Infinity;
  for (const b of [...boxes].sort((a, c) => (how === "left" ? a.y - c.y || a.x - c.x : a.x - c.x || a.y - c.y))) {
    const to = how === "left" ? { x: left, y: Math.max(b.y, next) } : { x: Math.max(b.x, next), y: top };
    at.set(b.id, to);
    next = how === "left" ? to.y + b.h + gap : to.x + b.w + gap;
  }
  return at;
}
