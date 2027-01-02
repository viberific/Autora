/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';
import type { Body3D, CircuitPart, Joint, ShapeGroup } from '../types';
import type { DrawApi } from './drawTool';
import { EARTH, PhysicsError, World, initPhysics } from '../physics/world';
import { aboutOf, type About, type PlaceKind } from '../physics/about';
import { hook, wireUp, type Circuit } from '../physics/circuit';
import { partSays } from '../physics/circuitSays';
import { springsOf, stretched, type DrawnSpring } from '../physics/coils';
import { planOf, type Plan } from '../physics/plan';
import { solidOf, type V3 } from '../physics/solid';
import { useOf, type Using } from '../physics/use';
import { deckOf, fitText, personFor, poseOf, riderOf, seatOf, type weightOn, type Person, type PersonSize, type Pose } from '../physics/person';
import { TURN_OVER, whatRuns } from '../physics/runs';
import type { Doc } from '../core/doc';
import { createTrail } from './tryTrail';
import { liveOf, play, type Live } from '../project/live';
import type { Player } from '../project/scene';
import { createFigure } from './figure';
import { createHandView } from './handView';
import { createSoftSkins } from './softSkin';
import { frameMatrix } from '../utils/frame';

/**
 * Try it: the shapes on the canvas come alive, and are played with where they stand, run by what the design's own first scene says
 * (its fire, its loads, its program), or by their motors. Press and hold any part that is not bolted down and a hand takes hold of
 * it: what hangs on a joint is worked along it, with all that moves with it, and what is loose is picked up. A machine stops for the
 * hand and goes on when it is let go. A quick drag works a joint at once; what stands loose, or is on wheels, it pulls along the ground
 * (by a wheel too: that rolls). The view turns by what is round it. Stop puts every part
 * back exactly where it was drawn: the model is never touched.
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
  /** Wind on cloth and rope, m/s, from the left as it is drawn. */
  wind: number;
  /** The temperature it is tried at, °C: room temperature (20) unless changed. */
  ambientC: number;
  /** Which of the design's scenes it plays; null for its first. */
  scene: string | null;
  /** What is followed on a graph in the menu (tryTrail.ts). */
  graph: string | null;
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
  /** All of the model, its design files with it: for how it says it runs. */
  doc: () => Doc;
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
/** What turns faster than this, rad/s, is a blur on a screen: a machine that stays where it is is then shown slower than life. */
const SEEN = 5 * 2 * Math.PI;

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
  /** Holding still takes hold of it. */
  holds: boolean;
  /** Which way its skin faces where it was pressed, as it was drawn. */
  out: THREE.Vector3;
  /** Pulled along the ground, rather than worked or picked up. */
  along?: boolean;
  /** What it is pulled in: the plane facing the camera through where it was taken. */
  plane: THREE.Plane;
}

