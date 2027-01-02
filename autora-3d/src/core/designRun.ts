/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { MakeOptions } from '../project/making';
import { DesignKept, type Aside, answer, asDesign, bringDrawing, comment, commentsOf, differences, filesOf, goBackTo, programsOf, runDesign, saveAs, scenesIn, testsIn, titleOf, versionsOf, writeDesign, type RunKind } from '../project/desk';
import { calculate } from '../calc';
import { EXAMPLES, exampleFiles } from '../project/examples';
import type { DesignState } from '../types';
import type { Doc } from './doc';
import { AgentError } from './errors';

const KINDS: RunKind[] = ['plan', 'electronics', 'review', 'checks', 'tests', 'scenes', 'build', 'make'];

/** The sheet, the length and the cut somebody gave to make it from. */
export function stockOf(a: { sheet?: unknown; length?: unknown; cut?: unknown }): MakeOptions {
  const size = (v: unknown, what: string, least = 1) => {
    if (typeof v !== 'number' || !Number.isFinite(v) || v < least) throw new AgentError(`${what} must be a size in mm.`);
    return v;
  };
  return {
    ...(Array.isArray(a.sheet) ? { sheet: [size(a.sheet[0], 'Each side of the sheet'), size(a.sheet[1], 'Each side of the sheet')] as [number, number] } : {}),
    ...(a.length !== undefined ? { length: size(a.length, 'length') } : {}),
    ...(a.cut !== undefined ? { cut: size(a.cut, 'cut', 0) } : {}),
  };
}
const said = (v: unknown, what: string): string => {
  if (typeof v !== 'string' || !v.trim()) throw new AgentError(`Say ${what}.`);
  return v.trim();
};

/** What each window's last design_set sent and could not use, until it is put right (or the window goes). */
const ASIDE = new WeakMap<object, Aside>();

/** Forgets what is waiting: the model is another one now. */
export const dropWaiting = (owner: object) => void ASIDE.delete(owner);

/** What is waiting, to go along to another thread and back (engine.ts). */
export const waitingOf = (owner: object): Aside | undefined => ASIDE.get(owner);
export const keepWaiting = (owner: object, aside: Aside) => void ASIDE.set(owner, aside);

