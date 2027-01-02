/* THE RIDER, every frame: a figure of a few rounded pieces, posed from what the ride is doing, and the camera behind him. His colours are
   variables of the Skater object (Shirt, Trousers, Skin, Cap, Deck). */
const S = runtimeScene.skate, V = S.V;
const dt = Math.min(runtimeScene.getTimeManager().getElapsedTime() / 1000, 0.05);
const ease = (rate) => 1 - Math.exp(-rate * dt);

if (!S.fig) {
  const vars = S.skater.getVariables();
  const mat = (name, rough = 0.8) => new THREE.MeshStandardMaterial({ color: new THREE.Color(vars.get(name).getAsString()), roughness: rough });
  const shirt = mat("Shirt"), trousers = mat("Trousers"), skin = mat("Skin"), cap = mat("Cap"), deck = mat("Deck", 0.5);
  const dark = new THREE.MeshStandardMaterial({ color: 0x15161a, roughness: 0.95 }), metal = new THREE.MeshStandardMaterial({ color: 0xb9bec8, roughness: 0.35, metalness: 0.6 }), white = new THREE.MeshStandardMaterial({ color: 0xf4f1e8, roughness: 0.6 });
  const fig = new THREE.Group(), board = new THREE.Group(), rider = new THREE.Group();
  const part = (to, geometry, material, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geometry, material); m.position.set(x, y, z); m.castShadow = true; to.add(m); return m; };
  // The board: a rounded deck that kicks up at both ends, grip on top, trucks and four wheels. Its middle is where it flips about.
  const outline = new THREE.Shape();
  outline.moveTo(-31, -10); outline.lineTo(31, -10); outline.absarc(31, 0, 10, -Math.PI / 2, Math.PI / 2, false); outline.lineTo(-31, 10); outline.absarc(-31, 0, 10, Math.PI / 2, Math.PI * 1.5, false);
  const plank = (thick, z, material) => {
    const g = new THREE.ExtrudeGeometry(outline, { depth: thick, bevelEnabled: false, curveSegments: 10, steps: 1 });
    // Cut finer along its length before it is bent.
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const over = Math.max(0, Math.abs(p.getX(i)) - 30); p.setZ(i, p.getZ(i) + over * 0.62 + z); }
    g.computeVertexNormals();
    return part(board, g, material);
  };
  plank(1.8, -1, deck); plank(0.5, 0.9, dark);
  for (const x of [-21, 21]) {
    part(board, new THREE.BoxGeometry(5, 15, 3), metal, x, 0, -3);
    for (const y of [-8.5, 8.5]) part(board, new THREE.CylinderGeometry(3.4, 3.4, 4, 14), white, x, y, -6.2);
  }
  // A limb is a capsule laid between two points.
  const limb = (r, material) => { const m = part(rider, new THREE.CapsuleGeometry(r, 1, 5, 12), material); m.userData.r = r; return m; };
  const P = {
    thighA: limb(7.4, trousers), shinA: limb(6.2, trousers), thighB: limb(7.4, trousers), shinB: limb(6.2, trousers),
    upperA: limb(5.2, shirt), foreA: limb(4, skin), upperB: limb(5.2, shirt), foreB: limb(4, skin), belly: limb(11, shirt), hips: limb(9.5, trousers), chest: limb(12.5, shirt), neck: limb(4.6, skin),
    shoeA: part(rider, new THREE.CapsuleGeometry(5, 13, 5, 10), white), shoeB: part(rider, new THREE.CapsuleGeometry(5, 13, 5, 10), white),
    handA: part(rider, new THREE.SphereGeometry(5, 12, 10), skin), handB: part(rider, new THREE.SphereGeometry(5, 12, 10), skin),
  };
  const head = new THREE.Group();
  rider.add(head);
  part(head, new THREE.SphereGeometry(11.5, 24, 18), skin);
  const dome = part(head, new THREE.SphereGeometry(12.4, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), cap, 0, 0, 1.5);
  dome.rotation.x = Math.PI / 2;
  const brim = part(head, new THREE.CylinderGeometry(9, 9, 1.6, 18), cap, 11, 0, 3);
  brim.rotation.x = Math.PI / 2;
  for (const y of [-4, 4]) part(head, new THREE.SphereGeometry(1.5, 8, 8), dark, 10.6, y, 0);
  fig.add(board); fig.add(rider); S.world.add(fig);
  S.skater.get3DRendererObject().visible = false;
  Object.assign(S, { fig, board, rider, P, head, up: V(0, 0, 1), crouch: 0, arms: 0, lift: 0, pitch: 0, stride: 0, camYaw: S.yaw, camZ: S.pos.z, squash: 0, smooth: S.pos.clone() });
}

