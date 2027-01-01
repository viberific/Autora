/**
 * Skate park: a 3D skateboarding game for Autora Games, made as the agent makes one, out of the shapes in server/game-catalog.json.
 *
 *   node docs/examples/skate-3d/park.mjs out.json      then open out.json in Games (Open a file…)
 *
 * The park is ordinary 3D boxes placed in the scene, so all of it can be moved by hand; the ride, the rider and the score are four
 * JavaScript rules beside this file; every number that decides how it feels is in the game's Feel variable (the menu's Feel).
 */
import fs from "node:fs";
import { fileURLToPath } from "node:url";

const here = (file) => fileURLToPath(new URL(file, import.meta.url));
const catalog = JSON.parse(fs.readFileSync(here("../../../server/game-catalog.json"), "utf8"));
const clone = (v) => JSON.parse(JSON.stringify(v));
const rad = Math.PI / 180;

export function skatePark() {
  const project = JSON.parse(fs.readFileSync(here("../../../server/game-starter.json"), "utf8"));
  const scene = project.layouts[0];
  Object.assign(project.properties, { name: "Skate park", windowWidth: 1280, windowHeight: 720, version: "1.0.0" });
  project.firstLayout = scene.name = "Skate park";
  scene.mangledName = "Skate_park";
  // The far sky, which the fog fades to.
  Object.assign(scene, { r: 246, v: 196, b: 164 });

  const number = (name, value) => ({ name, type: "number", value });
  const string = (name, value) => ({ name, type: "string", value });
  project.variables = [
    { name: "Feel", type: "structure", children: [number("TopSpeed", 900), number("Push", 620), number("Turn", 135), number("Ollie", 620), number("Gravity", 1500), number("Spin", 330), number("Drag", 45), number("RailPull", 46), number("CameraDistance", 430)] },
    { name: "Controls", type: "structure", children: [string("Space", "Ollie"), string("x", "Flip"), string("c", "Shuvit"), string("z", "Grab"), string("r", "Restart"), string("Return", "Again")] },
  ];

  const box = (name, tint, more = {}) => {
    const o = { ...clone(catalog.templates.objects["Scene3D::Cube3DObject"]), name, ...more };
    Object.assign(o.content, { width: 100, height: 100, depth: 100, tint, isCastingShadow: name !== "Ground", isReceivingShadow: true });
    scene.objects.push(o);
  };
  box("Skater", "232;86;64", { variables: [string("Shirt", "#e85640"), string("Trousers", "#2f3b57"), string("Skin", "#c98d63"), string("Cap", "#1f9e8f"), string("Deck", "#f2b632")] });
  box("Ground", "176;178;184"); box("Platform", "150;154;166"); box("Ramp", "214;160;104"); box("Ledge", "196;84;66"); box("Rail", "236;196;60"); box("Post", "92;98;112"); box("Wall", "96;112;140");
  box("Letter", "255;207;51", { variables: [string("Is", "S")] });

  /** A box by its middle and its foot, as an instance is kept: x and y are its corner before it is turned. */
  const put = (name, x, y, z, w, h, d, { turn = 0, tilt = 0, vars = [] } = {}) => scene.instances.push({
    ...clone(catalog.templates.instance), name, x: x - w / 2, y: y - h / 2, z, customSize: true, width: w, height: h, depth: d, keepRatio: false, angle: turn, rotationX: 0, rotationY: -tilt, initialVariables: vars,
  });
  /** A sloping board whose top starts at a point and rises `tilt` degrees the way it is turned; returns where its top ends. */
  const slope = (name, x, y, z, turn, tilt, long, wide, thick = 12) => {
    const c = Math.cos(tilt * rad), s = Math.sin(tilt * rad), cx = Math.cos(turn * rad), cy = Math.sin(turn * rad);
    const out = (long / 2) * c + (thick / 2) * s, up = (long / 2) * s - (thick / 2) * c;
    put(name, x + cx * out, y + cy * out, z + up - thick / 2, long, wide, thick, { turn, tilt });
    return { x: x + cx * long * c, y: y + cy * long * c, z: z + long * s };
  };
  const quarter = (x, y, turn, wide) => {
    let at = { x, y, z: 0 };
    for (const tilt of [10, 21, 32, 43, 54, 64]) at = slope("Ramp", at.x, at.y, at.z, turn, tilt, 74, wide);
    const cx = Math.cos(turn * rad), cy = Math.sin(turn * rad);
    put("Platform", at.x + cx * 110, at.y + cy * 110, 0, 220, wide, at.z, { turn });
    put("Wall", at.x + cx * 230, at.y + cy * 230, 0, 20, wide, at.z + 130, { turn });
  };
  const rail = (x, y, long, high, turn = 0) => {
    put("Rail", x, y, high - 7, long, 7, 7, { turn });
    for (const side of [-0.42, 0.42]) put("Post", x + Math.cos(turn * rad) * long * side, y + Math.sin(turn * rad) * long * side, 0, 7, 7, high - 7, { turn });
  };
  const letter = (is, x, y, z) => put("Letter", x, y, z, 64, 12, 64, { vars: [{ ...string("Is", is) }] });

  put("Ground", 0, 0, -20, 5600, 3800, 20);
  for (const y of [-1890, 1890]) put("Wall", 0, y, 0, 5600, 20, 90);
  for (const x of [-2790, 2790]) put("Wall", x, 0, 0, 20, 3800, 90);
  // At both ends, quarter pipes to turn round on.
  for (const y of [-900, 900]) { quarter(2200, y, 0, 1300); quarter(-2200, y, 180, 1300); }
  // The middle: a funbox with a rail over it and a ledge along one side.
  const from = slope("Ramp", -480, 0, 0, 0, 17, 300, 460), high = from.z;
  put("Platform", 0, 0, 0, -2 * from.x, 460, high);
  slope("Ramp", 480, 0, 0, 180, 17, 300, 460);
  put("Rail", 0, -90, high + 38, 420, 7, 7); for (const x of [-170, 170]) put("Post", x, -90, high, 7, 7, 38);
  put("Ledge", 0, 205, high, 380, 50, 34);
  // North: a plaza, up a bank, down five steps with a handrail.
  const bank = slope("Ramp", -1350, -1150, 0, 0, 15, 480, 560);
  put("Platform", (bank.x + 150) / 2, -1150, 0, 150 - bank.x, 560, bank.z);
  const step = bank.z / 5;
  for (let i = 1; i < 5; i++) put("Platform", 150 + 62 * (i - 0.5), -1150, 0, 62, 560, bank.z - step * i);
  const drop = Math.atan2(bank.z, 62 * 4.6) / rad;
  slope("Rail", 150 + 62 * 4.8, -1150, 34, 180, drop, Math.hypot(bank.z, 62 * 4.6) + 40, 8, 8);
  for (const i of [0.4, 3.6]) put("Post", 150 + 62 * i, -1150, 0, 7, 7, bank.z + 34 - Math.tan(drop * rad) * 62 * i - 12);
  put("Ledge", -300, -1400, bank.z, 560, 60, 36);
  // South: rails and ledges on the flat, with kickers to them.
  rail(-700, 620, 640, 40); rail(900, 560, 520, 52, 8);
  put("Ledge", -900, 1150, 0, 620, 90, 42); put("Ledge", 300, 1250, 0, 620, 90, 42);
  slope("Ramp", -420, 1560, 0, 0, 20, 220, 260); slope("Ramp", 620, 1560, 0, 180, 20, 220, 260);
  slope("Ramp", 1180, -560, 0, 0, 22, 230, 280); slope("Ramp", -1180, 250, 0, 180, 22, 230, 280);

  letter("S", -700, 620, 110); letter("K", 1620, -560, 190); letter("A", 0, 0, 260); letter("T", 290, -1150, 190); letter("E", 90, 1560, 180);
  put("Skater", -1500, 0, 0, 60, 30, 170);

  // Light: a low warm sun with shadows, a blue sky against it, and air in the distance.
  const effect = (effectType, name, doubleParameters, stringParameters, booleanParameters = {}) => ({ effectType, name, doubleParameters, stringParameters, booleanParameters });
  Object.assign(scene.layers[0], { camera3DFarPlaneDistance: 12000, camera3DFieldOfView: 55, effects: [
    effect("Scene3D::HemisphereLight", "Sky light", { intensity: 0.75, elevation: 90, rotation: 0 }, { skyColor: "196;216;255", groundColor: "170;140;128", top: "Z+" }),
    effect("Scene3D::DirectionalLight", "Sun", { intensity: 1.35, elevation: 42, rotation: 215, shadowDistance: 2200, shadowIntensity: 0.85, shadowSoftness: 1.5, minimumShadowBias: 0, frustumSize: 4000, distanceFromCamera: 2500 }, { color: "255;224;186", top: "Z+", shadowQuality: "high", shadowRenderingMode: "fittedToCameraView" }, { isCastingShadow: true }),
    effect("Scene3D::LinearFog", "Far air", { near: 2600, far: 8500 }, { color: "246;196;164" }),
  ] });

  // The words, on a flat layer over the park.
  scene.layers.push({ ...clone(catalog.templates.layer), name: "HUD", renderingType: "2d" });
  const words = (name, size, align) => {
    const o = { ...clone(catalog.templates.objects["TextObject::Text"]), name };
    Object.assign(o.content, { text: "", bold: true, characterSize: size, color: "255;255;255", textAlignment: align, isShadowEnabled: true, shadowColor: "30;24;40", shadowDistance: 2, shadowAngle: 90, shadowBlurRadius: 5, shadowOpacity: 190 });
    scene.objects.push(o);
    scene.instances.push({ ...clone(catalog.templates.instance), name, layer: "HUD", x: 28, y: 22 });
  };
  words("Score", 42, "left"); words("Time", 42, "right"); words("Letters", 24, "left"); words("Combo", 32, "center"); words("Final", 58, "center");

  const rule = (file) => ({ type: "BuiltinCommonInstructions::JsCode", inlineCode: fs.readFileSync(here(file), "utf8"), parameterObjects: "", useStrict: true, eventsSheetExpanded: false });
  scene.events = ["park.js", "ride.js", "rider.js", "score.js"].map((f) => rule(`./${f}`));
  return project;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = process.argv[2] ?? "skate-park.json";
  fs.writeFileSync(out, JSON.stringify(skatePark(), null, 1));
  console.log(`wrote ${out}`);
}
