/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * One block of stuff as springs between its eight corners: what it pushes back with when they are moved, and how strained it is
 * at each of them. Bending is given its own shapes (Wilson and Taylor's "incompatible modes"), because plain blocks are far too
 * stiff when bent. For a stiffness of 1; both go up with the real one.
 */
export interface Element {
  /** 24 × 24. Corner c (x = c & 1, y = c & 2, z = c & 4), then x, y, z. */
  k: Float64Array;
  /** Stress at each corner (xx, yy, zz, xy, yz, zx) for each of the 24 moves: 48 × 24. */
  s: Float64Array;
}

const known = new Map<string, Element>();

export function elementOf(a: number, b: number, c: number, narrows: number): Element {
  const key = [a, b, c, narrows].map((v) => v.toPrecision(6)).join();
  let e = known.get(key);
  if (!e) {
    if (known.size > 4000) known.clear();
    known.set(key, (e = make([a, b, c], narrows)));
  }
  return e;
}

function make(size: number[], nu: number): Element {
  const f = 1 / ((1 + nu) * (1 - 2 * nu));
  const [on, off, shear] = [f * (1 - nu), f * nu, 1 / (2 * (1 + nu))];
  const D = (i: number, j: number) => (i < 3 && j < 3 ? (i === j ? on : off) : i === j ? shear : 0);
  /** Strain (6) from the 24 corner moves and the 9 bending shapes, at a point of the block (-1 to 1 each way). */
  const strain = (p: number[]): Float64Array => {
    const B = new Float64Array(6 * 33);
    const put = (col: number, dx: number, dy: number, dz: number) => {
      B[0 * 33 + col] = dx; B[1 * 33 + col + 1] = dy; B[2 * 33 + col + 2] = dz;
      B[3 * 33 + col] = dy; B[3 * 33 + col + 1] = dx;
      B[4 * 33 + col + 1] = dz; B[4 * 33 + col + 2] = dy;
      B[5 * 33 + col] = dz; B[5 * 33 + col + 2] = dx;
    };
    for (let n = 0; n < 8; n++) {
      const s = [n & 1 ? 1 : -1, n & 2 ? 1 : -1, n & 4 ? 1 : -1];
      const w = s.map((v, k) => 1 + v * p[k]);
      put(n * 3, (s[0] * w[1] * w[2]) / 4 / size[0], (s[1] * w[0] * w[2]) / 4 / size[1], (s[2] * w[0] * w[1]) / 4 / size[2]);
    }
    for (let m = 0; m < 3; m++) put(24 + m * 3, ...([0, 1, 2].map((k) => (k === m ? (-4 * p[k]) / size[k] : 0)) as [number, number, number]));
    return B;
  };
  const K = new Float64Array(33 * 33);
  const g = 1 / Math.sqrt(3);
  const dv = (size[0] * size[1] * size[2]) / 8;
  for (let q = 0; q < 8; q++) {
    const B = strain([q & 1 ? g : -g, q & 2 ? g : -g, q & 4 ? g : -g]);
    for (let i = 0; i < 33; i++) for (let r = 0; r < 6; r++) {
      let db = 0;
      for (let t = 0; t < 6; t++) db += D(r, t) * B[t * 33 + i];
      if (db) for (let j = 0; j < 33; j++) K[i * 33 + j] += db * B[r * 33 + j] * dv;
    }
  }
  // The bending shapes settle where they push back least: solved for, they are a sum of the corner moves (`bend`, 9 × 24).
  const M = Array.from({ length: 9 }, (_, i) => Array.from({ length: 33 }, (_, j) => (j < 9 ? K[(24 + i) * 33 + 24 + j] : K[(24 + i) * 33 + j - 9])));
  for (let i = 0; i < 9; i++) {
    let at = i;
    for (let r = i + 1; r < 9; r++) if (Math.abs(M[r][i]) > Math.abs(M[at][i])) at = r;
    [M[i], M[at]] = [M[at], M[i]];
    const d = M[i][i];
    for (let j = i; j < 33; j++) M[i][j] /= d;
    for (let r = 0; r < 9; r++) if (r !== i && M[r][i]) { const v = M[r][i]; for (let j = i; j < 33; j++) M[r][j] -= v * M[i][j]; }
  }
  const k = new Float64Array(24 * 24);
  for (let i = 0; i < 24; i++) for (let j = 0; j < 24; j++) {
    let v = K[i * 33 + j];
    for (let m = 0; m < 9; m++) v -= K[i * 33 + 24 + m] * M[m][9 + j];
    k[i * 24 + j] = v;
  }
  const s = new Float64Array(48 * 24);
  for (let n = 0; n < 8; n++) {
    const B = strain([n & 1 ? 1 : -1, n & 2 ? 1 : -1, n & 4 ? 1 : -1]);
    for (let j = 0; j < 24; j++) {
      const e = new Float64Array(6);
      for (let t = 0; t < 6; t++) {
        e[t] = B[t * 33 + j];
        for (let m = 0; m < 9; m++) e[t] -= B[t * 33 + 24 + m] * M[m][9 + j];
      }
      for (let r = 0; r < 6; r++) for (let t = 0; t < 6; t++) s[(n * 6 + r) * 24 + j] += D(r, t) * e[t];
    }
  }
  return { k, s };
}
