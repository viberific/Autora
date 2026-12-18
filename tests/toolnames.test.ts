/**
 * A misnamed tool call is answered with the tools it most likely meant (server/loopwatch.ts nearestTools).
 *
 *   npx tsx tests/toolnames.test.ts
 */
import assert from "node:assert/strict";
import { nearestTools } from "../server/loopwatch";

const names = ["read_file", "edit_file", "browser_open", "browser_read", "artifact_list", "web_search", "mcp__notion__create_page", "terminal"];
assert.deepEqual(nearestTools("file_read", names).slice(0, 1), ["read_file"]);
assert.deepEqual(nearestTools("websearch", names), ["web_search"]);
assert.deepEqual(nearestTools("notion_create_page", names), ["mcp__notion__create_page"]);
assert.ok(nearestTools("browser_navigate", names).includes("browser_open"));
assert.deepEqual(nearestTools("xyz", names), []);
assert.ok(nearestTools("browser_navigate", [...names, "browser_a", "browser_b"]).length <= 3);
console.log("tool names: 6 passed");
