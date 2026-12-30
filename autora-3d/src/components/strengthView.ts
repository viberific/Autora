/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { planOf } from '../physics/plan';
import type { V3 } from '../physics/solid';
import { StrengthError, StrengthTest, hangs, limitOf, pinsOf, type HeldBy, type Load, type Outcome } from '../physics/strength';
import type { TryHost } from './tryView';

/**
 * How strong is it: a load is put on the model where it stands, and it bends and colours with it. Press a spot and the load goes
 * there; take the arrow by its end and it is made heavier, lighter or turned. The colours follow the hand, because the hard sums
 * are done once for a spot. Stop, and the model is as it was: nothing of it is changed.
 */
export interface StrengthOptions {
  /** How much; null until it is known what would be a fair start. */
  newtons: number | null;
  /** Which way it pushes, in the model's axes. */
  way: V3;
  held: HeldBy;
  over: Load['over'];
  /** Draw the bend bigger than it is. */
  big: boolean;
}

/** What was found, for the menu. */
export interface StrengthFound extends Omit<Outcome, 'load' | 'held' | 'weakestShape' | 'weakest'> {
  newtons: number;
  /** The most the arrow and the slider go to. */
  most: number;
  /** What is tested, and which shape of it gives way first. */
  of: string;
  weakest: string;
}

export interface StrengthHost extends TryHost {
  onChange: (patch: Partial<StrengthOptions>) => void;
  onFound: (found: StrengthFound | null) => void;
}

export type StrengthView = ReturnType<typeof createStrengthView>;

const KG = 9.81;
const TAP_PX = 5;
/** The arrow's length for no load and for the most, as a part of the thing's size. */
const SHORT = 0.16;
const LONG = 0.6;
/** How far the drawn bend goes at the load it holds, as a part of its size. */
const BEND = 0.09;
/** As Autora's piece the view fades out towards its edges (px): what is read or taken hold of stays inside that. */
const EDGE = 60;
const MOST_CORNERS = 180_000;

const toScene = (p: ArrayLike<number>) => new THREE.Vector3(p[0], p[2], -p[1]);
const toModel = (p: THREE.Vector3): V3 => [p.x, -p.z, p.y];

/** Calm to alarming, and past it: each step also differs in lightness, so it reads without telling red from green. */
const HEAT = [[0, '#5b7fa6'], [0.35, '#8fc1b5'], [0.65, '#f2d16b'], [0.9, '#ee8434'], [1, '#d7263d'], [1.6, '#6d0f2c']].map(([at, c]) => ({ at: at as number, color: new THREE.Color(c as string) }));
const heat = (v: number, out: THREE.Color) => {
  const i = HEAT.findIndex((h) => h.at >= v);
  if (i === 0) return out.copy(HEAT[0].color);
  if (i < 0) return out.copy(HEAT[HEAT.length - 1].color);
  return out.lerpColors(HEAT[i - 1].color, HEAT[i].color, (v - HEAT[i - 1].at) / (HEAT[i].at - HEAT[i - 1].at));
};

/** 1, 2 or 5 and noughts: the first of those that is not less. */
const round = (v: number) => {
  const ten = 10 ** Math.floor(Math.log10(v));
  return [1, 2, 5, 10].map((k) => k * ten).find((k) => k >= v * 0.999) ?? v;
};
/** To what a hand means: two figures. */
const tidy = (kg: number) => Number(kg.toPrecision(2));

