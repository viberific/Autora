/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ELECTRIC } from './electric';
import { FLOW } from './flow';
import type { Law } from './law';
import { MACHINES } from './machines';
import { MAKING } from './making';
import { MOTION } from './motion';
import { STRENGTH } from './strength';
import { WARMTH } from './warmth';

export type { Law, LawVar } from './law';

/** Every law, by what it is about. */
export const FAMILIES: Record<string, Law[]> = { strength: STRENGTH, machines: MACHINES, motion: MOTION, flow: FLOW, warmth: WARMTH, electric: ELECTRIC, making: MAKING };
export const LAWS: Law[] = Object.values(FAMILIES).flat();
const BY_ID = new Map(LAWS.map((l) => [l.id, l]));
export const lawNamed = (id: string): Law | undefined => BY_ID.get(id.trim());
