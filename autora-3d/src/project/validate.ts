/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Doc } from '../core/doc';
import { Engine } from '../core/engine';
import { planOf } from '../physics/plan';
import { StrengthTest, pinsOf } from '../physics/strength';

/**
 * Proves the strength engine against textbook beam theory, not against itself.
 *
 * A rectangular cantilever of length L, width b and thickness t, clamped at one end and loaded at
 * the other with F: Euler-Bernoulli says the root stress is 6FL/(bt^2) and the tip bends FL^3/(3EI),
 * with I = bt^3/12. The solver is a linear-elastic lattice, so it should land within a few per cent
 * of both, and the load at which it gives way should be strength / (6F/(bt^2)).
 */
export interface PhysicsCheck {
  name: string;
  expected: string;
  got: string;
  errorPct: number;
  pass: boolean;
}

const G = 9.81;

export async function validateStrength(): Promise<PhysicsCheck[]> {
  const out: PhysicsCheck[] = [];
  // A 200 x 20 x 6 mm bar of aluminium: E = 69 GPa, yield 240 MPa, density 2700 kg/m3.
  const L = 200, b = 20, t = 6;
  const E = 69000; // MPa
  const yieldMPa = 240;
  const F = 50; // N at the tip, downward
  const I = (b * t ** 3) / 12; // mm^4
  const rootStress = (6 * F * L) / (b * t ** 2); // MPa
  const tipBend = (F * L ** 3) / (3 * E * I); // mm
  const failLoad = (yieldMPa * b * t ** 2) / (6 * L); // N

  // Build the bar as a body: a box 200 x 20 x 6 of aluminium, standing on the ground at z=0.
  const engine = new Engine();
  const made = await engine.execute('shape_add', { kind: 'box', name: 'bar', width: L, depth: b, height: t, x: L / 2, y: 0, elevation: 0, material: 'metal' });
  const barId = (made.result as { shapes?: { id: string }[] })?.shapes?.[0]?.id ?? (made.result as { id?: string })?.id;
  if (!barId) throw new Error('validate: could not make the test bar');
  await engine.execute('physics_set', { ids: [barId], madeOf: 'aluminium' });
  const doc: Doc = engine.getDoc();
  const plan = planOf(doc);
  const part = 0;
  const test = new StrengthTest(doc.bodies, [], 5000);
  // Clamp the whole left end face: x = 0, y from -10 to 10, z from 0 to 6.
  test.clamps = [[[0, -b / 2, 0], [0, b / 2, 0], [0, -b / 2, t], [0, b / 2, t]]];
  test.pins = pinsOf(plan, new Set([part]));
  const found = await test.solveAll([{ at: [L, 0, t / 2], way: [0, 0, -1], newtons: F, over: 'spot' }], 'joints');

  const gotBend = found.bends;
  const gotStress = found.worst * yieldMPa; // worst is a fraction of yield
  const gotFail = found.holds;

  const pct = (a: number, e: number) => (e === 0 ? 0 : Math.abs(a - e) / Math.abs(e) * 100);
  const add = (name: string, expected: number, got: number, unit: string, tol: number) => {
    const errorPct = pct(got, expected);
    out.push({
      name,
      expected: `${Number(expected.toPrecision(4))} ${unit}`,
      got: `${Number(got.toPrecision(4))} ${unit}`,
      errorPct: Number(errorPct.toFixed(1)),
      pass: errorPct <= tol,
    });
  };
  add('Root stress at 50 N (Euler-Bernoulli 6FL/bt^2)', rootStress, gotStress, 'MPa', 25);
  add('Tip bend at 50 N (FL^3/3EI)', tipBend, gotBend, 'mm', 40);
  add('Load that gives way (yield * bt^2 / 6L)', failLoad, gotFail, 'N', 25);
  return out;
}

export function physicsText(checks: PhysicsCheck[]): string[] {
  return checks.map((c) => `${c.pass ? 'PASS' : 'FAIL'}  ${c.name}: expected ${c.expected}, got ${c.got} (${c.errorPct}% off)`);
}
