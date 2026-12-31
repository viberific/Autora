/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { DEFAULT_MATTER, matterById } from '../physics/matter';
import type { Body3D } from '../types';

/**
 * How each material looks, bare: the finish "As made". A metal's colour is what it reflects, so it is pale and it is the
 * surroundings that give it its look; how rough it is says how it was worked (a casting, a turned bar, a polished ring).
 * All of it is plain numbers on the ordinary material, and the grain is one small picture every shape shares, so a steel
 * shape costs a slow computer hardly more to draw than a plastic one.
 */
export type Grain = 'cast' | 'worked' | 'smooth' | 'wood' | 'weave' | 'stone';

export interface MadeFinish {
  color: string;
  roughness: number;
  metalness: number;
  opacity?: number;
  grain: Grain;
  /** A second colour for what has two: the dark of a wood's rings, of a weave, of stone. */
  color2?: string;
}

type Row = [ids: string, color: string, roughness: number, metalness: number, grain: Grain, more?: { opacity?: number; color2?: string }];
const ROWS: Row[] = [
  // Metals: as the usual way of making each leaves it.
  ['steel steel-1045 steel-4130 steel-hsla steel-4140 steel-carburised', '#b9bcc0', 0.36, 1, 'worked'],
  ['steel-4340 steel-maraging steel-tool', '#aeb2b8', 0.3, 1, 'worked'],
  ['steel-spring', '#8e949c', 0.32, 1, 'smooth'],
  ['steel-bearing', '#c9ccd0', 0.14, 1, 'smooth'],
  ['stainless-304 stainless-316 stainless-17-4', '#cbc8c3', 0.26, 1, 'worked'],
  ['stainless-valve', '#bdb7ae', 0.24, 1, 'worked'],
  ['aluminium aluminium-5083 aluminium-6063 aluminium-7075 aluminium-2024', '#d9dbde', 0.34, 1, 'worked'],
  ['aluminium-2618', '#d2d3d4', 0.4, 1, 'worked'],
  ['aluminium-cast', '#c3c5c7', 0.56, 1, 'cast'],
  ['titanium titanium-2', '#a9a49c', 0.38, 1, 'worked'],
  ['inconel-718 inconel-625', '#b3aca2', 0.36, 1, 'worked'],
  ['copper', '#e8a283', 0.28, 1, 'worked'],
  ['beryllium-copper', '#dba374', 0.3, 1, 'worked'],
  ['bronze', '#c08f58', 0.36, 1, 'worked'],
  ['bronze-aluminium', '#d2a95c', 0.34, 1, 'worked'],
  ['brass', '#e3c272', 0.26, 1, 'worked'],
  ['magnesium', '#c6c6c3', 0.52, 1, 'cast'],
  ['zinc', '#b7bcc2', 0.46, 1, 'cast'],
  ['lead', '#83878f', 0.62, 1, 'cast'],
  ['tin', '#d6d5d0', 0.34, 1, 'smooth'],
  ['silver', '#f4f1ea', 0.16, 1, 'smooth'],
  ['gold', '#f5c76a', 0.18, 1, 'smooth'],
  ['tungsten molybdenum', '#9d9c9c', 0.4, 1, 'worked'],
  ['iron-grey', '#6f7276', 0.66, 0.9, 'cast'],
  ['iron-ductile', '#7a7d81', 0.62, 0.9, 'cast'],
  ['carbide', '#74777b', 0.34, 1, 'smooth'],
  // Plastics and rubbers: their usual colour, and whatever they are dyed.
  ['plastic petg asa', '#d5d8dc', 0.46, 0, 'smooth'],
  ['abs polypropylene pvc', '#c9ccd1', 0.5, 0, 'smooth'],
  ['nylon hdpe uhmw pom', '#ece9e1', 0.55, 0, 'smooth'],
  ['ptfe', '#f4f4f1', 0.5, 0, 'smooth'],
  ['polycarbonate copolyester', '#e6eef2', 0.08, 0, 'smooth', { opacity: 0.34 }],
  ['acrylic san', '#eaf3f6', 0.04, 0, 'smooth', { opacity: 0.3 }],
  ['pet', '#e4eff3', 0.06, 0, 'smooth', { opacity: 0.24 }],
  ['polystyrene', '#eef2f4', 0.05, 0, 'smooth', { opacity: 0.27 }],
  ['resin-clear', '#efeedd', 0.16, 0, 'smooth', { opacity: 0.4 }],
  ['polysulfone', '#dba545', 0.07, 0, 'smooth', { opacity: 0.42 }],
  ['ldpe', '#eef1f2', 0.42, 0, 'smooth', { opacity: 0.72 }],
  ['vinyl', '#e3e9ec', 0.24, 0, 'smooth', { opacity: 0.46 }],
  ['acetate', '#6e3b1c', 0.12, 0, 'smooth', { opacity: 0.86 }],
  ['hips abs-pc', '#cfd2d6', 0.5, 0, 'smooth'],
  ['pbt', '#e6e3d8', 0.45, 0, 'smooth'],
  ['pps', '#5b4a36', 0.5, 0, 'smooth'],
  ['peek', '#b59f7e', 0.48, 0, 'smooth'],
  ['ultem', '#c98a2c', 0.3, 0, 'smooth'],
  ['nylon-glass nylon-carbon', '#2b2d30', 0.7, 0, 'cast'],
  ['resin', '#8f959d', 0.36, 0, 'smooth'],
  ['epoxy', '#d9b777', 0.12, 0, 'smooth'],
  ['phenolic', '#5a3420', 0.4, 0, 'smooth'],
  ['foam', '#eceae4', 0.95, 0, 'cast'],
  ['rubber nitrile viton', '#222325', 0.78, 0, 'cast'],
  ['tpu', '#33363a', 0.6, 0, 'smooth'],
  ['silicone', '#c9543f', 0.55, 0, 'smooth'],
  ['wax', '#efe3c4', 0.42, 0, 'smooth'],
  // Laminates.
  ['carbon-fibre', '#26282c', 0.24, 0.1, 'weave', { color2: '#4a4e55' }],
  ['fibreglass', '#c9d1b8', 0.34, 0, 'weave', { color2: '#b4bda2' }],
  ['aramid', '#d9b64d', 0.42, 0, 'weave', { color2: '#b8942f' }],
  ['fr4', '#1f6b45', 0.32, 0, 'smooth'],
  // Wood, paper.
  ['pine spruce', '#e0bd86', 0.62, 0, 'wood', { color2: '#b98a4e' }],
  ['balsa', '#ead7b2', 0.75, 0, 'wood', { color2: '#d3b98a' }],
  ['birch ash plywood bamboo', '#dfc598', 0.58, 0, 'wood', { color2: '#c0a06c' }],
  ['oak', '#bd8e58', 0.55, 0, 'wood', { color2: '#8b6136' }],
  ['mdf cardboard', '#b8946a', 0.9, 0, 'cast'],
  // Stone, glass, fired things.
  ['glass glass-borosilicate', '#e4f0ee', 0.03, 0, 'smooth', { opacity: 0.28 }],
  ['glass-tempered', '#d8ebe4', 0.03, 0, 'smooth', { opacity: 0.3 }],
  ['glass-laminated', '#d9e8e4', 0.03, 0, 'smooth', { opacity: 0.34 }],
  ['glass-phone', '#eaf1f4', 0.02, 0, 'smooth', { opacity: 0.2 }],
  ['glass-crystal', '#f2f5fa', 0.01, 0, 'smooth', { opacity: 0.3 }],
  ['glass-quartz', '#f3f7f9', 0.02, 0, 'smooth', { opacity: 0.18 }],
  ['glass-ceramic', '#17181b', 0.05, 0, 'smooth', { opacity: 0.93 }],
  ['sapphire', '#eef3fb', 0.01, 0, 'smooth', { opacity: 0.22 }],
  // Liquids.
  ['water', '#bfe0ee', 0.02, 0, 'smooth', { opacity: 0.38 }],
  ['sea-water', '#8fc6cc', 0.02, 0, 'smooth', { opacity: 0.46 }],
  ['coolant', '#5fd0a0', 0.02, 0, 'smooth', { opacity: 0.55 }],
  ['milk', '#f7f4ec', 0.12, 0, 'smooth'],
  ['coffee', '#3a2114', 0.04, 0, 'smooth', { opacity: 0.94 }],
  ['petrol', '#e9d58a', 0.02, 0, 'smooth', { opacity: 0.34 }],
  ['diesel', '#d6b85a', 0.02, 0, 'smooth', { opacity: 0.45 }],
  ['alcohol', '#e2edf2', 0.02, 0, 'smooth', { opacity: 0.26 }],
  ['oil-engine', '#b9791f', 0.03, 0, 'smooth', { opacity: 0.72 }],
  ['oil-cooking', '#e3c23e', 0.03, 0, 'smooth', { opacity: 0.56 }],
  ['glycerine', '#eef2f2', 0.02, 0, 'smooth', { opacity: 0.34 }],
  ['honey', '#d98a12', 0.04, 0, 'smooth', { opacity: 0.78 }],
  ['mercury', '#d4d7dc', 0.04, 1, 'smooth'],
  ['ice', '#dff0f8', 0.12, 0, 'smooth', { opacity: 0.45 }],
  ['concrete', '#a7a59f', 0.92, 0, 'stone', { color2: '#8d8b85' }],
  ['stone', '#9c9a95', 0.72, 0, 'stone', { color2: '#6f6d69' }],
  ['brick', '#a4553a', 0.92, 0, 'cast'],
  ['ceramic alumina zirconia', '#f3f1ea', 0.2, 0, 'smooth'],
  ['silicon-carbide silicon-nitride', '#3b3e43', 0.3, 0.2, 'smooth'],
  ['graphite', '#3a3b3e', 0.5, 0.4, 'smooth'],
];
const FINISHES = new Map(ROWS.flatMap(([ids, color, roughness, metalness, grain, more]) => ids.split(' ').map((id) => [id, { color, roughness, metalness, grain, ...more }] as [string, MadeFinish])));