export function createTryView(host: TryHost, options: TryOptions) {
  const { api } = host;
  const { scene, camera, controls, dom } = api;
  let opts = options;
  let world: World | null = null;
  let circuit: Circuit | null = null;
  /** How the design says it runs, and that going on now. */
  let live: Live | null = null;
  let player: Player | null = null;
  const trail = createTrail();
  let running: World['before'] = null;
  const hand = createHandView(api.scene);
  /** The part the hand is on, while it opens as well. */
  let on = -1;
  let shone = '';
  /** How fast time goes in it, of real time. */
  let pace = 1;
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
  let floats: About['floats'] = null;
  let wheels: number[] = [];
  let following = false;
  const followed = new THREE.Vector3();

  // ---- Somebody using it -------------------------------------------------------------------------------------------------
  /** The weight on it now, as the world was made. */
  let rider: ReturnType<typeof weightOn> | null = null;
  let person: { who: Person; uses: Using | null; figure: ReturnType<typeof createFigure>; short: Pose['short'] } | null = null;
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
  const marks = new THREE.Group();
  marks.add(pull);
  marks.children.forEach((c) => {
    c.visible = false;
    c.frustumCulled = false;
    c.renderOrder = 45;
    c.raycast = () => {};
  });
  scene.add(marks);

  const plan = (): Plan => world!.plan;
  let springs: DrawnSpring[] = [];
  const bent = new THREE.Matrix4();
  const skins = createSoftSkins(host.entries, scene);
  /** A cloth or a rope in hand: which, by which of its points, and the plane it is pulled in. */
  let cloth: { soft: number; point: number; pointerId: number; plane: THREE.Plane } | null = null;
  const letCloth = () => {
    if (!cloth) return;
    world?.tug(cloth.soft, cloth.point, null);
    cloth = null;
    controls.enabled = true;
    dom.style.cursor = 'default';
    api.invalidate();
  };
  /** Takes what bends by where it was pressed, if that is what is there. */
  const takeCloth = (e: PointerEvent, before: number): boolean => {
    if (!world || !plan().soft.length) return false;
    ray(e.clientX, e.clientY);
    const hit = raycaster.intersectObjects(skins.meshes, false)[0];
    if (!hit || hit.distance > before) return false;
    const soft = hit.object.userData.soft as number;
    const point = world.nearest(soft, toModel(hit.point));
    if (plan().soft[soft].held[point] !== null) return false;
    cloth = { soft, point, pointerId: e.pointerId, plane: new THREE.Plane().setFromNormalAndCoplanarPoint(camera.getWorldDirection(new THREE.Vector3()), hit.point) };
    world.tug(soft, point, toModel(hit.point));
    controls.enabled = false;
    dom.setPointerCapture(e.pointerId);
    dom.style.cursor = 'grabbing';
    return true;
  };
  const shapesOf = (part: number) => [...new Set(plan().parts[part].bodies.map((b) => b.repeatOf ?? b.id))];

  /** The shape and the part under the pointer. */
  const under = (x: number, y: number): { part: number; shape: string; at: THREE.Vector3; out: THREE.Vector3 } | null => {
    ray(x, y);
    const hit = raycaster.intersectObjects(api.bodyGroup.children, true).find((h) => { let x: THREE.Object3D | null = h.object; while (x && x.visible) x = x.parent; return (h.object as THREE.Mesh).isMesh && !x; });
    let o: THREE.Object3D | null = hit?.object ?? null;
    while (o && !o.userData.bodyId) o = o.parent;
    const part = o && world ? world.plan.partOf.get(o.userData.bodyId) : undefined;
    if (!hit || !o || part === undefined) return null;
    const out = hit.face ? hit.face.normal.clone().applyNormalMatrix(new THREE.Matrix3().getNormalMatrix(hit.object.matrixWorld)) : raycaster.ray.direction.clone().negate();
    if (out.dot(raycaster.ray.direction) > 0) out.negate();
    return { part, shape: o.userData.bodyId, at: hit.point.clone(), out: out.normalize() };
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
    // A spring closes up and opens out with what it is round, and cloth and rope lie where they have got to.
    for (const s of springs) {
      const { root, body } = entries.get(s.shape) ?? {};
      if (!root) continue;
      root.matrix.copy(world.moved(s.part, m)).multiply(stretched(s, world.joint(s.joint) ?? 0, bent));
      if (body?.frame) root.matrix.multiply(frameMatrix(body.frame));
    }
    if (plan().soft.length) skins.show(world);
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
  /** Sets going whatever runs it: the design's own scene, its circuit, and whoever works it. */
  const wire = () => {
    const w = world!;
    if (live) {
      // Its scene begins anew each time, from where things stand.
      w.restart();
      player = play(live, w);
      circuit = player.circuit;
    } else if (circuit) hook(w, circuit);
    else circuit = wireUp(w, opts.motors ? host.model().circuit : undefined, host.model().joints);
    work();
    running = w.before;
    trail.of(w, player);
    if (!opts.motors) rest();
  };
  /** Somebody in it works what they hold and tread, unless the design says already who pushes what. */
  const work = () => {
    const w = world!;
    const uses = live?.prepared.scene.forces ? null : person?.uses;
    if (!uses) return;
    const before = w.before;
    w.wake();
    w.before = (dt) => { before?.(dt); if (!grab?.pulling) { uses.step(w, dt); w.wake(); } };
  };
  /** Nothing drives it: the motors are off. */
  const rest = () => {
    if (!world || !player) return;
    world.before = null;
    for (const d of live!.prepared.drives) world.drive(d.joint, null);
    world.plan.joints.forEach((j) => world!.effortOn(j.joint.id, 0));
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
  const make = () => new World(live?.prepared.plan ?? planOf(host.model(), { bends: true }), { ...live?.world, gravity: live && opts.gravity === 'earth' ? live.prepared.gravity : GRAVITY[opts.gravity], motors: opts.motors, wind: { speed: opts.wind }, light: true, air: opts.air, ambientC: opts.ambientC, riders: rider ? [rider] : [], ...(floats ? { water: floats } : {}) });
  /** Somebody got on or off: the same world, going on as it was, with their weight in it or out. */
  const weigh = (next: typeof rider): boolean => {
    if (!world || (!rider && !next)) return false;
    rider = next;
    const other = make();
    if (!other.adopt(world)) { other.dispose(); return false; }
    drop();
    world.dispose();
    world = other;
    wire();
    hold();
    runs();
    return true;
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
    const who = personFor(plan(), opts.person.shape, opts.person.size, heightAt, about);
    back.forEach((put) => put());
    person = { who, uses: useOf(plan(), about, who), figure: createFigure(scene), short: { hands: 0, feet: 0 } };
    // With or without their weight on it, what they do with it begins.
    if (!weigh(riderOf(who))) { wire(); hold(); }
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
      live = liveOf(host.doc(), opts.scene);
      ({ balances, body: lead, floats, wheels } = aboutOf(live?.prepared.plan ?? planOf(host.model(), { bends: true })));
      world = make();
      springs = springsOf(plan());
      wire();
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
    letCloth();
    if (!grab) return;
    if (grab.pulling) letGo();
    grab = null;
    controls.enabled = true;
    marks.children.forEach((c) => (c.visible = false));
    say('');
    dom.style.cursor = 'default';
    api.invalidate();
  };

  /** The hand opens, and what it stopped goes on: a machine that starts itself starts again from where it was left. */
  const letGo = () => {
    hand.drop();
    if (!world) return;
    world.release();
    world.yieldTo(null);
    if (!live || !opts.motors) return;
    wire();
  };

  /** Where a spot on a part, and the way its skin faces there, were as it was drawn. */
  const drawn = (hit: { part: number; at: THREE.Vector3; out: THREE.Vector3 }) => {
    const back = world!.moved(hit.part, new THREE.Matrix4()).invert();
    return { on: hit.at.clone().applyMatrix4(back), out: hit.out.clone().transformDirection(back) };
  };

  /** What goes along the ground when this part is pulled: itself when it stands loose, what it carries when it is a wheel on the ground. -1: it is worked by its joint. */
  const towed = (part: number): number => {
    if (!world || plan().parts[part].fixed) return -1;
    const on = lead >= 0 && !plan().parts[lead].fixed && wheels.length ? lead : -1;
    if (on >= 0 && (part === on || (wheels.includes(part) && world.rests(part)))) return on;
    return world.pulls(part) ? -1 : part;
  };

  /** Takes hold of what is pressed: once the press has turned out to be more than a tap. */
  const take = (g: Grab, still = false) => {
    const w = world!;
    // Held still while the machine ran on under it: it is what is there now that is taken hold of.
    const there = still ? under(g.x, g.y) : null;
    if (there && !plan().parts[there.part].fixed) Object.assign(g, { part: there.part, shape: there.shape }, drawn(there));
    const now = w.moved(g.part, new THREE.Matrix4());
    const at = g.on.clone().applyMatrix4(now);
    g.holds = false;
    // The wheel it was taken by stays a wheel: what it carries is what goes.
    const [touched, tow] = [g.part, towed(g.part)];
    w.yieldTo(g.part);
    if (tow >= 0 && tow !== g.part) {
      const back = w.moved(tow, new THREE.Matrix4()).invert();
      g.part = tow;
      g.on = at.clone().applyMatrix4(back);
      g.out = g.out.clone().transformDirection(now).transformDirection(back);
    }
    g.along = !still && tow >= 0;
    if (!(g.along ? w.grabAlong(g.part, toModel(at)) : w.grab(g.part, toModel(at)))) return void w.yieldTo(null);
    g.pulling = true;
    controls.enabled = false;
    if (!dom.hasPointerCapture(g.pointerId)) try { dom.setPointerCapture(g.pointerId); } catch { /* The finger has just gone. */ }
    // Along the ground it goes where the pointer is on it, unless the ground is seen from the side: then to and fro across the view.
    const look = camera.getWorldDirection(new THREE.Vector3());
    g.plane = new THREE.Plane().setFromNormalAndCoplanarPoint(!g.along ? look : Math.abs(look.y) > 0.25 ? new THREE.Vector3(0, 1, 0) : look.clone().setY(0).normalize(), at);
    dom.style.cursor = 'grabbing';
    host.onHover([]);
    // The hand is put on the part as it is drawn, and goes with it from there.
    const held = w.moved(g.part, new THREE.Matrix4());
    const back = held.clone().invert();
    const [right, up] = [0, 1].map((k) => new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, k).transformDirection(back));
    const skin = (part: number) => plan().parts[part].bodies.flatMap((b) => { const s = solidOf(b)?.soup; return s ? [Float32Array.from(s, (v, i) => (i % 3 === 0 ? v : i % 3 === 1 ? s[i + 1] : -s[i - 1]))] : []; });
    const soups = skin(g.part);
    if (touched !== g.part) for (const s of skin(touched)) soups.push(new Float32Array(new THREE.BufferAttribute(s, 3).applyMatrix4(back.clone().multiply(now)).array));
    const r = dom.getBoundingClientRect();
    hand.take(soups, g.on, g.out, { up, right }, (2 * Math.tan((camera.fov * Math.PI) / 360) * camera.position.distanceTo(at)) / r.height, Math.min(r.width, r.height));
    on = g.part;
  };
  /** Where the pointer wants what is held to be, worked out every frame: the view may have moved. */
  const aim = (g: Grab) => {
    const w = world!;
    const grip = toScene(w.grip!);
    const to = ray(g.x, g.y).intersectPlane(g.plane, new THREE.Vector3());
    if (!to) return;
    // Near the skyline the ground is very far off: no further than one look at a time.
    if (g.along) to.sub(grip).setY(0).clampLength(0, camera.position.distanceTo(grip)).add(grip);
    w.drag(toModel(to));
    const px = camera.position.distanceTo(grip) * 0.0022;
    pull.visible = to.distanceTo(grip) > px * 6;
    if (pull.visible) {
      const at = pull.geometry.getAttribute('position');
      at.setXYZ(0, grip.x, grip.y, grip.z);
      at.setXYZ(1, to.x, to.y, to.z);
      at.needsUpdate = true;
    }
    // Pulled along a joint, it says how far that has gone.
    const along = plan().joints.find((j) => (j.a === g.part || j.b === g.part) && j.joint.kind !== 'ball');
    const v = along && w.joint(along.joint.id);
    const rect = dom.getBoundingClientRect();
    if (along && v !== null && v !== undefined) say(`${along.joint.name} · ${Math.round(v)}${along.joint.kind === 'slider' ? ' mm' : '°'}`, g.x - rect.left + 18, g.y - rect.top - 34);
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
  const hold = () => world?.setUpright(opts.upright ?? (balances || !!floats || !!person?.uses?.level) ? lead : -1);

  const finish = () => {
    lookOut();
    person?.figure.dispose();
    person = null;
    hand.dispose();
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
      if (world && next.wind !== opts.wind) world.setWind({ speed: next.wind });
      if (world && next.motors !== opts.motors) {
        world.setMotors(next.motors);
        if (player && next.motors) { world.before = running; world.wake(); } else if (player) rest();
      }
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
        live = liveOf(host.doc(), opts.scene);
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
      // An engine on its stand turns so fast that the screen shows nothing of it: it is slowed until each turn can be followed. What
      // drives off keeps its own pace.
      const fastest = followed.lengthSq() || inside ? 0 : plan().joints.reduce((most, { joint: j }) => (j.kind === 'hinge' ? Math.max(most, Math.abs(world!.rate(j.id) ?? 0)) : most), 0);
      pace += (Math.min(1, SEEN / Math.max(SEEN, fastest)) - pace) * (fastest > SEEN ? 0.3 : 0.08);
      const seconds = Math.min(0.05, took / 1000) * pace * (opts.slow ? SLOW : 1);
      last = now;
      if (grab?.holds && !grab.pulling && now - grab.since > TAP_MS) take(grab, true);
      // A hand that has let go still opens, whether or not anything else moves.
      const opening = hand.shown && !grab?.pulling && hand.follow(world.moved(on, m));
      const going = player && opts.motors;
      if (world.still && !grab?.pulling && !going && !opening) {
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
        if (going) player!.apply(world);
        world.advance(step);
        trail.note(world);
        owed -= step;
      }
      if (world.broke) {
        end('It flew apart: two things are forced into the same place, or a motor is far too strong.');
        return true;
      }
      show();
      shine();
      stand();
      if (grab?.pulling) hand.follow(world.moved(on, m));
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
      if (takeCloth(e, hit ? hit.at.distanceTo(raycaster.ray.origin) : Infinity)) return true;
      if (!hit) {
        blank = { x: e.clientX, y: e.clientY, pointerId: e.pointerId };
        return false;
      }
      grab = { part: hit.part, pointerId: e.pointerId, x: e.clientX, y: e.clientY, downX: e.clientX, downY: e.clientY, since: performance.now(), shape: hit.shape, pulling: false, ...drawn(hit), holds: !plan().parts[hit.part].fixed, plane: new THREE.Plane() };
      // What is bolted down stays where it is: a drag on it turns the view.
      if (plan().parts[hit.part].fixed) return true;
      controls.enabled = false;
      dom.setPointerCapture(e.pointerId);
      return true;
    },

    /** The pointer moved. True when it is dragging something. */
    move(e: PointerEvent): boolean {
      if (cloth && e.pointerId === cloth.pointerId && world) {
        const to = ray(e.clientX, e.clientY).intersectPlane(cloth.plane, new THREE.Vector3());
        if (to) world.tug(cloth.soft, cloth.point, toModel(to));
        return true;
      }
      if (!grab || e.pointerId !== grab.pointerId || !world) return false;
      grab.x = e.clientX;
      grab.y = e.clientY;
      if (!grab.pulling && Math.hypot(e.clientX - grab.downX, e.clientY - grab.downY) > TAP_PX) {
        if (!plan().parts[grab.part].fixed) take(grab);
        else grab.holds = false;
      }
      return true;
    },

    up(e: PointerEvent): boolean {
      if (cloth && e.pointerId === cloth.pointerId) { letCloth(); return true; }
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
        world!.wake();
        api.invalidate();
        return true;
      }
      this.pick(g.part, g.shape, extend);
      // Something that runs, or is sat on, is asked what to do.
      if (!extend && (whatRuns(plan(), g.part) || (seatOf(plan(), g.shape) ?? deckOf(plan(), g.shape)) === g.shape)) host.onTap(e.clientX, e.clientY);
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

    /** Whether holding still on what is pressed takes hold of it, so that it is no press for a menu. */
    get takes() {
      return !!grab && (grab.holds || grab.pulling);
    },

    /** The pointer over it with nothing pressed: outlines what would move, and says what a press does. */
    hover(x: number, y: number): string {
      if (!world || grab) return '';
      const hit = under(x, y);
      const part = hit?.part ?? -1;
      host.onHover(part < 0 ? [] : shapesOf(part));
      dom.style.cursor = !hit ? 'default' : plan().parts[part].fixed ? 'pointer' : 'grab';
      const button = hit && circuit?.parts.find((s) => s.part.kind === 'switch' && s.part.shape === hit.shape);
      if (button) { dom.style.cursor = 'pointer'; return `Click to turn it ${circuit!.isOn(button.part.id) ? 'off' : 'on'}`; }
      const slowed = pace < 0.67 ? ` · shown ${Math.round(1 / pace)} times slower than life` : '';
      if (!hit) return `Drag to turn the view · Esc stops${slowed}`;
      if (plan().parts[part].fixed) return `Bolted in place · click for what it does${slowed}`;
      return towed(part) < 0 ? `Drag to work it · click for what it does${slowed}` : `Drag to pull it along · hold, then drag, to pick it up · click for what it does${slowed}`;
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
          skins.dispose();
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

    /** How far the part that carries the rest has moved from where it was drawn, in the scene. */
    lead: () => (world && lead >= 0 ? world.moved(lead) : null),
    /** For tests and the agent's eyes: where a shape's part is now (mm) and how far each joint has gone. */
    state() {
      if (!world) return null;
      return { ...(person ? { person: { posture: person.who.posture, on: person.who.seat.name, says: [fitText(person.who, person.short), person.uses?.says].filter(Boolean).join(' '), eyes: !!inside } } : {}), ...(circuit ? { circuit: Object.fromEntries(circuit.parts.map((s) => [s.part.id, partSays(s, plan().joints.some((j) => j.joint.id === s.part.joint && j.joint.kind === 'slider'))])), wrong: circuit.notes } : {}), ...(grab ? { held: plan().parts[grab.part].name, by: grab.pulling ? 'the hand' : 'a press' } : {}), time: world.time, graphs: trail.choices(), ...(opts.graph ? { graph: trail.graph(opts.graph) } : {}), slower: pace < 0.67 ? Math.round(1 / pace) : 1, still: world.still, parts: plan().parts.map((p, i) => ({ name: p.name, at: world!.pose(i).at, shapes: p.bodies.map((b) => b.id) })), joints: plan().joints.map((j) => ({ id: j.joint.id, value: world!.joint(j.joint.id) })), ...(plan().soft.length ? { soft: plan().soft.map((s, i) => { const z = world!.bent(i).filter((_, k) => k % 3 === 2); return { name: s.body.name, as: s.form.kind, lowest: Math.min(...z), highest: Math.max(...z) }; }) } : {}), ...(springs.length ? { springs: springs.map((s) => s.shape) } : {}), ...(world.flying.length ? { flying: world.flying.map((f) => ({ name: plan().parts[f.part].name, wing: f.aero.wing, area: Number((f.aero.area / 100).toPrecision(3)), span: Number(f.aero.span.toPrecision(3)), from: f.aero.from, distance: Math.round(f.distance), drop: Math.round(f.drop), sinkRate: Number(f.sink.toPrecision(3)) || 0, peakSpeed: Number(f.peakSpeed.toPrecision(3)) || 0, lifted: f.lifted, liftShare: Number(f.liftShare.toPrecision(2)) || 0, glided: f.aero.wing && f.liftShare >= 0.5 && f.distance > Math.max(f.drop, 1) })) } : {}) };
    },
  };
}
