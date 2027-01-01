/**
 * Writes src/physics/handMesh.ts from the WebXR Input Profiles project's generic right hand (MIT): its shape and its bones, with
 * corners that lie on one another joined and its texture layout left out. Run again only if that model is ever replaced:
 *
 *   npm pack @webxr-input-profiles/assets   (then unpack dist/profiles/generic-hand/right.glb)
 *   node autora-3d/scripts/hand-mesh.mjs right.glb
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const file = fs.readFileSync(process.argv[2]);
const jsonLength = file.readUInt32LE(12);
const gltf = JSON.parse(file.toString('utf8', 20, 20 + jsonLength));
const bin = file.subarray(28 + jsonLength);
const SIZES = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const KINDS = { 5121: Uint8Array, 5123: Uint16Array, 5126: Float32Array };
const read = (n) => {
  const a = gltf.accessors[n];
  const view = gltf.bufferViews[a.bufferView];
  const Kind = KINDS[a.componentType];
  const from = (view.byteOffset ?? 0) + (a.byteOffset ?? 0);
  const count = a.count * SIZES[a.type];
  return new Kind(bin.buffer.slice(bin.byteOffset + from, bin.byteOffset + from + count * Kind.BYTES_PER_ELEMENT));
};
const { attributes, indices } = gltf.meshes[0].primitives[0];
const [at, joints, weights, order] = [read(attributes.POSITION), read(attributes.JOINTS_0), read(attributes.WEIGHTS_0), read(indices)];
const bones = gltf.skins[0].joints.map((n) => gltf.nodes[n]);

// The flat end where the arm is cut off keeps corners of its own, or it would be shaded as if it were rounded into the wrist.
const point = (i) => [0, 1, 2].map((k) => at[i * 3 + k]);
const end = Math.max(...Array.from({ length: at.length / 3 }, (_, i) => at[i * 3 + 1]));
const kept = [];
const place = new Map();
const now = Array.from(order, (i, n) => {
  const t = n - (n % 3);
  const [a, b, c] = [0, 1, 2].map((k) => point(order[t + k]));
  const [u, v] = [b.map((x, k) => x - a[k]), c.map((x, k) => x - a[k])];
  const way = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const cut = way[1] > 0.6 * Math.hypot(...way) && Math.min(a[1], b[1], c[1]) > end - 0.022;
  const key = `${point(i).map((x) => Math.round(x * 1e5)).join()}${cut ? ' cut' : ''}`;
  if (!place.has(key)) { place.set(key, kept.length); kept.push(i); }
  return place.get(key);
});
const corners = Int16Array.from(kept.flatMap((i) => [0, 1, 2].map((k) => Math.round(at[i * 3 + k] * 1000 * 200))));
const triangles = Uint16Array.from(Array.from({ length: order.length / 3 }, (_, t) => [0, 1, 2].map((k) => now[t * 3 + k])).filter(([a, b, c]) => a !== b && b !== c && a !== c).flat());
const holds = Uint8Array.from(kept.flatMap((i) => [0, 1, 2, 3].map((k) => joints[i * 4 + k])));
const shares = Uint8Array.from(kept.flatMap((i) => [0, 1, 2, 3].map((k) => Math.round(weights[i * 4 + k] * 255))));
const text = (a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString('base64').match(/.{1,140}/g).map((l) => `  '${l}'`).join(' +\n');
const round = (v, k) => v.map((x) => Number(x.toFixed(k)));

const out = `/**
 * The right hand of the WebXR Input Profiles project (https://github.com/immersive-web/webxr-input-profiles, "generic-hand"), as
 * scripts/hand-mesh.mjs takes it from its model: its shape and its bones. In mm. Its licence:
 *
${fs.readFileSync(new URL('./hand-mesh-license.txt', import.meta.url), 'utf8').trim().split('\n').map((l) => ` * ${l}`.trimEnd()).join('\n')}
 */

/** Corners, x y z, in two-hundredths of a millimetre, as little-endian 16-bit numbers. */
export const CORNERS =
${text(corners)};
/** Which corners each triangle joins, as 16-bit numbers. */
export const TRIANGLES =
${text(triangles)};
/** Which four bones each corner goes with, and how much with each, of 255. */
export const HOLDS =
${text(holds)};
export const SHARES =
${text(shares)};
/** Each bone as it comes: where it starts (mm) and how it is turned (x, y, z, w). It runs along its own -z, with the palm on its -y side. */
export const JOINTS: [name: string, at: [number, number, number], turn: [number, number, number, number]][] = [
${bones.map((b) => `  ['${b.name}', [${round(b.translation.map((v) => v * 1000), 3).join(', ')}], [${round(b.rotation, 5).join(', ')}]],`).join('\n')}
];
`;
fs.writeFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'physics', 'handMesh.ts'), out);
console.log(`${kept.length} corners, ${triangles.length / 3} triangles, ${(out.length / 1024).toFixed(0)} KB`);
