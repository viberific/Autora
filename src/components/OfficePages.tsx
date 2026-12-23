import { useCallback, useEffect, useRef, useState, type CSSProperties, type MutableRefObject } from "react";
import { useDarkPages } from "../lib/darkPages";
import { clearOfficePick, setOfficePick, useOfficePick } from "../lib/officeSelection";
import { useHoldToSelect } from "../lib/touchSelect";
import type { OfficeKind } from "../lib/officedesk";

/**
 * A document as pictures of its pages, for a phone (server/officepages.ts): the
 * same pages the full editor lays out, drawn once and kept, so it opens at once
 * and costs nothing to come back to. A tap opens the editor to type at once; a press and hold points at the words or the
 * shape under the finger, and the next message to the agent carries it (tap types, hold points),
 * then opens the piece's menu, as a hold does everywhere (S-M1, DO-7).
 * A press that travels -- scrolling the pages -- does neither.
 */
type Meta = { w: number; h: number };
/** How far two fingers may shrink or grow the pages. */
const ZOOM_MIN = 0.5, ZOOM_MAX = 3;
type Reply = {
  kind: OfficeKind; name: string; status: "ready" | "working" | "failed";
  hash?: string; pages?: Meta[]; total?: number; error?: string;
  stale?: { hash: string; pages: Meta[]; total: number };
};
type Box = [number, number, number, number];
type Words = { s: string; box: Box; ref?: string }[];
type Area = { box: Box; ref: string; label: string };
type Info = { words: Words; areas: Area[] };

/**
 * One drawn page, with the gesture Brian chose for a phone (2026-11-30): a tap opens the editor so the person can type at
 * once, and a press and hold points at the words or shape under the finger. The hold worth 450ms, the travel limit that
 * keeps a scroll from counting as a tap, the swallowed click and the haptic all come from useHoldToSelect, so this view
 * behaves like every other Autora surface. A mouse is unchanged: pressing points at once, as it always did here.
 */
function Page({ hash, n, meta, name, stale, dark, sel, src, onPoint, onEdit, onMenu, pinching }: {
  hash: string; n: number; meta: Meta; name: string; stale: boolean;
  /** On dark paper (S-W1a): the ground while the picture is on its way. */
  dark: boolean;
  /** Two fingers are on the pages, or just left them: a pinch is neither a tap nor a hold. */
  pinching: MutableRefObject<boolean>;
  sel: { box: Box | null } | null;
  src: string;
  onPoint: (e: { clientX: number; clientY: number; currentTarget: HTMLDivElement }, hash: string, n: number, meta: Meta) => Promise<void>;
  onEdit: () => void;
  /** A press and hold opens the piece's menu (S-M1, DO-7), after pointing at what is under the finger. */
  onMenu?: () => void;
}) {
  const hold = useHoldToSelect({
    onHold: (e) => {
      if (pinching.current) return;
      const el = e.currentTarget as HTMLDivElement;
      // A mouse points with a plain press (useHoldToSelect), which never opens a menu (S-M1): only a finger's hold does.
      const menu = e.pointerType === "mouse" ? undefined : onMenu;
      void onPoint({ clientX: e.clientX, clientY: e.clientY, currentTarget: el }, hash, n, meta).finally(() => menu?.());
    },
    onTap: () => { if (!pinching.current) onEdit(); },
    // A finger held on a page also asks for the browser's own menu; it is not the menu here.
    suppressMenu: true,
  });
  return (
    <div className={`office-page${stale ? " is-stale" : ""}${dark ? " is-dark" : ""}`} style={{ aspectRatio: `${meta.w} / ${meta.h}`, "--shape": meta.w / meta.h } as CSSProperties} {...hold.props}>
      <img src={src} alt={`${name}, page ${n}`} loading="lazy" draggable={false} />
      {sel?.box && (
        <span
          className="office-pick"
          style={{
            left: `${(sel.box[0] / meta.w) * 100}%`, top: `${(sel.box[1] / meta.h) * 100}%`,
            width: `${((sel.box[2] - sel.box[0]) / meta.w) * 100}%`, height: `${((sel.box[3] - sel.box[1]) / meta.h) * 100}%`,
          }}
        />
      )}
      {sel && !sel.box && <span className="office-pick is-page" />}
    </div>
  );
}

