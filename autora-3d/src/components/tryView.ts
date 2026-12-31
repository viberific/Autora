/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';
import type { Body3D, CircuitPart, Joint, ShapeGroup } from '../types';
import type { DrawApi } from './drawTool';
import { EARTH, PhysicsError, World, initPhysics } from '../physics/world';
import { aboutOf, type PlaceKind } from '../physics/about';
import { hook, wireUp, type Circuit } from '../physics/circuit';
import { partSays } from '../physics/circuitSays';
import { planOf, type Plan } from '../physics/plan';
import { solidOf, type V3 } from '../physics/solid';
import { fitText, personFor, poseOf, seatOf, weightOn, type Person, type PersonSize, type Pose } from '../physics/person';
import { TURN_OVER, whatRuns } from '../physics/runs';
import { createFigure } from './figure';
import { frameMatrix } from '../utils/frame';

/**
 * Try it: the shapes on the canvas come alive, and are played with where they stand. Only the mechanics move them: press one that
 * hangs on a joint and it is worked along it, while a loose one is not dragged anywhere (that is for when it is not being tried).
 * Let go and it swings or falls on. Stop puts every one back exactly where it was drawn: the model is never touched.
 */
export interface TryOptions {
  gravity: 'earth' | 'moon' | 'none';
  motors: boolean;
  slow: boolean;
  /** What is drawn round it: chosen to suit the model, one the person picked, or nothing. */
  place: 'auto' | PlaceKind | 'none';
  /** Held upright, as a rider holds a bicycle; null: when it is a thing that needs one. */
  upright: boolean | null;
  /** Counted up to start over. */
  again: number;
  /** Still air blows on the model: lift and drag. */
  air: boolean;
  /** The temperature it is tried at, °C: room temperature (20) unless changed. */
  ambientC: number;
  /** Joints told to run or stop by themselves, whatever the motors as a whole do. */
  run: Record<string, boolean>;
  /** Somebody using it: on this shape if it is a seat, else on the seat the model has. */
  person: { shape: string | null; size: PersonSize } | null;
  /** Seen through their eyes. */
  eyes: boolean;
}

export interface TryHost {
  api: DrawApi;
  entries: () => Map<string, { body: Body3D; root: THREE.Object3D }>;
  model: () => { bodies: Body3D[]; groups: ShapeGroup[]; joints?: Joint[]; circuit?: CircuitPart[] };
  picked: () => string[];
  /** Each tap adds to the pick, as Shift does (a phone's Pick several). */
  several: () => boolean;
  onPick: (ids: string[], extend: boolean) => void;
  /** Outline these shapes, as the ones under the pointer. */
  onHover: (ids: string[]) => void;
  /** It is over, and why when that is not the person's doing. */
  onEnd: (why?: string) => void;
  accent: () => string;
  /** The view goes along by this much (in the scene), with its light and its ground. */
  onFollow: (by: THREE.Vector3) => void;
  /** Somebody is in it now, this big (null: nobody): the light and the view make room for them. */
  onRoom: (box: THREE.Box3 | null) => void;
  /** A part that has something to do was tapped: its menu opens there. */
  onTap: (x: number, y: number) => void;
  /** How brightly the lamps of its circuit shine now, by shape; null when it is over. */
  onLit: (lit: Map<string, number> | null) => void;
  /** It stopped: what its joints carried meanwhile. */
  onCarried: (all: Carried[]) => void;
}

/** What a joint carried at its hardest while it was tried: for the strength test to put on a part. */
export interface Carried { id: string; name: string; newtons: number; at: V3; /** Which way on its shape `a`. */ way: V3; a: string; b: string | null }

export type TryView = ReturnType<typeof createTryView>;

export const GRAVITY = { earth: EARTH, moon: 1.62, none: 0 };
const SLOW = 0.2;
/** How far the pointer may wander and still have tapped, px, and how long a press is a tap, ms. */
const TAP_PX = 5;
const TAP_MS = 350;
/** How much of a frame may go into working things out, ms: past that the world runs slower rather than the screen. */
const BUDGET_MS = 10;
const BACK_MS = 300;

const toScene = (p: V3) => new THREE.Vector3(p[0], p[2], -p[1]);
const toModel = (p: THREE.Vector3): V3 => [p.x, -p.z, p.y];

