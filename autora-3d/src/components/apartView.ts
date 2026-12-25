/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';
import type { Body3D } from '../types';
import { apartOf, type ApartInto } from '../physics/apart';
import { planOf, type Plan } from '../physics/plan';
import { solidOf, type V3 } from '../physics/solid';
import { frameMatrix } from '../utils/frame';
import type { TryHost } from './tryView';

/**
 * Taken apart: every part slides out the way it comes off, with a thin line back to where it belongs, to see what a thing is made
 * of and how it goes together. Press a part and it is picked, for its menu. Put back together, the model is as it was: it is only
 * looked at.
 */
export interface ApartOptions {
  /** How far apart, 0 to 1. */
  amount: number;
  into: ApartInto;
}

export type ApartView = ReturnType<typeof createApartView>;

const TAP_PX = 5;

const toScene = (p: V3) => new THREE.Vector3(p[0], p[2], -p[1]);

export function createApartView(host: TryHost & { onFrame: (box: THREE.Box3 | null) => void }, options: ApartOptions) {
  const { api } = host;
  const { scene, camera, dom } = api;
  let opts = options;
  let gone = false;
  let done = false;
  let plan: Plan = planOf(host.model());
  let { far, parts: partFar } = apartOf(plan, opts.into);
  /** What is drawn now, on its way to what is asked. */
  let drawn = 0;
  let last = performance.now();
  let stale = true;
  let label = '';
  let press: { pointerId: number; x: number; y: number } | null = null;
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const lines = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineDashedMaterial({ color: host.accent(), transparent: true, opacity: 0.55 }));
  lines.frustumCulled = false;
  lines.raycast = () => {};
  scene.add(lines);

  /** What slides out as one: whole parts, or shapes. */
  const pieces = () => (opts.into === 'parts' ? plan.parts.map((p) => p.bodies) : plan.parts.flatMap((p) => p.bodies.map((b) => [b])));
  const boxOf = (much: number) => {
    const box = new THREE.Box3();
    for (const p of plan.parts) for (const b of p.bodies) {
      const { min, max } = solidOf(b)!.box;
      const off = toScene(far.get(b.id)!).multiplyScalar(much);
      box.expandByPoint(toScene(min).add(off));
      box.expandByPoint(toScene(max).add(off));
    }
    return box;
  };

  const show = () => {
    const entries = host.entries();
    for (const p of plan.parts) for (const b of p.bodies) {
      const root = entries.get(b.id)?.root;
      if (!root) continue;
      const off = toScene(far.get(b.id)!).multiplyScalar(drawn);
      root.matrix.makeTranslation(off);
      if (b.frame) root.matrix.multiply(frameMatrix(b.frame));
      root.matrixWorldNeedsUpdate = true;
    }
    // From where each part belongs to where it is; and in a part that is in shapes, from its place in the part.
    const ends: THREE.Vector3[] = [];
    const line = (bodies: Body3D[], from: THREE.Vector3, to: THREE.Vector3) => {
      if (from.distanceTo(to) < 1) return;
      const box = new THREE.Box3();
      for (const b of bodies) { const { min, max } = solidOf(b)!.box; box.expandByPoint(toScene(min)); box.expandByPoint(toScene(max)); }
      const home = box.getCenter(new THREE.Vector3());
      ends.push(home.clone().add(from), home.add(to));
    };
    plan.parts.forEach((p, i) => {
      const gone = toScene(partFar[i]).multiplyScalar(drawn);
      line(p.bodies, new THREE.Vector3(), gone);
      if (opts.into === 'shapes') for (const b of p.bodies) line([b], gone, toScene(far.get(b.id)!).multiplyScalar(drawn));
    });
    lines.geometry.dispose();
    lines.geometry = new THREE.BufferGeometry().setFromPoints(ends);
    if (ends.length) lines.computeLineDistances();
    const size = plan.parts.length ? boxOf(0).getSize(new THREE.Vector3()).length() : 100;
    (lines.material as THREE.LineDashedMaterial).dashSize = size * 0.008;
    (lines.material as THREE.LineDashedMaterial).gapSize = size * 0.006;
    lines.visible = ends.length > 0;
  };

  const raycaster = new THREE.Raycaster();
  const under = (x: number, y: number): string | null => {
    const r = dom.getBoundingClientRect();
    raycaster.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1), camera);
    const hit = raycaster.intersectObjects(api.bodyGroup.children, true).find((h) => h.object instanceof THREE.Mesh);
    let o: THREE.Object3D | null = hit?.object ?? null;
    while (o && !o.userData.bodyId) o = o.parent;
    return o ? (o.userData.bodyId as string) : null;
  };
  const pieceWith = (id: string) => pieces().find((bodies) => bodies.some((b) => b.id === id)) ?? [];
  const idsOf = (id: string) => [...new Set(pieceWith(id).map((b) => b.repeatOf ?? b.id))];
  const nameOf = (id: string) => (opts.into === 'parts' ? plan.parts[plan.partOf.get(id)!].name : pieceWith(id)[0]?.name ?? '');
  const say = (text: string, x = 0, y = 0) => {
    const now = text && `${text}|${x}|${y}`;
    if (now === label) return;
    label = now;
    api.setLabel(text ? { text, x, y } : null);
  };
  const frameIt = () => host.onFrame(boxOf(opts.amount));

  const finish = () => {
    drawn = 0;
    show();
    scene.remove(lines);
    lines.geometry.dispose();
    (lines.material as THREE.Material).dispose();
    done = true;
  };
  frameIt();

  return {
    apart: true as const,

    set(next: ApartOptions) {
      if (next.into !== opts.into) { opts = next; ({ far, parts: partFar } = apartOf(plan, opts.into)); stale = true; frameIt(); }
      opts = next;
      api.invalidate();
    },

    /** The model changed: it is laid out afresh. */
    changed() {
      if (gone) return;
      plan = planOf(host.model());
      if (!plan.parts.length) return host.onEnd('There is nothing left to take apart.');
      ({ far, parts: partFar } = apartOf(plan, opts.into));
      stale = true;
      api.invalidate();
    },

    redraw() {
      if (done) return;
      show();
      api.invalidate();
    },

    delta(id: string): THREE.Matrix4 | null {
      const off = far.get(id);
      return off ? new THREE.Matrix4().makeTranslation(toScene(off).multiplyScalar(drawn)) : null;
    },

    frame(now: number): boolean {
      const seconds = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (done) return false;
      const to = gone ? 0 : opts.amount;
      if (!stale && drawn === to) { if (gone) finish(); return false; }
      drawn = still || Math.abs(to - drawn) < 0.002 ? to : drawn + (to - drawn) * (1 - Math.exp(-seconds / (gone ? 0.07 : 0.14)));
      stale = false;
      show();
      return true;
    },

    down(e: PointerEvent): boolean {
      if (e.button === 0 && e.isPrimary) press = { pointerId: e.pointerId, x: e.clientX, y: e.clientY };
      else press = null;
      say('');
      return false;
    },

    move(_e: PointerEvent): boolean {
      return false;
    },

    up(e: PointerEvent): boolean {
      const p = press;
      press = null;
      if (!p || p.pointerId !== e.pointerId || Math.hypot(e.clientX - p.x, e.clientY - p.y) > TAP_PX) return false;
      const id = under(e.clientX, e.clientY);
      const more = e.shiftKey || e.metaKey || e.ctrlKey || host.several();
      if (id) host.onPick(idsOf(id), more);
      else if (!more) host.onPick([], false);
      return true;
    },

    pickAt(x: number, y: number) {
      press = null;
      say('');
      const id = under(x, y);
      if (!id) host.onPick([], false);
      else if (!idsOf(id).some((i) => host.picked().includes(i))) host.onPick(idsOf(id), false);
    },

    cancel() {
      press = null;
      say('');
    },

    wheel(_e: WheelEvent): boolean {
      return false;
    },

    get holding() {
      return false;
    },

    /** The pointer over a part: its name beside it. */
    hover(x: number, y: number): string {
      const id = under(x, y);
      host.onHover(id ? idsOf(id) : []);
      const r = dom.getBoundingClientRect();
      say(id ? nameOf(id) : '', Math.round(x - r.left + 16), Math.round(y - r.top - 32));
      dom.style.cursor = id ? 'pointer' : 'default';
      return id ? 'Click to pick it · drag to turn the view · Esc puts it back together' : 'Drag to turn the view · Esc puts it back together';
    },

    leave(now = false) {
      if (done) return;
      if (!gone) {
        gone = true;
        say('');
        host.onHover([]);
        host.onFrame(null);
      }
      if (now || still) finish();
      api.invalidate();
    },

    get done() {
      return done;
    },

    state() {
      return { amount: opts.amount, into: opts.into, pieces: pieces().map((bodies) => ({ name: nameOf(bodies[0].id), out: far.get(bodies[0].id)!.map((v) => Math.round(v * opts.amount)) })) };
    },
  };
}
