/** A plain picture for a game object that has no art yet (Games, game_import placeholder). */
import zlib from "node:zlib";

/** The shapes a placeholder picture can be (game_import placeholder.shape). */
export const PLACEHOLDER_SHAPES = ["rect", "circle", "rounded", "triangle", "ring", "ball", "button", "arrow"] as const;

/**
 * A picture for an object that has no art yet, as a PNG: a plain shape in one colour, or a shaded ball or button that already
 * looks like something. `direction` (right, left, up, down) points a triangle or an arrow. Null for a bad description. A first game
 * should not stop for lack of a picture (docs/archive/TRY-IT-2026-11-19-GAME.md, F3), so these are the shapes it needs first.
 */
export function placeholderPng(spec: Record<string, any>): Buffer | null {
  const width = Math.trunc(Number(spec.width ?? 32)), height = Math.trunc(Number(spec.height ?? 32));
  const color = /^#?([0-9a-f]{6})$/i.exec(String(spec.color ?? "#4f8cff"));
  const shape = String(spec.shape ?? "rect");
  const direction = String(spec.direction ?? "right");
  if (!(width >= 1 && width <= 1024 && height >= 1 && height <= 1024) || !color || !(PLACEHOLDER_SHAPES as readonly string[]).includes(shape) || !["right", "left", "up", "down"].includes(direction)) return null;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(color[1]!.slice(i, i + 2), 16));
  const mix = (a: number, c: number, t: number) => Math.round(a + (c - a) * t);
  const edge = (d: number) => Math.max(0, Math.min(1, 0.5 - d)); // coverage from a signed distance in pixels (negative inside)
  const rounded = (px: number, py: number, radius: number) => {
    const qx = Math.abs(px - width / 2) - (width / 2 - radius), qy = Math.abs(py - height / 2) - (height / 2 - radius);
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - radius;
  };
  const ellipse = (px: number, py: number) => (Math.hypot((px - width / 2) / (width / 2), (py - height / 2) / (height / 2)) - 1) * Math.min(width, height) / 2;
  /** Whether a point is in a triangle pointing `direction` that fills the picture: returns a signed distance-ish value. */
  const triangle = (px: number, py: number) => {
    // Work in a frame where it points right: u runs along the point, v across.
    let u = px / width, v = py / height;
    if (direction === "left") u = 1 - u;
    if (direction === "up") [u, v] = [1 - py / height, px / width];
    if (direction === "down") [u, v] = [py / height, px / width];
    const half = (1 - u) / 2; // half the width of the triangle at u
    return Math.max(Math.abs(v - 0.5) - half, -u) * Math.min(width, height);
  };
  const rows: Buffer[] = [];
  for (let y = 0; y < height; y += 1) {
    const row = Buffer.alloc(1 + width * 4); // filter byte 0, then RGBA
    for (let x = 0; x < width; x += 1) {
      const px = x + 0.5, py = y + 0.5;
      let alpha = 1, light = 0; // light: toward white (+) or black (-)
      switch (shape) {
        case "circle": alpha = edge(ellipse(px, py)); break;
        case "rounded": alpha = edge(rounded(px, py, Math.min(width, height) / 4)); break;
        case "triangle": case "arrow": alpha = edge(triangle(px, py)); break;
        case "ring": { const d = ellipse(px, py), t = Math.min(width, height) / 6; alpha = Math.min(edge(d), edge(-(d + t))); break; }
        case "ball": {
          const d = ellipse(px, py);
          alpha = edge(d);
          const hx = (px - width * 0.36) / (width / 2), hy = (py - height * 0.32) / (height / 2);
          light = Math.max(0, 0.75 - Math.hypot(hx, hy)) - Math.max(0, (Math.hypot((px - width / 2) / (width / 2), (py - height / 2) / (height / 2)) - 0.7)) * 0.9;
          break;
        }
        case "button": {
          const d = rounded(px, py, Math.min(width, height) / 3);
          alpha = edge(d);
          light = 0.28 - (py / height) * 0.5 + (d > -2 ? 0.25 : 0);
          break;
        }
        default: break; // rect
      }
      const shade = (c: number) => (light >= 0 ? mix(c, 255, Math.min(1, light)) : mix(c, 0, Math.min(1, -light)));
      row.set([shade(r!), shade(g!), shade(b!), Math.round(alpha * 255)], 1 + x * 4);
    }
    rows.push(row);
  }
  const chunk = (type: string, data: Buffer): Buffer => {
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const out = Buffer.alloc(8 + data.length + 4);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(zlib.crc32(body), 8 + data.length);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 6, 0, 0, 0], 8); // 8 bits, RGBA
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", header), chunk("IDAT", zlib.deflateSync(Buffer.concat(rows))), chunk("IEND", Buffer.alloc(0))]);
}
