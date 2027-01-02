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

/** One of the design's own scenes: what the window calls it by, and its title. */
export interface SceneChoice { id: string; title: string }

/** The tabs with scenes, the one it runs by itself first. */
function tabs(doc: Doc): { name: string; tab: TabFile }[] {
  const files = doc.design?.files ?? {};
  return Object.keys(files).filter((f) => f.endsWith('.tab.json')).sort((a, b) => Number(b === 'run.tab.json') - Number(a === 'run.tab.json') || a.localeCompare(b)).flatMap((name) => {
    try {
      const tab = parseTab(files[name], name);
      return isTryTab(tab) ? [{ name, tab }] : [];
    } catch { return []; /* A tab that does not read is told where it is written, not here. */ }
  });
}
/** What the window has nothing to draw for: things a scene puts beside the model. */
const bare = (tab: TabFile) => !Object.keys(tab.props ?? {}).length;

/** The scenes that can be played in the window. */
export const scenesOf = (doc: Doc): SceneChoice[] => tabs(doc).flatMap(({ name, tab }) => (bare(tab) ? (tab.scenes ?? []).map((s, i) => ({ id: `${name}#${i}`, title: s.title })) : []));

/** The scene that was chosen, or the first. */
function pick(doc: Doc, chosen: string | null): { tab: TabFile; at: number } | null {
  const all = tabs(doc);
  const [file, at] = chosen?.split('#') ?? [];
  const found = all.find((t) => t.name === file);
  if (found && found.tab.scenes?.[Number(at)]) return { tab: found.tab, at: Number(at) };
  return all.length ? { tab: all[0].tab, at: 0 } : null;
}

/** How the design runs, or null: it has no scene, the one chosen cannot be played, or it needs things the window does not draw. */
export function liveOf(doc: Doc, chosen: string | null = null): Live | null {
  const it = pick(doc, chosen);
  if (!it || !bare(it.tab)) return null;
  try {
    const prepared = prepare(doc, it.tab, it.at);
    const untouched = tied(prepared.plan);
    return { prepared, untouched, world: { drives: prepared.drives, untouched, fine: prepared.step ?? !!(prepared.scene.engine || prepared.scene.chambers?.length) } };
  } catch {
    return null;
  }
}

/** Whether somebody rides or works it in that scene: one who weighs on it, or forces on something there is a place to be on. */
export function ridden(doc: Doc, chosen: string | null = null): boolean {
  const it = pick(doc, chosen);
  const scene = it?.tab.scenes?.[it.at];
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
