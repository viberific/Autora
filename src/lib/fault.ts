/** Whose fault a failed step was, as the server sorted it (server/harnesslog.ts): the harness's, to fix, or the model's,
    noted for routing. */
export type Fault = { kind: "harness" | "model"; reason: string; issue?: string };

/** The fault on an event's payload, when the server sorted one. */
export function faultOf(payload: any): Fault | undefined {
  const f = payload?.fault;
  if (!f || (f.kind !== "harness" && f.kind !== "model")) return undefined;
  return { kind: f.kind, reason: String(f.reason ?? ""), ...(typeof f.issue === "string" ? { issue: f.issue } : {}) };
}

/** A short line for the toast. */
export function faultToast(fault: Fault): string {
  return fault.kind === "harness"
    ? `Harness problem: ${fault.reason}. Logged to fix.`
    : `Model mistake noted: ${fault.reason}.`;
}
