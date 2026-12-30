/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * A picture of the model with no browser: the shapes' real triangles, drawn by a small software rasteriser (z-buffer,
 * flat shading from the face normal and a key light) and written as a PNG. It is what `--picture` uses on a headless
 * machine, where the window's WebGL cannot run. Not a beauty render: an honest picture of the geometry, for a report or
 * for checking a build changed what was meant.
 */
import type { Doc } from '../core/doc';
import { solidOf } from '../physics/solid';
import { planOf } from '../physics/plan';

export interface PictureOptions {
  width?: number;
  height?: number;
  /** Where the camera looks from: a direction from the model to the eye (x right, y away, z up). */
  from?: [number, number, number];
  /** Background, as 0xRRGGBB. */
  background?: number;
}

/** How much of itself glass shows over what is behind it. */
const GLASS = 0.18;

/** The named camera angles, as a direction from the model to the eye (x right, y away from the front, z up). */
export const PICTURE_VIEWS: Record<string, [number, number, number]> = {
  front: [0, -1, 0],
  back: [0, 1, 0],
  left: [-1, 0, 0],
  right: [1, 0, 0],
  top: [0, 0, 1],
  corner: [1, -1.4, 0.9],
};

const hex = (c: string): [number, number, number] => {
  const m = /^#?([0-9a-f]{6})$/i.exec(c.trim());
  if (!m) return [150, 160, 175];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

interface Tri {
  a: [number, number, number];
  b: [number, number, number];
  c: [number, number, number];
  color: [number, number, number];
  /** Glass: what is behind it shows. */
  clear: boolean;
}

/** Every visible shape's triangles, in model mm. */
function trianglesOf(doc: Doc): Tri[] {
  const out: Tri[] = [];
  const plan = planOf(doc);
  for (const body of doc.bodies) {
    if (!body.visible) continue;
    const s = solidOf(body);
    if (!s) continue;
    const col = hex(body.color ?? '#96a0af');
    for (let t = 0; t + 8 < s.soup.length; t += 9) {
      out.push({
        a: [s.soup[t], s.soup[t + 1], s.soup[t + 2]],
        b: [s.soup[t + 3], s.soup[t + 4], s.soup[t + 5]],
        c: [s.soup[t + 6], s.soup[t + 7], s.soup[t + 8]],
        color: col,
        clear: body.materialType === 'glass',
      });
    }
  }
  void plan;
  return out;
}

const norm = (v: [number, number, number]): [number, number, number] => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const cross = (a: [number, number, number], b: [number, number, number]): [number, number, number] => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: [number, number, number], b: [number, number, number]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Renders the model to RGBA pixels (width × height × 4). */
export function renderPixels(doc: Doc, opts: PictureOptions = {}): { width: number; height: number; pixels: Uint8Array } {
  const width = Math.max(16, Math.min(2048, Math.round(opts.width ?? 720)));
  const height = Math.max(16, Math.min(2048, Math.round(opts.height ?? 540)));
  const bg = opts.background ?? 0x0f172a;
  const bgc: [number, number, number] = [(bg >> 16) & 255, (bg >> 8) & 255, bg & 255];
  const pixels = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    pixels[i * 4] = bgc[0];
    pixels[i * 4 + 1] = bgc[1];
    pixels[i * 4 + 2] = bgc[2];
    pixels[i * 4 + 3] = 255;
  }
  const tris = trianglesOf(doc);
  if (!tris.length) return { width, height, pixels };

  // The view: an orthographic camera along `from`, right-handed with z up.
  const eye = norm(opts.from ?? [1, -1.4, 0.9]);
  const up: [number, number, number] = Math.abs(eye[2]) > 0.98 ? [0, 1, 0] : [0, 0, 1];
  const right = norm(cross(up, eye));
  const camUp = cross(eye, right);
  const light = norm([0.4, -0.6, 0.8]);

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const proj = tris.map((t) => {
    const pts = [t.a, t.b, t.c].map((p) => {
      const x = dot(p, right);
      const y = dot(p, camUp);
      const z = dot(p, eye);
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      return [x, y, z] as [number, number, number];
    });
    return { pts, clear: t.clear, color: t.color, normal: norm(cross([t.b[0] - t.a[0], t.b[1] - t.a[1], t.b[2] - t.a[2]], [t.c[0] - t.a[0], t.c[1] - t.a[1], t.c[2] - t.a[2]])) };
  });

  const spanX = Math.max(1e-6, maxX - minX);
  const spanY = Math.max(1e-6, maxY - minY);
  const margin = 0.06;
  const scale = Math.min((width * (1 - 2 * margin)) / spanX, (height * (1 - 2 * margin)) / spanY);
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const sx = (x: number) => (x - cx) * scale + width / 2;
  const sy = (y: number) => height / 2 - (y - cy) * scale;

  const zbuf = new Float32Array(width * height).fill(-Infinity);
  // Glass goes over the finished picture, its nearest face alone, so that what it covers is still seen.
  const zglass = new Float32Array(width * height).fill(-Infinity);
  const glass = new Uint8Array(width * height * 3);

  for (const t of [...proj.filter((x) => !x.clear), ...proj.filter((x) => x.clear)]) {
    const p0 = t.pts[0], p1 = t.pts[1], p2 = t.pts[2];
    const x0 = sx(p0[0]), y0 = sy(p0[1]);
    const x1 = sx(p1[0]), y1 = sy(p1[1]);
    const x2 = sx(p2[0]), y2 = sy(p2[1]);
    const area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
    if (Math.abs(area) < 1e-9) continue;
    // Two-sided shading: the face's normal turned to the eye.
    let n = t.normal;
    if (dot(n, eye) < 0) n = [-n[0], -n[1], -n[2]];
    const lit = 0.32 + 0.68 * Math.max(0, dot(n, light));
    const r = Math.min(255, Math.round(t.color[0] * lit));
    const g = Math.min(255, Math.round(t.color[1] * lit));
    const b = Math.min(255, Math.round(t.color[2] * lit));
    const minPX = Math.max(0, Math.floor(Math.min(x0, x1, x2)));
    const maxPX = Math.min(width - 1, Math.ceil(Math.max(x0, x1, x2)));
    const minPY = Math.max(0, Math.floor(Math.min(y0, y1, y2)));
    const maxPY = Math.min(height - 1, Math.ceil(Math.max(y0, y1, y2)));
    for (let py = minPY; py <= maxPY; py++) {
      for (let px = minPX; px <= maxPX; px++) {
        const fx = px + 0.5, fy = py + 0.5;
        const w0 = ((x1 - fx) * (y2 - fy) - (x2 - fx) * (y1 - fy)) / area;
        const w1 = ((x2 - fx) * (y0 - fy) - (x0 - fx) * (y2 - fy)) / area;
        const w2 = 1 - w0 - w1;
        if (w0 < -1e-6 || w1 < -1e-6 || w2 < -1e-6) continue;
        const z = w0 * p0[2] + w1 * p1[2] + w2 * p2[2];
        const at = py * width + px;
        if (z <= zbuf[at]) continue;
        if (t.clear) {
          if (z <= zglass[at]) continue;
          zglass[at] = z;
          glass.set([r, g, b], at * 3);
          continue;
        }
        zbuf[at] = z;
        pixels[at * 4] = r;
        pixels[at * 4 + 1] = g;
        pixels[at * 4 + 2] = b;
        pixels[at * 4 + 3] = 255;
      }
    }
  }
  for (let at = 0; at < zglass.length; at++) {
    if (zglass[at] === -Infinity) continue;
    for (let k = 0; k < 3; k++) pixels[at * 4 + k] = Math.round(pixels[at * 4 + k] * (1 - GLASS) + glass[at * 3 + k] * GLASS);
  }
  return { width, height, pixels };
}

