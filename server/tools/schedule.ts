/**
 * Automation and schedules: automation, schedule, schedules, unschedule, and the person's standing permissions (pre_authorise, pre_authorisations).
 * Part of TOOL_HANDLERS in server/tools.ts, which spreads this list into the one map runTool looks up.
 */
import { catalogueForModel, cleanSteps, problems } from "../../src/lib/flows/blocks";
import { addRule, listRules, revoke as revokeRule } from "../autonomy";
import { agentMayAdd } from "../flowservice";
import { makesTimerOrWake } from "../guard";
import { type ToolHandler } from "../tools";

export const scheduleHandlers: [string[], ToolHandler][] = [
  // ---------------------------------------------------- automation --
  [["automation"], async (_spec, args, ctx) => {
    const flows = ctx.flows;
    if (!flows) return { ok: false, summary: "Automations are not available here." };
    const action = String(args.action ?? "").trim();
    const id = String(args.id ?? "").trim();
    const found = id ? flows.find(id) : undefined;
    if (["show", "run", "delete"].includes(action) && !found) return { ok: false, summary: id ? `There is no automation ${id}. See action list.` : "Give the automation's id." };
    const lastRun = (f: NonNullable<typeof found>) => f.runs.at(-1);
    switch (action) {
      case "blocks":
        return { ok: true, summary: catalogueForModel(), preview: "the block language" };
      case "list": {
        if (!flows.flows.length) return { ok: true, summary: "There are no automations yet.", preview: "no automations" };
        return {
          ok: true,
          summary: flows.flows.map((f) => {
            const last = lastRun(f);
            return `${f.id} · ${f.name} · ${f.enabled ? "on" : "off"} · ${flows.text(f).split("\n")[0]}` +
              `${last ? ` · last run ${last.ok ? "worked" : `failed: ${last.error}`}` : " · never run"}${f.cron_error ? ` · its time is not valid: ${f.cron_error}` : ""}`;
          }).join("\n"),
          preview: `${flows.flows.length} automation${flows.flows.length === 1 ? "" : "s"}`,
        };
      }
      case "show": {
        const f = found!;
        return {
          ok: true,
          summary: `${flows.text(f)}\n\nAs JSON:\n${JSON.stringify({ id: f.id, name: f.name, enabled: f.enabled, when: f.when, steps: f.steps })}`,
          preview: f.name,
        };
      }
      case "save": {
        const steps = args.steps !== undefined ? cleanSteps(args.steps) : undefined;
        if (steps !== undefined && Array.isArray(args.steps) && args.steps.length && !steps.length) {
          return { ok: false, summary: "None of those steps is a block this page knows. Read action blocks, then try again." };
        }
        if (steps && !agentMayAdd(found?.steps ?? null, steps)) {
          return {
            ok: false,
            summary: "You cannot add ask_ai or ask_agent blocks: they wake a model on every run, so they are the person's to add on " +
              "the Automations page. Do it with blocks that need no model, or tell the person what the AI step would be for.",
          };
        }
        const input = { name: args.name, enabled: args.enabled, when: args.when, steps };
        if (found) {
          flows.update(found, input);
          const missing = problems(found.steps);
          return {
            ok: true,
            summary: `Changed ${found.id}:\n${flows.text(found)}${missing.length ? `\n\nStill to fill in: ${missing.map((m) => m.text).join(" ")}` : ""}`,
            preview: `automation ${found.id} changed`,
          };
        }
        if (!steps?.length) return { ok: false, summary: "Give it steps: the blocks it runs. Read action blocks first." };
        if (args.approved !== true && args.approved !== "true") {
          return {
            ok: false,
            summary: "Not made yet: ask the person first. Use ask_user to say what it would do, in the words of its blocks, and when " +
              "it would run, and make it only if they agree; then call save again with approved: true.",
          };
        }
        const made = flows.create(input, "agent");
        const missing = problems(made.steps);
        return {
          ok: true,
          summary: `Made ${made.id}. It is on the Automations page, where the person can read and change every block:\n${flows.text(made)}` +
            `${made.cron_error ? `\n\nIts time is not valid: ${made.cron_error}. Change when.` : ""}` +
            `${missing.length ? `\n\nStill to fill in: ${missing.map((m) => m.text).join(" ")}` : ""}` +
            `${made.when.kind === "webhook" ? "\n\nIt starts from a web address with a secret; the person copies both from the page." : ""}`,
          preview: `automation ${made.id}`,
        };
      }
      case "run": {
        const run = await flows.run(found!, "agent");
        if (!run) return { ok: false, summary: "It is running already." };
        const trace = run.trace.map((t) => `${t.ok ? "ok " : "FAILED "}${t.text}${t.value ? ` = ${t.value}` : ""}`).join("\n");
        return {
          ok: run.ok,
          summary: `${run.ok ? "It worked." : `It failed: ${run.error}`}\n${trace}`,
          preview: `${found!.name}: ${run.ok ? "worked" : "failed"}`,
        };
      }
      case "delete":
        flows.remove(found!.id);
        return { ok: true, summary: `Deleted ${found!.name}.`, preview: `deleted ${found!.id}` };
      default:
        return { ok: false, summary: "Say which action: blocks, list, show, save, run or delete." };
    }
  }],
  // ------------------------------------------------------ schedule --
  [["schedule"], async (_spec, args, ctx) => {
    const jobs = ctx.jobs;
    if (!jobs) return { ok: false, summary: "Scheduled tasks are not available here." };
    const name = String(args.name ?? "").trim();
    const cron = String(args.cron ?? "").trim();
    const command = String(args.command ?? "").trim();
    const id = String(args.id ?? "").trim();
    /* What an agent may set is a script: a command the console runs on its own clock, with no model. A task that
       wakes a model each time it fires spends tokens whether or not there is anything to do, and an agent
       reaching for one is almost always polling, so it is the person's to make on the Automations page. */
    if ((args.prompt !== undefined && String(args.prompt).trim()) || args.watch) {
      return {
        ok: false,
        summary:
          "You cannot set up a task that wakes a model: every run is a full turn, and it costs tokens whether or not there is anything " +
          "to do. Give `command` instead -- a shell command, run on the cron by the console itself with no model -- and make the " +
          "script do the checking (a script can look at a page, a file or a command's output, and print only when something is " +
          "worth saying). If it really needs a model each time, tell the person, who can make that task on the Automations page.",
      };
    }
    if (!id && !name) return { ok: false, summary: "Give it a name, so the person knows what it is." };
    if (!cron && !id) return { ok: false, summary: "Give it a time: a five-field cron expression." };
    if (!command && !id) return { ok: false, summary: "Give it a `command`: the shell command to run at that time." };
    if (command) {
      const why = makesTimerOrWake(command, true);
      if (why) return { ok: false, summary: `A script may not contain ${why}. A scheduled script runs by itself; it does not start a model.` };
    }
    const enabled = args.enabled === undefined ? true : Boolean(args.enabled);
    if (id) {
      const mine = jobs.list().find((j) => j.id === id);
      if (!mine) return { ok: false, summary: `There is no job ${id}.` };
      // A task the person made that wakes a model is theirs: an agent may pause it, not change what it does.
      if (!mine.command && (name || cron || command)) {
        return {
          ok: false,
          summary: `${id} wakes a model each time it runs, so it is the person's: change it on the Automations page. ` +
            "You can pause it with unschedule and keep: true.",
        };
      }
      const changed = jobs.update(id, { name: name || undefined, cron: cron || undefined, command: command || undefined, enabled });
      if (!changed.ok) return { ok: false, summary: changed.error ?? `There is no job ${id}.` };
      return {
        ok: !changed.error,
        summary: changed.error
          ? `Saved, but its time is not valid: ${changed.error}`
          : `Changed ${id}. It runs on ${cron || mine.cron}${command ? `: ${command}` : ""}.`,
        preview: `schedule ${id} changed`,
      };
    }
    /* A recurring job is a standing change to the person's machine, so it is made only after they have said yes:
       the agent asks first (ask_user) and passes `approved` once they have agreed. */
    if (args.approved !== true && args.approved !== "true") {
      return {
        ok: false,
        summary:
          "Not made yet: ask the person first. Use ask_user to say what the script would do (`" + command + "`), when it " +
          `would run (${cron}), and why, and only make it if they agree; then call schedule again with approved: true. ` +
          "If what you need is an agent to act when something happens, that is a trigger (the person's to set up), not a cron job.",
      };
    }
    const made = jobs.create({ name, cron, command, enabled });
    if (!made.id) return { ok: false, summary: made.error ?? "It could not be created." };
    return {
      ok: !made.error,
      summary: made.error
        ? `Made ${made.id}, but its time is not valid: ${made.error}. Change the cron or remove it.`
        : `Made ${made.id}: it runs \`${command}\` on ${cron}, by itself, with no model. ` +
          "Its runs and what it printed are on the Automations page; a failure is told to the person. You do not have to wait for it.",
      preview: `schedule ${made.id}`,
    };
  }],
  [["schedules"], async (_spec, _args, ctx) => {
    const jobs = ctx.jobs;
    if (!jobs) return { ok: false, summary: "Scheduled tasks are not available here." };
    const list = jobs.list();
    if (list.length === 0) {
      return { ok: true, summary: "Nothing is scheduled. Set something with schedule.", preview: "no schedules" };
    }
    const when = (sec: number | null) =>
      sec ? new Date(sec * 1000).toISOString().slice(0, 16).replace("T", " ") : "never";
    return {
      ok: true,
      summary: [
        "Scheduled tasks and watchers:",
        ...list.map((j) =>
          `- ${j.id} "${j.name}" -- ${j.cron}, next ${when(j.next_run)}, last ${when(j.last_run)}` +
          `${j.command ? `, script: ${j.command}` : ", wakes a model each time (the person's: you may only pause it)"}` +
          `${j.watch ? `, watching the ${j.watch.kind} ${j.watch.target}` : ""}` +
          `${j.enabled ? "" : ", PAUSED"}${j.running ? ", running now" : ""}` +
          `${j.cron_error ? ` -- its time is not valid: ${j.cron_error}` : ""}` +
          `${j.last_error ? ` -- last run failed: ${j.last_error}` : ""}`),
      ].join("\n"),
      preview: `${list.length} scheduled job(s)`,
    };
  }],
  [["unschedule"], async (_spec, args, ctx) => {
    const jobs = ctx.jobs;
    if (!jobs) return { ok: false, summary: "Scheduled tasks are not available here." };
    const id = String(args.id ?? "").trim();
    if (!id) return { ok: false, summary: "No job id was given." };
    if (args.keep === true || args.keep === "true") {
      const paused = jobs.update(id, { enabled: false });
      return paused.ok
        ? { ok: true, summary: `Paused ${id}. It stays, and never fires until it is enabled again.` }
        : { ok: false, summary: paused.error ?? `There is no job ${id}.` };
    }
    return jobs.remove(id)
      ? { ok: true, summary: `Removed ${id}.` }
      : { ok: false, summary: `There is no job ${id}. schedules lists the ones there are.` };
  }],
  // ----------------------------------------------------- autonomy --
  [["pre_authorise"], async (_spec, args, _ctx) => {
    const tool = String(args.tool ?? "").trim();
    const match = String(args.match ?? "").trim();
    const made = addRule({ tool, match, note: String(args.note ?? ""), by: "agent" });
    if (!made.rule) return { ok: false, summary: made.error ?? "It was not agreed." };
    return {
      ok: true,
      summary:
        `Agreed: ${made.rule.tool} calls containing "${made.rule.match}" run without being held. ` +
        "It is listed in Settings, and the person can take it back. " +
        "It covers the guard only -- nothing irrecoverable is ever covered.",
      preview: `standing agreement ${made.rule.id}`,
    };
  }],
  [["pre_authorisations"], async (_spec, args, _ctx) => {
    const revoke = String(args.revoke ?? "").trim();
    if (revoke) {
      return revokeRule(revoke)
        ? { ok: true, summary: `Taken back: ${revoke}. It will be asked about again.` }
        : { ok: false, summary: `There is no standing agreement ${revoke}.` };
    }
    const list = listRules();
    if (list.length === 0) {
      return {
        ok: true,
        summary: "Nothing is pre-authorised. pre_authorise agrees a class of work so the guard stops asking about it.",
        preview: "no standing agreements",
      };
    }
    return {
      ok: true,
      summary: [
        "Standing agreements:",
        ...list.map((r) =>
          `- ${r.id} — ${r.tool}: anything containing "${r.match}"` +
          `${r.note ? ` (${r.note})` : ""}, added by the ${r.by}, used ${r.used} time${r.used === 1 ? "" : "s"}.`),
      ].join("\n"),
      preview: `${list.length} standing agreement(s)`,
    };
  }],
];
