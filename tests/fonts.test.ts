/**
 * The typefaces the creative tools offer (server/fonts.ts): what is listed can be had, a font is fetched once and kept, only the
 * family's name is sent, and nothing but a listed font can be asked for.
 *
 *   npx tsx tests/fonts.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const home = fs.mkdtempSync(path.join(os.tmpdir(), "autora-fonts-"));
process.env.AUTORA_STATE_DIR = home;
const { fontFile, fontManifest, fontStyles } = await import("../server/fonts");

let passed = 0;
async function test(name: string, fn: () => Promise<void> | void) { await fn(); passed += 1; console.log(`  ok  ${name}`); }

const FONT = Buffer.concat([Buffer.from([0, 1, 0, 0]), Buffer.alloc(4000, 7)]);
/** Google Fonts, as far as this asks it: a sheet with one address, then the file. */
function google(opts: { host?: string; body?: Buffer } = {}) {
  const asked: { url: string; headers: Record<string, string> }[] = [];
  const fetcher = (async (url: string, init: { headers: Record<string, string> }) => {
    asked.push({ url, headers: init.headers });
    if (url.startsWith("https://fonts.googleapis.com/")) return new Response(`@font-face { src: url(https://${opts.host ?? "fonts.gstatic.com"}/s/x/v1/a.ttf) format('truetype'); }`);
    return new Response(new Uint8Array(opts.body ?? FONT));
  }) as unknown as typeof fetch;
  return { asked, fetcher };
}

await test("a font is fetched once, by its name alone, and kept", async () => {
  const g = google();
  const [a, b] = await Promise.all([fontFile("Playfair Display", "700i", g.fetcher), fontFile("Playfair Display", "700i", g.fetcher)]);
  assert.ok(a.equals(FONT) && b.equals(FONT));
  assert.equal(g.asked.length, 2, "asked for at once by two pieces it is fetched once: its sheet and its file");
  assert.equal(g.asked[0].url, "https://fonts.googleapis.com/css2?family=Playfair%20Display:ital,wght@1,700");
  assert.deepEqual(Object.keys(g.asked[0].headers), ["User-Agent"]);
  const offline = (async () => { throw new Error("fetch failed"); }) as unknown as typeof fetch;
  assert.ok((await fontFile("Playfair Display", "700i", offline)).equals(FONT), "with no connection the kept one is served");
  await assert.rejects(fontFile("Lora", "400", offline));
});

await test("an address that is not Google's, or a file that is not a font, is refused and not kept", async () => {
  await assert.rejects(fontFile("Lora", "400", google({ host: "fonts.gstatic.com.example.org" }).fetcher));
  await assert.rejects(fontFile("Lora", "400", google({ body: Buffer.from("<!doctype html>".padEnd(3000)) }).fetcher));
  assert.equal(fs.readdirSync(path.join(home, "fonts")).filter((f) => f.startsWith("Lora")).length, 0);
});

await test("only what is listed can be asked for", () => {
  assert.ok(fontStyles("Playfair Display").includes("400"));
  for (const odd of ["../../settings", "Playfair Display:wght@400", "constructor", "", "No Such Face"]) assert.deepEqual(fontStyles(odd), [], odd);
});

await test("Images' list is in the format its editor reads, and every line can be had", () => {
  const lines = fontManifest().trim().split("\n");
  assert.ok(new Set(lines.map((l) => l.split(" | ")[0])).size >= 60, "enough to choose from");
  for (const line of lines) {
    const [family, style, file] = line.split(" | ");
    assert.equal(file, `fonts/${family}/${style}.ttf`);
    assert.ok(!/[\\?#:]/.test(file) && !file.startsWith("/"), line);
    assert.ok(fontStyles(family).includes(style), line);
  }
});

await test("every face in Images' list exists in Video's, which was made from Google's own (when the editor is built)", () => {
  const atlas = path.join("dist", "opencut-editor", "fonts", "font-atlas.json");
  if (!fs.existsSync(atlas)) return;
  const fonts = (JSON.parse(fs.readFileSync(atlas, "utf8")) as { fonts: Record<string, { s: string[] }> }).fonts;
  const missing = fontManifest().trim().split("\n").map((l) => l.split(" | ")).filter(([f, s]) => !fonts[f]?.s.includes(s)).map(([f, s]) => `${f} ${s}`);
  assert.deepEqual(missing, []);
});

fs.rmSync(home, { recursive: true, force: true });
console.log(`\n${passed} passed`);
