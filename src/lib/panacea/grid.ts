/** The canvas's grid, in canvas pixels, and a number put on it. */
export const GRID = 16;
export const snap = (n: number) => Math.round(n / GRID) * GRID;
