/**
 * The Automations page's side of /api/flows, and the two older kinds of automation it lists beside flows: scheduled
 * agent tasks (/api/jobs) and triggers (/api/triggers). Those keep working as they are; "Edit as blocks" turns one into
 * a flow (/api/flows/adopt).
 */
import type { FlowRun, FlowStep, FlowView, FlowWhen } from "./blocks";

/** A scheduled task (a prompt on a clock, a watcher, or a script), as /api/jobs lists it. */
export type Job = {
  id: string;
  name: string;
  cron: string;
  prompt: string;
  /** A script job: a shell command the console runs itself, with no model. */
  command?: string | null;
  enabled: boolean;
  created: number;
  last_run: number | null;
  last_session: string | null;
  last_error: string | null;
  next_run: number | null;
  cron_error: string | null;
  watch?: { kind: "page" | "file" | "command"; target: string } | null;
  last_seen?: { at: number; preview: string } | null;
  running?: boolean;
};

/** A trigger: a web address and a secret that start an agent turn, as /api/triggers lists it. */
export type TriggerRow = {
  id: string;
  name: string;
  prompt: string;
  enabled: boolean;
  created: number;
  fires: number;
  last_fired: number | null;
  last_session: string | null;
  last_error: string | null;
  token_hint: string;
  url: string;
};

export type FlowDraft = { name: string; enabled: boolean; when: FlowWhen; steps: FlowStep[] };

async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? { Accept: "application/json" } : { "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(typeof out?.error === "string" ? out.error : `It answered ${res.status}.`);
  return out as T;
}

export const flowApi = {
  list: async () => (await call<{ flows: FlowView[] }>("GET", "/api/flows")).flows,
  jobs: async () => {
    const rows = await call<Job[]>("GET", "/api/jobs");
    return Array.isArray(rows) ? rows : [];
  },
  triggers: async () => {
    const rows = await call<TriggerRow[]>("GET", "/api/triggers");
    return Array.isArray(rows) ? rows : [];
  },
  create: (draft: FlowDraft) => call<{ flow: FlowView; token?: string }>("POST", "/api/flows", draft),
  update: (id: string, patch: Partial<FlowDraft> & { forget?: boolean }) =>
    call<{ flow: FlowView; token?: string }>("PATCH", `/api/flows/${encodeURIComponent(id)}`, patch),
  remove: (id: string) => call<{ ok: boolean }>("DELETE", `/api/flows/${encodeURIComponent(id)}`),
  run: (id: string, test = false) =>
    call<{ run?: FlowRun; running?: boolean; flow: FlowView }>("POST", `/api/flows/${encodeURIComponent(id)}/run`, { test }),
  rotate: (id: string) => call<{ token: string; flow: FlowView }>("POST", `/api/flows/${encodeURIComponent(id)}/rotate`, {}),
  draft: (text: string) => call<{ draft: { name: string; when: FlowWhen; steps: FlowStep[] } }>("POST", "/api/flows/draft", { text }),
  adopt: (kind: "job" | "trigger", id: string) => call<{ flow: FlowView }>("POST", "/api/flows/adopt", { kind, id }),
  patchJob: (id: string, patch: Record<string, unknown>) => call("PATCH", `/api/jobs/${encodeURIComponent(id)}`, patch),
  runJob: (id: string) => call("POST", `/api/jobs/${encodeURIComponent(id)}/run`, {}),
  removeJob: (id: string) => call("DELETE", `/api/jobs/${encodeURIComponent(id)}`),
  patchTrigger: (id: string, patch: Record<string, unknown>) => call("PATCH", `/api/triggers/${encodeURIComponent(id)}`, patch),
  removeTrigger: (id: string) => call("DELETE", `/api/triggers/${encodeURIComponent(id)}`),
};

/** The command that calls a webhook flow, ready to paste. */
export const curlFor = (url: string, token: string) =>
  `curl -s -X POST ${url} -H "x-autora-token: ${token}" -d 'hello'`;
