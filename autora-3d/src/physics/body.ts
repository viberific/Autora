/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';
import { CORNERS, TRIANGLES } from './bodyMesh';

/**
 * A plain human body: one skin (`bodyMesh.ts`), hung on these bones and bent with them. Measures are an average adult's, mm, as the
 * figure itself has them. Each bone has a frame: it starts at its joint, y runs along it, x is towards the body's right, and z is
 * what is left (the back of the trunk, the front of a leg, the top of a foot).
 */
export const LIMB = { hip: 90, torso: 527, shoulder: 184, pelvis: 91, arm: 280, forearm: 272, thigh: 420, shin: 424, ankle: 79 };
export const BONES = ['pelvis', 'torso', 'head', 'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR', 'armL', 'foreL', 'armR', 'foreR'] as const;
export type BoneName = (typeof BONES)[number];
export type Frames = Record<BoneName, THREE.Matrix4>;

/**
 * How what stands for a person looks, the whole figure and the hand alike, in the window and in a picture: this grey, hiding this much
 * of what is behind it where it faces the eye and more where it turns away, and darker there, which draws its outline.
 */
export const GREY = { color: '#8a919c', hides: 0.504, edge: 0.92, darker: 0.4 };

/** How far the shoulders are behind the line of the back, mm. */
export const BACK = 50;

/** Which bones a spot near one may also go with. */
const NEXT: Record<BoneName, BoneName[]> = {
  pelvis: ['torso', 'thighL', 'thighR'], torso: ['pelvis', 'head', 'armL', 'armR'], head: ['torso'],
  thighL: ['pelvis', 'shinL'], shinL: ['thighL', 'footL'], footL: ['shinL'], thighR: ['pelvis', 'shinR'], shinR: ['thighR', 'footR'], footR: ['shinR'],
  armL: ['torso', 'foreL'], foreL: ['armL'], armR: ['torso', 'foreR'], foreR: ['armR'],
};

/** Each bone's flesh, roughly, in its own frame: from here to there, this thick at each end. Only for what goes with what. */
type Flesh = [from: number[], to: number[], r: number, r2: number];
const LEG: Flesh[] = [[[0, 0, 0], [0, 420, 0], 88, 56]];
const SHANK: Flesh[] = [[[0, 0, 0], [0, 424, 0], 58, 38]];
const FOOT: Flesh[] = [[[0, -40, -40], [0, 130, -50], 40, 32]];
const ARM: Flesh[] = [[[0, 0, 0], [0, 280, 0], 56, 48]];
const FORE: Flesh[] = [[[0, 0, 0], [0, 400, 0], 48, 40]];
const FLESH: Record<BoneName, Flesh[]> = {
  pelvis: [[[-70, 20, 0], [70, 20, 0], 105, 105]],
  torso: [[[0, 130, 0], [0, 270, 0], 130, 140], [[-90, 400, 0], [90, 400, 0], 90, 90], [[0, 450, 10], [0, 545, 5], 70, 58]],
  head: [[[0, 95, 0], [0, 200, 0], 85, 95]],
  thighL: LEG, thighR: LEG, shinL: SHANK, shinR: SHANK, footL: FOOT, footR: FOOT, armL: ARM, armR: ARM, foreL: FORE, foreR: FORE,
};

/** The frame of a bone from its joint, along `way`, with x as near `side` as it can be. */
export function frameAlong(at: THREE.Vector3, way: THREE.Vector3, side: THREE.Vector3, scale = 1): THREE.Matrix4 {
  const y = way.clone().normalize();
  const x = side.clone().addScaledVector(y, -side.dot(y));
  if (x.lengthSq() < 1e-6) x.set(y.y, y.z, y.x).addScaledVector(y, -(y.y * y.x + y.z * y.y + y.x * y.z));
  x.normalize();
  return new THREE.Matrix4().makeBasis(x, y, new THREE.Vector3().crossVectors(x, y)).scale(new THREE.Vector3(scale, scale, scale)).setPosition(at);
}

/** Where the bones are in the figure as it comes: arms straight out, palms down, facing -z. */
function resting(): Frames {
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const [right, up] = [v(1, 0, 0), v(0, 1, 0)];
  const hips = LIMB.ankle + LIMB.shin + LIMB.thigh - 4;
  const leg = (s: number) => {
    const [hip, knee, ankle] = [v(s * LIMB.pelvis, hips, 0), v(s * 116, 500, 16), v(s * 140, LIMB.ankle, 60)];
    return [frameAlong(hip, knee.clone().sub(hip), right), frameAlong(knee, ankle.clone().sub(knee), right), frameAlong(ankle, v(0, 0, -1), right)];
  };
  // As an arm that hangs with its palm to the thigh, swung up sideways.
  const arm = (s: number) => [LIMB.shoulder, LIMB.shoulder + LIMB.arm].map((x) => frameAlong(v(s * x, 1391, BACK), v(s, 0, 0), v(0, s, 0)));
  const [[thighL, shinL, footL], [thighR, shinR, footR], [armL, foreL], [armR, foreR]] = [leg(-1), leg(1), arm(-1), arm(1)];
  const pelvis = frameAlong(v(0, hips, 0), up, right);
  return { pelvis, torso: pelvis, head: frameAlong(v(0, hips + LIMB.torso, 0), up, right), thighL, shinL, footL, thighR, shinR, footR, armL, foreL, armR, foreR };
}

const read = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0)).buffer;

interface Skin { at: Float32Array; facing: Float32Array; order: Uint32Array; bones: Uint8Array; shares: Float32Array; back: THREE.Matrix4[] }
let skin: Skin | null = null;
/** How many bones a spot goes with, at most. */
const EACH = 3;