/** One `design_*` tool against `doc`. Gives the model back when it changed. */
export async function runDesignTool(doc: Doc, name: string, a: Record<string, any>, owner: object = {}): Promise<{ doc: Doc; result: unknown }> {
  const same = (result: unknown) => ({ doc, result });
  switch (name) {
    case 'design_get': {
      if (a.example !== undefined) return same({ example: a.example, about: EXAMPLES[String(a.example)]?.about, files: exampleFiles(String(a.example)) });
      const waits = ASIDE.get(owner)?.given;
      // The first design there is did not compile: there is no model to write out yet, and what was sent is still to be had.
      const d: Pick<DesignState, 'files' | 'parts' | 'joints' | 'params'> = waits && !doc.bodies.length && !doc.design ? { files: {}, parts: [], joints: {}, params: {} } : asDesign(doc).design!;
      if (a.file !== undefined) {
        const made = d.files['electronics.json'] !== undefined && /\.(ino|py)$/.test(String(a.file)) ? programsOf(doc) : {};
        const text = d.files[String(a.file)] ?? made[String(a.file)];
        const sent = waits?.[String(a.file)];
        if (sent != null) return same({ file: a.file, ...(text === undefined ? {} : { text }), sent: typeof sent === 'string' ? sent : JSON.stringify(sent, null, 1), note: '"sent" is what you wrote last. It is not in the model yet: that design_set had something wrong in it.' });
        if (text === undefined) throw new AgentError(`No file "${String(a.file)}".`, `Files: ${[...Object.keys(d.files), ...Object.keys(made)].join(', ')}`);
        if (made[String(a.file)]) return same({ file: a.file, text, note: 'Written from electronics.json for the real board. Save it as a file for the person; change electronics.json to change it.' });
        return same({ file: a.file, text });
      }
      return same({
        ...(waits ? { waiting: Object.keys(waits), note: 'What is waiting was sent and had something wrong in it, so it is not in the model yet.' } : {}),
        files: Object.keys(d.files).filter((f) => !f.startsWith('versions/')),
        ...(d.files['electronics.json'] !== undefined ? { programs: Object.keys(programsOf(doc)) } : {}),
        parts: d.parts.map((p) => ({ name: p.name, file: p.file, shapes: p.shapes, ...(p.material ? { material: p.material } : {}), ...(p.checks?.length ? { checks: p.checks } : {}) })),
        joints: Object.keys(d.joints),
        params: d.params,
        tests: testsIn(d.files).map((f) => ({ file: f, title: titleOf(d.files, f) })),
        scenes: scenesIn(d.files).map((f) => ({ file: f, title: titleOf(d.files, f) })),
        versions: versionsOf(doc).map((v) => v.name),
        openComments: commentsOf(doc).filter((c) => !c.resolved).length,
      });
    }
    case 'design_set': {
      if (!a.files || typeof a.files !== 'object' || Array.isArray(a.files) || !Object.keys(a.files).length) throw new AgentError('files must be an object of file names and what each holds.');
      try {
        const { doc: made, report } = writeDesign(doc, a.files as Record<string, unknown>, a.replace === true, ASIDE.get(owner));
        ASIDE.delete(owner);
        return { doc: made, result: report };
      } catch (e) {
        if (e instanceof DesignKept) ASIDE.set(owner, e.aside);
        throw e;
      }
    }
    case 'design_run': {
      const what = a.what === undefined ? (['plan', 'electronics', 'review', 'checks', 'tests', 'scenes'] as RunKind[]) : (Array.isArray(a.what) ? a.what : [a.what]);
      const bad = what.find((w: unknown) => !KINDS.includes(w as RunKind));
      if (bad !== undefined || !what.length) throw new AgentError(`what must be some of ${KINDS.join(', ')}.`);
      if (a.bed !== undefined && !(Array.isArray(a.bed) && a.bed.length === 3 && a.bed.every((v: unknown) => typeof v === 'number' && v > 0))) throw new AgentError('bed must be three sizes in mm.');
      const ran = await runDesign(doc, what, typeof a.only === 'string' ? a.only : undefined, a.bed, stockOf(a));
      if (!ran.length) return same({ ran: [], note: typeof a.only === 'string' ? `Nothing saved has "${a.only}" in its name.` : 'The design has none of these yet. Write them with design_set.' });
      return same({ passed: `${ran.filter((r) => r.pass).length} of ${ran.filter((r) => r.pass !== null).length}`, ran });
    }
    case 'design_calculate':
      return same(calculate(a.what, a.with));
    case 'design_versions':
      if (a.do === 'list') return same({ versions: versionsOf(doc) });
      if (a.do === 'save') {
        const next = saveAs(doc, said(a.name, 'what to call the version (name)'), typeof a.note === 'string' ? a.note : undefined);
        return { doc: next, result: { saved: versionsOf(next)[0] } };
      }
      if (a.do === 'compare') return same({ differences: differences(doc, said(a.name, 'which version (name)'), typeof a.with === 'string' ? a.with : undefined) });
      if (a.do === 'restore') {
        ASIDE.delete(owner);
        const next = goBackTo(doc, said(a.name, 'which version (name)'));
        return { doc: next, result: { restored: a.name, shapes: next.bodies.length } };
      }
      throw new AgentError('do must be list, save, compare or restore.');
    case 'design_comments':
      if (a.do === 'list') return same({ comments: commentsOf(doc) });
      if (a.do === 'add') {
        const out = comment(doc, said(a.text, 'what should change there (text)'), a.at, { part: typeof a.part === 'string' ? a.part : undefined, author: 'agent' });
        return { doc: out.doc, result: { comment: out.comment } };
      }
      if (a.do === 'resolve') {
        const next = answer(doc, said(a.id, 'which comment (id)'), typeof a.text === 'string' ? a.text : undefined);
        return { doc: next, result: { comment: commentsOf(next).find((c) => c.id === a.id) } };
      }
      throw new AgentError('do must be list, add or resolve.');
    case 'design_drawing': {
      if (typeof a.text !== 'string') throw new AgentError('The drawing could not be read here.', 'Give file: an artifact id or a path.');
      const height = a.height === undefined ? 6 : Number(a.height);
      const out = bringDrawing(doc, String(a.file ?? 'drawing.dxf'), a.text, height, typeof a.name === 'string' ? a.name : undefined);
      return { doc: out.doc, result: { part: out.part, drawing: out.lines, files: Object.keys(filesOf(out.doc)).length } };
    }
    default:
      throw new AgentError(`Unknown tool "${name}".`);
  }
}
