/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

const MOST_CORNERS = 180_000;

/** Cuts long triangles up, the same way on both sides of an edge, so the surface can bend and be coloured in between. */
export function evenly(soup: Float64Array, side: number): Float64Array {
  let now: ArrayLike<number> = soup;
  for (let go = 0; go < 12; go++) {
    const out: number[] = [];
    let cut = false;
    for (let t = 0; t + 8 < now.length; t += 9) {
      const p = [0, 3, 6].map((o) => [now[t + o], now[t + o + 1], now[t + o + 2]]);
      const mid = p.map((a, i) => {
        const b = p[(i + 1) % 3];
        return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) > side ? a.map((v, k) => (v + b[k]) / 2) : null;
      });
      const n = mid.filter(Boolean).length;
      if (!n) { out.push(...p.flat()); continue; }
      cut = true;
      const add = (a: number[], b: number[], c: number[]) => out.push(...a, ...b, ...c);
      if (n === 3) {
        add(p[0], mid[0]!, mid[2]!); add(mid[0]!, p[1], mid[1]!); add(mid[2]!, mid[1]!, p[2]); add(mid[0]!, mid[1]!, mid[2]!);
      } else if (n === 1) {
        const i = mid.findIndex(Boolean);
        add(p[i], mid[i]!, p[(i + 2) % 3]); add(mid[i]!, p[(i + 1) % 3], p[(i + 2) % 3]);
      } else {
        // The side that stays whole is opposite the corner the two cuts meet at.
        const whole = mid.findIndex((m) => !m);
        const [a, b, tip] = [p[whole], p[(whole + 1) % 3], p[(whole + 2) % 3]];
        const [x, y] = [mid[(whole + 1) % 3]!, mid[(whole + 2) % 3]!];
        add(a, b, x); add(a, x, y); add(y, x, tip);
      }
    }
    if (!cut || out.length / 3 > MOST_CORNERS) break;
    now = out;
  }
  return Float64Array.from(now);
}
