/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { withTrueRounds } from '../utils/outline';
import { wearMatter } from '../utils/made';
import { Body3D, CircuitPart, DesignState, Joint, LibraryItem, NamedFrame, Point2D, RepeatLink, Rig, SceneLook, ShapeGroup } from '../types';
import { refreshStale } from '../utils/rig';
import { followFrames, followShapes, isFrame, isJoint } from '../physics/joints';
import { followCircuit, isCircuitPart } from './circuitOps';
import { syncInstances } from '../utils/library';
import { normalizeGroups } from '../utils/groups';
import { syncRepeats } from '../utils/repeat';
import { sharePictures } from '../utils/surface';
import { isRig, soundBodies, soundGroups, soundLibrary, soundRepeats } from './sound';

/** Everything that is saved: the shapes, how they are grouped, and the live repeats that make some of them. */
export interface Doc {
  bodies: Body3D[];
  groups: ShapeGroup[];
  /** Kept repeats: their copies are derived from the source shape and rebuilt on every change. */
  repeats: RepeatLink[];
  /** Reusable objects kept in this project. Placed copies (groups with `place`) follow them. */
  library: LibraryItem[];
  /** How the scene is lit (absent: the studio light). */
  look?: SceneLook;
  /** Which of 3D's two ways in the person asked for (absent: it follows what the model is, autora/way.ts). */
  way?: 'form' | 'machine';
  /** The skeleton, when the model has one (absent: no rigging, and everything is as it was before rigs). */
  rig?: Rig;
  /** What holds the shapes together and lets them move (absent: nothing does). */
  joints?: Joint[];
  /** What is a battery, a lamp, a motor, and how they are wired (absent: nothing electric). */
  circuit?: CircuitPart[];
  /** Named places on shapes (`frame.steer`): where joints go and tests hold (absent: none). */
  frames?: NamedFrame[];
  /** The text files the model was compiled from, when it was written as a design (absent: it was only modelled). */
  design?: DesignState;
}

/** Makes ids. Each caller supplies its own so ids stay unique (the app uses time, an agent session a counter). */
export type IdGen = (kind: string) => string;

export const emptyDoc = (): Doc => ({ bodies: [], groups: [], repeats: [], library: [] });

/** Settles a document: live-repeat copies are always rebuilt to match their source and path. */
export const settle = (raw: Doc): Doc => {
  // One copy of each surface picture, however many models (history, the command log) hold it.
  const bodies = sharePictures(raw.bodies);
  const library = raw.library.some((i) => i.bodies.some((b) => b.surface?.image)) ? raw.library.map((i) => { const b = sharePictures(i.bodies); return b === i.bodies ? i : { ...i, bodies: b }; }) : raw.library;
  const d = bodies === raw.bodies && library.every((i, n) => i === raw.library[n]) ? raw : { ...raw, bodies, library };
  const placed = syncInstances(d.bodies, d.groups, d.library);
  const synced = syncRepeats(placed.bodies, d.repeats);
  const grouped = normalizeGroups(synced.bodies, placed.groups);
  const out = grouped.bodies === d.bodies && synced.repeats === d.repeats && grouped.groups === d.groups ? d : { ...d, repeats: synced.repeats, ...grouped };
  // A shape edited after it was bound: its weights are marked stale (never silently reused).
  const rig = refreshStale(out.rig, out.bodies);
  // A joint goes where its shape goes, and goes with it.
  const joints = followShapes(out.joints, out.bodies);
  const frames = followFrames(out.frames, out.bodies);
  const circuit = followCircuit(out.circuit, { bodies: out.bodies, joints });
  return rig === out.rig && joints === out.joints && frames === out.frames && circuit === out.circuit ? out : { ...out, rig, joints, frames, circuit };
};

