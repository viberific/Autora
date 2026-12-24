/*
 * A logo or an icon in dark ink on a clear ground cannot be seen on a dark page or sheet: there it is turned light, its hue kept, as the
 * words round it are. On the screen only: the file and what is printed keep it as it is, and so do a photo, a picture with a ground of its
 * own and a logo in colours that can be seen. (Slides are shown as designed, on their own ground.)
 *
 * The rule names the picture by the end of its address, not by a mark on it: a document's editor draws a picture anew when anything on it
 * changes.
 */
(() => {
  "use strict";
  const A = window.__autora;
  if (!A || A.headless) return;
  const app = (location.pathname.split("/office-app/")[1] || "").split("/")[0];
  /** Where the pictures are, on dark paper. What stands in a box with a light ground of its own is not on it. */
  const WHERE = { docs: [".page-dark img:not(.doc-textbox-filled *)"], sheets: ["html.autora-dark img.xlsx-image", "html.autora-dark .xlsx-image-crop img"] }[app];
  if (!WHERE) return;
  const tell = (scheme) => document.documentElement.classList.toggle("autora-dark", scheme === "dark");
  void A.scheme().then(tell); A.onScheme(tell);

  /* inkOnNothing:begin */
  /** Whether a picture's pixels (red, green, blue and how solid, small) are dark ink, in a few shades, with nothing behind it. */
  function inkOnNothing(px) {
    const all = px.length / 4, shades = new Set();
    let clear = 0, ink = 0, dark = 0, light = 0;
    for (let i = 0; i < px.length; i += 4) {
      if (px[i + 3] < 16) { clear += 1; continue; }
      if (px[i + 3] < 96) continue; // an edge
      const bright = (0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]) / 255;
      ink += 1;
      if (bright < 0.35) dark += 1; else if (bright > 0.65) light += 1;
      shades.add(((px[i] >> 5) << 6) | ((px[i + 1] >> 5) << 3) | (px[i + 2] >> 5));
    }
    return clear >= all * 0.2 && ink >= 8 && dark >= ink * 0.6 && light <= ink * 0.03 && shades.size <= 12;
  }
  /* inkOnNothing:end */

  const seen = new Set();
  let sheet = null;
  function look(img) {
    const src = img.currentSrc || img.src, wide = img.naturalWidth, high = img.naturalHeight;
    if (!src || !wide || !high || seen.has(src)) return;
    seen.add(src);
    const w = 128, h = Math.max(16, Math.min(256, Math.round((128 * high) / wide)));
    const canvas = document.createElement("canvas");
    canvas.width = w; canvas.height = h;
    const g = canvas.getContext("2d", { willReadFrequently: true });
    let px;
    try { g.drawImage(img, 0, 0, w, h); px = g.getImageData(0, 0, w, h).data; } catch { return; } // one from elsewhere, which may not be read
    if (!inkOnNothing(px)) return;
    if (!sheet) { const el = document.createElement("style"); el.id = "autora-ink"; el.media = "screen"; document.head.append(el); sheet = el.sheet; }
    const end = JSON.stringify(src.slice(-72));
    for (const where of WHERE) sheet.insertRule(`${where.replace(/\bimg\b/, `img[src$=${end}]`)} { filter: invert(1) hue-rotate(180deg); }`);
  }
  document.addEventListener("load", (e) => { if (e.target instanceof HTMLImageElement) look(e.target); }, true);
})();
