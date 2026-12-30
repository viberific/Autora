/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Named versions of a design: saved snapshots of the design's own files, kept in the project beside them, so a model can be
 * brought back to how it was and two versions compared. Nothing here touches the compiled model: a version is the text it
 * was written as (design.json, parts, assembly), which is what makes it small, readable and diffable.
 */
import { COMMENTS_FILE } from './comments';
import { DesignError, type Files } from './design';

export interface VersionEntry {
  name: string;
  savedAt: string;
  note?: string;
  parts: number;
  shapes: number;
  joints: number;
  params: Record<string, number>;
}

export interface VersionIndex {
  format: string;
  versions: VersionEntry[];
}

export const VERSIONS_FILE = 'versions.json';
const VDIR = 'versions';
const FORMAT = 'autora-3d/1';

/** What is kept beside the design and is no part of a version: the versions themselves, saved results, and notes left on the model. */
const apart = (k: string) => k === VERSIONS_FILE || k === COMMENTS_FILE || k.startsWith(`${VDIR}/`) || k.endsWith('.stress.json');

const slug = (name: string) =>
  name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/** The design's own files: everything except the version store, comments and saved results. */
export function designFiles(files: Files): Files {
  const out: Files = {};
  for (const [k, v] of Object.entries(files)) {
    if (apart(k)) continue;
    out[k] = v;
  }
  return out;
}

export function readIndex(files: Files): VersionIndex {
  const raw = files[VERSIONS_FILE];
  if (!raw) return { format: FORMAT, versions: [] };
  try {
    const j = JSON.parse(raw) as VersionIndex;
    return { format: FORMAT, versions: Array.isArray(j.versions) ? j.versions : [] };
  } catch {
    throw new DesignError(`${VERSIONS_FILE} is not valid JSON.`);
  }
}

/** A short account of what a design holds, for the version list. */
export function summarize(files: Files): Omit<VersionEntry, 'name' | 'savedAt' | 'note'> {
  let design: Record<string, unknown> = {};
  try {
    design = files['design.json'] ? (JSON.parse(files['design.json']) as Record<string, unknown>) : {};
  } catch {
    design = {};
  }
  // Which parts there are is the assembly's to say: each `use` is one.
  const asmPath = typeof design.assembly === 'string' ? design.assembly : 'main.asm.json';
  let asm: { use?: { part?: string }[]; joints?: unknown[] } = {};
  try {
    asm = files[asmPath] ? (JSON.parse(files[asmPath]) as typeof asm) : {};
  } catch {
    asm = {};
  }
  const parts = Array.isArray(asm.use) ? asm.use : [];
  let shapes = 0;
  for (const p of parts) {
    const f = p.part ? files[p.part] : undefined;
    if (!f) continue;
    try {
      const j = JSON.parse(f) as { shapes?: unknown[]; bodies?: unknown[] };
      shapes += (j.shapes?.length ?? 0) + (j.bodies?.length ?? 0);
    } catch {
      /* a part that does not parse is counted as none */
    }
  }
  const joints = asm.joints?.length ?? 0;
  const params: Record<string, number> = {};
  const rawParams = design.params && typeof design.params === 'object' ? (design.params as Record<string, unknown>) : {};
  for (const [k, v] of Object.entries(rawParams)) {
    const val = v && typeof v === 'object' ? (v as { value?: unknown }).value : v;
    if (typeof val === 'number') params[k] = val;
  }
  return { parts: parts.length, shapes, joints, params };
}

/** Saves the design as it is now under a name. Saving the same name again replaces that version. */
export function saveVersion(files: Files, name: string, note?: string): Files {
  const clean = name.trim();
  if (!clean) throw new DesignError('A version needs a name.');
  const key = slug(clean);
  if (!key) throw new DesignError(`"${name}" has no letters or digits to name a version by.`);
  const index = readIndex(files);
  const snapshot = designFiles(files);
  const entry: VersionEntry = { name: clean, savedAt: new Date().toISOString(), ...(note ? { note } : {}), ...summarize(snapshot) };
  const versions = [entry, ...index.versions.filter((v) => slug(v.name) !== key)];
  const out: Files = { ...files, [VERSIONS_FILE]: JSON.stringify({ format: FORMAT, versions }, null, 1) };
  // One file per version, holding the design's files as they were.
  out[`${VDIR}/${key}.json`] = JSON.stringify({ name: clean, savedAt: entry.savedAt, ...(note ? { note } : {}), files: snapshot }, null, 1);
  return out;
}

export function listVersions(files: Files): VersionEntry[] {
  return readIndex(files).versions;
}