// ---- PNG, written with stored (uncompressed) deflate blocks so it needs no library -------------------------------------------

let CRC: Uint32Array | null = null;
function crc32(data: Uint8Array): number {
  if (!CRC) {
    CRC = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      CRC[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC[(c ^ data[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function adler32(data: Uint8Array): number {
  let a = 1, b = 0;
  for (let i = 0; i < data.length; i++) {
    a = (a + data[i]) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}

/** Raw image bytes (each row prefixed by its filter byte 0) wrapped in zlib with stored blocks. */
function zlibStore(raw: Uint8Array): Uint8Array {
  const blocks: number[] = [0x78, 0x01];
  const max = 65535;
  for (let at = 0; at < raw.length; at += max) {
    const chunk = raw.subarray(at, Math.min(raw.length, at + max));
    const last = at + max >= raw.length ? 1 : 0;
    blocks.push(last, chunk.length & 255, (chunk.length >> 8) & 255, ~chunk.length & 255, (~chunk.length >> 8) & 255);
    for (let i = 0; i < chunk.length; i++) blocks.push(chunk[i]);
  }
  const a = adler32(raw);
  blocks.push((a >>> 24) & 255, (a >>> 16) & 255, (a >>> 8) & 255, a & 255);
  return new Uint8Array(blocks);
}

/** A PNG of the model. */
export function makePNG(doc: Doc, opts: PictureOptions = {}): Uint8Array {
  const { width, height, pixels } = renderPixels(doc, opts);
  const raw = new Uint8Array(height * (width * 4 + 1));
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0;
    raw.set(pixels.subarray(y * width * 4, (y + 1) * width * 4), y * (width * 4 + 1) + 1);
  }
  const idat = zlibStore(raw);
  const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const chunk = (type: string, data: Uint8Array) => {
    const name = new TextEncoder().encode(type);
    const body = new Uint8Array(name.length + data.length);
    body.set(name, 0);
    body.set(data, name.length);
    return new Uint8Array([...u32(data.length), ...body, ...u32(crc32(body))]);
  };
  const ihdr = new Uint8Array([...u32(width), ...u32(height), 8, 6, 0, 0, 0]);
  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const parts = [sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', new Uint8Array(0))];
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
