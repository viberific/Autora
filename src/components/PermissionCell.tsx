import type { PermissionPrompt } from "../lib/derive";
import { IconCheck, IconShield, IconX } from "./Icons";

/**
 * A command that waited for an approval, as the thread's record of it: what was asked, what would run and what the
 * person said. It is answered on the strip above the message box, which is in the same place whatever the thread has
 * scrolled to; buttons here as well would be one question asked twice.
 */
export function PermissionCell({ prompt }: { prompt: PermissionPrompt }) {
  const { settled, approved, tool, reason, rendered, response } = prompt;
  return (
    <div className={`perm-cell${settled ? " is-settled" : " waiting"}`}>
      <div className="perm-head">
        <span className="perm-badge">
          {!settled ? <IconShield size={14} /> : approved ? <IconCheck size={13} /> : <IconX size={13} />}
          {!settled ? "Approval needed" : approved ? "You allowed it" : "You declined it"}
        </span>
      </div>
      {!settled && <div className="perm-reason">{reason}</div>}
      <div className="perm-cmd">{rendered || tool}</div>
      {response && <div className="perm-reason">You answered: “{response}”</div>}
      {!settled && <p className="perm-waiting">Waiting for your answer, on the card above the message box.</p>}
    </div>
  );
}
