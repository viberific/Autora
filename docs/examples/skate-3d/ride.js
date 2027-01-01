/* THE RIDE, every frame: what the keys do to the board. Every number a person would want to change is in the game's Feel variable. */
const S = runtimeScene.skate, V = S.V, feel = S.feel;
const input = gdjs.evtTools.input;
const down = (...keys) => keys.some((k) => input.isKeyPressed(runtimeScene, k));
const tapped = (k) => input.wasKeyJustPressed ? input.wasKeyJustPressed(runtimeScene, k) : runtimeScene.getGame().getInputManager().wasKeyJustPressed(input.keysNameToCode[k]);
const dt = Math.min(runtimeScene.getTimeManager().getElapsedTime() / 1000, 0.05);
const G = feel("Gravity");
S.events.length = 0;
const over = S.left <= 0;
if (!over) S.left = Math.max(0, S.left - dt);

const steer = over ? 0 : (down("Right", "d") ? 1 : 0) - (down("Left", "a") ? 1 : 0);
const push = !over && down("Up", "w"), brake = over || down("Down", "s");
const jump = !over && down("Space");
const say = (text, seconds = 1.6) => { S.said = text; S.saidFor = seconds; };
const add = (name, points) => { S.tricks.push(name); S.points += points; };
const heading = () => V(Math.cos(S.yaw), Math.sin(S.yaw), 0);
/** Which way the board points along what it stands on. */
const along = () => { const h = heading(); return h.addScaledVector(S.n, -h.dot(S.n)).normalize(); };
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

function takeOff(v) {
  S.state = "air"; S.v.copy(v); S.air = 0; S.spun = 0;
  // Off something nearly upright: straight up and back down onto it, turning round on the way, as on a real quarter pipe.
  S.vert = S.n.z < 0.62 && v.z > 250;
  if (S.vert) { S.out = V(S.n.x, S.n.y, 0).normalize(); S.v.x = S.out.x * 55; S.v.y = S.out.y * 55; S.vertTurn = Math.PI / (2 * v.z / G); }
}
function ollie(v) {
  const up = feel("Ollie") * (0.68 + 0.32 * S.load);
  takeOff(v.clone().add(V(0, 0, up)));
  S.load = 0; S.popped = true; S.events.push("pop");
}
function bank() {
  const turns = Math.round(Math.abs(S.spun) / Math.PI);
  if (turns && !(S.vert && turns === 1)) add(String(turns * 180), turns * 250);
  if (S.air > 0.9) add("Big air", Math.round(S.air * 300));
  S.air = 0; S.spun = 0;
}
/** Landed and rolling: what was done is worth its points, times how many things it was. */
function cash() {
  if (!S.tricks.length) return;
  const got = Math.round(S.points) * S.tricks.length;
  S.score += got;
  say(`${S.tricks.slice(-4).join(" + ")}\n+${got.toLocaleString("en")}`, 2);
  S.tricks = []; S.points = 0;
}
function slam(why, back) {
  S.knock = back ? -0.5 : 1;
  if (back) S.pos.addScaledVector(heading(), -62);
  S.state = "bail"; S.bail = 1.25; S.tricks = []; S.points = 0; S.flip = null; S.grab = 0; S.load = 0;
  say(why, 1.25); S.events.push("slam");
}
function land(g) {
  const flat = S.v.clone().addScaledVector(g.n, -S.v.dot(g.n));
  const speed = flat.length();
  bank();
  if (S.flip && S.flip.t / S.flip.for < 0.75) return slam("Too low for that flip");
  if (S.flip) { add(S.flip.name, S.flip.points); S.flip = null; }
  const way = Math.atan2(flat.y, flat.x), miss = wrap(way - S.yaw);
  if (speed > 220 && Math.abs(Math.cos(miss)) < 0.42) return slam("Landed sideways");
  S.state = "ground"; S.pos.z = g.z; S.n.copy(g.n); S.speed = speed; S.grab = 0; S.squash = 1;
  if (speed > 60) {
    // Backwards is fine: the rider turns round on the board.
    if (Math.cos(miss) < 0) { S.turned = wrap(S.turned + Math.PI); S.yaw += Math.PI; }
    S.yaw += wrap(way - S.yaw) * 0.85;
  }
  S.vert = false; S.events.push("land");
  cash();
}
function findRail(h) {
  if (S.off > 0 || S.v.z > 160 || (S.flip && S.flip.t / S.flip.for < 0.75)) return;
  for (const r of S.rails) {
    const to = S.pos.clone().sub(r.a), t = to.dot(r.dir);
    if (t < 0 || t > r.length) continue;
    const at = r.a.clone().addScaledVector(r.dir, t), gap = Math.hypot(at.x - S.pos.x, at.y - S.pos.y), speed = S.v.dot(r.dir);
    const over = S.pos.z - at.z;
    if (gap > feel("RailPull") || over > 130 || over < -30 || Math.abs(speed) < 150) continue;
    // Above one and coming down, he is drawn onto it.
    if (over > 26) { S.v.z -= G * 1.6 * h; S.pos.x += (at.x - S.pos.x) * Math.min(1, h * 8); S.pos.y += (at.y - S.pos.y) * Math.min(1, h * 8); continue; }
    bank();
    if (S.flip) { add(S.flip.name, S.flip.points); S.flip = null; }
    S.state = "grind"; S.rail = r; S.t = t; S.speed = speed; S.grab = 0;
    const turned = Math.abs(Math.sin(S.yaw - Math.atan2(r.dir.y, r.dir.x)));
    S.slide = turned > 0.5;
    add(S.slide ? "Boardslide" : "50-50", 200);
    S.events.push("grind");
    return;
  }
}