interface Grab {
  part: number;
  pointerId: number;
  x: number;
  y: number;
  downX: number;
  downY: number;
  since: number;
  /** The shape under the press, for a tap. */
  shape: string;
  /** Being pulled along its joint, not only pressed. */
  pulling: boolean;
  /** Where the press landed, as the shape was drawn: it may be on its way while it is pressed. */
  on: THREE.Vector3;
  /** Holding still takes hold of it too. A finger held still asks for the menu instead. */
  holds: boolean;
  /** What it is pulled in: the plane facing the camera through where it was taken. */
  plane: THREE.Plane;
}

export function createTryView(host: TryHost, options: TryOptions) {
  const { api } = host;
  const { scene, camera, controls, dom } = api;
  let opts = options;
  let world: World | null = null;
  let circuit: Circuit | null = null;
  let shone = '';
  let gone = false;
  let last = 0;
  let grab: Grab | null = null;
  /** A press on empty space: a tap there drops the pick. */
  let blank: { x: number; y: number; pointerId: number } | null = null;
  let owed = 0;
  let over = false;
  let label = '';
  let leaving: { start: number; from: { root: THREE.Object3D; at: THREE.Vector3; turn: THREE.Quaternion; home: THREE.Matrix4 }[] } | null = null;
  let placed = false;
  /** The heaviest loose thing: when it goes off, the view goes with it, and has gone this far. */
  let lead = -1;
  let balances = false;
  let following = false;
  const followed = new THREE.Vector3();

  // ---- Somebody using it -------------------------------------------------------------------------------------------------
  /** The weight on it now, as the world was made. */
  let rider: ReturnType<typeof weightOn> | null = null;
  let person: { who: Person; figure: ReturnType<typeof createFigure>; short: Pose['short'] } | null = null;
  /** Looking through their eyes: where the eye was last, and the view to go back to. */
  let inside: { eye: THREE.Vector3; look: THREE.Vector3; was: { at: THREE.Vector3; target: THREE.Vector3; near: number; fov: number; closest: number } } | null = null;
  const raycaster = new THREE.Raycaster();
  const ray = (x: number, y: number) => {
    const r = dom.getBoundingClientRect();
    raycaster.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1), camera);
    return raycaster.ray;
  };

  // ---- What is drawn while something is held: the pull ------------------------------------------------------------------
  const lineMaterial = new THREE.LineBasicMaterial({ color: host.accent(), transparent: true, opacity: 0.9, depthTest: false });
  const pull = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), lineMaterial);
  const dot = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), new THREE.MeshBasicMaterial({ color: host.accent(), depthTest: false, transparent: true, opacity: 0.95 }));
  const marks = new THREE.Group();
  marks.add(pull, dot);
  marks.children.forEach((c) => {
    c.visible = false;
    c.frustumCulled = false;
    c.renderOrder = 45;
    c.raycast = () => {};
  });
  scene.add(marks);

  const plan = (): Plan => world!.plan;
  const shapesOf = (part: number) => [...new Set(plan().parts[part].bodies.map((b) => b.repeatOf ?? b.id))];

  /** The shape and the part under the pointer. */
  const under = (x: number, y: number): { part: number; shape: string; at: THREE.Vector3 } | null => {
    ray(x, y);
    const hit = raycaster.intersectObjects(api.bodyGroup.children, true).find((h) => { let x: THREE.Object3D | null = h.object; while (x && x.visible) x = x.parent; return h.object instanceof THREE.Mesh && !x; });
    let o: THREE.Object3D | null = hit?.object ?? null;
    while (o && !o.userData.bodyId) o = o.parent;
    const part = o && world ? world.plan.partOf.get(o.userData.bodyId) : undefined;
    return hit && o && part !== undefined ? { part, shape: o.userData.bodyId, at: hit.point.clone() } : null;
  };

  const m = new THREE.Matrix4();
  const end = (why?: string) => {
    if (over) return;
    over = true;
    host.onEnd(why);
  };
  const say = (text: string, x = 0, y = 0) => {
    const now = text && `${text}|${Math.round(x)}|${Math.round(y)}`;
    if (now === label) return;
    label = now;
    api.setLabel(text ? { text, x, y } : null);
  };
  /** Puts every shape where its part is now. */
  const show = () => {
    if (!world) return;
    const entries = host.entries();
    plan().parts.forEach((p, i) => {
      world!.moved(i, m);
      for (const b of p.bodies) {
        const root = entries.get(b.id)?.root;
        if (!root) continue;
        root.matrix.copy(m);
        if (b.frame) root.matrix.multiply(frameMatrix(b.frame));
        root.matrixWorldNeedsUpdate = true;
      }
    });
  };

  /** Where some parts are now: the box round their corners, in the scene. */
  const boxOf = (bodies: Body3D[], part: number, out: THREE.Box3) => {
    world!.moved(part, m);
    const p = new THREE.Vector3();
    for (const b of bodies) {
      const { min, max } = solidOf(b)!.box;
      for (let i = 0; i < 8; i++) out.expandByPoint(p.set(i & 1 ? max[0] : min[0], i & 4 ? max[2] : min[2], -(i & 2 ? max[1] : min[1])).applyMatrix4(m));
    }
    return out;
  };

  /** How high what is under a spot is, as it is drawn; one shape's own top with `only`. */
  const heightAt = (from: THREE.Vector3, only?: string): number | null => {
    const down = new THREE.Raycaster(from, new THREE.Vector3(0, -1, 0));
    const roots = [...host.entries()].filter(([id]) => (only ? id === only : true)).map(([, e]) => e.root);
    const hit = down.intersectObjects(roots, true).find((h) => h.object instanceof THREE.Mesh);
    return hit ? hit.point.y : null;
  };
  const wire = () => {
    if (circuit) hook(world!, circuit);
    else circuit = wireUp(world!, opts.motors ? host.model().circuit : undefined, host.model().joints);
  };
  /** Tells the window how brightly the lamps shine, when that changed enough to see. */
  const shine = (): boolean => {
    if (!circuit) return false;
    const lit = circuit.lights();
    const now = [...lit].map(([id, v]) => `${id}${Math.round(Math.min(3, v) * 24)}`).join();
    if (now === shone) return false;
    shone = now;
    host.onLit(lit);
    return true;
  };
  const make = () => new World(planOf(host.model()), { gravity: GRAVITY[opts.gravity], motors: opts.motors, light: true, air: opts.air, ambientC: opts.ambientC, riders: rider ? [rider] : [] });
  /** Somebody got on or off: the same world, going on as it was, with their weight in it or out. */
  const weigh = (next: typeof rider) => {
    if (!world || (rider?.part === next?.part && rider?.kg === next?.kg)) return;
    rider = next;
    const other = make();
    if (!other.adopt(world)) return other.dispose();
    drop();
    world.dispose();
    world = other;
    wire();
    hold();
    runs();
  };
  /** Puts somebody in, or takes them out. Worked out where things are drawn, then they go along. */
  const seat = () => {
    person?.figure.dispose();
    person = null;
    if (!world || !opts.person) {
      weigh(null);
      lookOut();
      return host.onRoom(null);
    }
    const back = [...host.entries().values()].map(({ body, root }) => {
      const now = root.matrix.clone();
      root.matrix.copy(body.frame ? frameMatrix(body.frame) : new THREE.Matrix4());
      root.updateMatrixWorld(true);
      return () => { root.matrix.copy(now); root.updateMatrixWorld(true); };
    });
    const about = aboutOf(plan());
    const who = personFor(plan(), opts.person.shape, opts.person.size, heightAt, { count: about.wheels.length, heading: about.heading, balances: about.balances });
    back.forEach((put) => put());
    weigh(who.posture === 'sits' ? weightOn(who) : null);
    person = { who, figure: createFigure(scene), short: { hands: 0, feet: 0 } };
    stand();
    if (!inside) host.onRoom(person.figure.box());
    lookIn();
  };
  const partAt = (part: number) => (part < 0 ? new THREE.Matrix4() : world!.moved(part, new THREE.Matrix4()));
  /** They go where what they sit on, hold and tread has gone, and the view with them when it is theirs. */
  const stand = () => {
    if (!person || !world) return;
    const pose = poseOf(person.who, partAt);
    // The worst of it so far: a leg is short of a pedal at the bottom of its turn, not at the top.
    person.short = { hands: Math.max(person.short.hands, pose.short.hands), feet: Math.max(person.short.feet, pose.short.feet) };
    person.figure.show(pose, !!inside);
    if (!inside) return;
    const by = pose.eyes.clone().sub(inside.eye);
    const turn = new THREE.Quaternion().setFromUnitVectors(inside.look, pose.look);
    const ahead = controls.target.clone().sub(camera.position).applyQuaternion(turn);
    camera.position.add(by);
    controls.target.copy(camera.position).add(ahead);
    inside.eye.copy(pose.eyes);
    inside.look.copy(pose.look);
  };
  const lookIn = () => {
    if (!opts.eyes || !person || !world) return lookOut();
    if (inside) return;
    const pose = poseOf(person.who, partAt);
    inside = { eye: pose.eyes.clone(), look: pose.look.clone(), was: { at: camera.position.clone(), target: controls.target.clone(), near: camera.near, fov: camera.fov, closest: controls.minDistance } };
    const s = person.who.scale;
    camera.near = 15 * s;
    camera.fov = 72;
    camera.updateProjectionMatrix();
    controls.minDistance = 1 * s;
    camera.position.copy(pose.eyes);
    // Close ahead, so that dragging turns their head rather than walking round something.
    controls.target.copy(pose.eyes).addScaledVector(pose.gaze, 60 * s);
    person.figure.show(pose, true);
  };
  const lookOut = () => {
    if (!inside) return;
    const { was } = inside;
    inside = null;
    camera.position.copy(was.at);
    controls.target.copy(was.target);
    camera.near = was.near;
    camera.fov = was.fov;
    controls.minDistance = was.closest;
    camera.updateProjectionMatrix();
    if (person && world) stand();
  };
  /** Parts told to run, or to stop, by themselves. */
  const runs = (before: Record<string, boolean> = {}) => {
    for (const id of new Set([...Object.keys(before), ...Object.keys(opts.run)])) {
      if (before[id] === opts.run[id]) continue;
      const j = plan().joints.find((p) => p.joint.id === id)?.joint;
      if (j?.motor) world!.setMotors(opts.run[id] ?? opts.motors, id);
      else if (j) world!.spin(id, opts.run[id] ? TURN_OVER : null);
    }
  };

  const begin = async () => {
    try {
      await initPhysics();
      // Working out a big model takes a moment: whatever was pressed to get here is drawn first.
      await new Promise((go) => requestAnimationFrame(go));
      if (gone) return;
      world = make();
      wire();
      ({ balances, body: lead } = aboutOf(plan()));
      hold();
      runs();
      seat();
      last = performance.now();
      api.invalidate();
    } catch (e) {
      if (gone) return;
      if (!(e instanceof PhysicsError)) console.error(e);
      end(e instanceof PhysicsError ? e.message : 'The physics engine did not start here.');
    }
  };
  void begin();

  const drop = () => {
    blank = null;
    if (!grab) return;
    world?.release();
    grab = null;
    controls.enabled = true;
    marks.children.forEach((c) => (c.visible = false));
    say('');
    dom.style.cursor = 'default';
    api.invalidate();
  };

  /** Starts moving what is pressed, once the press has turned out to be more than a tap. */
  const take = (g: Grab) => {
    const at = g.on.clone().applyMatrix4(world!.moved(g.part, m));
    if (!world!.grab(g.part, toModel(at))) return;
    g.pulling = true;
    g.plane = new THREE.Plane().setFromNormalAndCoplanarPoint(camera.getWorldDirection(new THREE.Vector3()), at);
    dom.style.cursor = 'grabbing';
    host.onHover([]);
  };
  /** Where the pointer wants what is held to be, worked out every frame: the view may have moved. */
  const aim = (g: Grab) => {
    const w = world!;
    const grip = toScene(w.grip!);
    const to = ray(g.x, g.y).intersectPlane(g.plane, new THREE.Vector3());
    if (!to) return;
    w.drag(toModel(to));
    const px = camera.position.distanceTo(grip) * 0.0022;
    pull.visible = to.distanceTo(grip) > px * 6;
    if (pull.visible) {
      const at = pull.geometry.getAttribute('position');
      at.setXYZ(0, grip.x, grip.y, grip.z);
      at.setXYZ(1, to.x, to.y, to.z);
      at.needsUpdate = true;
    }
    dot.visible = true;
    dot.position.copy(grip);
    dot.scale.setScalar(px * 2);
    // Pulled along a joint, it says how far that has gone.
    const on = plan().joints.find((j) => (j.a === g.part || j.b === g.part) && j.joint.kind !== 'ball');
    const v = on && w.joint(on.joint.id);
    const rect = dom.getBoundingClientRect();
    if (on && v !== null && v !== undefined) say(`${on.joint.name} · ${Math.round(v)}${on.joint.kind === 'slider' ? ' mm' : '°'}`, g.x - rect.left + 18, g.y - rect.top - 34);
    else say('');
  };

  /** Keeps something that rolls or slides away in sight. Not while the hand is on it: then the view stays still. */
  const follow = (seconds: number) => {
    if (lead < 0 || !world || grab?.pulling || inside) return;
    const [at, home] = [world.pose(lead).at, plan().parts[lead].centre];
    const off = new THREE.Vector3(at[0] - home[0], 0, home[1] - at[1]).sub(followed);
    const { min, max } = plan().parts[lead].box;
    const size = Math.max(...max.map((v, k) => v - min[k]));
    const from = off.length();
    if (!following && from < size * 0.4) return;
    following = from > size * 0.004;
    if (!following) return;
    off.multiplyScalar(1 - Math.exp(-seconds / 0.22));
    followed.add(off);
    host.onFollow(off);
  };

  /** Held from falling over, or let go. */
  const hold = () => world?.setUpright(opts.upright ?? balances ? lead : -1);

  const finish = () => {
    lookOut();
    person?.figure.dispose();
    person = null;
    if (followed.lengthSq()) host.onFollow(followed.clone().negate());
    followed.set(0, 0, 0);
    leaving?.from.forEach(({ root, home }) => {
      root.matrix.copy(home);
      root.matrixWorldNeedsUpdate = true;
    });
    leaving = null;
    placed = true;
    scene.remove(marks);
    marks.children.forEach((c) => {
      const o = c as THREE.Mesh;
      o.geometry.dispose();
      (o.material as THREE.Material).dispose();
    });
  };

  return {
    /** The world is up and running. */
    get ready() {
      return !!world;
    },

    set(next: TryOptions) {
      if (world && next.gravity !== opts.gravity) world.setGravity(GRAVITY[next.gravity]);
      if (world && next.motors !== opts.motors) world.setMotors(next.motors);
      if (world && next.upright !== opts.upright) { opts = next; hold(); }
      const was = opts;
      opts = next;
      if (!world) return;
      if (next.run !== was.run) runs(was.run);
      if (next.person !== was.person) seat();
      else if (next.eyes !== was.eyes) lookIn();
      api.invalidate();
    },

    /** The model changed while it was running. Only what things are made of, or how a joint is set: it goes on. Else it is over. */
    changed() {
      if (!world || gone) return;
      try {
        const next = make();
        if (next.adopt(world)) {
          drop();
          world.dispose();
          world = next;
          circuit = null;
          wire();
          hold();
          runs();
          seat();
          this.redraw();
          return;
        }
        next.dispose();
      } catch {
        // Falls through: a model that cannot be tried any more ends the try.
      }
      end('The model changed, so trying it stopped.');
    },

    /** Something only about how it looks changed: the shapes are put back where they have got to. */
    redraw() {
      if (gone) return;
      show();
      api.invalidate();
    },

    /** How far a shape is from where it is drawn. */
    delta(id: string): THREE.Matrix4 | null {
      const part = world?.plan.partOf.get(id);
      return part === undefined ? null : world!.moved(part, new THREE.Matrix4());
    },

    /** One frame. True when something moved, so it has to be drawn again (with its shadows). */
    frame(now: number): boolean {
      if (leaving) {
        const t = Math.min(1, (now - leaving.start) / BACK_MS);
        const ease = 1 - (1 - t) ** 3;
        if (followed.lengthSq()) {
          const back = followed.clone().multiplyScalar(-Math.min(1, ease * 1.02));
          followed.add(back);
          host.onFollow(back);
        }
        const p = new THREE.Vector3();
        const q = new THREE.Quaternion();
        const s = new THREE.Vector3();
        for (const { root, at, turn, home } of leaving.from) {
          home.decompose(p, q, s);
          root.matrix.compose(at.clone().lerp(p, ease), turn.clone().slerp(q, ease), s);
          root.matrixWorldNeedsUpdate = true;
        }
        if (t >= 1) finish();
        return true;
      }
      if (!world || gone || over) return false;
      // A big model takes long to draw as well: what it does may then have more of the time too, or it would hardly move.
      const took = now - last;
      const seconds = Math.min(0.05, took / 1000) * (opts.slow ? SLOW : 1);
      last = now;
      if (grab?.holds && !grab.pulling && now - grab.since > TAP_MS) take(grab);
      if (world.still && !grab?.pulling) {
        // Nothing moves, but a capacitor may still be filling, or a light blinking.
        circuit?.step(seconds || 0.001, (id) => world!.rate(id), (id, effort, less) => { world!.wind(id, effort, less); });
        return shine();
      }
      if (grab?.pulling) aim(grab);
      const began = performance.now();
      for (owed += seconds; owed >= 0.001; ) {
        if (performance.now() - began > Math.max(BUDGET_MS, Math.min(28, took * 0.45))) {
          owed = 0;
          break;
        }
        const step = Math.min(0.004, Math.floor(owed * 1000 + 1e-6) / 1000);
        world.advance(step);
        owed -= step;
      }
      if (world.broke) {
        end('It flew apart: two things are forced into the same place, or a motor is far too strong.');
        return true;
      }
      show();
      shine();
      stand();
      follow(seconds);
      return true;
    },

    /** A press. True when it is on a shape, so it does not turn the view. */
    down(e: PointerEvent): boolean {
      if (!world || gone || e.button !== 0) return false;
      if (!e.isPrimary) {
        drop();
        return false;
      }
      const hit = under(e.clientX, e.clientY);
      if (!hit) {
        blank = { x: e.clientX, y: e.clientY, pointerId: e.pointerId };
        return false;
      }
      const on = hit.at.clone().applyMatrix4(world.moved(hit.part, m).clone().invert());
      grab = { part: hit.part, pointerId: e.pointerId, x: e.clientX, y: e.clientY, downX: e.clientX, downY: e.clientY, since: performance.now(), shape: hit.shape, pulling: false, on, holds: e.pointerType !== 'touch', plane: new THREE.Plane() };
      // What no joint lets move stays where the mechanics have it: a drag that starts on it turns the view.
      if (!world.pulls(hit.part)) return true;
      controls.enabled = false;
      dom.setPointerCapture(e.pointerId);
      return true;
    },

    /** The pointer moved. True when it is dragging something. */
    move(e: PointerEvent): boolean {
      if (!grab || e.pointerId !== grab.pointerId || !world) return false;
      grab.x = e.clientX;
      grab.y = e.clientY;
      if (!grab.pulling && Math.hypot(e.clientX - grab.downX, e.clientY - grab.downY) > TAP_PX) take(grab);
      return true;
    },

    up(e: PointerEvent): boolean {
      const g = grab;
      const bare = blank;
      if (bare?.pointerId === e.pointerId) {
        blank = null;
        if (Math.hypot(e.clientX - bare.x, e.clientY - bare.y) <= TAP_PX && !e.shiftKey && !host.several()) host.onPick([], false);
        return false;
      }
      if (!g || e.pointerId !== g.pointerId) return false;
      const tapped = !g.pulling && Math.hypot(e.clientX - g.downX, e.clientY - g.downY) <= TAP_PX;
      if (dom.hasPointerCapture(e.pointerId)) dom.releasePointerCapture(e.pointerId);
      drop();
      if (!tapped) return true;
      const extend = e.shiftKey || e.metaKey || e.ctrlKey || host.several();
      const button = !extend && circuit?.parts.find((s) => s.part.kind === 'switch' && s.part.shape === g.shape);
      if (button) {
        circuit!.toggle(button.part.id);
        world.wake();
        api.invalidate();
        return true;
      }
      this.pick(g.part, g.shape, extend);
      // Something that runs, or is sat on, is asked what to do.
      if (!extend && (whatRuns(plan(), g.part) || seatOf(plan(), g.shape) === g.shape)) host.onTap(e.clientX, e.clientY);
      return true;
    },

    /** A tap picks the whole piece that moves; again, just the shape touched; again, the piece. */
    pick(part: number, shape: string, extend: boolean) {
      const all = shapesOf(part);
      const one = plan().parts[part].bodies.find((b) => b.id === shape)?.repeatOf ?? shape;
      const now = host.picked();
      const whole = now.length === all.length && all.every((i) => now.includes(i));
      host.onPick(!extend && whole && all.length > 1 ? [one] : all, extend);
    },

    /** Picks what is at a spot for its menu (unless it is picked already), or nothing. */
    pickAt(x: number, y: number) {
      drop();
      const hit = under(x, y);
      if (!hit) host.onPick([], false);
      else if (!host.picked().includes(plan().parts[hit.part].bodies.find((b) => b.id === hit.shape)?.repeatOf ?? hit.shape)) this.pick(hit.part, hit.shape, false);
    },

    cancel: drop,

    get holding() {
      return !!grab;
    },

    /** The pointer over it with nothing pressed: outlines what would move, and says what a press does. */
    hover(x: number, y: number): string {
      if (!world || grab) return '';
      const hit = under(x, y);
      const part = hit?.part ?? -1;
      host.onHover(part < 0 ? [] : shapesOf(part));
      dom.style.cursor = !hit ? 'default' : world.pulls(part) ? 'grab' : 'pointer';
      const button = hit && circuit?.parts.find((s) => s.part.kind === 'switch' && s.part.shape === hit.shape);
      if (button) { dom.style.cursor = 'pointer'; return `Click to turn it ${circuit!.isOn(button.part.id) ? 'off' : 'on'}`; }
      if (!hit) return 'Drag to turn the view · Esc stops';
      if (plan().parts[part].fixed) return 'Bolted in place · click for what it does';
      return world.pulls(part) ? 'Drag to pull it along its joint · click for what it does' : 'Click for what it does · drag to turn the view';
    },

    /** Over: everything goes back to where it is drawn, quickly but in sight (at once when motion is not wanted, or `now`). */
    leave(now = false) {
      if (placed) return;
      if (!gone) {
        gone = true;
        drop();
        lookOut();
        person?.figure.dispose();
        if (person) host.onRoom(null);
        person = null;
        host.onHover([]);
        host.onLit(null);
        circuit = null;
        if (world) {
          const entries = host.entries();
          const from = plan().parts.flatMap((p) => p.bodies).flatMap((b) => {
            const root = entries.get(b.id)?.root;
            if (!root) return [];
            const [at, turn] = [new THREE.Vector3(), new THREE.Quaternion()];
            root.matrix.decompose(at, turn, new THREE.Vector3());
            const body = entries.get(b.id)!.body;
            return [{ root, at, turn, home: body.frame ? frameMatrix(body.frame) : new THREE.Matrix4() }];
          });
          leaving = { start: performance.now(), from };
          host.onCarried(plan().joints.flatMap(({ joint: j }) => { const c = world!.bears(j.id); return c && c.peak > 0 ? [{ id: j.id, name: j.name, newtons: c.peak, at: j.at, way: c.way, a: j.a, b: j.b }] : []; }));
          world.dispose();
          world = null;
        }
      }
      if (now || !leaving || window.matchMedia('(prefers-reduced-motion: reduce)').matches) finish();
      api.invalidate();
    },

    /** What the circuit's parts do now. */
    get circuit() { return circuit; },

    /** Everything is back and nothing is left of it. */
    get done() {
      return placed;
    },

    /** For tests and the agent's eyes: where a shape's part is now (mm) and how far each joint has gone. */
    state() {
      if (!world) return null;
      return { ...(person ? { person: { posture: person.who.posture, on: person.who.seat.name, says: fitText(person.who, person.short), eyes: !!inside } } : {}), ...(circuit ? { circuit: Object.fromEntries(circuit.parts.map((s) => [s.part.id, partSays(s, plan().joints.some((j) => j.joint.id === s.part.joint && j.joint.kind === 'slider'))])), wrong: circuit.notes } : {}), time: world.time, still: world.still, parts: plan().parts.map((p, i) => ({ name: p.name, at: world!.pose(i).at, shapes: p.bodies.map((b) => b.id) })), joints: plan().joints.map((j) => ({ id: j.joint.id, value: world!.joint(j.joint.id) })), ...(world.flying.length ? { flying: world.flying.map((f) => ({ name: plan().parts[f.part].name, wing: f.aero.wing, area: Number((f.aero.area / 100).toPrecision(3)), span: Number(f.aero.span.toPrecision(3)), from: f.aero.from, distance: Math.round(f.distance), drop: Math.round(f.drop), sinkRate: Number(f.sink.toPrecision(3)) || 0, peakSpeed: Number(f.peakSpeed.toPrecision(3)) || 0, lifted: f.lifted, liftShare: Number(f.liftShare.toPrecision(2)) || 0, glided: f.aero.wing && f.liftShare >= 0.5 && f.distance > Math.max(f.drop, 1) })) } : {}) };
    },
  };
}