/** The bare look of a material (every one in the library has a row; tests/looks-3d.test.ts holds that). */
export const finishOfMatter = (id: string | undefined): MadeFinish => FINISHES.get(id ?? DEFAULT_MATTER) ?? FINISHES.get(DEFAULT_MATTER)!;
export const hasFinish = (id: string) => FINISHES.has(id);

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
/** How strong a colour is, 0 (grey) to 1, and where it is on the wheel, degrees. */
const hue = (hex: string) => {
  const [r, g, b] = rgb(hex);
  const [hi, lo] = [Math.max(r, g, b), Math.min(r, g, b)];
  const d = hi - lo;
  const at = !d ? 0 : hi === r ? ((g - b) / d + 6) % 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { strong: hi ? d / hi : 0, at: at * 60 };
};

/** A strong colour that the bare material does not have: on a metal, wood or stone that is a coat of paint. */
export function painted(madeOf: string | undefined, color: string): boolean {
  const family = matterById(madeOf)?.family;
  if (family === 'plastic' || family === 'rubber' || !family || family === 'other') return false;
  if (!/^#[0-9a-f]{6}$/i.test(color)) return false;
  const bare = finishOfMatter(madeOf);
  if (bare.opacity) return false;
  const [own, it] = [hue(bare.color), hue(color)];
  if (it.strong < 0.32) return false;
  const apart = Math.abs(((own.at - it.at + 540) % 360) - 180);
  return !(own.strong > 0.2 && apart > 155) && !(own.strong > 0.2 && apart < 25);
}

/** What a shape made of `madeOf` and given `color` looks like. */
export function madeFinish(madeOf: string | undefined, color: string): MadeFinish {
  const bare = finishOfMatter(madeOf);
  if (painted(madeOf, color)) return { color, roughness: 0.34, metalness: 0, grain: 'smooth' };
  // Near black on a pale metal is a coat over it (black oxide, anodising, stove paint): it shines a little and mirrors nothing.
  if (bare.metalness > 0.5 && /^#[0-9a-f]{6}$/i.test(color) && Math.max(...rgb(color)) < 0.45 && Math.max(...rgb(bare.color)) > 0.5) return { ...bare, color, metalness: 0.35, roughness: Math.max(0.42, bare.roughness) };
  return { ...bare, color: color || bare.color };
}

/** A shape saved before there was this finish: of a known material and still in the finish nobody chose. It keeps its colour. */
export const wearMatter = (b: Body3D): Body3D => (b.materialType === 'matte' && b.physical?.madeOf && !b.surface ? { ...b, materialType: 'made' } : b);