const UP = V(0, 1, 0);
const lay = (m, a, b) => {
  const d = b.clone().sub(a), l = d.length() || 1, r = m.userData.r;
  m.position.copy(a).addScaledVector(d, 0.5);
  m.quaternion.setFromUnitVectors(UP, d.multiplyScalar(1 / l));
  // The caps keep their shape however long it is: the capsule is one unit long between them.
  m.scale.set(1, l / (1 + 1.2 * r), 1);
};
/** A knee or an elbow: where a limb of two lengths bends to reach from a to b, towards `way`. */
const joint = (a, b, l1, l2, way) => {
  const d = b.clone().sub(a), l = Math.min(d.length(), (l1 + l2) * 0.999), u = d.normalize();
  const t = (l1 * l1 - l2 * l2 + l * l) / (2 * l), h = Math.sqrt(Math.max(0, l1 * l1 - t * t));
  const side = way.clone().addScaledVector(u, -way.dot(u)).normalize();
  return a.clone().addScaledVector(u, t).addScaledVector(side, h);
};

const air = S.state === "air", grind = S.state === "grind", slam = S.state === "bail";
S.squash = Math.max(0, S.squash - dt * 4.5);
S.turned += (0 - S.turned) * ease(9);
S.crouch += (Math.max(S.load, S.squash, S.grab * 0.95, grind ? 0.45 : 0, air ? (S.v.z > 0 ? 0.55 : 0.3) : 0.12 + (S.speed > 500 ? 0.12 : 0)) - S.crouch) * ease(14);
S.arms += ((air ? 1 : grind ? 0.95 : 0.25 + S.load * 0.3) - S.arms) * ease(9);
S.pitch += ((air && S.popped && S.air < 0.16 ? 0.62 : air ? gdjs.evtTools.common.clamp(S.v.z / 1700, -0.25, 0.25) : 0) - S.pitch) * ease(air && S.air < 0.16 ? 26 : 8);
S.lean += ((S.state === "ground" ? S.steer * Math.min(1, S.speed / 600) * 0.3 : 0) - S.lean) * ease(8);
S.lift += ((S.flip ? 1 : 0) - S.lift) * ease(20);

// The whole figure stands square to what it is on.
S.up.lerp(S.n, ease(18)).normalize();
const yaw = S.yaw - S.turned, fwd = V(Math.cos(yaw), Math.sin(yaw), 0);
fwd.addScaledVector(S.up, -fwd.dot(S.up)).normalize();
const right = S.up.clone().cross(fwd);
S.fig.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(fwd, right, S.up));
S.fig.position.copy(S.pos);

const B = S.board, f = S.flip ? S.flip.t / S.flip.for : 0, turn = f * f * (3 - 2 * f);
B.position.set(0, 0, 9.6 + (S.flip ? Math.sin(f * Math.PI) * 9 : 0));
B.rotation.set((S.flip ? S.flip.roll * turn * Math.PI * 2 : 0) + S.lean * 0.5, -S.pitch, S.flip ? S.flip.turn * turn * Math.PI * 2 : 0, "ZYX");

// Pushing: the back foot comes off, reaches the ground and sweeps it behind.
const pushing = S.pushing && !S.load;
S.stride = pushing ? (S.stride + dt * 1.35) % 1 : Math.min(1, S.stride + dt * 3) % 1;
const swing = pushing ? Math.sin(Math.PI * Math.min(1, S.stride / 0.62)) * (S.stride < 0.62 ? 1 : 0) : 0;
const onDeck = 12.5 + S.lift * 24, tip = Math.sin(S.pitch);
const footA = V(19, 0, onDeck + 19 * tip + 4), footB = V(-21, 0, onDeck - 21 * tip + 4);
if (swing > 0) footB.lerp(V(10 - 62 * (S.stride / 0.62), 20, 5), Math.min(1, swing * 1.7));