S.off = Math.max(0, S.off - dt);
S.jumped = S.wasJump && !jump;
S.wasJump = jump;
if (jump && S.state !== "air" && S.state !== "bail") S.load = Math.min(1, S.load + dt / 0.45);
if (!jump && !S.jumped) S.load = Math.max(0, S.load - dt * 4);

// Tricks. One asked for a moment early waits for the board to leave the ground, and one asked for while rolling pops it.
for (const k of ["x", "c"]) if (!over && tapped(k)) { S.want = { k, for: 0.3 }; if (S.state === "ground" || S.state === "grind") S.jumped = true; }
if (S.want && (S.want.for -= dt) < 0) S.want = null;
if (S.state === "air" && !S.flip && S.want) {
  const k = S.want.k;
  S.want = null;
  if (k === "x") S.flip = push ? { name: "360 flip", points: 700, t: 0, for: 0.56, roll: -1, turn: 1 } : brake ? { name: "Heelflip", points: 400, t: 0, for: 0.42, roll: 1, turn: 0 } : { name: "Kickflip", points: 350, t: 0, for: 0.42, roll: -1, turn: 0 };
  else S.flip = { name: "Pop shuvit", points: 250, t: 0, for: 0.36, roll: 0, turn: 0.5 };
}
if (S.flip) { S.flip.t += dt; if (S.flip.t >= S.flip.for) { add(S.flip.name, S.flip.points); S.flip = null; } }
const grabs = down("z"); // asked for on every frame, so that a phone has its button from the start
if (S.state === "air" && grabs && !S.flip) {
  if (!S.grab) add("Indy", 150);
  S.grab = Math.min(1, S.grab + dt * 6); S.points += 450 * dt;
} else S.grab = 0;

