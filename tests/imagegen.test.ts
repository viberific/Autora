/**
 * image_generate draws with any vendor that has a key, in a stated order, and
 * hands over to the next when one fails (server/imagegen.ts).
 *
 *   npx tsx tests/imagegen.test.ts
 */
import assert from "node:assert/strict";
import { drawImage, drawOrder, fromDataUrl, OPENROUTER_IMAGE_MODEL, type ImageVendor } from "../server/imagegen";

const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
const keys = (...have: ImageVendor[]) => (v: ImageVendor) => (have.includes(v) ? `key-${v}` : "");
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const noNet = (async () => { throw new Error("no network in this test"); }) as unknown as typeof fetch;

async function main() {
  assert.deepEqual(drawOrder(undefined, { key: keys("gemini", "openai", "openrouter"), current: "deepseek" }), ["gemini", "openai", "openrouter"]);
  assert.deepEqual(drawOrder(undefined, { key: keys("gemini", "openai"), current: "openai" }), ["openai", "gemini"]);
  assert.deepEqual(drawOrder("openrouter", { key: keys("gemini", "openrouter"), current: "openai" }), ["openrouter", "gemini"]);
  assert.deepEqual(drawOrder("openai", { key: keys("openrouter"), current: "anthropic" }), ["openrouter"]);
  assert.deepEqual(drawOrder(undefined, { key: keys(), current: "openai" }), []);
  console.log("  ok  the named vendor, then the chat's, then Gemini, OpenAI, OpenRouter, among those with a key");

  const none = await drawImage("a fox", undefined, { key: keys(), current: "deepseek", fetch: noNet });
  assert.equal(none.ok, false);
  assert.match(none.ok ? "" : none.summary, /Google Gemini, OpenAI, OpenRouter/);
  console.log("  ok  with no key at all it says which keys would do");

  let sent: any = null;
  const openai = await drawImage("a fox", undefined, {
    key: keys("openai"), current: "deepseek",
    fetch: (async (url: string, init: any) => { sent = { url, body: JSON.parse(init.body), auth: init.headers.Authorization }; return json(200, { data: [{ b64_json: PNG }] }); }) as any,
  });
  assert.ok(openai.ok);
  assert.equal(openai.ok && openai.vendor, "openai");
  assert.equal(openai.ok && openai.mime, "image/png");
  assert.equal(sent.url, "https://api.openai.com/v1/images/generations");
  assert.equal(sent.body.model, "gpt-image-1");
  assert.equal(sent.auth, "Bearer key-openai");
  console.log("  ok  OpenAI draws through its images endpoint");

  const router = await drawImage("a fox", undefined, {
    key: keys("openrouter"), current: "openrouter",
    fetch: (async (_url: string, init: any) => {
      assert.equal(JSON.parse(init.body).model, OPENROUTER_IMAGE_MODEL);
      return json(200, { choices: [{ message: { images: [{ image_url: { url: `data:image/png;base64,${PNG}` } }] } }] });
    }) as any,
  });
  assert.ok(router.ok && router.vendor === "openrouter" && router.data.length > 0);
  console.log("  ok  OpenRouter's picture is read from the data URL in its answer");

  const handed = await drawImage("a fox", "gemini", {
    key: keys("gemini", "openai"), current: "deepseek",
    imagen: async () => { throw new Error("quota exceeded"); },
    fetch: (async () => json(200, { data: [{ b64_json: PNG }] })) as any,
  });
  assert.ok(handed.ok);
  assert.equal(handed.ok && handed.vendor, "openai");
  assert.match(handed.tried.join(" "), /Google Imagen: quota exceeded/);
  console.log("  ok  a vendor that fails hands over to the next, and says why");

  const models: string[] = [];
  const older = await drawImage("a fox", undefined, {
    key: keys("gemini"), current: "gemini", fetch: noNet,
    imagen: async (_k, model) => { models.push(model); if (model.startsWith("imagen-4")) throw new Error("404 model not found"); return PNG; },
  });
  assert.ok(older.ok && older.vendor === "gemini" && older.mime === "image/jpeg");
  assert.deepEqual(models, ["imagen-4.0-generate-001", "imagen-3.0-generate-002"]);
  console.log("  ok  Imagen falls back to the older model only when the newer one is not there");

  const broke = await drawImage("a fox", undefined, {
    key: keys("openai"), current: "openai",
    fetch: (async () => json(400, { error: { message: "Your request was rejected by the safety system." } })) as any,
  });
  assert.equal(broke.ok, false);
  assert.match(broke.ok ? "" : broke.summary, /safety system/);
  console.log("  ok  a refusal is passed on in the vendor's own words");

  assert.equal(fromDataUrl("https://example.com/a.png"), null);
  assert.equal(fromDataUrl(`data:image/webp;base64,${PNG}`)?.mime, "image/webp");
  console.log("  ok  only a data URL is read; a remote address is not followed");

  console.log("\n8 passed");
}

main().then(() => process.exit(0), (err) => { console.error(err); process.exit(1); });
