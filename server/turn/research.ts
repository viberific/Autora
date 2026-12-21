/**
 * A question answered by a research worker with a clean context (the `research` a tool reaches through its
 * ToolContext): only its report returns to the turn.
 */
import { log } from "../logs";
import { streamChat, type ChatMessage, type ChatTurn } from "../llm";
import { looksOnly } from "../modes";
import { cheaperSibling } from "../providers";
import { mainTarget, workerTarget } from "../roles";
import { endpointPinFor } from "../state";
import { runSubagent, type SubagentDeps } from "../subagent";
import { availableTools, findTool, runTool } from "../tools";
import type { TurnRun } from "./run";

/* The tools a research worker may hold: the ones that only look. Whatever
   else is switched on, it is read-only (looksOnly judges each call). */
const WORKER_TOOLS = new Set([
  "code_search", "read_file", "terminal", "artifact_list", "artifact_read", "pdf_read", "web_search", "http_request", "memory_search",
]);

export async function researchFor(run: TurnRun, question: string): Promise<string> {
  if (!question) return "Say what to find out.";
  const offeredNow = (await availableTools()).filter((t) => WORKER_TOOLS.has(t.name));
  if (offeredNow.length === 0) return "No read-only tools are available for a worker right now.";
  const span = run.nextSpan();
  /* A cheaper model of the same provider when there is one (server/roles.ts workerTarget): the worker's reading
     never enters this conversation, so it shares no cache with it. One the key cannot reach falls back to the main
     model rather than failing the lookup. */
  let target = workerTarget(run.active, process.env.AUTORA_WORKER_MODEL, cheaperSibling(run.active.provider, run.active.model));
  const askWorker = (system: string, messages: ChatMessage[], list: Parameters<SubagentDeps["ask"]>[2]) => streamChat({
    provider: target.provider, model: target.model, key: target.key, baseUrl: target.baseUrl,
    endpoint: endpointPinFor(target.provider, target.model),
    system, messages, temperature: 0.2, maxTokens: 2000, thinking: "off", effort: "low",
    signal: run.signal(),
    tools: list.map((t) => ({ name: t.name, description: t.description, parameters: t.parameters })),
  }, () => undefined);
  const out = await runSubagent(question, {
    tools: offeredNow,
    cancelled: () => run.stopped(),
    ask: async (system, messages, list) => {
      let turn: ChatTurn;
      try {
        turn = await askWorker(system, messages, list);
      } catch (err) {
        if (target.model === run.active.model || run.stopped()) throw err;
        log("warn", "research", `the worker model ${target.model} failed (${(err as Error).message}); using ${run.active.model}`);
        target = mainTarget(run.active);
        turn = await askWorker(system, messages, list);
      }
      run.charge(target.model, turn.usage);
      return turn;
    },
    run: async (name, args) => {
      const spec = findTool(name);
      if (!spec || !offeredNow.some((t) => t.name === name)) return { ok: false, summary: `${name} is not available to a worker.` };
      if (!looksOnly(name, args)) {
        return { ok: false, summary: "Not run: a research worker only looks. Say in the report what would need to change." };
      }
      const o = await runTool(spec, args, { ...run.contextFor(span), onOutput: () => undefined, research: undefined });
      return { ok: o.ok, summary: o.summary };
    },
  });
  run.emit("system.log", "system", {
    message: `A research worker (${target.model}) looked into it: ${out.calls} lookups in ${out.steps} steps (${out.ended}).`,
  });
  return `${out.report}\n\n(Worker: ${out.calls} lookups in ${out.steps} steps. Its searching and reading did not enter this conversation.)`;
}
