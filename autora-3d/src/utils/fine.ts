/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/** Lengths are kept to a tenth of a micron: far finer than anything is made to (a shaft's fit is a few microns), without the noise of sums. */
export const fine = (n: number) => Math.round(n * 1e4) / 1e4;
