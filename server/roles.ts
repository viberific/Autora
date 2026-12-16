/**
 * Roles: which model does which part of the work.
 *
 * The main model does the work of a task: planning, building and every tool
 * call, in one conversation, so one model's prompt cache serves all of it.
 * Talk mode's fast model speaks. The background model folds old turns, learns
 * and remarks; it carries no live conversation, so it can be another model
 * (even another provider's) without costing the chat a cache.
 *
 * All of these are Automatic's: Settings' "Models Automatic uses" holds them (talk mode, quick tasks, hard tasks,
 * background), each filled in by Automatic from what the price list says each model is for (providers.ts autoRoleModel)
 * unless the person chose one. A provider named in Settings answers everything with its one model.
 *
 * By task: Automatic's router already reads each message for how hard it is (./router routeTurn); `modelForGear` lets
 * that gear pick the model as well as the thinking: the quick-tasks model for a small edit, a short question, small
 * talk; the hard-tasks model for debugging, a design question, "think hard". Chosen once per
 * turn, never mid-turn: a turn stays on one model and its prompt cache, and a long chat keeps its gear (and so its
 * model) unless the work is plainly different (router.ts HOLD_AT).
 *
 * There is deliberately no model of its own for planning: a model's prompt cache
 * is its own, so every hand-over between a planner and a builder cost one
 * uncached read of the whole conversation, and two models read the same history
 * a little differently. Another vendor reading the history is safe because it is
 * kept in one neutral shape (ChatMessage in ./llm) and rebuilt in each vendor's
 * own shape on every call.
 */

import { HOLD_AT, type Gear } from "./router";

/** One model, and where and how it is reached. */
export interface Target {
  provider: string;
  model: string;
  key: string;
  baseUrl: string;
}

interface RoleModels {
  /** The main model, which does the work, and its provider. */
  provider: string;
  model: string;
  key: string;
  baseUrl: string;
  /** Talk mode's fast model, on the main provider, or empty. */
  fastModel: string;
  /** The background model, or null for the old rule. */
  background: Target | null;
}

/** A model and its provider: what a role names, and what the cost rules compare. */
type ModelRef = Pick<Target, "provider" | "model">;
const same = (a: ModelRef | null | undefined, b: ModelRef | null | undefined) => Boolean(a && b && a.provider === b.provider && a.model === b.model);

/**
 * The model a turn of this gear runs on: Automatic's quick-tasks model for Fast and Low thinking, its hard-tasks model
 * for High, the main model for standard work and for a role with no model of its own.
 */
export function modelForGear(main: Target, gear: Gear, tasks: { quick: Target | null; hard: Target | null }): Target {
  if ((gear === "fast" || gear === "light") && tasks.quick) return tasks.quick;
  if (gear === "deep" && tasks.hard) return tasks.hard;
  return main;
}

/**
 * Whether the turn moves to its task's model, weighed against what the move costs (the person, 2026-12-15: "make sure the
 * cost rules are respected so the selection doesn't just keep loading new context and burning tokens"). A model's prompt
 * cache is its own: moving to another re-reads the whole chat at the full input price, and moving back next turn does it
 * again. So the task's model is taken only when that is cheap or already paid:
 *
 *  - the chat is short (under the router's HOLD_AT): a re-read costs little;
 *  - the model that answered last has no warm cache any more (its last call is older than the cache lasts): the next
 *    call re-reads everything whichever model it is on, so the task's model costs nothing extra;
 *  - the move is up (quick to main, main to hard) and the router changed the gear on this long chat anyway, which it
 *    does only for plainly different work (two gears away, or asked outright): a model too weak for the work costs more
 *    than one re-read. Down to a cheaper model on a long chat with a warm cache is not worth it: the re-read, and the
 *    one back next turn, cost more than the cheaper model saves.
 *
 * Otherwise the model that answered last keeps the turn (`held` says why, in words for the header's pill). Never a
 * model whose window the chat would not fit in with room to answer (under 80% of it).
 */