const c = S.crouch, lean = S.lean;
const hip = V(-3 + swing * 8, -4 - c * 9 + lean * 14 - S.grab * 3, 92 - c * 38 + (S.lift * 8));
const chest = hip.clone().add(V(4 + c * 5 + swing * 9, 5 + c * 17 + lean * 10, 40 - c * 11));
const headAt = chest.clone().add(V(3 + swing * 3, 2 + c * 4, 31 - c * 3));
const P = S.P, knees = V(0.25, 1, 0.1);
for (const [side, foot, x] of [["A", footA, 7], ["B", footB, -7]]) {
  const from = hip.clone().add(V(x, 0, -4)), knee = joint(from, foot.clone().add(V(0, -2, 6)), 42, 41, V(x * 0.06, 1, 0.1));
  lay(P["thigh" + side], from, knee); lay(P["shin" + side], knee, foot.clone().add(V(0, -2, 5)));
  const shoe = P["shoe" + side];
  shoe.position.copy(foot).add(V(0, 2, 0)); shoe.rotation.set(0, 0, side === "B" && swing > 0 ? -Math.PI / 2 * swing : -0.18);
}
lay(P.hips, hip.clone().add(V(-5, 0, -2)), hip.clone().add(V(5, 0, -2)));
lay(P.belly, hip, chest);
lay(P.chest, chest.clone().add(V(-8, 0, 2)), chest.clone().add(V(8, 0, 2)));
lay(P.neck, chest.clone().add(V(0, 0, 8)), headAt);
const wave = Math.sin(runtimeScene.getTimeManager().getTimeFromStart() / 130) * (grind ? 5 : 0);
for (const [side, sx] of [["A", 1], ["B", -1]]) {
  const shoulder = chest.clone().add(V(sx * 17, 0, 8));
  const hand = shoulder.clone().add(V(sx * (13 + S.arms * 32), 12 - S.arms * 6 + lean * 8, -42 + S.arms * 42 + sx * (wave + lean * 20)));
  // The grab: the back hand on the edge of the deck.
  if (side === "B" && S.grab) hand.lerp(V(2, 11, onDeck + 2), S.grab);
  const elbow = joint(shoulder, hand, 27, 25, V(sx * 0.3, -0.6, -0.8));
  lay(P["upper" + side], shoulder, elbow); lay(P["fore" + side], elbow, hand); P["hand" + side].position.copy(hand);
}
S.head.position.copy(headAt); S.head.rotation.set(0, 0.06, 0.25 + S.steer * 0.25);

// A slam: off the board and along the ground, and up again where he was last rolling well.
const fall = slam ? Math.min(1, (1.25 - S.bail) / 0.38) : 0;
S.rider.rotation.set(0, fall * 1.45, 0); S.rider.position.set(fall * 46, 0, fall * 9 + Math.sin(fall * Math.PI) * 26);
if (slam) { B.position.x = fall * 70; B.position.y = -fall * 45; B.rotation.z += fall * 4; }

// The camera: behind the way he is going, not the way he is turned, a little wider the faster he goes.
const flatSpeed = air ? Math.hypot(S.v.x, S.v.y) : S.speed;
let want = S.camYaw;
if (air && !S.vert && flatSpeed > 120) want = Math.atan2(S.v.y, S.v.x);
else if (grind) want = Math.atan2(S.rail.dir.y * S.speed, S.rail.dir.x * S.speed);
else if (S.state === "ground") want = S.yaw;
if (S.cut) { S.camYaw = S.yaw; S.smooth.copy(S.pos); S.camZ = S.pos.z; S.cut = false; }
S.camYaw += Math.atan2(Math.sin(want - S.camYaw), Math.cos(want - S.camYaw)) * ease(S.state === "ground" ? 3.6 : 5);
S.smooth.x += (S.pos.x - S.smooth.x) * ease(16); S.smooth.y += (S.pos.y - S.smooth.y) * ease(16); S.smooth.z += (S.pos.z - S.smooth.z) * ease(7);
const far = S.feel("CameraDistance") + Math.min(flatSpeed, 1200) * 0.09, cos = Math.cos(S.camYaw), sin = Math.sin(S.camYaw);
// Nearer when something solid would stand between them.
let back = far;
for (let d = 120; d < far; d += 40) if (S.inside(S.smooth.x - cos * d, S.smooth.y - sin * d, S.smooth.z + 90 + 120 * d / far)) { back = Math.max(150, d - 50); break; }
S.back = S.back ? S.back + (back - S.back) * ease(back < S.back ? 12 : 3) : back;
gdjs.evtTools.camera.setCameraX(runtimeScene, S.smooth.x - cos * S.back, "", 0);
gdjs.evtTools.camera.setCameraY(runtimeScene, S.smooth.y - sin * S.back, "", 0);
gdjs.scene3d.camera.setCameraZ(runtimeScene, S.smooth.z + 120 + S.back * 0.27, "", 0);
gdjs.scene3d.camera.turnCameraTowardPosition(runtimeScene, S.smooth.x + cos * 130, S.smooth.y + sin * 130, S.smooth.z + 78, "", 0, false);
