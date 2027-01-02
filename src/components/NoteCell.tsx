import type { Cell } from "../lib/derive";
import { FaultMark } from "./FaultMark";
import { IconAlert, IconRepeat, IconSliders } from "./Icons";
import { SubscriptionSignIn } from "./SubscriptionSignIn";

/** A failure that Settings can put right: a key, a sign-in, the model chosen, or money. */
const ABOUT_SETTINGS = /\b(api key|key|sign(ed)?[- ]in|unauthori[sz]ed|model|credits?|billing|quota|balance)\b/i;

/** One line from Autora itself: a note, a warning, or a failure with what can be done about it. */
export function NoteCell({ cell, onOpenSettings }: { cell: Extract<Cell, { kind: "note" }>; onOpenSettings?: () => void }) {
  return (
    <>
      <div className={`cell-note tone-${cell.tone}`}>
        {cell.tone !== "plain" && <IconAlert size={13} />}
        <span>{cell.text}</span>
      </div>
      {cell.fault && <div className="cell-line-fault"><FaultMark fault={cell.fault} /></div>}
      {/* Its subscription's sign-in was refused: signed in again right here, not by finding Settings. Shown only while it
          is still signed out, so an old line in the thread does not keep asking. */}
      {/* On the last turn only (the stylesheet): that is the message Try again sends. */}
      {cell.again && (
        <div className="note-acts">
          <button type="button" className="btn" onClick={() => window.dispatchEvent(new Event("autora:retry"))}><IconRepeat size={13} /> Try again</button>
          {!cell.signin && ABOUT_SETTINGS.test(cell.text) && onOpenSettings && (
            <button type="button" className="btn ghost" onClick={onOpenSettings}><IconSliders size={13} /> Open Settings</button>
          )}
        </div>
      )}
      {cell.signin && <SubscriptionSignIn id={cell.signin.provider} label={cell.signin.label} onlyWhileSignedOut />}
    </>
  );
}
