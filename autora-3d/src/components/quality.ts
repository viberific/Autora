/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';

/**
 * How richly the view is drawn, in ten steps. On its own it finds the highest one this computer keeps up with, for this
 * model: it times what it draws, goes down at once when that is slow and up slowly when there is time to spare. Every step
 * shows every shape, and what is worked out (weights, tries, strength) is the same on all of them; only the looks differ.
 */
export interface Step {
  /** Dots drawn for each dot of the window: while something moves, and at rest. */
  moving: number; rest: number;
  /** The shadows' picture, across; `live`: they follow what moves (else they come back when it rests). */
  shadow: number; live: boolean;
  /** How often a still picture is drawn over to make it finer (finish.ts). */
  finish: number;
  /** full: every material as it is; plain: no second look through glass, no coat or sheen; flat: colour and light alone. */
  look: 'full' | 'plain' | 'flat';
  /** How much of the hair is drawn. */
  hair: number;
}
export const STEPS: Step[] = [
  { moving: 0.5, rest: 1, shadow: 256, live: false, finish: 0, look: 'flat', hair: 0.2 },
  { moving: 0.6, rest: 1, shadow: 512, live: false, finish: 0, look: 'flat', hair: 0.3 },
  { moving: 0.7, rest: 1, shadow: 512, live: false, finish: 8, look: 'flat', hair: 0.4 },
  { moving: 0.8, rest: 1, shadow: 768, live: false, finish: 12, look: 'plain', hair: 0.5 },
  { moving: 0.9, rest: 1.25, shadow: 1024, live: true, finish: 16, look: 'plain', hair: 0.6 },
  { moving: 1, rest: 1.5, shadow: 1024, live: true, finish: 24, look: 'plain', hair: 0.8 },
  { moving: 1, rest: 2, shadow: 1536, live: true, finish: 32, look: 'full', hair: 1 },
  { moving: 1.25, rest: 2, shadow: 1536, live: true, finish: 48, look: 'full', hair: 1 },
  { moving: 1.5, rest: 2, shadow: 2048, live: true, finish: 64, look: 'full', hair: 1 },
  { moving: 2, rest: 2, shadow: 2048, live: true, finish: 64, look: 'full', hair: 1 },
];
export const TOP = STEPS.length;

// ---- What the person chose, and where it stands -------------------------------------------------
const KEY = 'autora-3d.graphics';
/** Kept between sessions: "auto", or the step picked by hand. */
const kept = (): number | null => { try { const n = Number(localStorage.getItem(KEY)); return n >= 1 && n <= TOP ? Math.round(n) : null; } catch { return null; } };
let state: { auto: boolean; step: number } = (() => { const n = typeof window === 'undefined' ? null : kept(); return { auto: n === null, step: n ?? 7 }; })();
const heard = new Set<() => void>();
export const graphics = {
  get: () => state,
  subscribe(fn: () => void) { heard.add(fn); return () => { heard.delete(fn); }; },
  /** By hand: a step, or null to leave it to the view. */
  choose(step: number | null) {
    state = { auto: step === null, step: step === null ? state.step : Math.max(1, Math.min(TOP, Math.round(step))) };
    try { if (step === null) localStorage.removeItem(KEY); else localStorage.setItem(KEY, String(state.step)); } catch { /* still works this session */ }
    heard.forEach((fn) => fn());
  },
};
export const stepNow = (): Step => STEPS[state.step - 1];
const goTo = (step: number) => { state = { ...state, step }; heard.forEach((fn) => fn()); };

// ---- When to go up and down --------------------------------------------------------------------
/** A frame longer than this is slow, and one shorter leaves room, ms. */
const SLOW = 38;
const ROOM = 20;
/** Decides from how long each frame took. Apart from the page, so it can be tested. */
export function createPacer(first: number, most = TOP) {
  let step = Math.min(first, most);
  let mean = 0;
  let easy = 0;
  let skip = 0;
  let rose = -Infinity;
  /** A step that turned out too much is not tried again for a while, longer each time. */
  const barred = new Map<number, { until: number; times: number }>();
  const to = (n: number) => { step = Math.max(1, Math.min(most, n)); mean = 0; easy = 0; skip = 3; return step; };
  return {
    get step() { return step; },
    /** Another model, or another window: what is the most it may start with. */
    cap(n: number) { most = n; if (step > n) to(n); },
    /** One frame: `took` ms at time `now`, of which `busy` went on working things out. The step to draw at next. */
    frame(took: number, now: number, busy = 0): number {
      // The first ones after a change make new shaders, and say nothing about how fast it goes.
      if (skip > 0) { skip--; return step; }
      const cost = Math.max(0, took - busy);
      mean = mean ? mean * 0.75 + cost * 0.25 : cost;
      easy = cost < ROOM ? easy + 1 : 0;
      if (mean > SLOW && step > 1) {
        if (now - rose < 6000) { const b = barred.get(step); const times = (b?.times ?? 0) + 1; barred.set(step, { until: now + 20_000 * 2 ** times, times }); }
        return to(step - (mean > 200 ? 4 : mean > 90 ? 2 : 1));
      }
      if (easy > 50 && step < most && now > (barred.get(step + 1)?.until ?? 0)) { rose = now; return to(step + 1); }
      return step;
    },
  };
}