export const weightText = (newtons: number) => {
  const kg = newtons / KG;
  if (kg < 0.0995) return `${Number((kg * 1000).toPrecision(2))} g`;
  return kg >= 9995 ? `${Number((kg / 1000).toPrecision(3)).toLocaleString()} t` : `${Number(kg.toPrecision(kg < 10 ? 2 : 3)).toLocaleString()} kg`;
};
export const bendText = (mm: number) => (mm < 0.01 ? 'does not bend to speak of' : `bends ${mm < 1 ? mm.toFixed(2) : mm < 10 ? mm.toFixed(1) : Math.round(mm)} mm`);
/** In a few words, whether it takes it. */
export const verdict = (f: Pick<StrengthFound, 'newtons' | 'holds' | 'buckles' | 'tips'>) => {
  const first = Math.min(f.holds, f.buckles ?? Infinity);
  if (f.tips !== null && f.tips < Math.min(f.newtons, first)) return f.tips === 0 ? 'does not stand by itself' : 'tips over';
  if (f.newtons >= first) return first < f.holds ? 'buckles' : 'gives way';
  if (f.newtons > first * 0.8) return 'only just holds';
  const times = first / Math.max(f.newtons, 1e-9);
  return times > 100 ? 'holds easily' : `holds, up to ${times < 10 ? Number(times.toFixed(1)) : Math.round(times)} times this`;
};

/** Cuts long triangles up, the same way on both sides of an edge, so the surface can bend and be coloured in between. */
function finer(soup: Float64Array, side: number): Float64Array {
  let now: ArrayLike<number> = soup;
  for (let go = 0; go < 12; go++) {
    const out: number[] = [];
    let cut = false;
    for (let t = 0; t + 8 < now.length; t += 9) {
      const p = [0, 3, 6].map((o) => [now[t + o], now[t + o + 1], now[t + o + 2]]);
      const mid = p.map((a, i) => {
        const b = p[(i + 1) % 3];
        return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) > side ? a.map((v, k) => (v + b[k]) / 2) : null;
      });
      const n = mid.filter(Boolean).length;
      if (!n) { out.push(...p.flat()); continue; }
      cut = true;
      const add = (a: number[], b: number[], c: number[]) => out.push(...a, ...b, ...c);
      if (n === 3) {
        add(p[0], mid[0]!, mid[2]!); add(mid[0]!, p[1], mid[1]!); add(mid[2]!, mid[1]!, p[2]); add(mid[0]!, mid[1]!, mid[2]!);
      } else if (n === 1) {
        const i = mid.findIndex(Boolean);
        add(p[i], mid[i]!, p[(i + 2) % 3]); add(mid[i]!, p[(i + 1) % 3], p[(i + 2) % 3]);
      } else {
        // The side that stays whole is opposite the corner the two cuts meet at.
        const whole = mid.findIndex((m) => !m);
        const [a, b, tip] = [p[whole], p[(whole + 1) % 3], p[(whole + 2) % 3]];
        const [x, y] = [mid[(whole + 1) % 3]!, mid[(whole + 2) % 3]!];
        add(a, b, x); add(a, x, y); add(y, x, tip);
      }
    }
    if (!cut || out.length / 3 > MOST_CORNERS) break;
    now = out;
  }
  return Float64Array.from(now);
}

