/**
 * One chat open on several pages: whose change is there now, and which save would undo it (server/frompage.ts).
 *
 *   npx tsx tests/frompage.test.ts
 */
import assert from "node:assert/strict";
import type { Request } from "express";
import { pageOf, refused, sign, signedBy, stale, type Signed } from "../server/frompage";

let passed = 0;
function test(name: string, fn: () => void) { fn(); passed++; console.log(`  ok  ${name}`); }

const phone = "aaaaaaaaaaaaaaaaaaaaaaaa", desk = "bbbbbbbbbbbbbbbbbbbbbbbb";
/** A change put down as every window's server does it: signed, then committed. */
const change = (e: Signed, by: "agent" | "person", page: string | null = null) => { sign(e, page); e.rev += 1; e.by = by; };

test("the page is read from the header or the address, and nothing else is taken for one", () => {
  const req = (header?: string, page?: unknown) => ({ get: () => header, query: { page } }) as unknown as Request;
  assert.equal(pageOf(req(phone)), phone);
  assert.equal(pageOf(req(undefined, desk)), desk);
  for (const bad of ["", "short", "../../etc/passwd", "A".repeat(24), "a".repeat(41)]) assert.equal(pageOf(req(bad)), null, bad);
  assert.equal(pageOf(req(undefined, ["x"])), null);
});

test("the state says whose the latest change is, only while it is the latest", () => {
  const e: Signed = { rev: 5, by: "agent" };
  assert.deepEqual(signedBy(e), {});
  change(e, "person", phone);
  assert.deepEqual(signedBy(e), { from: phone });
  change(e, "agent");
  assert.deepEqual(signedBy(e), {}, "Autora's own is nobody's page");
});

test("a save made from an older copy is refused when what came since is another page's, or Autora's, and never a page's own", () => {
  const e: Signed = { rev: 5, by: "person" };
  change(e, "person", phone);
  assert.equal(stale(e, 5, desk), "page");
  assert.equal(stale(e, 5, phone), null, "its own last save, answered late");
  assert.equal(stale(e, 6, desk), null, "made from what is there");
  assert.equal(stale(e, null, desk), null, "one that does not say what it was made from is taken, as it always was");
  change(e, "agent");
  assert.equal(stale(e, 6, phone), "agent");
  assert.equal(refused("page", "the song", 6).error, "The song was changed on another page.");
  assert.equal(refused("agent", "the song", 6).error, "Autora changed the song while you were working.");
});

console.log(`\n${passed} passed`);
