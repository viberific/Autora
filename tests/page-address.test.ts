/**
 * Which page an address opens: ids, the names in the sidebar, and the names pages had before.
 *
 *   npx tsx tests/page-address.test.ts
 */
import assert from "node:assert/strict";
import { PAGES, pageFromAddress } from "../src/components/Rail";

let passed = 0;
function test(name: string, fn: () => void) {
  try { fn(); passed += 1; console.log(`  ok  ${name}`); } catch (err) { console.error(`  FAIL ${name}`); throw err; }
}

test("every page opens by its id and by the name it has in the sidebar", () => {
  for (const p of PAGES) {
    assert.equal(pageFromAddress(`?page=${p.id}`), p.id);
    assert.equal(pageFromAddress(`?page=${p.label.toLowerCase()}`), p.id, p.label);
  }
  assert.equal(pageFromAddress("?page=Settings&tab=keys"), "config");
});

test("old links still land, and anything else is the chat", () => {
  const old: [string, string][] = [["memory", "mind"], ["keys", "config"], ["status", "system"], ["logs", "system"], ["cron", "automations"], ["triggers", "automations"], ["config&tab=automation", "automations"], ["config&tab=tools", "tools"], ["mcp", "tools"], ["integrations", "tools"]];
  for (const [asked, page] of old) assert.equal(pageFromAddress(`?page=${asked}`), page, asked);
  assert.equal(pageFromAddress("?page=nowhere"), "chat");
  assert.equal(pageFromAddress(""), "chat");
});

console.log(`\n${passed} passed`);
