/**
 * What runs on its own, for the places that glance at it (the menu's activity strip, the dock): flows and the older
 * scheduled tasks as one list of names, what is running, and when each is next due.
 */
import { usePoll } from "../poll";
import type { FlowView } from "./blocks";
import type { Job } from "./api";

type Running = { id: string; name: string; enabled: boolean; running: boolean; next_run: number | null; session: string | null; started: number | null };

export function useAutomations(everyMs: number): Running[] {
  const jobs = usePoll<Job[]>("/api/jobs", everyMs) ?? [];
  const flows = usePoll<{ flows: FlowView[] }>("/api/flows", everyMs)?.flows ?? [];
  return [
    ...flows.map((f) => ({
      id: f.id, name: f.name, enabled: f.enabled, running: f.running, next_run: f.next_run, session: f.runs.at(-1)?.session ?? null, started: f.last_run,
    })),
    ...(Array.isArray(jobs) ? jobs : []).map((j) => ({
      id: j.id, name: j.name, enabled: j.enabled, running: Boolean(j.running), next_run: j.next_run, session: j.last_session, started: j.last_run,
    })),
  ];
}
