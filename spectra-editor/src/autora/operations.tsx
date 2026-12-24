/**
 * What the editor is working on, in place of Spectra's log of operations, which stood over the foot of the page after every change: a line
 * while something takes long enough to wonder about, and one that says what went wrong until it is put away. Work that is done shows on
 * the page (docs/PANACEA-SPEC.md, S-P4, S-W5).
 */
import React, { useEffect, useState } from "react";
import type { QueueItem } from "../renderer/components/OperationQueue";
import { formatQueueLabel } from "../renderer/hooks/useOperationQueue";

/** How long something runs before it is worth saying. */
const LONG = 1200;
/** The engine names the file it works in; the person knows it by its own name. */
const plain = (words: string) => words.replace(/-working(?=\.pdf\b)/gi, "").replace(/\s+[—-]\s+\S+\.pdf$/i, "");

export function Operations({ items, onClear }: { items: QueueItem[]; onClear: () => void }): React.ReactElement | null {
  const [, look] = useState(0);
  const [away, putAway] = useState<ReadonlySet<string>>(new Set());
  const running = items.find((i) => i.status === "running");
  const wait = running ? running.startTime + LONG - Date.now() : 0;
  useEffect(() => {
    if (wait <= 0) return;
    const t = window.setTimeout(() => look((n) => n + 1), wait + 20);
    return () => window.clearTimeout(t);
  }, [running?.id, wait]);
  const failed = [...items].reverse().find((i) => i.status === "error" && !away.has(i.id));
  if (failed) {
    const close = () => { putAway(new Set([...away, ...items.map((i) => i.id)])); if (!running) onClear(); };
    return (
      <div className="pdf-work is-failed" role="alert">
        <span><b>{plain(formatQueueLabel(failed.label))}</b> did not work. {plain(failed.message)}</span>
        <button type="button" onClick={close} aria-label="Put this away">×</button>
      </div>
    );
  }
  return running && wait <= 0 ? <div className="pdf-work" role="status"><i aria-hidden="true" /><span>{plain(formatQueueLabel(running.label))}…</span></div> : null;
}
