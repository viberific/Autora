/**
 * Ready-made rules the agent can put into a game whole (game_template), written once and played by tests/ui-game-play.test.ts: a 3D game
 * that was written from nothing each time came out with a figure that slid through walls and a camera that lost it.
 */

/** A figure that walks, jumps and stands on the scene's boxes, with the camera behind it. Everything a person would tune is in Feel. */
const PLAYER_3D = `/* THE PLAYER, every frame: the 3D object called Player walks where the keys say, as seen by the camera, and jumps. Every 3D box in the
   scene is solid, turned or sloping too. The numbers are in the game's Feel variable (the menu's Feel), the key names in Controls. */
const me = runtimeScene.getObjects("Player")[0];
if (!me) return;
const V = (x, y, z) => new THREE.Vector3(x, y, z);
if (!runtimeScene.walk) runtimeScene.walk = { home: [me.getX(), me.getY(), me.getZ()], v: V(0, 0, 0), cam: gdjs.toRad(me.getAngle()), grounded: false };
const W = runtimeScene.walk, feel = (name) => runtimeScene.getGame().getVariables().get("Feel").getChild(name).getAsNumber();
const dt = Math.min(runtimeScene.getTimeManager().getElapsedTime() / 1000, 0.05);
const key = (...names) => names.some((k) => gdjs.evtTools.input.isKeyPressed(runtimeScene, k));

// The solid boxes, where they are now.
const solid = runtimeScene.getAdhocListOfAllInstances().filter((o) => o !== me && o instanceof gdjs.Cube3DRuntimeObject && !o.isHidden()).map((o) => {
  const mesh = o.get3DRendererObject();
  mesh.updateMatrix();
  return { m: mesh.matrix, inv: mesh.matrix.clone().invert() };
});
/** The highest top under a point, no higher than it, or null. */
const floorAt = (x, y, from) => {
  let best = null;
  for (const b of solid) {
    const p = V(x, y, from).applyMatrix4(b.inv), d = V(x, y, from - 1).applyMatrix4(b.inv).sub(p);
    let near = -Infinity, far = Infinity;
    for (const k of ["x", "y", "z"]) {
      if (Math.abs(d[k]) < 1e-9) { if (Math.abs(p[k]) > 0.5) near = Infinity; continue; }
      const a = (-0.5 - p[k]) / d[k], c = (0.5 - p[k]) / d[k];
      near = Math.max(near, Math.min(a, c)); far = Math.min(far, Math.max(a, c));
    }
    if (near <= far && near >= 0 && (best === null || from - near > best)) best = from - near;
  }
  return best;
};
const blocked = (x, y, z) => solid.some((b) => { const p = V(x, y, z).applyMatrix4(b.inv); return Math.abs(p.x) < 0.5 && Math.abs(p.y) < 0.5 && Math.abs(p.z) < 0.5; });

// Where the keys point, as the camera sees it.
const ahead = (key("Up", "w") ? 1 : 0) - (key("Down", "s") ? 1 : 0), aside = (key("Right", "d") ? 1 : 0) - (key("Left", "a") ? 1 : 0);
const way = Math.atan2(aside, ahead) + W.cam, going = ahead || aside ? feel("Speed") : 0;
const sharp = Math.min(1, feel("Grip") * dt * (W.grounded ? 1 : 0.35));
W.v.x += (Math.cos(way) * going - W.v.x) * sharp;
W.v.y += (Math.sin(way) * going - W.v.y) * sharp;
const jump = key("Space");
if (jump && !W.held && W.grounded) { W.v.z = feel("Jump"); W.grounded = false; }
W.held = jump;
W.v.z -= feel("Gravity") * dt;

const r = Math.min(me.getWidth(), me.getHeight()) / 2, tall = me.getDepth();
let x = me.getCenterXInScene(), y = me.getCenterYInScene(), z = me.getZ();
// A step of a third of its height is walked up; anything more stops it, one direction at a time so that it slides along a wall.
const stops = (px, py) => [0.4, 0.9].some((h) => blocked(px, py, z + tall * h));
const nx = x + W.v.x * dt, ny = y + W.v.y * dt;
if (stops(nx + Math.sign(W.v.x) * r, y)) W.v.x = 0; else x = nx;
if (stops(x, ny + Math.sign(W.v.y) * r)) W.v.y = 0; else y = ny;
const floor = floorAt(x, y, z + tall * 0.34);
z += W.v.z * dt;
if (W.v.z > 0 && blocked(x, y, z + tall)) W.v.z = 0;
const near = W.grounded ? tall * 0.12 : 0;
if (floor !== null && W.v.z <= 0 && z <= floor + near) { z = floor; W.v.z = 0; W.grounded = true; } else W.grounded = false;
if (z < W.home[2] - 3000) { [x, y, z] = [W.home[0] + me.getWidth() / 2, W.home[1] + me.getHeight() / 2, W.home[2]]; W.v.set(0, 0, 0); }
me.setCenterXInScene(x); me.setCenterYInScene(y); me.setZ(z);
const turn = (from, to, rate) => from + Math.atan2(Math.sin(to - from), Math.cos(to - from)) * (1 - Math.exp(-rate * dt));
if (going) me.setAngle(gdjs.toDegrees(turn(gdjs.toRad(me.getAngle()), way, 14)));

// The camera comes round behind it as it turns, never when it walks towards the camera.
if (aside) W.cam = turn(W.cam, W.cam + aside * 0.9, 1.6);
const back = feel("CameraDistance"), height = feel("CameraHeight");
W.z = W.z === undefined ? z : W.z + (z - W.z) * (1 - Math.exp(-8 * dt));
gdjs.evtTools.camera.setCameraX(runtimeScene, x - Math.cos(W.cam) * back, "", 0);
gdjs.evtTools.camera.setCameraY(runtimeScene, y - Math.sin(W.cam) * back, "", 0);
gdjs.scene3d.camera.setCameraZ(runtimeScene, W.z + height, "", 0);
gdjs.scene3d.camera.turnCameraTowardPosition(runtimeScene, x, y, W.z + tall * 0.7, "", 0, false);
`;

