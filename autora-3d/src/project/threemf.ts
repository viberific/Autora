/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Doc } from '../core/doc';
import { planOf } from '../physics/plan';
import { solidOf, type V3 } from '../physics/solid';
import { DesignError } from './design';

/** A part laid out on a print bed. */
export interface PlateItem {
  part: string;
  /** Where its footprint sits on the bed, mm from the front-left corner. */
  at: [number, number];
  size: [number, number, number];
  fits: boolean;
}

export interface BedReport {
  bed: [number, number, number];
  plates: { plate: number; items: PlateItem[] }[];
  fits: string[];
  tooBig: string[];
}

/** The box a part fills, in its own numbers (mm). */
function partBox(doc: Doc, plan: ReturnType<typeof planOf>, name: string): { min: V3; max: V3 } | null {
  const dp = doc.design?.parts.find((p) => p.name === name);
  const ids = dp ? dp.shapes : doc.groups.find((g) => g.name === name || g.id === name)?.bodyIds ?? doc.bodies.filter((b) => b.name === name || b.id === name).map((b) => b.id);
  const min: V3 = [Infinity, Infinity, Infinity];
  const max: V3 = [-Infinity, -Infinity, -Infinity];
  let any = false;
  for (const id of ids) {
    const b = doc.bodies.find((x) => x.id === id);
    if (!b) continue;
    const s = solidOf(b);
    if (!s) continue;
    any = true;
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k], s.box.min[k]);
      max[k] = Math.max(max[k], s.box.max[k]);
    }
  }
  return any ? { min, max } : null;
}

/** Lays the parts that are printed out on a bed, side by side, wrapping to a new plate when one is full. */
export function layOut(doc: Doc, bed: [number, number, number] = [220, 220, 250], gap = 8): BedReport {
  const plan = planOf(doc);
  const printed = (doc.design?.parts ?? []).filter((p) => !p.bought && (p.madeBy ?? ['print']).includes('print'));
  const plates: BedReport['plates'] = [];
  const fits: string[] = [];
  const tooBig: string[] = [];
  let plate = 1;
  let items: PlateItem[] = [];
  let [x, y, rowDepth] = [gap, gap, 0];
  for (const p of printed) {
    const box = partBox(doc, plan, p.name);
    if (!box) continue;
    const size: [number, number, number] = [box.max[0] - box.min[0], box.max[1] - box.min[1], box.max[2] - box.min[2]];
    const ok = size[0] <= bed[0] - gap * 2 && size[1] <= bed[1] - gap * 2 && size[2] <= bed[2];
    if (!ok) {
      tooBig.push(`${p.name} (${size.map((v) => Number(v.toFixed(1))).join(' x ')} mm) does not fit the bed`);
      items.push({ part: p.name, at: [0, 0], size, fits: false });
      continue;
    }
    fits.push(`${p.name} (${size.map((v) => Number(v.toFixed(1))).join(' x ')} mm) fits`);
    if (x + size[0] + gap > bed[0]) {
      x = gap;
      y += rowDepth + gap;
      rowDepth = 0;
    }
    if (y + size[1] + gap > bed[1]) {
      plates.push({ plate, items });
      plate++;
      items = [];
      x = gap;
      y = gap;
      rowDepth = 0;
    }
    items.push({ part: p.name, at: [Number(x.toFixed(2)), Number(y.toFixed(2))], size, fits: true });
    x += size[0] + gap;
    rowDepth = Math.max(rowDepth, size[1]);
  }
  if (items.length) plates.push({ plate, items });
  return { bed, plates, fits, tooBig };
}

