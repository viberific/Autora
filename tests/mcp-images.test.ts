/**
 * What an MCP tool sends back besides text: a picture reaches the model as a
 * picture, and whatever cannot be shown is named instead of dropped silently.
 *
 *   npx tsx tests/mcp-images.test.ts
 */
import assert from "node:assert/strict";
import { readMcpResult } from "../server/mcp";

const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

function main() {
  const shot = readMcpResult({ content: [{ type: "text", text: "Here is the page." }, { type: "image", mimeType: "image/png", data: PNG }] });
  assert.equal(shot.ok, true);
  assert.deepEqual(shot.images, [{ mime: "image/png", data: PNG }]);
  assert.match(shot.text, /Here is the page\./);
  assert.match(shot.text, /picture 1: image\/png, shown to you/);
  assert.doesNotMatch(shot.text, /omitted/);
  console.log("  ok  an image part goes to the model as a picture");

  const blob = readMcpResult({ content: [{ type: "resource", resource: { uri: "file:///a.jpg", mimeType: "image/jpeg", blob: PNG } }] });
  assert.equal(blob.images.length, 1);
  assert.equal(blob.images[0].mime, "image/jpeg");
  console.log("  ok  an image resource goes to the model as a picture too");

  const odd = readMcpResult({ content: [{ type: "image", mimeType: "image/tiff", data: PNG }, { type: "audio", mimeType: "audio/wav", data: "AAAA" }] });
  assert.equal(odd.images.length, 0);
  assert.match(odd.text, /image\/tiff: not a format the model can be shown/);
  assert.match(odd.text, /audio audio\/wav omitted/);
  console.log("  ok  what cannot be shown is named, not dropped");

  const big = readMcpResult({ content: [{ type: "image", mimeType: "image/png", data: "A".repeat(8 * 1024 * 1024) }] });
  assert.equal(big.images.length, 0);
  assert.match(big.text, /too large to show/);
  console.log("  ok  a picture over the size limit is named, not sent");

  const many = readMcpResult({ content: Array.from({ length: 6 }, () => ({ type: "image", mimeType: "image/png", data: PNG })) });
  assert.equal(many.images.length, 4);
  assert.equal((many.text.match(/only the first 4 pictures/g) ?? []).length, 2);
  console.log("  ok  no more than four pictures from one call");

  const failed = readMcpResult({ isError: true, content: [{ type: "text", text: "nope" }] });
  assert.deepEqual(failed, { ok: false, text: "nope", images: [] });
  assert.equal(readMcpResult({ content: [] }).text, "(no output)");
  assert.equal(readMcpResult({ structuredContent: { a: 1 } }).text, '{"a":1}');
  console.log("  ok  errors, empty answers and structured content read as before");

  console.log("\n6 passed");
}

main();
