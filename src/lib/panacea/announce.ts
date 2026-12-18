/**
 * What the canvas says aloud (docs/PANACEA-SPEC.md, S-Y2): a piece arriving, a link being made or taken away. Board.tsx puts
 * the sentence in one polite live region, so a screen reader hears it when it is free, and nothing takes the focus. These are
 * the words only: the before and after of the canvas in, one plain sentence out ("" when nothing worth saying changed).
 */
import type { Flow } from "./flows";
import { joinKeyOf, partName, type Join } from "./joins";
import { windowTitle } from "./windows";
import { WORKSPACE_MODES } from "../workspace";

const list = (names: string[]): string =>
  names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

/** The pieces that are new since the last look, by name: "Sales is on the canvas." */
export function arrivalNews(before: readonly string[], now: readonly string[], name: (id: string) => string): string {
  const had = new Set(before);
  const fresh = now.filter((id) => !had.has(id)).map(name).filter(Boolean);
  if (!fresh.length) return "";
  return `${list(fresh)} ${fresh.length === 1 ? "is" : "are"} on the canvas.`;
}

const joinKey = (j: Join) => joinKeyOf(j);
/** "Spreadsheets" or "B2:D9 of Spreadsheets": a part is said as a part (S-L4). */
const whatOf = (j: Join) => (j.part ? `${partName(j.part)} of ${windowTitle(j.from)}` : windowTitle(j.from));
const flowKey = (f: Flow) => `${f.from}>${f.to}>${f.what}>${f.at}`;
const appName = (mode: string) => WORKSPACE_MODES[mode as keyof typeof WORKSPACE_MODES]?.name ?? mode;

/** Joins made or taken away, and work that went between apps, since the last look. */
export function linkNews(before: { joins?: readonly Join[]; flows?: readonly Flow[] }, now: { joins?: readonly Join[]; flows?: readonly Flow[] }): string {
  const said: string[] = [];
  const hadJoins = new Set((before.joins ?? []).map(joinKey));
  const nowJoins = new Set((now.joins ?? []).map(joinKey));
  for (const j of now.joins ?? []) if (!hadJoins.has(joinKey(j))) said.push(`Joined ${whatOf(j)} into ${windowTitle(j.to)}.`);
  for (const j of before.joins ?? []) if (!nowJoins.has(joinKey(j))) said.push(`Unjoined ${whatOf(j)} from ${windowTitle(j.to)}.`);
  const hadFlows = new Set((before.flows ?? []).map(flowKey));
  const fresh = (now.flows ?? []).filter((f) => !hadFlows.has(flowKey(f)));
  // A list of forty arrows read out at once helps no one: the newest, and how many more.
  const last = fresh.at(-1);
  if (last) said.push(`${last.what} went from ${appName(last.from)} to ${appName(last.to)}${fresh.length > 1 ? `, with ${fresh.length - 1} more` : ""}.`);
  return said.join(" ");
}
