/**
 * Changing a flow's blocks without changing anything else: every function hands back a new list and leaves the one it
 * was given alone, so React sees what changed and the editor's undo can keep the old one.
 *
 * A place in a flow is a lane: the top of the flow, or the "then" / "else" lane of one block, and an index in it.
 */
import { newStepId, type FlowStep } from "./blocks";

export type Lane = { parent: string | null; lane: "then" | "else" };

export const ROOT: Lane = { parent: null, lane: "then" };

const laneKey = (l: Lane) => `${l.parent ?? "root"}:${l.lane}`;

/** The list at a lane changed by fn; anywhere else untouched. */
function atLane(steps: FlowStep[], lane: Lane, fn: (list: FlowStep[]) => FlowStep[]): FlowStep[] {
  if (lane.parent === null) return fn(steps);
  return steps.map((s) => {
    if (s.id === lane.parent) return { ...s, [lane.lane]: fn(s[lane.lane] ?? []) };
    if (!s.then && !s.else) return s;
    return {
      ...s,
      ...(s.then ? { then: atLane(s.then, lane, fn) } : {}),
      ...(s.else ? { else: atLane(s.else, lane, fn) } : {}),
    };
  });
}

export function findStep(steps: FlowStep[], id: string): FlowStep | null {
  for (const s of steps) {
    if (s.id === id) return s;
    const inner = findStep(s.then ?? [], id) ?? findStep(s.else ?? [], id);
    if (inner) return inner;
  }
  return null;
}

/** Where a block is: its lane and its index there. */
export function placeOf(steps: FlowStep[], id: string, lane: Lane = ROOT): { lane: Lane; index: number } | null {
  const i = steps.findIndex((s) => s.id === id);
  if (i >= 0) return { lane, index: i };
  for (const s of steps) {
    for (const l of ["then", "else"] as const) {
      const found = placeOf(s[l] ?? [], id, { parent: s.id, lane: l });
      if (found) return found;
    }
  }
  return null;
}

export function updateStep(steps: FlowStep[], id: string, fn: (s: FlowStep) => FlowStep): FlowStep[] {
  return steps.map((s) => {
    if (s.id === id) return fn(s);
    if (!s.then && !s.else) return s;
    return {
      ...s,
      ...(s.then ? { then: updateStep(s.then, id, fn) } : {}),
      ...(s.else ? { else: updateStep(s.else, id, fn) } : {}),
    };
  });
}

export function insertStep(steps: FlowStep[], lane: Lane, index: number, step: FlowStep): FlowStep[] {
  return atLane(steps, lane, (list) => {
    const at = Math.max(0, Math.min(index, list.length));
    return [...list.slice(0, at), step, ...list.slice(at)];
  });
}

export function removeStep(steps: FlowStep[], id: string): FlowStep[] {
  return steps.filter((s) => s.id !== id).map((s) => (s.then || s.else
    ? { ...s, ...(s.then ? { then: removeStep(s.then, id) } : {}), ...(s.else ? { else: removeStep(s.else, id) } : {}) }
    : s));
}

/** A block moved to another place. Refused (the list comes back as it was) when the place is inside the block itself. */
export function moveStep(steps: FlowStep[], id: string, lane: Lane, index: number): FlowStep[] {
  const moving = findStep(steps, id);
  const from = placeOf(steps, id);
  if (!moving || !from) return steps;
  if (lane.parent && (lane.parent === id || findStep([moving], lane.parent))) return steps;
  let at = index;
  if (laneKey(from.lane) === laneKey(lane) && from.index < index) at -= 1;
  return insertStep(removeStep(steps, id), lane, at, moving);
}

/** A copy with new ids all the way down, so it is a block of its own. */
export function copyStep(step: FlowStep): FlowStep {
  return {
    ...step,
    id: newStepId(),
    args: { ...step.args },
    ...(step.then ? { then: step.then.map(copyStep) } : {}),
    ...(step.else ? { else: step.else.map(copyStep) } : {}),
  };
}
