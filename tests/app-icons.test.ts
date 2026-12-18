/**
 * The app's icons: the one a phone installs (the manifest, the Apple touch icon), the tab's, and the Umbrel store tile
 * are one icon.
 *
 *   - every icon the manifest, the page and the service worker name is there;
 *   - the Umbrel tile is the tab's icon, byte for byte, and the stone texture inside it decodes to stone all the way
 *     down (the tile once carried a texture whose lower two thirds were blank white, so Umbrel showed a pale icon the
 *     installed app did not);
 *   - the icon files carry a name that is not the old violet icon's, so an app installed before the stone icons sees
 *     the manifest change and fetches them again.
 *
 *   npx tsx tests/app-icons.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import zlib from "node:zlib";

let passed = 0;
function test(name: string, fn: () => void) {
  try { fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

const read = (file: string) => fs.readFileSync(file, "utf8");
const manifest = JSON.parse(read("public/manifest.webmanifest")) as { icons: { src: string }[] };
const page = read("index.html");
const worker = read("public/sw.js");

/** Every /icons/ path the manifest, the page and the service worker name, without a query. */
function named(): string[] {
  const all = [
    ...manifest.icons.map((i) => i.src),
    ...[...page.matchAll(/href="(\/icons\/[^"?]+)/g)].map((m) => m[1]),
    ...[...worker.matchAll(/"(\/icons\/[^"?]+)"/g)].map((m) => m[1]),
  ];
  return [...new Set(all)];
}

/** The rows of an 8-bit RGB or RGBA PNG, unfiltered: enough to look at what a texture holds. */
function pixels(png: Buffer): { w: number; h: number; at: (x: number, y: number) => number[] } {
  assert.equal(png.subarray(1, 4).toString(), "PNG");
  let off = 8;
  let w = 0, h = 0, channels = 0;
  const data: Buffer[] = [];
  while (off < png.length) {
    const len = png.readUInt32BE(off);
    const type = png.subarray(off + 4, off + 8).toString();
    const body = png.subarray(off + 8, off + 8 + len);
    if (type === "IHDR") {
      w = body.readUInt32BE(0); h = body.readUInt32BE(4);
      assert.equal(body[8], 8, "8 bits a channel");
      assert.equal(body[12], 0, "not interlaced");
      channels = body[9] === 2 ? 3 : body[9] === 6 ? 4 : 0;
      assert.ok(channels, `colour type ${body[9]} is RGB or RGBA`);
    } else if (type === "IDAT") data.push(body);
    off += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(data));
  const stride = w * channels;
  const out = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const filter = raw[y * (stride + 1)];
    for (let i = 0; i < stride; i++) {
      const x = raw[y * (stride + 1) + 1 + i];
      const a = i >= channels ? out[y * stride + i - channels] : 0;
      const b = y > 0 ? out[(y - 1) * stride + i] : 0;
      const c = i >= channels && y > 0 ? out[(y - 1) * stride + i - channels] : 0;
      const p = a + b - c;
      const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      const paeth = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      const add = [0, a, b, (a + b) >> 1, paeth][filter];
      assert.ok(add !== undefined, `filter ${filter}`);
      out[y * stride + i] = (x + add) & 0xff;
    }
  }
  return { w, h, at: (x, y) => [...out.subarray(y * stride + x * channels, y * stride + x * channels + 3)] };
}

test("every icon the manifest, the page and the service worker name is there", () => {
  const files = named();
  assert.ok(files.length >= 5, `the manifest's three, the touch icon and the tab's (${files.join(", ")})`);
  for (const file of files) assert.ok(fs.existsSync(`public${file}`), `public${file} exists`);
});

test("the installed app's icons are not at the old violet icon's addresses", () => {
  for (const old of ["/icons/icon-192.png", "/icons/icon-512.png", "/icons/icon-maskable-512.png", "/icons/apple-touch-icon.png"]) {
    assert.ok(!named().includes(old), `${old} is not named: an app installed with the violet icon would keep it`);
  }
  assert.match(page, /href="\/icons\/favicon\.svg\?v=/, "the tab's icon carries a version, so a cached violet one is not reused");
});

test("the Umbrel tile is the app's own icon", () => {
  assert.equal(read("blofstedt-autora/icon.svg"), read("public/icons/favicon.svg"));
  assert.match(read("blofstedt-autora/umbrel-app.yml"), /^icon: https:\/\/raw\.githubusercontent\.com\/viberific\/Autora\/main\/blofstedt-autora\/icon\.svg$/m);
});

test("the stone inside the icon is stone all the way down, with no blank band", () => {
  const svg = read("public/icons/favicon.svg");
  const b64 = svg.match(/data:image\/png;base64,([A-Za-z0-9+/=]+)/)?.[1];
  assert.ok(b64, "the icon carries its stone texture");
  const tex = pixels(Buffer.from(b64, "base64"));
  for (let y = 0; y < tex.h; y++) {
    for (const x of [0, tex.w >> 1, tex.w - 1]) {
      const [r, g, b] = tex.at(x, y);
      assert.ok(r < 90 && g < 90 && b < 90, `pixel ${x},${y} is dark stone (${r},${g},${b})`);
    }
  }
});

console.log(`\n${passed} passed`);
