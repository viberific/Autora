// A stdio MCP server for tests that can die: `die` exits mid-call, `slow` reports progress for a while, `add` adds.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const server = new McpServer({ name: "fragile", version: "1.0.0" });
server.tool("add", "Add two numbers", { a: z.number(), b: z.number() },
  async ({ a, b }) => ({ content: [{ type: "text", text: String(a + b) }] }));
server.tool("die", "Exit while answering", {}, async () => { process.exit(3); });
server.tool("pid", "This process's id", {}, async () => ({ content: [{ type: "text", text: String(process.pid) }] }));
await server.connect(new StdioServerTransport());
