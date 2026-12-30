/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * The photographer's studio a model stands in: a pale room with a pale floor, a wide soft light overhead, two tall strips at
 * the sides and dark boards beside them. Metal has no look of its own, only what stands round it: the strips give it long
 * clean highlights and the boards the dark edges between, and anything dull still gets an even, soft light. The window
 * (components/surfaceLook.ts) and the pictures drawn with no browser (project/picture.ts) both stand it here.
 */
export const ROOM = { radius: 100, top: '#b9c0ca', middle: '#b4b8be', low: '#a19d97', up: 1.1, down: 1.6 };

export interface Board {
  /** Size, and where its middle is; it faces the model. y is up. */
  w: number;
  h: number;
  at: [number, number, number];
  power: number;
  color: string;
}
const board = (w: number, h: number, x: number, y: number, z: number, power: number, color: string): Board => ({ w, h, at: [x, y, z], power, color });
export const BOARDS: Board[] = [
  board(84, 54, 8, 80, 12, 4, '#fffdf8'),
  board(20, 92, -82, 26, 30, 5.4, '#eef4ff'),
  board(16, 84, 78, 24, -34, 5.2, '#fff1e0'),
  board(70, 12, 14, 26, 90, 2.4, '#ffffff'),
  board(16, 70, -62, 16, 66, 0.3, '#3a4049'),
  board(18, 70, 90, 14, 16, 0.3, '#3a4049'),
  board(26, 50, -30, 12, -90, 0.3, '#3a4049'),
];
/** The lamp that casts the shadows. */
export const LAMP = { color: '#fffaf2', intensity: 2.3, position: [-250, 430, 250] as [number, number, number] };
export const STUDIO_EXPOSURE = 1.22;
