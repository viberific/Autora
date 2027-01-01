/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Doc } from '../core/doc';
import type { World, WorldOptions } from '../physics/world';
import { deckOf, seatOf } from '../physics/person';
import { planOf } from '../physics/plan';
import { tied } from '../physics/tied';
import { Player, isTryTab, parseTab, prepare, type Prepared, type TabFile } from './scene';

/**
 * A design tried in the window runs the way its own first scene says: its fire, its loads, its program and whoever works its
 * controls, on the same machinery that checks it, for as long as it is tried. A model with no scene is tried by its motors alone.
 */
export interface Live { prepared: Prepared; untouched: [number, number][]; world: Pick<WorldOptions, 'drives' | 'untouched' | 'fine'> }

/** The tab with scenes that comes first, without what the window has nothing to draw for. */
function firstTab(doc: Doc): TabFile | null {
  const files = doc.design?.files ?? {};
  for (const name of Object.keys(files).filter((f) => f.endsWith('.tab.json')).sort((a, b) => Number(b === 'run.tab.json') - Number(a === 'run.tab.json') || a.localeCompare(b))) {
    try {
      const tab = parseTab(files[name], name);
      if (isTryTab(tab)) return tab;
    } catch { /* A tab that does not read is told where it is written, not here. */ }
  }
  return null;
}

/** How the design runs, or null: it has no scene, its first one cannot be played, or it needs things the window does not draw. */
export function liveOf(doc: Doc): Live | null {
  const tab = firstTab(doc);
  if (!tab || Object.keys(tab.props ?? {}).length) return null;
  try {
    const prepared = prepare(doc, tab, 0);
    const untouched = tied(prepared.plan);
    return { prepared, untouched, world: { drives: prepared.drives, untouched, fine: prepared.step ?? !!(prepared.scene.engine || prepared.scene.chambers?.length) } };
  } catch {
    return null;
  }
}

/** Whether somebody rides or works it in that scene: one who weighs on it, or forces on something there is a place to be on. */
export function ridden(doc: Doc): boolean {
  const scene = firstTab(doc)?.scenes?.[0];
  if (Object.values(scene?.actors ?? {}).some((a) => a.weighs !== false)) return true;
  if (!scene?.forces) return false;
  try {
    const plan = planOf(doc);
    return seatOf(plan, null) !== null || deckOf(plan, null) !== null;
  } catch {
    return false;
  }
}

/** Sets it going on a world made from it. Who rides it is drawn, and weighed, by the window. */
export const play = (live: Live, world: World): Player =>
  new Player({ ...live.prepared, actors: [], scene: { ...live.prepared.scene, expect: [], inputs: [] } }, world);
