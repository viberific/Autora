/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * The model's picture (picture.ts) as a PNG file, with no library: packed by Node's own zlib where there is one (the server,
 * the command line), and written unpacked in a browser. Each row is told as its difference from the one above or beside it,
 * which packs an even surface to almost nothing.
 */
import type { Doc } from '../core/doc';
import { renderPixels, type PictureOptions } from './picture';

export { PICTURE_VIEWS, renderPixels, type PictureOptions } from './picture';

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

type Zlib = { deflateSync(data: Uint8Array, options: { level: number }): Uint8Array };
function zlib(raw: Uint8Array): Uint8Array {
  const node = (globalThis as { process?: { getBuiltinModule?: (name: string) => unknown } }).process?.getBuiltinModule?.('zlib') as Zlib | undefined;
  return node ? node.deflateSync(raw, { level: 6 }) : zlibStore(raw);
}

/** The colours row by row, each row as whichever is least: its difference from the spot before, or from the row above. */
function filtered(width: number, height: number, pixels: Uint8Array): Uint8Array {
  const row = width * 3;
  const out = new Uint8Array(height * (row + 1));
  const [beside, above] = [new Uint8Array(row), new Uint8Array(row)];
  const small = (v: number) => (v < 128 ? v : 256 - v);
  for (let y = 0; y < height; y++) {
    let [a, b] = [0, 0];
    for (let x = 0; x < width; x++) for (let k = 0; k < 3; k++) {
      const [at, to] = [(y * width + x) * 4 + k, x * 3 + k];
      beside[to] = pixels[at] - (x ? pixels[at - 4] : 0);
      above[to] = pixels[at] - (y ? pixels[at - width * 4] : 0);
      a += small(beside[to]);
      b += small(above[to]);
    }
    out[y * (row + 1)] = a <= b ? 1 : 2;
    out.set(a <= b ? beside : above, y * (row + 1) + 1);
  }
  return out;
}

/** A PNG of the model. */
export function makePNG(doc: Doc, opts: PictureOptions = {}): Uint8Array {
  const { width, height, pixels } = renderPixels(doc, opts);
  const idat = zlib(filtered(width, height, pixels));
  const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const chunk = (type: string, data: Uint8Array) => {
    const name = new TextEncoder().encode(type);
    const body = new Uint8Array(name.length + data.length);
    body.set(name, 0);
    body.set(data, name.length);
    return new Uint8Array([...u32(data.length), ...body, ...u32(crc32(body))]);
  };
  const ihdr = new Uint8Array([...u32(width), ...u32(height), 8, 2, 0, 0, 0]);
  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const parts = [sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', new Uint8Array(0))];
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
