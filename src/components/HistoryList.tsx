import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { ago } from "../lib/ago";
import { errorMessage } from "../lib/errors";
import { leave } from "../lib/leaving";
import { closeOnResize } from "../lib/panacea/menuResize";
import { showHistory, useShownHistory, type HistoryRow, type PieceHistory } from "../lib/pieceHistory";
import { readJson, useRead } from "../lib/poll";
import { raise } from "../lib/topLayer";
import { pieceKey } from "../lib/workspace";
import { IconDownload } from "./Icons";
import { Unread } from "./Unread";

const WHO: Record<HistoryRow["who"], string> = { agent: "Autora", person: "You", link: "Live link" };
/** How often it is read again while it is open: Autora may be working on the piece. */
const LOOK_MS = 3000;
const WIDE = 344, GAP = 12;

/** Where the list stands: at the piece's top right corner, inside the window; on a phone, across its top. */
function place(of: PieceHistory): CSSProperties {
  const at = document.querySelector(`.pw-engine[data-engine="${pieceKey(of.mode, of.slot)}"]`)?.getBoundingClientRect();
  const width = Math.min(WIDE, innerWidth - 2 * GAP);
  const right = Math.min(at?.right ?? innerWidth, innerWidth), top = Math.min(Math.max(at?.top ?? 0, 0), innerHeight * 0.5) + GAP;
  return { width, left: Math.max(GAP, right - GAP - width), top, maxHeight: Math.min(480, innerHeight - top - GAP) };
}

/**
 * A piece's History (S-G7): who changed what and when, the newest first, and going back to before any of it. One list for every piece, opened from
 * its File menu (`showHistory`), that goes as a menu does: with a press beside it, a wheel, Escape (S-M4). Going back is a new change on top, so it
 * can itself be gone back from, and the list stays open for that. Mounted once, in App.
 */
function List({ of }: { of: PieceHistory }) {
  const url = `/api/history/${encodeURIComponent(of.session)}/${of.mode}?slot=${of.slot ?? 1}`;
  const [rows, setRows] = useState<HistoryRow[] | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [trouble, setTrouble] = useState<string | null>(null);
  const layer = useRef<HTMLDivElement>(null), box = useRef<HTMLElement>(null);
  const [at] = useState(() => place(of));
  const read = useCallback(async () => { setRows((await readJson<{ rows: HistoryRow[] }>(url)).rows); }, [url]);
  const { unread, again } = useRead(read, LOOK_MS);
  // What an editor still holds (a word being typed) is part of the story too.
  useEffect(() => { void leave().then(again); }, [again]);

  const close = useCallback(() => showHistory(null), []);
  useLayoutEffect(() => {
    const had = document.activeElement as HTMLElement | null;
    if (layer.current) raise(layer.current);
    box.current?.focus({ preventScroll: true });
    return () => { if (!document.activeElement || document.activeElement === document.body) had?.focus?.({ preventScroll: true }); };
  }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
    window.addEventListener("keydown", key, true);
    const off = closeOnResize(close);
    return () => { window.removeEventListener("keydown", key, true); off(); };
  }, [close]);

  const back = async (n: number) => {
    setBusy(n); setTrouble(null);
    try {
      await leave();
      const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ n }) });
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `the server answered ${res.status}`);
      await read();
    } catch (err) { setTrouble(errorMessage(err)); } finally { setBusy(null); }
  };

  return createPortal(
    <div ref={layer} className="history-layer" onPointerDown={(e) => { if (e.target === e.currentTarget) close(); }} onWheel={(e) => { if (e.target === e.currentTarget) close(); }}
      onContextMenu={(e) => { if (e.target === e.currentTarget) { e.preventDefault(); close(); } }}>
      <section ref={box} className="history" role="dialog" aria-label="History" tabIndex={-1} style={at}>
        <h2>History</h2>
        {unread && !rows && <Unread what="The history" again={again} />}
        {rows?.length === 0 && <p className="history-none">Nothing has been changed yet.</p>}
        {!!rows?.length && (
          <ol>
            {rows.map((r, i) => (
              <li key={r.n}>
                <div><p title={r.what}>{r.what}</p><small title={new Date(r.at).toLocaleString()}>{WHO[r.who]} · {ago(r.at / 1000)}</small></div>
                {r.file && <a className="history-act" href={r.file} download title="Download it as it was before this change" aria-label={`Download it as it was before: ${r.what}`}><IconDownload size={15} /></a>}
                {r.back && <button type="button" className="history-act" disabled={busy !== null} onClick={() => void back(r.n)}
                  title={i === 0 ? "Take this change back" : "Put it back as it was before this change; what came after goes with it"}>{i === 0 ? "Undo" : "Go back"}</button>}
              </li>
            ))}
          </ol>
        )}
        {trouble && <p className="history-trouble" role="status">{trouble}</p>}
      </section>
    </div>,
    document.body,
  );
}

export function HistoryList() {
  const of = useShownHistory();
  return of ? <List key={`${of.session}:${of.mode}:${of.slot ?? 1}`} of={of} /> : null;
}