/** The design's files as they were when that version was saved. */
export function versionFiles(files: Files, name: string): Files {
  const key = slug(name);
  const raw = files[`${VDIR}/${key}.json`];
  if (!raw) {
    const have = listVersions(files).map((v) => v.name);
    throw new DesignError(`No version called "${name}".`, have.length ? `Versions: ${have.join(', ')}` : 'Save one first.');
  }
  const j = JSON.parse(raw) as { files?: Files };
  if (!j.files || typeof j.files !== 'object') throw new DesignError(`Version "${name}" has no files in it.`);
  return j.files;
}

/** Puts a saved version's design files back, keeping the version store, comments and any results. */
export function restoreVersion(files: Files, name: string): Files {
  const snap = versionFiles(files, name);
  const keep: Files = {};
  for (const [k, v] of Object.entries(files)) {
    if (apart(k)) keep[k] = v;
  }
  return { ...snap, ...keep };
}

/** What changed between two JSON values, as lines. */
function diffJson(a: unknown, b: unknown, path: string, out: string[]): void {
  if (a === b) return;
  const both = a && b && typeof a === 'object' && typeof b === 'object';
  if (!both) {
    out.push(`${path}: ${JSON.stringify(a) ?? 'nothing'} -> ${JSON.stringify(b) ?? 'nothing'}`);
    return;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    const named = (x: unknown[]) => x.length > 0 && x.every((v) => v && typeof v === 'object' && typeof (v as { name?: unknown }).name === 'string');
    if (named(a) && named(b)) {
      const an = new Map(a.map((v) => [(v as { name: string }).name, v]));
      const bn = new Map(b.map((v) => [(v as { name: string }).name, v]));
      for (const [k, v] of an) {
        if (!bn.has(k)) out.push(`${path}[${k}]: removed`);
        else diffJson(v, bn.get(k), `${path}[${k}]`, out);
      }
      for (const [k] of bn) if (!an.has(k)) out.push(`${path}[${k}]: added`);
      return;
    }
    const n = Math.max(a.length, b.length);
    for (let i = 0; i < n; i++) {
      if (i >= a.length) out.push(`${path}[${i}]: added`);
      else if (i >= b.length) out.push(`${path}[${i}]: removed`);
      else diffJson(a[i], b[i], `${path}[${i}]`, out);
    }
    return;
  }
  const ao = a as Record<string, unknown>;
  const bo = b as Record<string, unknown>;
  for (const k of new Set([...Object.keys(ao), ...Object.keys(bo)])) {
    if (!(k in ao)) out.push(`${path}.${k}: added (${JSON.stringify(bo[k])})`);
    else if (!(k in bo)) out.push(`${path}.${k}: removed`);
    else diffJson(ao[k], bo[k], `${path}.${k}`, out);
  }
}

export interface VersionDiff {
  a: string;
  b: string;
  /** Files added, removed or changed, by path. */
  changed: { file: string; kind: 'added' | 'removed' | 'changed'; lines: string[] }[];
  same: boolean;
}

/** What is different between two saved versions (or one version and the design as it is now, with b = null). */
export function compareVersions(files: Files, a: string, b: string | null): VersionDiff {
  const fa = versionFiles(files, a);
  const fb = b === null ? designFiles(files) : versionFiles(files, b);
  const changed: VersionDiff['changed'] = [];
  for (const k of new Set([...Object.keys(fa), ...Object.keys(fb)])) {
    if (!(k in fa)) {
      changed.push({ file: k, kind: 'added', lines: [] });
      continue;
    }
    if (!(k in fb)) {
      changed.push({ file: k, kind: 'removed', lines: [] });
      continue;
    }
    if (fa[k] === fb[k]) continue;
    const lines: string[] = [];
    try {
      diffJson(JSON.parse(fa[k]), JSON.parse(fb[k]), k.replace(/\.json$/, ''), lines);
    } catch {
      lines.push('text changed');
    }
    changed.push({ file: k, kind: 'changed', lines: lines.length ? lines : ['text changed'] });
  }
  return { a, b: b ?? 'now', changed, same: changed.length === 0 };
}

export function versionsText(entries: VersionEntry[]): string[] {
  if (!entries.length) return ['  No versions saved yet. Save one with --version-save <name>.'];
  return entries.map((v) => `  ${v.name} — ${v.savedAt.slice(0, 16).replace('T', ' ')} · ${v.parts} parts, ${v.shapes} shapes, ${v.joints} joints${v.note ? ` · ${v.note}` : ''}`);
}

export function diffText(d: VersionDiff): string[] {
  if (d.same) return [`  ${d.a} and ${d.b} are the same.`];
  const out: string[] = [`  ${d.a} -> ${d.b}`];
  for (const c of d.changed) {
    out.push(`  ${c.kind === 'changed' ? '~' : c.kind === 'added' ? '+' : '-'} ${c.file}${c.kind === 'changed' ? '' : ` (${c.kind})`}`);
    for (const l of c.lines.slice(0, 40)) out.push(`      ${l}`);
    if (c.lines.length > 40) out.push(`      … ${c.lines.length - 40} more`);
  }
  return out;
}