/** The skin and what each spot of it goes with, worked out the first time somebody asks for it. */
export function bodySkin(): Skin {
  if (skin) return skin;
  const rest = resting();
  const flesh = BONES.map((b) => FLESH[b].map(([a, c, r, r2]) => ({ a: new THREE.Vector3(...a).applyMatrix4(rest[b]), b: new THREE.Vector3(...c).applyMatrix4(rest[b]), r, r2 })));
  const at = Float32Array.from(new Int16Array(read(CORNERS)), (c) => c / 18);
  const order = Uint32Array.from(new Uint16Array(read(TRIANGLES)));
  const count = at.length / 3;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(at, 3));
  g.setIndex(new THREE.BufferAttribute(order, 1));
  g.computeVertexNormals();
  const facing = new Float32Array(g.getAttribute('normal').array);
  const bones = new Uint8Array(count * EACH);
  const back = BONES.map((b) => rest[b].clone().invert());
  const shares = new Float32Array(count * EACH);
  const p = new THREE.Vector3();
  const line = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    p.fromArray(at, i * 3);
    const far = flesh.map((list) => Math.min(...list.map((f) => {
      line.copy(f.b).sub(f.a);
      const t = Math.max(0, Math.min(1, p.clone().sub(f.a).dot(line) / Math.max(1e-9, line.lengthSq())));
      return p.distanceTo(f.a.clone().addScaledVector(line, t)) - (f.r + (f.r2 - f.r) * t);
    })));
    const own = far.indexOf(Math.min(...far));
    const near = [own, ...NEXT[BONES[own]].map((b) => BONES.indexOf(b))].sort((a, b) => far[a] - far[b]).slice(0, EACH);
    const pull = near.map((b) => Math.exp((far[own] - far[b]) / (own < 2 && b < 2 ? 45 : 22)));
    const all = pull.reduce((a, b) => a + b, 0);
    near.forEach((b, k) => { bones[i * EACH + k] = b; shares[i * EACH + k] = pull[k] / all; });
  }
  return (skin = { at, facing, order, bones, shares, back });
}

/** Where the middle of a bar lies in a hand that holds it: this far along the forearm, and this far from the hand's own middle. */
export const GRIP = { along: LIMB.forearm + 62, off: (r: number) => 21 + r };
const grips = new Map<string, { at: Float32Array; facing: Float32Array }>();
/** The skin with the fingers of each hand closed round a bar this thick (its radius, mm), or as it comes (null). */
function gripping(r: [number | null, number | null]): { at: Float32Array; facing: Float32Array } {
  const s = bodySkin();
  const key = r.map((v) => (v === null ? '' : Math.round(v))).join();
  const known = grips.get(key);
  if (key === ',' || known) return known ?? s;
  const [at, facing] = [s.at.slice(), s.facing.slice()];
  const [p, n] = [new THREE.Vector3(), new THREE.Vector3()];
  r.forEach((radius, side) => {
    if (radius === null) return;
    const bone = BONES.indexOf(side ? 'foreR' : 'foreL');
    const out = s.back[bone].clone().invert();
    // The palm is on this side of the forearm's frame.
    const palm = side ? -1 : 1;
    const round = Math.round(radius) + 11;
    for (let i = 0; i < at.length; i += 3) {
      if (s.bones[i] !== bone) continue;
      p.fromArray(s.at, i).applyMatrix4(s.back[bone]);
      const far = p.y - GRIP.along;
      if (far <= 0) continue;
      // Each finger goes round the bar as far as it is long.
      const turn = Math.min(far / round, 4.4);
      const from = Math.max(4, round - (palm * p.x - 10 - far * 0.15));
      n.fromArray(s.facing, i).transformDirection(s.back[bone]);
      const [c, d] = [Math.cos(turn), Math.sin(turn)];
      const [ny, nq] = [n.y * c - palm * n.x * d, n.y * d + palm * n.x * c];
      p.set(palm * (10 + round - from * c), GRIP.along + from * d, p.z).applyMatrix4(out).toArray(at, i);
      n.set(palm * nq, ny, n.z).transformDirection(out).toArray(facing, i);
    }
  });
  const made = { at, facing };
  grips.set(key, made);
  return made;
}

/** The skin bent to these bones: where each corner is, and which way it faces. `held`: how thick what each hand holds is. */
export function bent(frames: Frames, at: Float32Array, facing: Float32Array, held: [number | null, number | null] = [null, null]) {
  const s = { ...bodySkin(), ...gripping(held) };
  const m = BONES.map((b, i) => frames[b].clone().multiply(s.back[i]).elements);
  for (let i = 0; i < s.at.length; i += 3) {
    let [x, y, z, nx, ny, nz] = [0, 0, 0, 0, 0, 0];
    const [px, py, pz, fx, fy, fz] = [s.at[i], s.at[i + 1], s.at[i + 2], s.facing[i], s.facing[i + 1], s.facing[i + 2]];
    for (let k = i; k < i + EACH; k++) {
      const w = s.shares[k];
      if (w < 0.004) continue;
      const e = m[s.bones[k]];
      x += w * (e[0] * px + e[4] * py + e[8] * pz + e[12]);
      y += w * (e[1] * px + e[5] * py + e[9] * pz + e[13]);
      z += w * (e[2] * px + e[6] * py + e[10] * pz + e[14]);
      nx += w * (e[0] * fx + e[4] * fy + e[8] * fz);
      ny += w * (e[1] * fx + e[5] * fy + e[9] * fz);
      nz += w * (e[2] * fx + e[6] * fy + e[10] * fz);
    }
    at[i] = x; at[i + 1] = y; at[i + 2] = z;
    const l = Math.hypot(nx, ny, nz) || 1;
    facing[i] = nx / l; facing[i + 1] = ny / l; facing[i + 2] = nz / l;
  }
}
