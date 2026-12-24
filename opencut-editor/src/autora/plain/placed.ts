/** Which picture each packet is: the one drawn when it was recorded. A recorder that falls behind leaves pictures out. */
export function placed(recorded: number[], drawn: number[]): number[] {
  if (recorded.length === drawn.length) return drawn.map((_, i) => i);
  const out: number[] = [];
  let i = 0;
  for (const at of recorded) {
    while (i + 1 < drawn.length && Math.abs(drawn[i + 1] - at) <= Math.abs(drawn[i] - at)) i += 1;
    if (i >= drawn.length) break;
    out.push(i);
    i += 1;
  }
  return out;
}
