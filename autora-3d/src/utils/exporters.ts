/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Doc } from '../core/doc';
import { cutCSV, cutFiles, cutList, type MakeOptions } from '../project/making';
import { make3mf } from '../project/threemf';
import { Body3D } from '../types';
import { glbBytes, GlbOptions } from './glb';
import { objText, stlBytes } from './serialize';

const stamp = () => new Date().toISOString().slice(0, 10);

export const download = (data: BlobPart, filename: string, type: string) => {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
};

/** Returns false when there was nothing to export. */
export function exportSTL(bodies: Body3D[]): boolean {
  const data = stlBytes(bodies);
  if (!data) return false;
  download(data as BlobPart, `autora-3d-${stamp()}.stl`, 'model/stl');
  return true;
}

/** For printing: millimetres, each part an object of its own. */
export function export3MF(doc: Doc): boolean {
  if (!doc.bodies.some((b) => b.visible)) return false;
  download(make3mf(doc) as BlobPart, `autora-3d-${stamp()}.3mf`, 'model/3mf');
  return true;
}

/** What a laser, a knife or a saw cuts, at its true size. Says what did not fit; null when nothing is flat. */
export function exportCuts(doc: Doc, as: 'svg' | 'dxf', o: MakeOptions): { sheets: number; tooBig: string[] } | null {
  const made = cutFiles(doc, as, o);
  if (made) download(made.data as BlobPart, made.filename, made.mime);
  return made;
}

/** The cut list, for a spreadsheet. */
export function exportCutList(doc: Doc): boolean {
  const items = cutList(doc);
  if (items.length) download(cutCSV(items), `cut-list-${stamp()}.csv`, 'text/csv');
  return items.length > 0;
}

export function exportOBJ(bodies: Body3D[]): boolean {
  const data = objText(bodies);
  if (!data) return false;
  download(data, `autora-3d-${stamp()}.obj`, 'text/plain');
  return true;
}

/** A game-ready binary glTF: metres, Y-up, colours and materials kept. */
export function exportGLB(bodies: Body3D[], options?: GlbOptions): boolean {
  const data = glbBytes(bodies, options);
  if (!data) return false;
  download(data as BlobPart, `autora-3d-${stamp()}.glb`, 'model/gltf-binary');
  return true;
}

export function exportJSON(bodies: Body3D[]): void {
  download(JSON.stringify(bodies, null, 2), `autora-3d-${stamp()}.json`, 'application/json');
}
