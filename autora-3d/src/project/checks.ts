/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Doc } from '../core/doc';
import type { Body3D, DesignPart } from '../types';
import { planOf, type Plan } from '../physics/plan';
import { solidOf, type V3 } from '../physics/solid';
import { thinnestWall } from '../physics/wall';
import { combineSolids, meeting } from '../utils/manifoldBoolean';
import { DesignError } from './design';
import { amount } from './quantity';
import { partNamed } from './scene';
import { reads, sweepOf, type Stop } from './sweep';

/** One check from a design file, worked out. */
export interface CheckResult {
  part: string;
  line: string;
  pass: boolean;
  got: string;
}

const spot = (at: V3) => `[${at.map((v) => Number(v.toFixed(1))).join(', ')}]`;
/** Two solids in each other by less than this are touching: mm³ (or this much of the smaller part, when that is less), and mm thick. */
const TOUCH = { volume: 1, share: 0.0005, thick: 0.02 };

/** What is between the brackets: "min_wall(2 mm)" gives ["2 mm"]. */
const given = (text: string) => (/\(([\s\S]*)\)\s*$/.exec(text)?.[1] ?? '').split(',').map((s) => s.trim()).filter(Boolean);

/** Runs every check a design's parts declare: min_wall, fits, no_collisions. A check that cannot be worked out fails, and says why. */
export async function runChecks(doc: Doc): Promise<CheckResult[]> {
  const plan = planOf(doc);
  const out: CheckResult[] = [];
  for (const p of doc.design?.parts ?? []) for (const line of p.checks ?? []) {
    const text = line.trim();
    try {
      out.push({ part: p.name, line: text, ...(await oneCheck(doc, plan, p, text)) });
    } catch (e) {
      out.push({ part: p.name, line: text, pass: false, got: `could not be checked: ${e instanceof Error ? e.message : String(e)}` });
    }
  }
  return out;
}

async function oneCheck(doc: Doc, plan: Plan, part: DesignPart, text: string): Promise<{ pass: boolean; got: string }> {
  const place = (name: string) => partNamed(doc, plan, name) ?? fail(`no part "${name}" in the model`, doc);
  /** The shapes that are this part's own: parts that overlap move as one piece, but are still two parts. */
  const shapes = (name: string): Body3D[] => {
    const index = place(name);
    const others = new Set((doc.design?.parts ?? []).filter((p) => p.name !== name).flatMap((p) => p.shapes));
    return doc.bodies.filter((b) => plan.partOf.get(b.id) === index && !others.has(b.id));
  };
  const mine = shapes(part.name).flatMap((b) => { const solid = solidOf(b); return solid ? [{ name: b.name, solid }] : []; });
  if (!mine.length) throw new DesignError('the part has nothing solid in it');

  if (text.startsWith('min_wall')) {
    const need = amount(given(text)[0], 'mm', 'min_wall');
    const whole = mine.length > 1 ? combineSolids(mine.map((m) => ({ positions: m.solid.soup, name: m.name })), 'union') : { positions: mine[0].solid.soup, indices: undefined };
    const thin = thinnestWall(whole.positions, whole.indices);
    if (!thin) throw new DesignError('it has no two sides facing away from each other to measure between');
    return { pass: thin.mm >= need - 1e-3, got: `thinnest ${Number(thin.mm.toFixed(2))} mm, at ${spot(thin.at)}` };
  }
  if (text.startsWith('fits')) {
    const room = given(text);
    if (room.length !== 3) throw new DesignError('fits needs three sizes: fits(x, y, z)');
    const dims = room.map((v) => amount(v, 'mm', 'fits'));
    const size = [0, 1, 2].map((k) => Math.max(...mine.map((m) => m.solid.box.max[k])) - Math.min(...mine.map((m) => m.solid.box.min[k])));
    return { pass: size.every((v, k) => v <= dims[k] + 1e-3), got: `${size.map((v) => Number(v.toFixed(1))).join(' x ')} mm` };
  }
  if (text.startsWith('no_collisions')) {
    const names = /sweep:\s*\[([^\]]*)\]/.exec(text)?.[1].split(',').map((s) => s.trim()).filter(Boolean) ?? [];
    if (!names.length && /sweep/.test(text)) throw new DesignError('say what moves past it: no_collisions(sweep: [part])');
    const said: string[] = [];
    // With nothing to sweep it is about where things stand: this part against every other, as drawn.
    const still = !names.length;
    for (const name of still ? (doc.design?.parts ?? []).map((p) => p.name).filter((n) => n !== part.name) : names) {
      if (name === part.name) throw new DesignError('a part cannot be swept past itself');
      const theirs = shapes(name).flatMap((b) => solidOf(b) ?? []);
      const size = (list: { volume: number }[]) => list.reduce((sum, s) => sum + s.volume, 0);
      const least = Math.min(TOUCH.volume, TOUCH.share * Math.min(size(theirs), size(mine.map((m) => m.solid))));
      /** The worst they run into each other there. */
      const hits = (stop: Stop | null) => {
        let worst: { volume: number; at: V3 } | null = null;
        for (const a of theirs) for (const b of mine) {
          const m = meeting(a.soup, b.solid.soup, stop?.moved);
          if (!m) throw new DesignError(`${part.name} or ${name} is not a closed solid`);
          if (m.volume >= least && m.thick >= TOUCH.thick && m.volume > (worst?.volume ?? 0)) worst = m;
        }
        return worst;
      };
      const drawn = hits(null);
      if (drawn) return { pass: false, got: `${name} is ${Number(drawn.volume.toFixed(1))} mm3 into it as drawn, at ${spot(drawn.at)}` };
      if (still) continue;
      const { stops, said: how } = await sweepOf(plan, place(name), place(part.name));
      let worst: { stop: Stop; volume: number; at: V3 } | null = null;
      for (const stop of stops) {
        const hit = hits(stop);
        if (hit && hit.volume > (worst?.volume ?? 0)) worst = { stop, ...hit };
      }
      if (worst) return { pass: false, got: `${name} runs ${Number(worst.volume.toFixed(1))} mm3 into it with ${worst.stop.joint.name} at ${reads(worst.stop.joint, worst.stop.reading)}, at ${spot(worst.at)}` };
      said.push(`${name} clears it, ${how}`);
    }
    return { pass: true, got: still ? 'clear of every other part as drawn' : said.join('; ') };
  }
  throw new DesignError('there is no such check (min_wall, fits, no_collisions)');
}

const fail = (what: string, doc: Doc): never => {
  throw new DesignError(`${what} (parts: ${(doc.design?.parts ?? []).map((p) => p.name).join(', ')})`);
};

/** A check report as plain lines, for the command line and the agent. */
export function checksText(results: CheckResult[]): string[] {
  if (!results.length) return ['No checks declared in the design.'];
  return results.map((r) => `${r.pass ? 'PASS' : 'FAIL'}  ${r.part}: ${r.line}${r.got ? `  (${r.got})` : ''}`);
}