/** The saved form of a document: what doc_get, export json and the window's file hold. The rig is there only when there is one. */
export const savedDoc = (doc: Doc) => ({ bodies: doc.bodies, groups: doc.groups, repeats: doc.repeats, library: doc.library, ...(doc.look ? { look: doc.look } : {}), ...(doc.way ? { way: doc.way } : {}), ...(doc.rig ? { rig: doc.rig } : {}), ...(doc.joints?.length ? { joints: doc.joints } : {}), ...(doc.frames?.length ? { frames: doc.frames } : {}), ...(doc.circuit?.length ? { circuit: doc.circuit } : {}), ...(doc.design ? { design: doc.design } : {}) });

/** The scene a new document starts with: one plain block. */
export const starterBodies = (): Body3D[] => {
  const outline: Point2D[] = [
    { x: -60, y: -40 },
    { x: 60, y: -40 },
    { x: 60, y: 40 },
    { x: -60, y: 40 },
  ];
  return [
    {
      id: 'body_block',
      name: 'Block',
      points: outline,
      extrusionHeight: 50,
      color: '#6f7a93',
      materialType: 'matte',
      visible: true,
      createdAt: new Date().toISOString(),
    },
  ];
};

export const starterDoc = (): Doc => ({ bodies: starterBodies(), groups: [], repeats: [], library: [] });

/** How many shapes in something read from a file cannot be drawn at all, so that `parseDoc` leaves them out. */
export const lostIn = (raw: unknown): number => {
  const bodies = (raw as Partial<Doc> | null)?.bodies;
  return Array.isArray(bodies) ? soundBodies(bodies).lost : 0;
};

/**
 * Reads a saved document, tolerating older ones (no repeats) and refusing anything that is not one. What is wrong in it is put
 * right or left out (`lostIn` counts the shapes), so that one damaged shape never stops the rest from being drawn and saved.
 */
export function parseDoc(raw: unknown): Doc | null {
  if (!raw || typeof raw !== 'object') return null;
  const d = raw as Partial<Doc>;
  if (!Array.isArray(d.bodies) || !Array.isArray(d.groups)) return null;
  const way = d.way === 'form' || d.way === 'machine' ? { way: d.way } : {};
  const look = d.look && typeof d.look === 'object' && typeof d.look.environment === 'string' ? { look: d.look } : {};
  const { bodies, lost } = soundBodies(d.bodies);
  if (lost && !bodies.length) return null;
  const rig = isRig(d.rig) ? { rig: d.rig } : {};
  const joints = Array.isArray(d.joints) && d.joints.length ? { joints: d.joints.filter(isJoint) } : {};
  const frames = Array.isArray(d.frames) && d.frames.length ? { frames: d.frames.filter(isFrame) } : {};
  const wired = Array.isArray(d.circuit) ? d.circuit.filter(isCircuitPart) : [];
  const circuit = wired.length ? { circuit: wired } : {};
  const design = isDesign(d.design) ? { design: d.design } : {};
  return settle({ bodies: bodies.map((b) => withTrueRounds(wearMatter(b))), groups: soundGroups(d.groups), repeats: soundRepeats(d.repeats), library: soundLibrary(d.library), ...look, ...way, ...rig, ...joints, ...frames, ...circuit, ...design });
}

/** Whether something read from a file is the design a model was compiled from. */
function isDesign(raw: unknown): raw is DesignState {
  const d = raw as Partial<DesignState> | null;
  return !!d && typeof d === 'object' && !!d.files && typeof d.files === 'object' && Object.values(d.files).every((v) => typeof v === 'string') && Array.isArray(d.parts) && typeof d.built === 'string';
}

/** A counter-based id generator that never reuses an id already in `doc`. */
export function counterIds(doc: Doc, start = 1): IdGen {
  const used = new Set([...doc.bodies.map((b) => b.id), ...doc.groups.map((g) => g.id), ...doc.repeats.map((r) => r.linkId), ...doc.library.map((i) => i.id), ...(doc.joints ?? []).map((j) => j.id), ...(doc.frames ?? []).map((f) => f.id), ...(doc.circuit ?? []).map((c) => c.id)]);
  let n = start;
  return (kind) => {
    let id = `${kind}_${n++}`;
    while (used.has(id)) id = `${kind}_${n++}`;
    used.add(id);
    return id;
  };
}
