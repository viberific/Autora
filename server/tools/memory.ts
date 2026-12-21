/**
 * The Mind: memory_write, memory_update, memory_link, memory_forget, memory_confirm, memory_search and vault_read.
 * Part of TOOL_HANDLERS in server/tools.ts, which spreads this list into the one map runTool looks up.
 */
import { CONTEXT_CONFIG, readVault } from "../context";
import { SKILL_NOT_MEMORY, checkEntry } from "../mindrules";
import { type ToolHandler } from "../tools";

/**
 * Do the thing, whatever it is.
 *
 * Every path returns a ToolOutcome rather than throwing, because a failed tool
 * call is a normal event in a turn: the model needs to read what went wrong and
 * try something else, and an exception here would end the turn instead.
 */
/**
 * What the agent is told when it tries to write to memory in an incognito
 * chat. An answer in words rather than a silent no: it should say that
 * nothing here is kept, not try the same call again three ways.
 */
function incognitoMemory(): { ok: boolean; summary: string } {
  return {
    ok: false,
    summary:
      "This chat is incognito: nothing in it is saved or recorded, so there is " +
      "nothing to write down and nothing learned here will be remembered. Tell " +
      "the person that, rather than trying again.",
  };
}

export const memoryHandlers: [string[], ToolHandler][] = [
  // --------------------------------------------------------- memory --
  [["memory_write"], async (_spec, args, ctx) => {
    if (ctx.memory.incognito) return incognitoMemory();
    const title = String(args.title ?? "").trim();
    const body = String(args.body ?? "").trim();
    if (!title || !body) {
      return { ok: false, summary: "A memory needs both a title and a body." };
    }
    /* Held to the mind's rules (see mindrules.ts): a subject in the title, one
       topic, nothing about the moment, a reference with its source. The refusal
       says what to change, so the next call can be right. */
    const verdict = checkEntry({
      title, body, kind: args.kind, tags: args.tags, subject: args.subject,
      facet: args.facet, source: args.source, version: args.version,
    });
    if (!verdict.ok) return { ok: false, summary: `Not written down. ${verdict.error}` };
    const e = verdict.entry;
    const { id, action } = ctx.memory.write({
      title: e.title, body: e.body, kind: e.kind, tags: e.tags, subject: e.subject,
      facet: e.facet, source: e.source, version: e.version, status: e.status,
      ...(typeof args.summary === "string" && args.summary.trim() ? { summary: args.summary } : {}),
    });
    const asked = verdict.notes.length ? ` ${verdict.notes.join(" ")}` : "";
    return {
      ok: true,
      summary: (action === "merged"
        ? `That was close to ${id}, so ${id} was updated rather than a copy added: "${e.title}".`
        : `Written down as ${id}: "${e.title}".`) + asked,
      preview: e.title,
    };
  }],
  [["memory_update"], async (_spec, args, ctx) => {
    if (ctx.memory.incognito) return incognitoMemory();
    const id = String(args.id ?? "").trim();
    if (args.kind === "skill") return { ok: false, summary: `Not changed. ${SKILL_NOT_MEMORY}` };
    if (!id) return { ok: false, summary: "No memory id was given." };
    const patch = {
      title: typeof args.title === "string" ? args.title : undefined,
      body: typeof args.body === "string" ? args.body : undefined,
      kind: typeof args.kind === "string" ? args.kind : undefined,
      tags: Array.isArray(args.tags) ? args.tags.map(String) : undefined,
      subject: typeof args.subject === "string" ? args.subject : undefined,
      facet: typeof args.facet === "string" ? args.facet : undefined,
      source: typeof args.source === "string" ? args.source : undefined,
      version: typeof args.version === "string" ? args.version : undefined,
      summary: typeof args.summary === "string" ? args.summary : undefined,
    };
    const changed = ctx.memory.update(id, patch);
    if (typeof changed === "string") return { ok: false, summary: `Not changed. ${changed}` };
    if (!changed) {
      return { ok: false, summary: `There is no memory ${id}. memory_search shows the ids.` };
    }
    return { ok: true, summary: `Updated ${id}.`, preview: id };
  }],
  [["memory_link"], async (_spec, args, ctx) => {
    if (ctx.memory.incognito) return incognitoMemory();
    const from = String(args.from ?? "").trim();
    const to = String(args.to ?? "").trim();
    if (!from || !to) return { ok: false, summary: "Both memory ids are needed: from and to." };
    const wrong = ctx.memory.link(from, to, typeof args.rel === "string" ? args.rel : undefined);
    if (wrong) return { ok: false, summary: `Not connected. ${wrong} memory_search shows the ids.` };
    return { ok: true, summary: `Connected ${from} and ${to}.`, preview: `${from} ↔ ${to}` };
  }],
  [["memory_forget"], async (_spec, args, ctx) => {
    if (ctx.memory.incognito) return incognitoMemory();
    const id = String(args.id ?? "").trim();
    if (!id) return { ok: false, summary: "No memory id was given." };
    const replacedBy = typeof args.replaced_by === "string" ? args.replaced_by.trim() : null;
    if (!ctx.memory.forget(id, replacedBy)) {
      return {
        ok: false,
        summary: `There is no memory ${id}${replacedBy ? ` or ${replacedBy}` : ""}. memory_search shows the ids.`,
      };
    }
    return {
      ok: true,
      summary: replacedBy ? `${id} is retired in favour of ${replacedBy}.` : `${id} is forgotten.`,
      preview: id,
    };
  }],
  [["memory_confirm"], async (_spec, args, ctx) => {
    if (ctx.memory.incognito) return incognitoMemory();
    const id = String(args.id ?? "").trim();
    if (!id) return { ok: false, summary: "No memory id was given." };
    const note = typeof args.note === "string" ? args.note.trim() : "";
    if (!ctx.memory.confirm(id, note)) {
      return { ok: false, summary: `There is no memory ${id}. memory_search shows the ids.` };
    }
    return {
      ok: true,
      summary: `Marked ${id} as checked today${note ? ", with what you found added to it" : ""}.`,
      preview: id,
    };
  }],
  [["memory_search"], async (_spec, args, ctx) => {
    const query = String(args.query ?? "").trim();
    if (!query) return { ok: false, summary: "No search terms were given." };
    const found = await ctx.memory.search(query);
    if (found.length === 0) {
      return { ok: true, summary: `Nothing in memory matches "${query}".`, preview: "0 found" };
    }
    return {
      ok: true,
      summary: found
        .map((m) => `- ${m.id} [${m.kind}${m.status === "provisional" ? ", unconfirmed" : ""}] ${m.title}: ${m.body}` +
          (m.kind === "reference" && m.source ? ` (source ${m.source}${m.fetched ? `, read ${new Date(m.fetched * 1000).toISOString().slice(0, 10)}` : ""})` : ""))
        .join("\n"),
      preview: `${found.length} found`,
    };
  }],
  [["vault_read"], async (_spec, args, ctx) => {
    const id = String(args.id ?? "").trim();
    if (!id) return { ok: false, summary: "No artifact id was given." };
    const text = ctx.vault(id);
    if (text === null) {
      return {
        ok: false,
        summary:
          `There is no vault artifact "${id}" -- it may have been evicted, ` +
          "or the server restarted. Run the tool again if you still need it.",
      };
    }
    // Kept under the ingestion cap, so what is read back is never itself
    // sent to the vault.
    const room = CONTEXT_CONFIG.maxToolTokens * 4 - 200;
    return { ok: true, summary: readVault(text, args, room), preview: id };
  }],
];
