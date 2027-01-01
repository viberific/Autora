/* THE PARK, once as the scene begins: every 3D box placed in the scene is solid, whatever it is called, so a ramp or a wall put in by hand
   can be ridden straight away. A box whose name has Rail or Ledge in it can be ground. */
if (runtimeScene.skate) return;
const skater = runtimeScene.getObjects("Skater")[0];
const world = skater.get3DRendererObject().parent;
const V = (x, y, z) => new THREE.Vector3(x, y, z);

const boxes = [], rails = [];
for (const o of runtimeScene.getAdhocListOfAllInstances()) {
  if (!o.get3DRendererObject || o === skater || o.getName() === "Letter") continue;
  const mesh = o.get3DRendererObject();
  if (!mesh || !(o instanceof gdjs.Cube3DRuntimeObject)) continue;
  mesh.updateMatrix();
  const m = mesh.matrix.clone();
  boxes.push({ m, inv: m.clone().invert(), nm: new THREE.Matrix3().getNormalMatrix(m), c: V(0, 0, 0).applyMatrix4(m), r: mesh.scale.length() / 2 });
  if (!/rail|ledge/i.test(o.getName())) continue;
  // Its long way, along the top: one line for a rail, both edges for a ledge.
  const along = mesh.scale.x >= mesh.scale.y ? "x" : "y", across = along === "x" ? "y" : "x";
  for (const side of /ledge/i.test(o.getName()) ? [-0.5, 0.5] : [0]) {
    const a = V(0, 0, 0.5), b = V(0, 0, 0.5);
    a[along] = -0.5; b[along] = 0.5; a[across] = b[across] = side;
    a.applyMatrix4(m); b.applyMatrix4(m);
    rails.push({ a, dir: b.clone().sub(a).normalize(), length: a.distanceTo(b) });
  }
}

/** The highest surface under a point that is no higher than it: where it is, and which way it faces. */
const from = V(0, 0, 0), down = V(0, 0, 0);
function groundAt(x, y, top) {
  let z = -Infinity, on = null, axis = "z", sign = 1;
  for (const b of boxes) {
    if (Math.abs(x - b.c.x) > b.r || Math.abs(y - b.c.y) > b.r) continue;
    from.set(x, y, top).applyMatrix4(b.inv);
    down.set(x, y, top - 1).applyMatrix4(b.inv).sub(from);
    let near = -Infinity, far = Infinity, face = "z", way = 1;
    for (const k of ["x", "y", "z"]) {
      if (Math.abs(down[k]) < 1e-9) { if (Math.abs(from[k]) > 0.5) { near = Infinity; break; } continue; }
      let t0 = (-0.5 - from[k]) / down[k], t1 = (0.5 - from[k]) / down[k];
      if (t0 > t1) [t0, t1] = [t1, t0];
      if (t0 > near) { near = t0; face = k; way = down[k] > 0 ? -1 : 1; }
      far = Math.min(far, t1);
    }
    if (near > far || near < 0 || top - near <= z) continue;
    z = top - near; on = b; axis = face; sign = way;
  }
  if (!on) return null;
  const n = V(0, 0, 0);
  n[axis] = sign;
  return { z, n: n.applyMatrix3(on.nm).normalize() };
}
/** Whether a point is inside something solid. */
function inside(x, y, z) {
  for (const b of boxes) {
    if (Math.abs(x - b.c.x) > b.r || Math.abs(y - b.c.y) > b.r) continue;
    from.set(x, y, z).applyMatrix4(b.inv);
    if (Math.abs(from.x) < 0.5 && Math.abs(from.y) < 0.5 && Math.abs(from.z) < 0.5) return true;
  }
  return false;
}

const feel = runtimeScene.getGame().getVariables().get("Feel");
const start = V(skater.getCenterXInScene(), skater.getCenterYInScene(), skater.getZ());
runtimeScene.skate = {
  skater, world, rails, groundAt, inside, V,
  /** A number of the Feel variable, read every time it is used: it can be changed while the game is played. */
  feel: (name) => feel.getChild(name).getAsNumber(),
  pos: start.clone(), safe: { pos: start.clone(), yaw: gdjs.toRad(skater.getAngle()) },
  yaw: gdjs.toRad(skater.getAngle()), speed: 0, v: V(0, 0, 0), n: V(0, 0, 1), state: "ground", load: 0, flip: null, spun: 0, grab: 0, air: 0, off: 0, turned: 0, bail: 0, push: 0, lean: 0,
  tricks: [], points: 0, score: 0, said: "", saidFor: 0, left: 120, letters: "", events: [],
};

// Concrete: slabs with joints and a little wear, so that speed can be seen.
const paint = (size, draw) => { const c = document.createElement("canvas"); c.width = c.height = size; draw(c.getContext("2d")); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
const concrete = paint(512, (g) => {
  g.fillStyle = "#fff"; g.fillRect(0, 0, 512, 512);
  let seed = 7;
  const any = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 2600; i++) { g.fillStyle = `rgba(${any() < 0.5 ? "60,60,70" : "255,255,255"},${any() * 0.07})`; const r = any() * 9; g.fillRect(any() * 512, any() * 512, r, r); }
  g.strokeStyle = "rgba(50,52,60,0.5)"; g.lineWidth = 3; g.strokeRect(0, 0, 512, 512);
  g.lineWidth = 1.5; g.strokeStyle = "rgba(50,52,60,0.25)"; g.beginPath(); g.moveTo(256, 0); g.lineTo(256, 512); g.moveTo(0, 256); g.lineTo(512, 256); g.stroke();
});
concrete.wrapS = concrete.wrapT = THREE.RepeatWrapping;
for (const o of runtimeScene.getObjects("Ground")) {
  const mesh = o.get3DRendererObject();
  const map = concrete.clone();
  map.repeat.set(mesh.scale.x / 400, mesh.scale.y / 400);
  // Its own material: boxes without a picture share one.
  mesh.material = mesh.material.map((m) => { const own = m.clone(); own.map = map; own.roughness = 0.9; return own; });
}
// The letters to collect, each on a coin that turns.
for (const o of runtimeScene.getObjects("Letter")) {
  const is = o.getVariables().get("Is").getAsString();
  const map = paint(128, (g) => { g.fillStyle = "#ffcf33"; g.fillRect(0, 0, 128, 128); g.strokeStyle = "#fff4c2"; g.lineWidth = 10; g.strokeRect(5, 5, 118, 118); g.fillStyle = "#3a2400"; g.font = "900 92px system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(is, 64, 70); });
  // The scene's y runs the other way from a picture's: one side would be on its head and the other in a mirror.
  const side = (x, y) => { const m = map.clone(); m.wrapS = m.wrapT = THREE.RepeatWrapping; m.repeat.set(x, y); return new THREE.MeshStandardMaterial({ map: m, roughness: 0.5, emissive: 0xffb000, emissiveIntensity: 0.35, emissiveMap: m }); };
  const plain = new THREE.MeshStandardMaterial({ color: 0xffcf33, roughness: 0.5 });
  const coin = new THREE.Mesh(new THREE.BoxGeometry(64, 8, 64), [plain, plain, side(1, -1), side(-1, 1), plain, plain]);
  coin.position.set(o.getCenterXInScene(), o.getCenterYInScene(), o.getZ() + 32);
  coin.castShadow = true;
  world.add(coin);
  o.get3DRendererObject().visible = false;
  o.coin = coin; o.is = is;
}
