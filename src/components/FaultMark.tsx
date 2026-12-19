import { IconAlert, IconBulb } from "./Icons";
import type { Fault } from "../lib/fault";

/** Opens the Status page at that entry of the harness log (App listens for this). */
export function openHarnessIssue(id?: string): void {
  window.dispatchEvent(new CustomEvent("autora:harness-issue", { detail: { id: id ?? "" } }));
}

/**
 * The mark on a failed step. Two kinds, kept apart on purpose (the person, 2026-12-18): a harness failure is something in
 * Autora that needs fixing, and opens its line in the harness log; a model failure is the model's own mistake, which
 * Automatic noted and learns from.
 */
export function FaultMark({ fault }: { fault: Fault }) {
  if (fault.kind === "harness") {
    return (
      <button
        type="button"
        className="fault-mark is-harness"
        title="Something in Autora broke, not the model. Open the harness log to see it."
        onClick={(e) => { e.stopPropagation(); openHarnessIssue(fault.issue); }}
      >
        <IconAlert size={12} />
        <span>Harness: {fault.reason}. Needs a fix</span>
      </button>
    );
  }
  return (
    <span className="fault-mark is-model" title="The model got this step wrong. Automatic noted it when choosing models.">
      <IconBulb size={12} />
      <span>Learned: {fault.reason}</span>
    </span>
  );
}
