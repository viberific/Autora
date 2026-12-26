/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Doc } from '../core/doc';
import { planOf } from '../physics/plan';
import { solidOf, type V3 } from '../physics/solid';
import { gapBetween, overlapVolume } from '../utils/manifoldBoolean';
import { DesignError } from './design';
import { partNamed } from './scene';

/** One check from a design file, worked out. */
export interface CheckResult {
  part: string;
  line: string;
  pass: boolean;
  got: string;
}

const num = (text: string, what: string): number => {
  const m = text.match(/-?\d+(\.\d+)?/);
  if (!m) throw new DesignError(`${what} needs a number: "${text}".`);
  return Number(m[0]);
};

/** How thin the thinnest place of a part is, about: the least of its box sides that the part fills, mm. */
function thinnest(doc: Doc, part: number, plan: ReturnType<typeof planOf>): number {
  const bodies = doc.bodies.filter((b) => plan.partOf.get(b.id) === part);
  let least = Infinity;
  for (const b of bodies) {
    const s = solidOf(b);
    if (!s) continue;
    const sides = [0, 1, 2].map((k) => s.box.max[k] - s.box.min[k]);
    // A flat plate's thickness is its shortest side; a bar's is its shortest side too.
    least = Math.min(least, Math.min(...sides));
  }
  return least;
}

/** Runs every check a design's parts declare: min_wall, fits, no_collisions. */
export function runChecks(doc: Doc): CheckResult[] {
  const plan = planOf(doc);
  const out: CheckResult[] = [];
  const parts = doc.design?.parts ?? [];
  for (const p of parts) {
    for (const line of p.checks ?? []) {
      const text = line.trim();
      const index = partNamed(doc, plan, p.name);
      if (index === null) {
        out.push({ part: p.name, line: text, pass: false, got: 'the part is not in the model' });
        continue;
      }
      if (text.startsWith('min_wall')) {
        const need = num(text, `${p.name}: min_wall`);
        const got = thinnest(doc, index, plan);
        out.push({ part: p.name, line: text, pass: got >= need - 1e-6, got: `${Number(got.toFixed(2))} mm` });
      } else if (text.startsWith('fits')) {
        const dims = (text.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
        if (dims.length < 3) {
          out.push({ part: p.name, line: text, pass: false, got: 'fits needs three sizes: fits(x, y, z)' });
          continue;
        }
        const bodies = doc.bodies.filter((b) => plan.partOf.get(b.id) === index);
        const box = { min: [Infinity, Infinity, Infinity] as V3, max: [-Infinity, -Infinity, -Infinity] as V3 };
        for (const b of bodies) {
          const s = solidOf(b);
          if (!s) continue;
          for (let k = 0; k < 3; k++) {
            box.min[k] = Math.min(box.min[k], s.box.min[k]);
            box.max[k] = Math.max(box.max[k], s.box.max[k]);
          }
        }
        const size = [0, 1, 2].map((k) => box.max[k] - box.min[k]);
        const ok = size.every((v, k) => v <= dims[k] + 1e-6);
        out.push({ part: p.name, line: text, pass: ok, got: `${size.map((v) => Number(v.toFixed(1))).join(' x ')} mm` });
      } else if (text.startsWith('no_collisions')) {
        const m = text.match(/sweep:\s*\[([^\]]+)\]/);
        const names = m ? m[1].split(',').map((s) => s.trim()).filter(Boolean) : [];
        if (!names.length) {
          out.push({ part: p.name, line: text, pass: true, got: 'nothing named to sweep against' });
          continue;
        }
        let worst = 0;
        let where = '';
        for (const other of names) {
          const oi = partNamed(doc, plan, other);
          if (oi === null) continue;
          const mine = doc.bodies.filter((b) => plan.partOf.get(b.id) === index);
          const theirs = doc.bodies.filter((b) => plan.partOf.get(b.id) === oi);
          for (const a of mine) for (const b of theirs) {
            const sa = solidOf(a), sb = solidOf(b);
            if (!sa || !sb) continue;
            const v = overlapVolume(sa.soup, sb.soup);
            if (v > worst) { worst = v; where = other; }
          }
        }
        out.push({ part: p.name, line: text, pass: worst < 1, got: worst > 0 ? `${Number(worst.toFixed(1))} mm3 into ${where}` : 'no overlap' });
      } else {
        out.push({ part: p.name, line: text, pass: false, got: 'unknown check' });
      }
    }
  }
  return out;
}

/** A check report as plain lines, for the command line and the agent. */
export function checksText(results: CheckResult[]): string[] {
  if (!results.length) return ['No checks declared in the design.'];
  return results.map((r) => `${r.pass ? 'PASS' : 'FAIL'}  ${r.part}: ${r.line}${r.got ? `  (${r.got})` : ''}`);
}
