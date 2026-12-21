/**
 * Memory during the work, not only from the request (server/turn/run.ts `recall`): what the agent has done this turn, a
 * line a step, is put to the same judge every few steps, in the background, and what it picks rides on the next result
 * the model reads. The memory about this build's flaky test, or this library's quirk, is found when the work gets
 * there, though the person never named it. And the first time the turn goes to a site, what is written down about it.
 */
import { describe as describeCall } from "../loopwatch";
import { memoryLine, siteOf, type Recalled } from "../memory";
import { smartRecall } from "../recall";
import { state } from "../state";
import { targetOf } from "../toolhealth";
import { WORK_RECALL_EVERY, WORK_RECALL_MS } from "./constants";
import type { TurnRun } from "./run";

export class WorkRecall {
  private readonly lines: string[] = [];
  private askedAt = 0;
  private judging = false;
  private found: Recalled[] = [];
  private said = "";
  /* Sites this turn has been to, so what memory holds about one is said
     the first time only. */
  private readonly sitesSeen = new Set<string>();

  constructor(private readonly run: TurnRun) {}

  /** What memory picked for the work so far, said once; and the step written down for the next pick. */
  work(name: string, args: unknown): string {
    const { run } = this;
    const { session, result, mind, judge, text } = run;
    if (run.workerSaid.trim() && run.workerSaid !== this.said) {
      this.said = run.workerSaid;
      this.lines.push(`said: ${run.workerSaid.replace(/\s+/g, " ").trim().slice(0, 300)}`);
    }
    this.lines.push(`${name}: ${describeCall(name, args).replace(/\s+/g, " ").slice(0, 200)}`);
    let note = "";
    const found = this.found.filter((r) => !result.recalled.includes(r.record.id));
    this.found = [];
    if (found.length > 0) {
      const ids = found.map((r) => r.record.id);
      if (!session.incognito) mind.touch(ids);
      result.recalled.push(...ids);
      run.emit("memory.recall", "agent", {
        ids,
        titles: found.map((r) => r.record.title),
        kinds: found.map((r) => r.record.kind),
        reasons: found.map((r) => `for what the agent is doing now: ${r.reason}`),
      });
      note = [
        "[From your memory graph, not from the tool] Relevant to what you are doing now:",
        ...found.map((r) => memoryLine(r.record)),
      ].join("\n");
    }
    if (judge && !this.judging && this.lines.length - this.askedAt >= WORK_RECALL_EVERY) {
      this.askedAt = this.lines.length;
      this.judging = true;
      void smartRecall(
        mind,
        { request: text, work: this.lines.slice(-16).join("\n"), exclude: new Set(result.recalled), limit: 3 },
        judge, () => [], WORK_RECALL_MS,
      )
        .then(({ recalled }) => { this.found = recalled.filter((r) => r.score !== Infinity); })
        .catch(() => undefined)
        .finally(() => { this.judging = false; });
    }
    return note;
  }

  /**
   * What is written down about the site a call just went to, the first
   * time the turn goes there. The turn's recall is made from the
   * person's words before anything runs, so the note about this site's
   * login or this API's quirk was missed unless they named the site.
   */
  site(name: string, args: unknown): string {
    const { run } = this;
    const { session, result, mind } = run;
    if (!name.startsWith("browser_") && name !== "http_request") return "";
    // Where the call went, or for a click with no URL of its own, where
    // the page is now -- a link followed to another site counts.
    const page = name.startsWith("browser_") ? run.host.pageOf(session.id) : "";
    const site = siteOf(targetOf(name, (args ?? {}) as Record<string, any>, page));
    if (!site || this.sitesSeen.has(site)) return "";
    this.sitesSeen.add(site);
    const found = mind.aboutSite(site, new Set(result.recalled));
    const g = state.groundFirst ? mind.groundingOf(site) : "fresh";
    const ground = g === "fresh" ? "" :
      `[Autora] ${g === "none" ? `Nothing is stored about how ${site} works` : `What is stored about ${site} is old`}. ` +
      "Before you act here (click, fill, post), read its official documentation and write what you learn as references (memory_write, kind reference).";
    if (found.length === 0) return ground;
    const ids = found.map((m) => m.id);
    mind.touch(ids);
    result.recalled.push(...ids);
    run.emit("memory.recall", "agent", {
      ids,
      titles: found.map((m) => m.title),
      kinds: found.map((m) => m.kind),
      reasons: found.map(() => `about ${site}, where the agent just went`),
    });
    return [
      `[From your memory graph, not from the page] What you have written down about ${site}:`,
      ...found.map(memoryLine),
      ...(ground ? [ground] : []),
    ].join("\n");
  }
}