/** A store-only zip: no dependency, works the same in Node and in a browser. */
export function zip(entries: { name: string; data: Uint8Array }[]): Uint8Array {
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  const u16 = (n: number) => [n & 255, (n >> 8) & 255];
  const u32 = (n: number) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255];
  for (const e of entries) {
    const name = enc.encode(e.name);
    const crc = crc32(e.data);
    const local = new Uint8Array([
      ...u32(0x04034b50), ...u16(20), ...u16(0), ...u16(0), ...u16(0), ...u16(0),
      ...u32(crc), ...u32(e.data.length), ...u32(e.data.length),
      ...u16(name.length), ...u16(0),
      ...name,
    ]);
    chunks.push(local, e.data);
    central.push(new Uint8Array([
      ...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0), ...u16(0), ...u16(0), ...u16(0),
      ...u32(crc), ...u32(e.data.length), ...u32(e.data.length),
      ...u16(name.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0),
      ...u32(offset), ...name,
    ]));
    offset += local.length + e.data.length;
  }
  const cdStart = offset;
  let cdSize = 0;
  for (const c of central) { chunks.push(c); cdSize += c.length; }
  chunks.push(new Uint8Array([
    ...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(entries.length), ...u16(entries.length),
    ...u32(cdSize), ...u32(cdStart), ...u16(0),
  ]));
  const total = chunks.reduce((n, c) => n + c.length, 0);
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}

let CRC_TABLE: Uint32Array | null = null;
function crc32(data: Uint8Array): number {
  if (!CRC_TABLE) {
    CRC_TABLE = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      CRC_TABLE[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** A 3MF of the model: every visible shape as a mesh, in millimetres, Z up, one object per part. */
export function make3mf(doc: Doc, title = 'Autora 3D model'): Uint8Array {
  const plan = planOf(doc);
  const groups = new Map<string, typeof doc.bodies>();
  const loose: typeof doc.bodies = [];
  for (const b of doc.bodies) {
    if (!b.visible || !solidOf(b)) continue;
    const part = doc.design?.parts.find((p) => p.shapes.includes(b.id));
    if (part) {
      if (!groups.has(part.name)) groups.set(part.name, []);
      groups.get(part.name)!.push(b);
    } else loose.push(b);
  }
  const objects: string[] = [];
  const items: string[] = [];
  let id = 1;
  const addObject = (name: string, bodies: typeof doc.bodies) => {
    const verts: string[] = [];
    const tris: string[] = [];
    for (const b of bodies) {
      const s = solidOf(b);
      if (!s) continue;
      const soup = s.soup;
      // Corners that meet are one corner: a slicer takes sides that share none for a shape full of holes.
      const known = new Map<string, number>();
      const corner = (i: number) => {
        const v = `<vertex x="${soup[i].toFixed(4)}" y="${soup[i + 1].toFixed(4)}" z="${soup[i + 2].toFixed(4)}"/>`;
        let n = known.get(v);
        if (n === undefined) { known.set(v, (n = verts.length)); verts.push(v); }
        return n;
      };
      for (let i = 0; i + 8 < soup.length; i += 9) {
        const [p, q, r] = [corner(i), corner(i + 3), corner(i + 6)];
        if (p !== q && q !== r && r !== p) tris.push(`<triangle v1="${p}" v2="${q}" v3="${r}"/>`);
      }
    }
    if (!tris.length) return;
    objects.push(`<object id="${id}" type="model" name="${esc(name)}"><mesh><vertices>${verts.join('')}</vertices><triangles>${tris.join('')}</triangles></mesh></object>`);
    items.push(`<item objectid="${id}"/>`);
    id++;
  };
  for (const [name, bodies] of groups) addObject(name, bodies);
  for (const b of loose) addObject(b.name, [b]);
  if (!objects.length) throw new DesignError('There is nothing visible to export.');

  const model = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
<title>${esc(title)}</title>
<resources>${objects.join('')}</resources>
<build>${items.join('')}</build>
</model>`;
  const contentTypes = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>
</Types>`;
  const rels = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>
</Relationships>`;
  const enc = new TextEncoder();
  return zip([
    { name: '[Content_Types].xml', data: enc.encode(contentTypes) },
    { name: '_rels/.rels', data: enc.encode(rels) },
    { name: '3D/3dmodel.model', data: enc.encode(model) },
  ]);
}

export function bedText(r: BedReport): string[] {
  const out = [`Print bed ${r.bed.join(' x ')} mm: ${r.plates.length} plate${r.plates.length > 1 ? 's' : ''}`];
  for (const p of r.plates) {
    out.push(`  Plate ${p.plate}: ${p.items.map((i) => `${i.part} at (${i.at[0]}, ${i.at[1]})`).join(', ')}`);
  }
  for (const f of r.fits) out.push(`  fits: ${f}`);
  for (const t of r.tooBig) out.push(`  DOES NOT FIT: ${t}`);
  return out;
}