/** The most it starts with, by how much there is to draw. */
export const capFor = (triangles: number, draws: number): number =>
  Math.min(triangles > 6e6 ? 3 : triangles > 3e6 ? 5 : triangles > 1.2e6 ? 7 : triangles > 5e5 ? 8 : TOP, draws > 4000 ? 3 : draws > 2000 ? 5 : draws > 900 ? 7 : draws > 400 ? 8 : TOP);

/** How a material is drawn at a step: itself, or a cheaper one that looks as near to it as it can. */
export function dressed(solid: THREE.Material, look: Step['look'] = stepNow().look): THREE.Material {
  const own = solid as THREE.MeshPhysicalMaterial;
  if (look === 'full' || !own.color || (look === 'plain' && !own.isMeshPhysicalMaterial)) return solid;
  const made = (solid.userData.dressed ??= {}) as Partial<Record<Step['look'], THREE.MeshStandardMaterial | THREE.MeshLambertMaterial>>;
  let m = made[look];
  if (!m) {
    const clear = own.transmission ?? 0;
    const same = {
      color: own.color, map: own.map, side: own.side, vertexColors: own.vertexColors, alphaTest: own.alphaTest,
      transparent: own.transparent, depthWrite: own.depthWrite && !clear, opacity: clear ? Math.max(0.25, 1 - clear * 0.75) : own.opacity,
      polygonOffset: own.polygonOffset, polygonOffsetFactor: own.polygonOffsetFactor, polygonOffsetUnits: own.polygonOffsetUnits,
      ...(clear ? { transparent: true } : {}),
    };
    m = made[look] = look === 'plain'
      ? new THREE.MeshStandardMaterial({ ...same, roughness: own.roughness, metalness: own.metalness, roughnessMap: own.roughnessMap, bumpMap: own.bumpMap, bumpScale: own.bumpScale })
      : new THREE.MeshLambertMaterial(same);
    const mine = m;
    solid.addEventListener('dispose', () => mine.dispose());
  }
  m.color.copy(own.color);
  m.emissive.copy(own.emissive).multiplyScalar(own.emissiveIntensity);
  m.emissiveMap = own.emissiveMap;
  // What is only lit from lamps gets the light from all round as a glow of its own colour.
  if (look === 'flat') { m.emissive.add(own.color.clone().multiplyScalar(0.42)); m.emissiveMap = own.map; }
  return m;
}

/** Draws only so much of a shape's hair or fur: fewer strands, or fewer layers of it. */
export function thinHair(holder: THREE.Object3D, share: number) {
  const layers = holder.children as THREE.Mesh[];
  if (layers.length > 1) {
    const every = share >= 1 ? 1 : share > 0.55 ? 2 : 3;
    layers.forEach((m, i) => { m.visible = i % every === 0 || i === layers.length - 1; });
  } else for (const m of layers) {
    const g = m.geometry;
    const all = g.index?.count ?? g.getAttribute('position').count;
    g.setDrawRange(0, share >= 1 ? Infinity : Math.floor((all * share) / 6) * 6);
  }
}

/** The view's hold on it: how many dots it draws, and when it changes step. `changed` redoes what a step decides. */
export function createQuality(renderer: THREE.WebGLRenderer, key: THREE.DirectionalLight, invalidate: () => void, changed: () => void) {
  const real = Math.min(window.devicePixelRatio, 2);
  const gl = renderer.getContext();
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const name = String(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : '');
  // Drawn by the processor itself: it starts low rather than find out in front of the person.
  const slow = /swiftshader|llvmpipe|software|basic render/i.test(name);
  const pacer = createPacer(state.auto ? Math.min(state.step, slow ? 3 : TOP) : state.step);
  let timer = 0;
  let drawnAt = 0;
  let shown = 0;
  const set = (ratio: number) => {
    const want = Math.min(ratio, real);
    if (Math.abs(renderer.getPixelRatio() - want) > 0.01) { renderer.setPixelRatio(want); return true; }
    return false;
  };
  const apply = () => {
    if (shown === state.step) return;
    shown = state.step;
    const { shadow } = stepNow();
    if (key.shadow.mapSize.x !== shadow) {
      key.shadow.mapSize.set(shadow, shadow);
      key.shadow.map?.dispose();
      key.shadow.map = null;
    }
    changed();
  };
  const restIn = (ms: number) => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => { if (set(stepNow().rest)) invalidate(); }, ms);
  };
  const off = graphics.subscribe(() => { apply(); restIn(60); invalidate(); });
  if (state.auto && pacer.step !== state.step) state = { auto: true, step: pacer.step };
  set(stepNow().rest);
  return {
    apply,
    /** Something is about to move, or is moving. */
    moving() { set(stepNow().moving); restIn(260); },
    /** A frame of something that moves is about to be drawn; `busy`: ms of it that went on working things out. */
    frame(busy: number) {
      const now = performance.now();
      const took = now - drawnAt;
      drawnAt = now;
      this.moving();
      // The first after a rest was the fine one, and says nothing about how fast it goes.
      if (!state.auto || took > 450) return;
      const { triangles, calls } = renderer.info.render;
      pacer.cap(capFor(triangles, calls));
      const step = pacer.frame(took, now, busy);
      if (step !== state.step) goTo(step);
    },
    dispose() { window.clearTimeout(timer); off(); },
  };
}