export function createStrengthView(host: StrengthHost, options: StrengthOptions) {
  const { api } = host;
  const { scene, camera, controls, dom } = api;
  let opts = options;
  let test: StrengthTest | null = null;
  let found: Outcome | null = null;
  /** Which shapes are tested: the picked piece, or everything when it is all one. */
  let tested = new Set<string>();
  let spot: V3 = [0, 0, 0];
  let normal: V3 = [0, 0, 1];
  let most = 0;
  let gone = false;
  let parting = false;
  let over = false;
  let busy = false;
  /** Goes up whenever what is being worked out is no longer wanted. */
  let turn = 0;
  let later = 0;
  let label = '';
  /** What is drawn now, on its way to `opts.newtons`. */
  let drawn = 0;
  let stale = true;
  let last = 0;
  let hold: { pointerId: number; what: 'arrow' | 'spot'; downX: number; downY: number; moved: boolean; plane: THREE.Plane; pushes: boolean } | null = null;
  let blank: { pointerId: number; x: number; y: number } | null = null;

  const shown = new THREE.Group();
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  mesh.raycast = () => {};
  mesh.visible = false;
  const ink = new THREE.MeshBasicMaterial({ color: host.accent(), depthTest: false, transparent: true, opacity: 0.95 });
  const arrow = new THREE.Group();
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 14), ink);
  const head = new THREE.Mesh(new THREE.ConeGeometry(1, 1, 20), ink);
  const knob = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), ink);
  arrow.add(shaft, head, knob);
  arrow.children.forEach((c) => { c.renderOrder = 46; c.raycast = () => {}; });
  arrow.visible = false;
  shown.add(mesh, arrow);
  scene.add(shown);
  let places: { corners: Int32Array; share: Float32Array } | null = null;
  let base: Float32Array = new Float32Array();

  const raycaster = new THREE.Raycaster();
  const ray = (x: number, y: number) => {
    const r = dom.getBoundingClientRect();
    raycaster.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1), camera);
    return raycaster.ray;
  };
  const under = (x: number, y: number): { shape: string; at: V3; normal: V3 } | null => {
    ray(x, y);
    const hit = raycaster.intersectObjects(api.bodyGroup.children, true).find((h) => h.object instanceof THREE.Mesh && h.face);
    let o: THREE.Object3D | null = hit?.object ?? null;
    while (o && !o.userData.bodyId) o = o.parent;
    return hit && o ? { shape: o.userData.bodyId, at: toModel(hit.point), normal: toModel(hit.face!.normal.clone().transformDirection(hit.object.matrixWorld)) } : null;
  };

  const size = () => (test ? Math.hypot(...test.box.max.map((v, k) => v - test!.box.min[k])) : 1);
  const newtons = () => opts.newtons ?? 0;
  /** The arrow made shorter where the longest one would run out of view. */
  let reach = 1;
  const lengthFor = (n: number) => size() * reach * (SHORT + (LONG - SHORT) * Math.sqrt(Math.min(1, n / (most || 1))));
  /** Pulling away from the surface rather than pressing on it: the arrow then starts at the spot. */
  const pulls = () => opts.way[0] * normal[0] + opts.way[1] * normal[1] + opts.way[2] * normal[2] > 0.05;
  const end = (why?: string) => {
    if (over) return;
    over = true;
    host.onEnd(why);
  };

  /** Hides the tested shapes, which are drawn bent instead. */
  const hide = (yes: boolean) => host.entries().forEach(({ root }, id) => { if (tested.has(id)) root.visible = !yes; });

  const report = () => {
    if (!test || !found || busy) return host.onFound(null);
    const now = test.at(newtons());
    const names = test.bodies.map((b) => b.name);
    host.onFound({ worst: now.worst, bends: now.bends, holds: found.holds, buckles: found.buckles, tips: found.tips, notes: found.notes, newtons: newtons(), most, of: names.length === 1 ? names[0] : `${names.length} shapes as one`, weakest: test.bodies[now.weakestShape].name });
  };

  /** Colours and bends the drawn surface for this much of the load. */
  const paint = (n: number) => {
    if (!test || !found || !places) return;
    const { strained, moved } = test.field(n);
    // The same enlarging whatever the load, so that more of it bends it more.
    const breaks = Math.min(found.holds, found.buckles ?? Infinity);
    const limit = Number.isFinite(breaks) && breaks > 0 ? Math.min(breaks, most) : most;
    const far = Math.max(1e-9, test.at(limit).bends);
    const much = opts.big ? Math.max(1, (size() * BEND) / far) : 1;
    const at = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    const colors = mesh.geometry.getAttribute('color') as THREE.BufferAttribute;
    const c = new THREE.Color();
    for (let i = 0; i < at.count; i++) {
      let [s, x, y, z] = [0, 0, 0, 0];
      for (let k = i * 8; k < i * 8 + 8; k++) {
        const [p, w] = [places.corners[k], places.share[k]];
        s += w * strained[p];
        x += w * moved[p * 3];
        y += w * moved[p * 3 + 1];
        z += w * moved[p * 3 + 2];
      }
      at.setXYZ(i, base[i * 3] + x * much, base[i * 3 + 1] + z * much, base[i * 3 + 2] - y * much);
      heat(s, c);
      colors.setXYZ(i, c.r, c.g, c.b);
    }
    at.needsUpdate = colors.needsUpdate = true;
  };

  const place = () => {
    if (!test) return;
    const long = lengthFor(newtons());
    const thick = size() * 0.007;
    const way = toScene(opts.way).normalize();
    const at = toScene(spot);
    const tail = pulls() ? at.clone() : at.clone().addScaledVector(way, -long);
    const tip = tail.clone().addScaledVector(way, long);
    const facing = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), way);
    const cone = thick * 6;
    head.scale.set(thick * 2.6, cone, thick * 2.6);
    head.position.copy(tip).addScaledVector(way, -cone / 2);
    head.quaternion.copy(facing);
    shaft.scale.set(thick, long - cone, thick);
    shaft.position.copy(tail).addScaledVector(way, (long - cone) / 2);
    shaft.quaternion.copy(facing);
    knob.scale.setScalar(thick * 2.4);
    knob.position.copy(pulls() ? tip : tail);
    arrow.visible = true;
  };

  /** Fits the longest arrow in the view, as it is seen now. */
  const fit = () => {
    const box = dom.getBoundingClientRect();
    const at = toScene(spot);
    const way = toScene(opts.way).multiplyScalar(pulls() ? 1 : -1);
    const inside = () => {
      const v = at.clone().addScaledVector(way, lengthFor(most)).project(camera);
      return Math.abs(v.x) < 1 - (2 * EDGE) / box.width && Math.abs(v.y) < 1 - (2 * EDGE) / box.height;
    };
    for (reach = 1; reach > 0.4 && !inside(); ) reach *= 0.9;
  };

  /** The words by the arrow. */
  const say = () => {
    let next: { text: string; x: number; y: number } | null = null;
    if (arrow.visible && !gone) {
      const r = dom.getBoundingClientRect();
      const v = knob.position.clone().project(camera);
      const bends = test && found && !busy ? test.at(newtons()).bends : 0;
      const text = busy || !found || !test ? `${newtons() ? `${weightText(newtons())} · ` : ''}working it out` : `${weightText(newtons())} · ${verdict({ newtons: newtons(), holds: found.holds, buckles: found.buckles, tips: found.tips })}${bends < 0.01 ? '' : ` · ${bendText(bends)}`}`;
      const wide = text.length * 6.6 + 18;
      next = { text, x: Math.round(Math.max(8, Math.min(Math.max((v.x * 0.5 + 0.5) * r.width + 16, EDGE), r.width - EDGE - wide))), y: Math.round(Math.min(Math.max(EDGE, (-v.y * 0.5 + 0.5) * r.height - 42), r.height - EDGE - 26)) };
    }
    const key = next ? `${next.text}|${next.x}|${next.y}` : '';
    if (key === label) return;
    label = key;
    api.setLabel(next);
  };

  /** Lets the page draw and answer between two steps of long work; stops when it is no longer wanted. */
  const pauser = (mine: number) => {
    let began = performance.now();
    return async () => {
      if (performance.now() - began > 14) {
        await new Promise((go) => setTimeout(go, 0));
        began = performance.now();
      }
      if (mine !== turn || gone) throw new Dropped();
    };
  };
  class Dropped extends Error {}

  const build = (ids: Set<string>) => {
    const bodies = host.model().bodies.filter((b) => b.visible);
    const next = new StrengthTest(bodies.filter((b) => ids.has(b.id)), bodies.filter((b) => !ids.has(b.id)), 3000);
    hide(false);
    const plan = planOf(host.model());
    const parts = new Set([...ids].flatMap((id) => plan.partOf.get(id) ?? []));
    next.pins = pinsOf(plan, parts);
    // Something in the middle of a machine is held where it turns, until the person says otherwise.
    const same = ids.size === tested.size && [...ids].every((id) => tested.has(id));
    const held = !same && hangs(plan, parts) ? 'joints' : opts.held === 'joints' && !next.pins.length ? 'stands' : opts.held;
    if (held !== opts.held) { opts = { ...opts, held }; host.onChange({ held }); }
    test = next;
    tested = ids;
    found = null;
    const soups = next.solids.map((s) => finer(s.soup, Math.max(next.grain * 1.1, size() / 60)));
    const soup = new Float64Array(soups.reduce((n, s) => n + s.length, 0));
    soups.reduce((o, s) => { soup.set(s, o); return o + s.length; }, 0);
    places = next.places(soup);
    base = new Float32Array(soup.length);
    for (let i = 0; i < soup.length; i += 3) { base[i] = soup[i]; base[i + 1] = soup[i + 2]; base[i + 2] = -soup[i + 1]; }
    let geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(base.slice(), 3));
    geometry = toCreasedNormals(geometry, 0.6);
    const calm = HEAT[0].color;
    geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(soup.length).map((_, i) => [calm.r, calm.g, calm.b][i % 3]), 3));
    mesh.geometry.dispose();
    mesh.geometry = geometry;
    mesh.visible = true;
    hide(true);
  };

  /** Works it out for the load as it is now. `quiet`: only how much has changed, so what is shown holds nearly true meanwhile. */
  const solve = async (quiet = false) => {
    if (!test || gone) return;
    const mine = ++turn;
    window.clearTimeout(later);
    if (!quiet || !found) busy = true;
    if (most && !hold) fit();
    report();
    place();
    api.invalidate();
    try {
      const pause = pauser(mine);
      const load = { at: spot, way: opts.way, newtons: newtons(), over: opts.over };
      let next = await test.solve({ ...load, newtons: load.newtons || KG * 10 }, opts.held, pause);
      const cap = limitOf(next);
      const breaks = Math.min(next.holds, next.buckles ?? Infinity);
      if (!most || opts.newtons === null || breaks > most * 40 || breaks < most / 40) most = round((Number.isFinite(cap) && cap > 0 ? (cap / KG) * 1.5 : 100)) * KG;
      if (opts.newtons === null) {
        // A fair start: ten kilos, or less when that would be the end of it.
        opts = { ...opts, newtons: tidy(Math.min(10, cap > 0 ? cap / KG / 3 : 10)) * KG };
        host.onChange({ newtons: opts.newtons });
        // Less of it is the same thing scaled down, unless ten kilos had tipped it over.
        if (next.tips !== null && next.tips <= KG * 10) next = await test.solve({ ...load, newtons: newtons() }, opts.held, pause);
      }
      if (!found) fit();
      found = next;
      busy = false;
      stale = true;
      place();
      report();
      api.invalidate();
    } catch (e) {
      if (e instanceof Dropped) return;
      if (!(e instanceof StrengthError)) console.error(e);
      end(e instanceof StrengthError ? e.message : 'The strength test did not work out here.');
    }
  };
  /** Once the hand has come to rest: what lets go of the ground depends on how much and which way. */
  const settle = (ms: number, quiet: boolean) => {
    window.clearTimeout(later);
    later = window.setTimeout(() => void solve(quiet), ms);
  };

  /** The top of what is tested, in the middle: where a load goes to begin with. */
  const topOf = () => {
    const { min, max } = test!.box;
    const mid: V3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, max[2]];
    // The highest spot there that there is: a ring has none in its middle.
    const from = new THREE.Raycaster(toScene([mid[0], mid[1], max[2] + size()]), new THREE.Vector3(0, -1, 0));
    const hit = from.intersectObjects(api.bodyGroup.children, true).find((h) => { let o: THREE.Object3D | null = h.object; while (o && !o.userData.bodyId) o = o.parent; return o && tested.has(o.userData.bodyId); });
    spot = hit ? toModel(hit.point) : mid;
    normal = [0, 0, 1];
  };

  const begin = async () => {
    // Cutting a big model up takes a moment: whatever was pressed to get here is drawn first.
    await new Promise((go) => requestAnimationFrame(go));
    if (gone) return;
    try {
      const plan = planOf(host.model());
      const all = new Set(plan.parts.flatMap((p) => p.bodies.map((b) => b.id)));
      const near = new Set(host.picked().flatMap((id) => plan.parts.filter((p) => p.bodies.some((b) => (b.repeatOf ?? b.id) === id)).flatMap((p) => p.bodies.map((b) => b.id))));
      if (near.size) build(near);
      else {
        try {
          build(all);
        } catch (e) {
          if (!(e instanceof StrengthError) || !plan.parts.length) throw e;
          // Things standing apart: the biggest first; pressing another tests that.
          build(new Set(plan.parts.reduce((a, b) => (b.mass > a.mass ? b : a)).bodies.map((b) => b.id)));
        }
      }
      topOf();
      await solve();
    } catch (e) {
      if (gone) return;
      if (!(e instanceof StrengthError)) console.error(e);
      end(e instanceof StrengthError ? e.message : 'The strength test did not work out here.');
    }
  };
  void begin();

  const onKnob = (x: number, y: number, slop: number) => {
    if (!arrow.visible) return false;
    const r = dom.getBoundingClientRect();
    const px = (p: THREE.Vector3) => { const v = p.clone().project(camera); return [r.left + (v.x * 0.5 + 0.5) * r.width, r.top + (-v.y * 0.5 + 0.5) * r.height]; };
    // Anywhere along the outer half of the arrow takes it.
    const [ax, ay] = px(knob.position);
    const [bx, by] = px(shaft.position);
    const along = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / Math.max(1, (bx - ax) ** 2 + (by - ay) ** 2)));
    return Math.hypot(x - ax - along * (bx - ax), y - ay - along * (by - ay)) < slop;
  };

  /** Puts the load where the pointer is; true when that is on something. */
  const put = (x: number, y: number): boolean => {
    const hit = under(x, y);
    if (!hit) return false;
    if (!tested.has(hit.shape)) {
      if (hold?.moved) return false;
      const part = planOf(host.model()).parts.find((p) => p.bodies.some((b) => b.id === hit.shape));
      if (!part) return false;
      try {
        build(new Set(part.bodies.map((b) => b.id)));
        most = 0;
      } catch (e) {
        end(e instanceof StrengthError ? e.message : 'The strength test did not work out here.');
        return false;
      }
    }
    spot = hit.at;
    normal = hit.normal;
    return true;
  };

  /**
   * Follows the end of the arrow: how long it is is how much. Pulled the way one of the straight directions runs on the screen,
   * it goes along that one (and stays with the one it is on a little longer); any other way, it turns as if on a sheet facing you.
   */
  const pull = (x: number, y: number) => {
    const from = toScene(spot);
    const r = ray(x, y).clone();
    const box = dom.getBoundingClientRect();
    const px = (p: THREE.Vector3) => { const v = p.clone().project(camera); return new THREE.Vector2(v.x * 0.5 * box.width, -v.y * 0.5 * box.height); };
    const start = px(from);
    const hand = new THREE.Vector2(x - box.left - box.width / 2, y - box.top - box.height / 2).sub(start);
    const now = toScene(opts.way);
    const unit = size() * 0.2;
    let line: THREE.Vector3 | null = null;
    let least = Infinity;
    for (const a of [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)].flatMap((v) => [v, v.clone().negate()])) {
      const seen = px(from.clone().addScaledVector(a, unit)).sub(start);
      // One that points at the eye says nothing about how far.
      if (seen.length() < 8 || hand.length() < 4) continue;
      const off = Math.acos(Math.max(-1, Math.min(1, seen.dot(hand) / seen.length() / hand.length())));
      const own = a.clone().multiplyScalar(hold!.pushes ? -1 : 1).dot(now) > 0.999;
      if (off < (own ? 0.3 : 0.14) && off - (own ? 0.16 : 0) < least) [line, least] = [a, off - (own ? 0.16 : 0)];
    }
    let v: THREE.Vector3;
    if (line) {
      const near = new THREE.Vector3();
      r.distanceSqToSegment(from, from.clone().addScaledVector(line, size() * 2), undefined, near);
      v = near.sub(from);
    } else {
      const to = r.intersectPlane(hold!.plane, new THREE.Vector3());
      if (!to) return;
      v = to.sub(from);
    }
    const long = v.length() / size() / reach;
    if (long < 0.02) return;
    const way = (line ? line.clone() : v.normalize()).multiplyScalar(hold!.pushes ? -1 : 1);
    const share = Math.max(0, Math.min(1, (long - SHORT) / (LONG - SHORT)));
    const next = { newtons: tidy(Math.max(most / 1000, share * share * most) / KG) * KG, way: toModel(way).map((n) => Math.round(n * 1000) / 1000 || 0) as V3 };
    const turned = next.way.some((n, k) => n !== opts.way[k]);
    opts = { ...opts, ...next };
    if (turned) { turn++; busy = true; }
    place();
    api.invalidate();
  };

  const drop = () => {
    const was = hold;
    hold = blank = null;
    controls.enabled = true;
    dom.style.cursor = 'default';
    if (was?.moved) {
      if (was.what === 'arrow') host.onChange({ newtons: opts.newtons, way: opts.way });
      settle(0, !busy);
    }
  };

  return {
    /** That this one tests strength, where the other is played with. */
    strained: true,

    set(next: StrengthOptions) {
      const same = next.held === opts.held && next.over === opts.over && next.way.every((v, k) => v === opts.way[k]);
      const heavier = next.newtons !== opts.newtons;
      const bigger = next.big !== opts.big;
      opts = { ...next, newtons: next.newtons ?? opts.newtons };
      if (!test) return;
      if (bigger) stale = true;
      place();
      if (!same) void solve();
      else if (heavier) { report(); settle(160, !busy); }
      api.invalidate();
    },

    /** The model changed while it was tested: it is worked out afresh. */
    changed() {
      if (gone || !test) return;
      turn++;
      const bodies = host.model().bodies.filter((b) => b.visible);
      const still = new Set([...tested].filter((id) => bodies.some((b) => b.id === id)));
      if (!still.size) return end('What was tested is gone, so the test stopped.');
      try {
        build(still);
        void solve();
      } catch (e) {
        end(e instanceof StrengthError ? e.message : 'The model changed, so the test stopped.');
      }
    },

    redraw() {
      if (gone) return;
      hide(true);
      api.invalidate();
    },

    delta(_id: string): THREE.Matrix4 | null {
      return null;
    },

    /** One frame. True when something moved, so it has to be drawn again. */
    frame(now: number): boolean {
      if (gone) {
        // Once more when it is over, for the shadows.
        const again = parting;
        parting = false;
        return again;
      }
      const seconds = Math.min(0.05, (now - last) / 1000);
      last = now;
      say();
      if (!found || (busy && hold?.what === 'spot')) return false;
      const to = newtons();
      if (!stale && Math.abs(to - drawn) < 1e-9) return false;
      // It eases to what is asked, so a new load is seen to come on.
      const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      drawn = still || Math.abs(to - drawn) < to * 0.004 + 1e-9 ? to : drawn + (to - drawn) * (1 - Math.exp(-seconds / 0.06));
      stale = false;
      paint(drawn);
      return true;
    },

    down(e: PointerEvent): boolean {
      if (!test || gone || e.button !== 0) return false;
      if (!e.isPrimary) { drop(); return false; }
      const knobbed = onKnob(e.clientX, e.clientY, e.pointerType === 'touch' ? 26 : 13);
      if (!knobbed && !under(e.clientX, e.clientY)) {
        blank = { pointerId: e.pointerId, x: e.clientX, y: e.clientY };
        return false;
      }
      hold = { pointerId: e.pointerId, what: knobbed ? 'arrow' : 'spot', downX: e.clientX, downY: e.clientY, moved: false, pushes: !pulls(), plane: new THREE.Plane().setFromNormalAndCoplanarPoint(camera.getWorldDirection(new THREE.Vector3()), toScene(spot)) };
      controls.enabled = false;
      dom.setPointerCapture(e.pointerId);
      dom.style.cursor = 'grabbing';
      return true;
    },

    move(e: PointerEvent): boolean {
      if (!hold || e.pointerId !== hold.pointerId) return false;
      if (!hold.moved && Math.hypot(e.clientX - hold.downX, e.clientY - hold.downY) <= TAP_PX) return true;
      if (hold.what === 'arrow') {
        hold.moved = true;
        pull(e.clientX, e.clientY);
      } else {
        const on = put(e.clientX, e.clientY);
        if (on) fit();
        hold.moved = true;
        if (on) { turn++; busy = true; place(); api.invalidate(); }
      }
      return true;
    },

    up(e: PointerEvent): boolean {
      if (blank?.pointerId === e.pointerId) { blank = null; return false; }
      if (!hold || e.pointerId !== hold.pointerId) return false;
      if (dom.hasPointerCapture(e.pointerId)) dom.releasePointerCapture(e.pointerId);
      const tapped = !hold.moved && hold.what === 'spot';
      if (tapped && put(e.clientX, e.clientY)) hold.moved = true;
      drop();
      return true;
    },

    /** Its menu is about the test, wherever it is opened. */
    pickAt(_x: number, _y: number) {
      drop();
    },

    cancel: drop,

    wheel(_e: WheelEvent): boolean {
      return false;
    },

    get holding() {
      return !!hold;
    },

    hover(x: number, y: number): string {
      if (!test || hold) return '';
      if (onKnob(x, y, 13)) {
        dom.style.cursor = 'grab';
        host.onHover([]);
        return 'Drag the end of the arrow: longer is heavier, and it turns';
      }
      const hit = under(x, y);
      const other = hit && !tested.has(hit.shape);
      host.onHover(other ? [hit.shape] : []);
      dom.style.cursor = hit ? 'crosshair' : 'default';
      if (!hit) return 'Press a spot to put the load there · drag empty space to turn the view · Esc stops';
      return other ? 'Press to test this part' : 'Press to put the load here, or drag it along';
    },

    leave(_now = false) {
      if (gone) return;
      gone = parting = true;
      turn++;
      window.clearTimeout(later);
      hold = blank = null;
      controls.enabled = true;
      dom.style.cursor = 'default';
      host.onHover([]);
      hide(false);
      say();
      scene.remove(shown);
      mesh.geometry.dispose();
      arrow.children.forEach((c) => (c as THREE.Mesh).geometry.dispose());
      material.dispose();
      ink.dispose();
      api.invalidate();
    },

    get done() {
      return gone;
    },

    /** For tests and the agent's eyes. */
    state() {
      if (!test || !found || busy) return null;
      const now = test.at(newtons());
      return { kg: newtons() / KG, way: opts.way, at: spot, holdsKg: Math.min(found.holds, found.buckles ?? Infinity) / KG, bucklesKg: found.buckles === null ? null : found.buckles / KG, tipsKg: found.tips === null ? null : found.tips / KG, bends: now.bends, worst: now.worst, weakest: test.bodies[now.weakestShape].id, tested: [...tested], label, knob: (() => { const r = dom.getBoundingClientRect(); const v = knob.position.clone().project(camera); return { x: r.left + (v.x * 0.5 + 0.5) * r.width, y: r.top + (-v.y * 0.5 + 0.5) * r.height }; })() };
    },
  };
}