const steps = Math.ceil(dt / 0.006), h = dt / steps;
for (let i = 0; i < steps; i++) {
  if (S.state === "ground") {
    const f = along(), top = feel("TopSpeed");
    if (push && S.speed < top) S.speed += feel("Push") * h * (1 - 0.5 * S.speed / top);
    S.speed -= G * 0.62 * f.z * h;
    S.speed -= Math.sign(S.speed) * Math.min(Math.abs(S.speed), (feel("Drag") + (brake ? 900 : 0)) * h);
    S.yaw += steer * gdjs.toRad(feel("Turn")) * Math.min(1, 0.35 + Math.abs(S.speed) / 350) * h;
    // Rolled back down a bank: he turns round with it.
    if (S.speed < -40) { S.speed = -S.speed; S.yaw += Math.PI; S.turned = wrap(S.turned + Math.PI); continue; }
    const v = along().multiplyScalar(S.speed);
    if (S.jumped) { S.jumped = false; ollie(v); continue; }
    const next = S.pos.clone().addScaledVector(v, h);
    // Felt for at the height of a shin, square to what it stands on: a ramp that gets steeper is not a wall.
    const toe = next.clone().addScaledVector(along(), 26).addScaledVector(S.n, 34);
    if (S.inside(toe.x, toe.y, toe.z)) {
      if (Math.abs(S.speed) > 520) { slam("Into the wall", true); break; }
      S.yaw += Math.PI; S.turned = wrap(S.turned + Math.PI); S.speed *= 0.35;
      continue;
    }
    const g = S.groundAt(next.x, next.y, Math.max(S.pos.z, next.z) + 24);
    // Over the lip of something steep he goes up, not along the top of it.
    const lip = S.n.z < 0.62 && v.z > 250 && g && g.n.z > 0.9;
    if (!g || lip || g.z < next.z - (Math.abs(S.speed) > 160 ? 2.5 : 10)) { S.pos.copy(next); takeOff(v); S.popped = false; continue; }
    S.pos.set(next.x, next.y, g.z); S.n.copy(g.n);
    if (g.n.z > 0.99 && Math.abs(S.speed) > 100) { S.keep = (S.keep || 0) + h; if (S.keep > 0.6) { S.keep = 0; S.safe = { pos: S.pos.clone(), yaw: S.yaw }; } }
  } else if (S.state === "air") {
    S.air += h;
    const spin = steer ? steer * gdjs.toRad(feel("Spin")) : S.vert ? S.vertTurn : 0;
    S.yaw += spin * h; S.spun += spin * h;
    S.v.z -= G * h;
    const was = S.pos.z;
    S.pos.addScaledVector(S.v, h);
    S.n.lerp(V(0, 0, 1), Math.min(1, h * 3)).normalize();
    if (S.inside(S.pos.x, S.pos.y, S.pos.z + 40)) { S.pos.x -= S.v.x * h; S.pos.y -= S.v.y * h; if (Math.hypot(S.v.x, S.v.y) > 520 && !S.vert) { slam("Into the wall", true); break; } S.v.x *= -0.2; S.v.y *= -0.2; }
    findRail(h);
    if (S.state !== "air") continue;
    const g = S.groundAt(S.pos.x, S.pos.y, Math.max(was, S.pos.z) + 24);
    if (g && S.pos.z <= g.z && S.v.dot(g.n) < 0) land(g);
    else if (S.pos.z < -900) slam("Off the edge");
  } else if (S.state === "grind") {
    const r = S.rail;
    S.speed -= G * 0.6 * r.dir.z * h;
    S.speed -= Math.sign(S.speed) * 90 * h;
    S.t += S.speed * h; S.points += 380 * h; S.n.set(0, 0, 1);
    S.pos.copy(r.a).addScaledVector(r.dir, S.t);
    const way = Math.atan2(r.dir.y * S.speed, r.dir.x * S.speed), want = S.slide ? way + Math.PI / 2 * (Math.sin(S.yaw - way) < 0 ? -1 : 1) : way + (Math.cos(S.yaw - way) < 0 ? Math.PI : 0);
    S.yaw += wrap(want - S.yaw) * Math.min(1, h * 12);
    const v = r.dir.clone().multiplyScalar(S.speed);
    const end = S.t < 0 || S.t > r.length || Math.abs(S.speed) < 40;
    if (end || S.jumped) {
      // Off the end he turns the board straight again.
      if (S.slide) S.yaw = way + wrap(S.yaw - way) * 0.2;
      S.off = 0.3;
      if (S.jumped) { S.jumped = false; ollie(v); } else { takeOff(v.add(V(0, 0, 90))); S.popped = false; }
    }
  } else {
    S.bail -= h;
    S.pos.addScaledVector(heading(), S.knock * Math.max(0, S.bail - 0.6) * 300 * h);
    const g = S.groundAt(S.pos.x, S.pos.y, S.pos.z + 24);
    S.pos.z = g ? Math.max(g.z, S.pos.z - 700 * h) : S.pos.z;
    if (S.bail <= 0) { S.state = "ground"; S.pos.copy(S.safe.pos); S.yaw = S.safe.yaw; S.speed = 0; S.v.set(0, 0, 0); S.n.set(0, 0, 1); S.turned = 0; S.cut = true; const d = heading(); if (S.inside(S.pos.x + d.x * 200, S.pos.y + d.y * 200, S.pos.z + 34)) S.yaw += Math.PI; break; }
  }
}
S.jumped = false;
S.steer = steer; S.pushing = push && S.state === "ground" && S.speed < feel("TopSpeed") * 0.97; S.braking = brake;

// The letters, and the object the scene knows him by goes where he is.
for (const o of runtimeScene.getObjects("Letter")) {
  if (!o.coin) continue;
  o.coin.rotation.z += dt * 2.4;
  if (o.coin.position.distanceTo(V(S.pos.x, S.pos.y, S.pos.z + 70)) > 105 || S.state === "bail") continue;
  S.world.remove(o.coin); o.coin = null; S.letters += o.is; S.score += 1000; S.events.push("letter");
  if (S.letters.length === 5) { S.score += 10000; say("S K A T E\n+10,000", 3); } else say(`${o.is}\n+1,000`, 1.2);
}
S.skater.setCenterXInScene(S.pos.x); S.skater.setCenterYInScene(S.pos.y); S.skater.setZ(S.pos.z); S.skater.setAngle(gdjs.toDegrees(S.yaw));

if ((over && S.state !== "air" && tapped("Return")) || tapped("r")) gdjs.evtTools.runtimeScene.replaceScene(runtimeScene, runtimeScene.getName(), false);
