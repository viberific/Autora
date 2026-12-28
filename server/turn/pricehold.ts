/**
 * Automatic's cost guard (server.ts providerFor): when the provider that has been answering is set aside (its limit, its
 * quota) and the next one Automatic would pick costs several times as much per token, or starts a bill where a
 * subscription was, the message still goes: it is forwarded to that next choice and the cost is said, rather than held
 * back with the person left to type /model.
 *
 * Split out of server.ts so that file stays under its line ceiling.
 */
import { coolingFor, coolWordsFor, lastTurnOf, switchCost } from "../router";
import type { Session } from "../session-types";
import { modelsFor, perTokenPrice, providerSpec, vendorLabel } from "../providers";
import type { Resolved } from "../state";

/** A model's name and its price per token, for weighing a switch (server/router.ts switchCost). */
export function pricedModel(r: { provider: string; model: string }): { label: string; price: { input: number; output: number } | null } {
  const label = modelsFor(r.provider).find((m) => m.id === r.model)?.label ?? (r.model || vendorLabel(r.provider));
  return { label: `${label} on ${vendorLabel(r.provider)}`, price: perTokenPrice(r.provider, r.model) };
}

/** The message that says the chat moved to a dearer model by itself, and what it costs. */
function dearerNote(last: { provider: string }, r: { provider: string }, text: string): string {
  const from = vendorLabel(last.provider);
  return `${from} ${coolWordsFor(last.provider, coolingFor(last.provider)!, Boolean(providerSpec(last.provider)?.cli))}, so this chat moved on to ${vendorLabel(r.provider)} by itself rather than holding the message. It costs much more: ${text} Type /model to pick another, or wait until ${from} is back.`;
}

/**
 * When the provider that has been answering is set aside (its limit, its quota) and the next one Automatic would pick
 * costs several times as much per token, or starts a bill where a subscription was, the message still goes: it is
 * forwarded to that next choice and the cost is said. (Brian, 2026-12-28: "if the user types a message and a model is
 * out of use ... forward the message to the next automatic choice ... automatically".)
 */
export function priceHold(r: Resolved, last: { provider: string; model: string } | null, session: Session): Resolved {
  if (!last || !r.provider || r.problem || r.provider === last.provider || !coolingFor(last.provider)) return r;
  const price = switchCost(pricedModel(last), pricedModel(r), lastTurnOf(session.events).chatTokens ?? 0);
  if (!price.severe) return r;
  const why = dearerNote(last, r, price.text);
  return { ...r, why, dearer: why };
}