export function taskModelChoice(input: {
  main: Target;
  gear: Gear;
  tasks: { quick: Target | null; hard: Target | null };
  /** The model that answered this chat last, and when (ms); null for a new chat. */
  last: (ModelRef & { at: number }) | null;
  chatTokens: number;
  now: number;
  /** How long the vendor's prompt cache holds (ms). */
  cacheMs: number;
  /** The router moved this long chat to another gear than its last turn's (it holds the gear otherwise). */
  gearChanged: boolean;
  /** A model's context window in tokens, or null when unknown. */
  windowOf: (model: ModelRef) => number | null;
}): { target: Target; held?: string } {
  const { main, tasks } = input;
  const want = modelForGear(main, input.gear, tasks);
  const fits = (t: Target) => {
    const w = input.windowOf(t);
    return !w || input.chatTokens <= w * 0.8;
  };
  const last = input.last?.model ? input.last : null;
  /* Where it stays when it does not move: the model that answered last, if it is one of this turn's, else the main one. */
  const stay = [main, tasks.quick, tasks.hard].find((t): t is Target => Boolean(t) && same(t, last)) ?? main;
  if (same(want, stay)) return { target: want };
  if (!fits(want)) return { target: stay, held: `kept ${stay.model}: this chat is too long for ${want.model}` };
  if (!last || input.chatTokens < HOLD_AT) return { target: want };
  if (input.now - last.at > input.cacheMs) return { target: want };
  const rank = (t: Target) => (same(t, tasks.hard) ? 2 : same(t, tasks.quick) ? 0 : 1);
  if (input.gearChanged && rank(want) > rank(stay)) return { target: want };
  const size = `${Math.round(input.chatTokens / 1000)}k`;
  return { target: stay, held: `kept ${stay.model}: moving to ${want.model} would re-read the ${size}-token chat without its cache` };
}

/** The main model as a target. */
export function mainTarget(r: Pick<RoleModels, "provider" | "model" | "key" | "baseUrl">): Target {
  return { provider: r.provider, model: r.model, key: r.key, baseUrl: r.baseUrl };
}

/**
 * The model for unwatched work: the environment's override (a model of the
 * main provider), then the background role, then talk mode's fast model, then
 * a cheaper model of the main provider's when one is priced, then the main model.
 */
export function backgroundTarget(r: RoleModels, override?: string, cheaper?: string | null): Target {
  const main = mainTarget(r);
  const forced = (override || "").trim();
  if (forced) return { ...main, model: forced };
  if (r.background?.model) return r.background;
  if (r.fastModel) return { ...main, model: r.fastModel };
  /* Nothing named: a cheaper model of the same provider when the price list has one (providers.ts cheaperSibling). */
  return cheaper ? { ...main, model: cheaper } : main;
}

/**
 * The model a research worker runs on: AUTORA_WORKER_MODEL when set ("main" keeps the main model), else a cheaper model
 * of the main provider when its price list has one, else the main model. A worker's conversation is its own -- only
 * its report reaches the chat -- so unlike a planner it shares no prompt cache with the main model and costs none.
 * It only looks things up with read-only tools, and the main model judges what it reports.
 */
export function workerTarget(r: Pick<RoleModels, "provider" | "model" | "key" | "baseUrl">, override?: string, cheaper?: string | null): Target {
  const main = mainTarget(r);
  const forced = (override || "").trim();
  if (forced === "main") return main;
  if (forced) return { ...main, model: forced };
  return cheaper ? { ...main, model: cheaper } : main;
}

/**
 * Every model that may answer in one conversation this turn, for the context
 * window: they all hold the same conversation, so the smallest window binds.
 * The voice is the main provider's.
 */
export function conversationTargets(r: RoleModels, voice?: string): Pick<Target, "provider" | "model">[] {
  const out: Pick<Target, "provider" | "model">[] = [{ provider: r.provider, model: r.model }];
  if (voice && voice !== r.model) out.push({ provider: r.provider, model: voice });
  return out;
}

/**
 * An Organization agent's own model: it replaces the main model for that
 * agent's chat, so the agent works on it, while the background
 * model stays Settings' own. An agent runs in a chat of its own, so its model
 * never shares a conversation (or a prompt cache) with the lead's.
 *
 * Models are named per vendor, so the choice carries its provider. Another
 * provider than the main one is used when it can be reached (`reach` gives its
 * key and address, or null without a key); otherwise the agent runs on the main
 * model and `note` says why, rather than sending a model id to a vendor that
 * does not know it.
 */
export function agentModelFor<R extends RoleModels>(
  active: R,
  agent: { name: string; model?: { provider: string; model: string } } | null | undefined,
  reach: (provider: string) => { key: string; baseUrl: string } | null,
  providerLabel: (id: string) => string = (id) => id,
): { active: R; note: string | null } {
  const own = agent?.model;
  if (!own?.model || !active.provider) return { active, note: null };
  if (own.provider === active.provider) return { active: { ...active, model: own.model }, note: null };
  const there = reach(own.provider);
  if (!there) {
    return {
      active,
      note: `${agent!.name}'s model (${own.model}) is on ${providerLabel(own.provider)}, which has no key now, ` +
        `so it runs on ${active.model}. Add the key (or sign in to the subscription) in Settings, or choose it another model on the Organization page.`,
    };
  }
  /* Talk mode's fast model belongs to the main provider; an agent's chat is never spoken. */
  return {
    active: { ...active, provider: own.provider, model: own.model, key: there.key, baseUrl: there.baseUrl, fastModel: "" },
    note: null,
  };
}