const number = (name: string, value: number) => ({ name, type: "number", value });
const string = (name: string, value: string) => ({ name, type: "string", value });

export const FEEL_VARIABLE = { name: "Feel", type: "structure", children: [number("Speed", 420), number("Jump", 620), number("Gravity", 1500), number("Grip", 12), number("CameraDistance", 560), number("CameraHeight", 320)] };
export const CONTROLS_VARIABLE = { name: "Controls", type: "structure", children: [string("Space", "Jump")] };

const jsRule = (inlineCode: string) => ({ type: "BuiltinCommonInstructions::JsCode", inlineCode, parameterObjects: "", useStrict: true, eventsSheetExpanded: false });
export const PLAYER_3D_EVENT = jsRule(PLAYER_3D);
export const JS_EVENT = jsRule('// runtimeScene is the scene; gdjs is the engine, THREE draws the 3D.\nconst player = runtimeScene.getObjects("Player")[0];\n');

/** What the agent is told with each of them. */
export const TEMPLATE_NOTES: Record<string, string> = {
  js: " A rule in JavaScript, run every frame; insert it into a scene's events. Use it when the engine's own actions cannot do the thing. Keep every number a person would tune in the Feel variable (kind feel), and the keys through gdjs.evtTools.input.isKeyPressed(runtimeScene, \"Space\") so the phone's pad has them.",
  "player-3d": " A whole 3D player in one rule: it walks, jumps, stands on and is stopped by every 3D box (turned and sloping ones too), with the camera behind it. It needs a 3D object called Player standing on a box, lights on the base layer, and the global variables from kinds feel and controls. Insert it into the scene's events as it is, then add your own rules after it: coins, doors, enemies. Do not write a camera rule beside it.",
  feel: " The numbers that decide how the game plays, for the project's variables (path: variables). Every number in a structure called Feel is a slider in the game's menu, which the person moves while they play: name them as a person would say them, and read them in rules every frame, never once at the start. These are the ones player-3d reads; add your game's own.",
  controls: " What each key does, in a word, for the project's variables (path: variables): the name is the key as the rule reads it (Space, x, Return), the value is what the button says on a phone's pad and in the menu's Controls. The arrows and WASD need none.",
};