export function OfficePages({ sessionId, kind, slot = 1, name, rev, onEdit, onMenu }: { sessionId: string; kind: OfficeKind; slot?: number; name: string; rev: number; onEdit: () => void; onMenu?: () => void }) {
  /** Each app's document has its own window and its own drawn pages, so every call says which one. */
  const api = useCallback((path: string) => `/api/officedesk/${encodeURIComponent(sessionId)}${path}?kind=${kind}${slot > 1 ? `&slot=${slot}` : ""}`, [sessionId, kind, slot]);
  const [reply, setReply] = useState<Reply | null>(null);
  /** How many times in a row the drawing has failed, and whether it has been going on for a while. */
  const [fails, setFails] = useState(0);
  const [slow, setSlow] = useState(false);
  const [again, setAgain] = useState(0);
  const words = useRef(new Map<string, Promise<Info>>());
  const pick = useOfficePick();
  // A deck keeps the colours it was designed in.
  const dark = useDarkPages() && kind !== "pptx";

  // Ask until the pages are drawn; a change to the document (rev) asks again after a moment. A failure is tried
  // again a few times by itself (the server's browser may only have been busy), then left to the Retry button.
  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let failed = 0;
    let retry = again > 0;
    setFails(0);
    setSlow(false);
    const slowTimer = setTimeout(() => { if (live) setSlow(true); }, 25_000);
    const ask = async () => {
      let next: Reply | null = null;
      try {
        const res = await fetch(`${api("/pages")}${retry ? "&retry=1" : ""}`, { method: "POST" });
        retry = false;
        if (res.ok) next = (await res.json()) as Reply;
      } catch { /* the next try */ }
      if (!live) return;
      if (next) setReply(next);
      if (next?.status === "failed") {
        failed += 1;
        setFails(failed);
        if (failed <= 3) { retry = true; timer = setTimeout(() => void ask(), 3000 * failed); }
        return;
      }
      if (next?.status === "ready") { clearTimeout(slowTimer); setSlow(false); }
      if (!next || next.status === "working") timer = setTimeout(() => void ask(), 1500);
    };
    timer = setTimeout(() => void ask(), reply ? 1200 : 0);
    return () => { live = false; clearTimeout(slowTimer); if (timer) clearTimeout(timer); };
    // `reply` is deliberately left out: it only decides how soon the first ask is made.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, rev, again]);

  const shown = reply?.status === "ready" ? { hash: reply.hash!, pages: reply.pages!, total: reply.total ?? reply.pages!.length } : reply?.stale ?? null;
  // Said over the pages there are; the first drawing says so itself, where they will be.
  const updating = !!shown && reply?.status === "working";

  const wordsOf = useCallback((hash: string, n: number) => {
    const key = `${hash}:${n}`;
    let got = words.current.get(key);
    if (!got) {
      // Older pictures kept a plain list of words; newer ones also say which cell or element is where.
      got = fetch(api(`/pages/${hash}/${n}.json`))
        .then((r) => (r.ok ? r.json() : []))
        .then((v: unknown): Info => (Array.isArray(v) ? { words: v as Words, areas: [] } : { words: (v as Info).words ?? [], areas: (v as Info).areas ?? [] }))
        .catch((): Info => ({ words: [], areas: [] }));
      words.current.set(key, got);
    }
    return got;
  }, [api]);

  const tap = useCallback(async (e: { clientX: number; clientY: number; currentTarget: HTMLDivElement }, hash: string, n: number, meta: Meta) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * meta.w;
    const y = ((e.clientY - r.top) / r.height) * meta.h;
    const info = await wordsOf(hash, n);
    // The words under the finger; a finger is not a pixel, so the nearest within a thumb's width will do.
    let best: Words[number] | null = null;
    let bestD = Infinity;
    for (const it of info.words) {
      const [x0, y0, x1, y1] = it.box;
      const dx = x < x0 ? x0 - x : x > x1 ? x - x1 : 0;
      const dy = y < y0 ? y0 - y : y > y1 ? y - y1 : 0;
      const d = Math.hypot(dx, dy);
      if (d < bestD) { best = it; bestD = d; }
    }
    const hit = best && bestD <= 24 ? best : null;
    // No words there: a picture or a shape, the smallest thing the finger is inside.
    const thing = hit ? null : info.areas
      .filter((a) => x >= a.box[0] && x <= a.box[2] && y >= a.box[1] && y <= a.box[3])
      .sort((a, b) => (a.box[2] - a.box[0]) * (a.box[3] - a.box[1]) - (b.box[2] - b.box[0]) * (b.box[3] - b.box[1]))[0] ?? null;
    setOfficePick({
      session: sessionId, file: name, kind: reply?.kind ?? "docx", page: n,
      text: hit ? hit.s.trim() : null, box: hit ? hit.box : thing ? thing.box : null,
      ref: hit ? hit.ref ?? null : thing ? thing.ref : null, label: thing ? thing.label : null,
    });
  }, [name, reply?.kind, sessionId, wordsOf]);

  /* A phone draws each page one screen wide, which puts a page's 11pt text at about 40% of its real size: legible only if you
     squint, and this is the view a phone opens on. Two fingers pinch it bigger or smaller, as any picture on a phone (the row of zoom buttons over the pages took too much of the window). It is CSS zoom on the page list, which
     re-lays out rather than scaling a picture, so a tap still lands on the word it points at and the scroll still reaches the
     last page; the point between the fingers stays under them. (Test drive 2026-11-30: a phone had no zoom anywhere.) */
  const [pageZoom, setPageZoom] = useState(() => {
    try { const v = Number(localStorage.getItem("autora-pages-zoom")); return v >= ZOOM_MIN && v <= ZOOM_MAX ? v : 1; } catch { return 1; }
  });
  const zoomRef = useRef(pageZoom);
  zoomRef.current = pageZoom;
  /** The figure shows while the fingers move and a moment after, then goes. */
  const [showZoom, setShowZoom] = useState(false);
  const scroller = useRef<HTMLDivElement | null>(null);
  const pinching = useRef(false);
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    let start: { d: number; z: number; cx: number; cy: number } | null = null;
    let quiet = 0, hide = 0;
    const two = (t: TouchList) => {
      const r = el.getBoundingClientRect();
      // The board may draw this window scaled: screen pixels to the scroller's own.
      const k = el.offsetWidth ? r.width / el.offsetWidth : 1;
      const mx = ((t[0].clientX + t[1].clientX) / 2 - r.left) / k, my = ((t[0].clientY + t[1].clientY) / 2 - r.top) / k;
      return { d: Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY), mx, my };
    };
    const begin = (e: TouchEvent) => {
      if (e.touches.length !== 2) return;
      const p = two(e.touches);
      const z = zoomRef.current;
      pinching.current = true;
      window.clearTimeout(quiet); window.clearTimeout(hide);
      start = { d: p.d || 1, z, cx: (el.scrollLeft + p.mx) / z, cy: (el.scrollTop + p.my) / z };
      setShowZoom(true);
    };
    const move = (e: TouchEvent) => {
      if (!start || e.touches.length !== 2) return;
      e.preventDefault();
      const p = two(e.touches);
      const z = Math.round(Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, start.z * (p.d / start.d))) * 100) / 100;
      const list = el.querySelector<HTMLElement>(".office-pages-list");
      if (list) list.style.zoom = String(z);
      zoomRef.current = z;
      setPageZoom(z);
      el.scrollLeft = start.cx * z - p.mx;
      el.scrollTop = start.cy * z - p.my;
    };
    const end = (e: TouchEvent) => {
      if (!start || e.touches.length >= 2) return;
      start = null;
      try { localStorage.setItem("autora-pages-zoom", String(zoomRef.current)); } catch { /* this session only */ }
      // The fingers that lift after a pinch are not a tap on the page under them.
      quiet = window.setTimeout(() => { pinching.current = false; }, 400);
      hide = window.setTimeout(() => setShowZoom(false), 900);
    };
    el.addEventListener("touchstart", begin, { passive: true });
    el.addEventListener("touchmove", move, { passive: false });
    el.addEventListener("touchend", end);
    el.addEventListener("touchcancel", end);
    return () => {
      window.clearTimeout(quiet); window.clearTimeout(hide);
      el.removeEventListener("touchstart", begin);
      el.removeEventListener("touchmove", move);
      el.removeEventListener("touchend", end);
      el.removeEventListener("touchcancel", end);
    };
  }, []);
  const pointed = !!pick && pick.session === sessionId;

  return (
    <div className={`office-pages${kind === "pptx" ? " is-deck" : ""}`}>
      {/* No row of its own over the pages: what it said floats at the top, only while there is something to say. */}
      <div className="office-pages-float" aria-live="polite">
        {showZoom ? <span className="office-pages-chip office-pages-zoomfig">{Math.round(pageZoom * 100)}%</span>
          : updating ? <span className="office-pages-chip office-pages-updating">Updating…</span>
          : pointed ? <span className="office-pages-chip office-pages-hint">Now tell Autora what to change.</span> : null}
      </div>
      <div className="office-pages-scroll" ref={scroller}>
        {!shown && reply?.status !== "failed" && (
          <p className="office-pages-note">
            {slow ? "Still drawing the pages: a long document takes a while. " : "Drawing the pages…"}
            {slow && <button className="linkish" onClick={onEdit}>Edit it by hand instead</button>}
          </p>
        )}
        {reply?.status === "failed" && !shown && fails > 3 && (
          <p className="office-pages-note">
            The pages could not be drawn: {reply.error ?? "unknown reason"}.{" "}
            <button className="linkish" onClick={() => setAgain((n) => n + 1)}>Try again</button>{" or "}
            <button className="linkish" onClick={onEdit}>edit it by hand</button>.
          </p>
        )}
        {reply?.status === "failed" && !shown && fails <= 3 && <p className="office-pages-note">Drawing the pages…</p>}
        {shown && (
          <div className="office-pages-list" style={{ zoom: pageZoom } as CSSProperties}>
            {shown.pages.map((meta, i) => {
              const n = i + 1;
              const sel = pick && pick.session === sessionId && pick.page === n ? pick : null;
              return (
                <Page
                  key={`${shown.hash}-${n}`}
                  hash={shown.hash} n={n} meta={meta} name={name} stale={updating} dark={dark} sel={sel}
                  src={`${api(`/pages/${shown.hash}/${n}.jpg`)}${dark ? "&paper=dark" : ""}`}
                  onPoint={tap}
                  onEdit={onEdit}
                  onMenu={onMenu}
                  pinching={pinching}
                />
              );
            })}
            {shown.total > shown.pages.length && (
              <p className="office-pages-note">The first {shown.pages.length} of {shown.total} pages are shown. Edit by hand to see the rest.</p>
            )}
          </div>
        )}
      </div>
      {pointed && (
        <button className="office-pages-clear" onClick={clearOfficePick}>Clear what I pointed at</button>
      )}
    </div>
  );
}
