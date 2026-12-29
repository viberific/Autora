/**
 * A rendered picture made fit to travel in a tool reply.
 *
 * The modeller's PNG is written with stored (uncompressed) deflate blocks so it needs no library: a 720 x 540 picture
 * is 1.5 MB of pixels, and base64 of that rides in every later request of the thread. Decoding and re-deflating the
 * same pixels brings it to about 40 KB, and a picture larger than PICTURE_MAX_SIDE is box-averaged down to it.
 */
import { decodePng, encodePng, type Bitmap } from "./captcha-images";

/** The longest side a picture handed to the model may have: enough to judge a silhouette, small enough to send. */
export const PICTURE_MAX_SIDE = 1024;

/** Box-averaged down to `maxSide` on its longest side; the same picture when it already fits. */
export function shrink(bm: Bitmap, maxSide = PICTURE_MAX_SIDE): Bitmap {
  const side = Math.max(bm.w, bm.h);
  if (side <= maxSide) return bm;
  const k = side / maxSide;
  const w = Math.max(1, Math.round(bm.w / k));
  const h = Math.max(1, Math.round(bm.h / k));
  const out = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    const y0 = Math.floor(y * k);
    const y1 = Math.max(y0 + 1, Math.min(bm.h, Math.floor((y + 1) * k)));
    for (let x = 0; x < w; x += 1) {
      const x0 = Math.floor(x * k);
      const x1 = Math.max(x0 + 1, Math.min(bm.w, Math.floor((x + 1) * k)));
      let r = 0, g = 0, b = 0, n = 0;
      for (let yy = y0; yy < y1; yy += 1) {
        for (let xx = x0; xx < x1; xx += 1) {
          const i = (yy * bm.w + xx) * 4;
          r += bm.rgba[i]; g += bm.rgba[i + 1]; b += bm.rgba[i + 2]; n += 1;
        }
      }
      const o = (y * w + x) * 4;
      out[o] = Math.round(r / n); out[o + 1] = Math.round(g / n); out[o + 2] = Math.round(b / n); out[o + 3] = 255;
    }
  }
  return { w, h, rgba: out };
}

/** A rendered PNG as it goes to the model and into the artifact: re-deflated, and scaled down if it is over maxSide. */
export function pictureForAgent(png: Buffer, maxSide = PICTURE_MAX_SIDE): { data: Buffer; width: number; height: number } {
  const bm = shrink(decodePng(png), maxSide);
  return { data: encodePng(bm), width: bm.w, height: bm.h };
}
