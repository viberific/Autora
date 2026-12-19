/** Number helpers shared across the app. */

/** `n` kept within `lo`..`hi`. */
export const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

/** `v` to the nearest multiple of `step`; as it is when there is no step. */
export const roundTo = (v: number, step: number): number => (step > 0 ? Math.round(v / step) * step : v);

/** Dollars, with a tenth of a cent shown under a dollar: "$0.004", "$1.25". */
export const usd = (n: number): string => `$${n > 0 && n < 1 ? n.toFixed(3) : n.toFixed(2)}`;
