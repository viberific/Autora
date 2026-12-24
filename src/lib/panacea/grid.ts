/** The canvas's grid, in canvas pixels, and a number put on it. */
export const GRID = 16;
export const snap = (n: number) => Math.round(n / GRID) * GRID;
/** The room a piece's handle takes above it (docs/PANACEA-SPEC.md, S-W2): 38 pixels of the screen, which is more of a canvas that is zoomed
    out. A piece put above another leaves it free, or the one covers the other's handle. */
export const HANDLE_ROOM = GRID * 3;
