import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { every } from "../../lib/poll";
import type { Surface } from "../../lib/panacea/canvas";
import { addCard, boardBounds, boardPoint, cardHeight, cardShape, connectorPoints, DIRECTION_NAME, DIRECTIONS, editCard, editLink, freeSpot, linkCards, linkDirection, linkLabelPoint, moveCard, removeCard, SHAPE_NAME, SHAPES, shapePath, unlink, type BoardState, type Card } from "../../lib/panacea/board";
import { BoardMenu } from "./BoardMenu";
import { IconMoreH, IconPlus, IconTrash, IconX, IconArrowRight, IconEdit, IconLink, IconOrg, IconPalette } from "../Icons";
import { CARD_COLOURS } from "../../lib/panacea/pieceControls";
import { useHoldToSelect } from "../../lib/touchSelect";
import { usePanacea } from "./context";
import { toMarkdown } from "../../lib/panacea/oldDoc";
import { cellWriter } from "../../lib/panacea/surfaces";
import { sendWords } from "../../lib/sendWords";
import "./BoardView.css";

/** A card's middle, for drawing a link to it; its height as last measured. */
const middle = (c: Card, h: number) => ({ x: c.x + c.w / 2, y: c.y + h / 2 });

/** What a live card shows of its piece (S-L2): a few lines, a few rows, or a picture. */
interface LiveShown { lines?: string[]; rows?: string[][]; picture?: string }

/**
 * A live card's body: the piece's work as it is now (S-L2), read-only (S-L3). A piece on the canvas is read from the canvas
 * itself; an app's window is asked of the server, again every few seconds while the card is on screen, so a change there
 * shows here a moment after it lands. A piece that is gone says so and keeps the last it showed.
 */
function LiveBody({ live }: { live: string }) {
  const api = usePanacea();
  const surface = api.canvas.surfaces.find((s) => s.id === live);
  const [fetched, setFetched] = useState<LiveShown | null | undefined>(undefined);
  useEffect(() => {
    if (surface || !live.startsWith("engine:")) return;
    let on = true;
    const read = () => fetch(`/api/sessions/${encodeURIComponent(api.sessionId)}/livecard?from=${encodeURIComponent(live)}`)
      .then((r) => (r.ok ? r.json() : null)).then((j: { card?: LiveShown | null } | null) => { if (on && j) setFetched(j.card ?? null); })
      .catch(() => undefined);
    void read();
    const stop = every(read, 4000);
    return () => { on = false; stop(); };
  }, [api.sessionId, live, surface]);
  let shown: LiveShown | null | undefined = fetched;
  if (surface?.kind === "image" && surface.artifact) shown = { picture: `/api/artifacts/${encodeURIComponent(surface.artifact)}` };
  else if (surface?.kind === "data" && surface.table) {
    const t = surface.table, write = t.columns.slice(0, 5).map((_, i) => cellWriter(t, i));
    shown = { rows: [t.columns.slice(0, 5).map((c) => c.name), ...t.rows.slice(0, 5).map((r) => r.slice(0, 5).map((v, i) => write[i]!(v)))] };
  } else if (surface?.kind === "doc" && surface.doc) {
    shown = { lines: toMarkdown(surface.doc.json).split("\n").map((l) => l.replace(/^[#>*\-\s]+/, "").trim()).filter(Boolean).slice(0, 5) };
  }
  if (shown === undefined) return <p className="pa-brd-live-wait">Reading…</p>;
  if (!shown) return <p className="pa-brd-live-wait">Nothing to show yet</p>;
  if (shown.picture) return <img className="pa-brd-live-pic" src={shown.picture} alt="" draggable={false} />;
  if (shown.rows?.length) {
    return (
      <table className="pa-brd-live-rows"><tbody>{shown.rows.map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j}>{v}</td>)}</tr>)}</tbody></table>
    );
  }
  return <div className="pa-brd-live-lines">{(shown.lines ?? []).map((l, i) => <p key={i}>{l}</p>)}</div>;
}

/** How each board on the canvas starts a card of the person's, for its right-click menu: the board opens it for typing, as a
    double-click on it does. */
const adders = new Map<string, () => void>();
export const addCardOn = (board: string) => adders.get(board)?.();

/**
 * A board surface: cards anywhere on it, links between them, Autora's questions as cards of their own. Double-click the
 * space for a card, double-click a card to write in it, drag a card to move it, drag from its dot onto another card to
 * link them, Delete takes away what is selected. Who writes the cards is in the board's own menu; it has no bars.
 */
export function BoardView({ surface }: { surface: Surface }) {
  const api = usePanacea();
  const board = surface.board;
  const root = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const arrow = useId().replace(/:/g, "");
  const [drag, setDrag] = useState<{ id: string; dx: number; dy: number } | null>(null);
  const [linking, setLinking] = useState<{ from: string; x: number; y: number } | null>(null);
  const [editing, setEditing] = useState<{ id: string; text: string; fresh: boolean } | null>(null);
  const [heights, setHeights] = useState<Record<string, number>>({});
  const [error, setError] = useState<string | null>(null);
  /** The card a finger has picked: only it has a "⋯" for the menu. */
  const [picked, setPicked] = useState<string | null>(null);
  /** The card's menu: which card, and where (in the board's own scrolled space) it is drawn, clear of the card. */
  const [menu, setMenu] = useState<{ id: string; x: number; y: number; line?: boolean } | null>(null);
  /** Put away, and the board keeps the keys (Escape from the menu gives them back to it). */
  const closeMenu = useCallback(() => { setMenu(null); root.current?.focus({ preventScroll: true }); }, []);
  const openMenu = (el: HTMLElement) => {
    const host = root.current;
    const id = el.closest<HTMLElement>("[data-card]")?.dataset.card;
    if (!host || !id) return;
    const r = host.getBoundingClientRect();
    const box = el.getBoundingClientRect();
    setMenu({ id, x: box.left - r.left + host.scrollLeft + box.width / 2 - 88, y: box.bottom - r.top + host.scrollTop + 6 });
  };
  /** A right-click on a card (or its menu key): the card's own menu, at the pointer, not the canvas's (S-M1, MN-8). */
  const cardMenu = (id: string, at: { clientX: number; clientY: number }) => {
    const host = root.current;
    if (!host) return;
    const r = host.getBoundingClientRect();
    setPicked(id);
    select(id);
    setMenu({ id, x: at.clientX - r.left + host.scrollLeft, y: at.clientY - r.top + host.scrollTop });
  };
  /** A click or right-click on a connector: it is selected, and its own menu opens at the pointer (NA-2). */
  const lineMenu = (id: string, at: { clientX: number; clientY: number }) => {
    const host = root.current;
    if (!host) return;
    const r = host.getBoundingClientRect();
    selectLink(id);
    setMenu({ id, line: true, x: at.clientX - r.left + host.scrollLeft, y: at.clientY - r.top + host.scrollTop });
  };
  // Cards are as tall as their words: measured after each draw, so links meet them in the middle.
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const next: Record<string, number> = {};
    el.querySelectorAll<HTMLElement>("[data-card]").forEach((c) => { next[c.dataset.card!] = c.offsetHeight; });
    setHeights((was) => (JSON.stringify(was) === JSON.stringify(next) ? was : next));
  }, [board, editing]);

  /** A finger held on a card: it is picked, and the "⋯" on it offers the menu (lib/touchSelect.ts). */
  const cardHold = useHoldToSelect({
    suppressMenu: true,
    onHold: (e) => {
      const id = (e.currentTarget as HTMLElement).dataset.card;
      if (!id) return;
      setPicked(id);
      select(id);
      const more = (e.currentTarget as HTMLElement).querySelector<HTMLElement>(".pa-brd-more");
      if (more) requestAnimationFrame(() => openMenu(more));
    },
  });

  const add = useRef(() => {});
  useEffect(() => {
    adders.set(surface.id, () => add.current());
    return () => { adders.delete(surface.id); };
  }, [surface.id]);

  if (!board) return <div className="pa-chart-empty">This board's cards are gone.</div>;
  const link = board.selLink;
  const flow = board.diagram === "flowchart";
  const write = (next: BoardState, label: string | null) => api.writeBoard(surface.id, next, label);
  const take = (r: BoardState | string, label: string) => { if (typeof r === "string") setError(r); else { setError(null); write(r, label); } };
  const at = (e: { clientX: number; clientY: number }) => {
    const matrix = svg.current?.getScreenCTM();
    return matrix ? boardPoint(matrix, { x: e.clientX, y: e.clientY }) : null;
  };
  const select = (id: string | undefined) => {
    setError(null);
    if (board.sel === id) { root.current?.focus({ preventScroll: true }); return; }
    const next: BoardState = { ...board };
    delete next.sel;
    delete next.selLink;
    if (id) next.sel = id;
    write(next, null);
    root.current?.focus({ preventScroll: true });
  };
  const selectLink = (id: string) => {
    setError(null);
    const next = { ...board, selLink: id };
    delete next.sel;
    write(next, null);
    root.current?.focus();
  };

  const newCard = (where: { x: number; y: number }, linkTo?: string) => {
    const made = addCard(board, { text: "", x: where.x, y: where.y, tone: surface.params.tone, shape: surface.params.shape, by: "person" });
    if (typeof made === "string") { setError(made); return; }
    setError(null);
    let next: BoardState = { ...made.board, sel: made.card.id };
    delete next.selLink;
    if (linkTo) { const l = linkCards(next, linkTo, made.card.id, "", surface.params.direction); if (typeof l !== "string") next = l.board; }
    write(next, linkTo ? "Answered a question" : "Added a card");
    setEditing({ id: made.card.id, text: "", fresh: true });
  };

  add.current = () => newCard(freeSpot(board));

  const finish = (keep: boolean) => {
    if (!editing) return;
    const card = board.cards.find((c) => c.id === editing.id);
    setEditing(null);
    if (!card) return;
    const text = editing.text.trim();
    if (!keep || !text) { if (editing.fresh && !card.text) take(removeCard(board, card.id), "Took away an empty card"); return; }
    if (text !== card.text) take(editCard(board, card.id, { text }), `Wrote "${text.slice(0, 24)}"`);
  };

  const grab = (card: Card, e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || editing?.id === card.id || (e.target as HTMLElement).closest("button, textarea, .pa-brd-dot")) return;
    e.stopPropagation();
    // A finger held on a card picks it, and the "⋯" on it offers the menu (lib/touchSelect.ts).
    cardHold.props.onPointerDown(e);
    const el = e.currentTarget;
    el.setPointerCapture?.(e.pointerId);
    const start = at(e);
    if (!start) return;
    const screen = { x: e.clientX, y: e.clientY };
    let moved = false;
    api.hold(true);
    const move = (ev: PointerEvent) => {
      cardHold.props.onPointerMove(ev as unknown as ReactPointerEvent<HTMLDivElement>);
      const point = at(ev);
      if (!point) return;
      const dx = point.x - start.x;
      const dy = point.y - start.y;
      if (Math.abs(ev.clientX - screen.x) + Math.abs(ev.clientY - screen.y) > 3) moved = true;
      if (moved) setDrag({ id: card.id, dx, dy });
    };
    const up = (ev: PointerEvent) => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      cardHold.props.onPointerUp(ev as unknown as ReactPointerEvent<HTMLDivElement>);
      api.hold(false);
      setDrag(null);
      if (ev.type === "pointercancel") return;
      const point = at(ev);
      if (moved && point) {
        const next = { ...board, sel: card.id };
        delete next.selLink;
        take(moveCard(next, card.id, card.x + point.x - start.x, card.y + point.y - start.y), "Moved a card");
      }
      // No double-click under a finger that can be counted on: a tap on the card that is already selected is how it is edited.
      else if (ev.pointerType === "touch" && board.sel === card.id && !card.ask) setEditing({ id: card.id, text: card.text, fresh: false });
      else select(card.id);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up, { once: true });
  };

  const pull = (card: Card, e: ReactPointerEvent<HTMLElement>) => {
    e.stopPropagation();
    e.preventDefault();
    const el = e.currentTarget;
    el.setPointerCapture?.(e.pointerId);
    const point = at(e);
    if (!point) return;
    api.hold(true);
    setLinking({ from: card.id, ...point });
    const move = (ev: PointerEvent) => { const next = at(ev); if (next) setLinking({ from: card.id, ...next }); };
    const up = (ev: PointerEvent) => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      api.hold(false);
      setLinking(null);
      const onto = (document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null)?.closest<HTMLElement>("[data-card]")?.dataset.card;
      if (ev.type !== "pointercancel" && onto && onto !== card.id) { const l = linkCards(board, card.id, onto, "", surface.params.direction); take(typeof l === "string" ? l : l.board, "Linked two cards"); }
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up, { once: true });
  };

  const key = (e: ReactKeyboardEvent) => {
    if (editing || (e.target as HTMLElement).closest("input, textarea, select, button") || (e.key !== "Delete" && e.key !== "Backspace")) return;
    if (link) { e.preventDefault(); e.stopPropagation(); take(unlink(board, link), "Took away a link"); }
    else if (board.sel) { e.preventDefault(); e.stopPropagation(); take(removeCard(board, board.sel), "Took away a card"); }
  };

  const h = (c: Card) => flow ? cardHeight(board, c) : heights[c.id] ?? 64;
  const pos = (c: Card) => (drag?.id === c.id ? { ...c, x: c.x + drag.dx, y: c.y + drag.dy } : c);
  const byId = new Map(board.cards.map((c) => [c.id, pos(c)]));
  const bounds = boardBounds(board);
  const room = { x: board.diagram !== undefined ? bounds.x : 0, y: board.diagram !== undefined ? bounds.y : 0, w: Math.max(bounds.w, 320), h: Math.max(bounds.h, 240) };

  return (
    <div className={`pa-brd-wrap${flow ? " pa-flowchart" : ""}`}>
      {/* No bars on the board (NA-2): who writes and Add node are in the board's own menu, a node's shape and links in the
          card's, a connector's direction, label and removal in its own (a click or right-click on the line). */}
      {error && <div className="pa-brd-error" role="alert">{error}</div>}
      <div
        ref={root}
        className="pa-brd"
        tabIndex={0}
        role="application"
        aria-label={`${surface.title}: a board of ${board.cards.length} cards`}
        onKeyDown={key}
        onPointerDown={(e) => { if (e.target === e.currentTarget || (e.target as HTMLElement).classList.contains("pa-brd-space")) { select(undefined); setPicked(null); setMenu(null); } }}
        onClick={(e) => {
          // A new board is a clean sheet: a finger's first touch is its first card. After that, and with a mouse, a double-click makes one.
          const p = board.cards.length || (e.nativeEvent as PointerEvent).pointerType !== "touch" || (e.target as HTMLElement).closest("[data-card]") ? null : at(e);
          if (p) newCard({ x: p.x - 88, y: p.y - 24 });
        }}
        onDoubleClick={(e) => {
          e.stopPropagation();
          if ((e.target as HTMLElement).closest("[data-card]")) return;
          const p = at(e);
          if (p) newCard({ x: p.x - 88, y: p.y - 24 });
        }}
      >
        <div className="pa-brd-space" style={{ width: room.w, height: room.h }}>
          <svg ref={svg} className="pa-brd-links" width={room.w} height={room.h} viewBox={`${room.x} ${room.y} ${room.w} ${room.h}`}>
            <defs>
              <marker id={`${arrow}-end`} markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M 0 0 L 8 4 L 0 8 Z" fill="var(--border-strong)" /></marker>
              <marker id={`${arrow}-start`} markerWidth="8" markerHeight="8" refX="1" refY="4" orient="auto"><path d="M 8 0 L 0 4 L 8 8 Z" fill="var(--border-strong)" /></marker>
            </defs>
            {board.links.map((l) => {
              const a = byId.get(l.from);
              const b = byId.get(l.to);
              if (!a || !b) return null;
              const { p, q } = flow ? connectorPoints(board, a, b, h(a), h(b)) : { p: middle(a, h(a)), q: middle(b, h(b)) };
              const direction = linkDirection(board, l);
              const label = linkLabelPoint(board, l, p, q);
              return (
                <g key={l.id} className={link === l.id ? "is-on" : ""}>
                  <line x1={p.x} y1={p.y} x2={q.x} y2={q.y} markerStart={direction === "backward" || direction === "both" ? `url(#${arrow}-start)` : undefined} markerEnd={direction === "forward" || direction === "both" ? `url(#${arrow}-end)` : undefined} />
                  <line className="pa-brd-hit" x1={p.x} y1={p.y} x2={q.x} y2={q.y} tabIndex={0} role="button" aria-label={`Select connector ${a.text} to ${b.text}${l.label ? `: ${l.label}` : ""}`} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " " || e.key === "ContextMenu") { e.preventDefault(); const r = e.currentTarget.getBoundingClientRect(); lineMenu(l.id, { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }); } }}
                    onPointerDown={(e) => { e.stopPropagation(); selectLink(l.id); }} onClick={(e) => lineMenu(l.id, e)}
                    onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); lineMenu(l.id, e); }} />
                  {l.label && <text className="pa-brd-label" x={label.x} y={label.y} onPointerDown={(e) => { e.stopPropagation(); selectLink(l.id); }} onClick={(e) => lineMenu(l.id, e)} onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); lineMenu(l.id, e); }}>{l.label}</text>}
                </g>
              );
            })}
            {linking && (() => { const a = byId.get(linking.from); if (!a) return null; const p = middle(a, h(a)); return <line className="is-pulling" x1={p.x} y1={p.y} x2={linking.x} y2={linking.y} />; })()}
          </svg>
          {board.cards.map((raw) => {
            const c = pos(raw);
            const open = editing?.id === c.id;
            return (
              <div
                key={c.id}
                data-card={c.id}
                className={`pa-brd-card is-${c.tone}${flow ? ` pa-flow-node shape-${cardShape(board, c)}` : ""}${c.ask ? " is-ask" : ""}${board.sel === c.id ? " is-selected" : ""}${picked === c.id ? " is-picked" : ""}${drag?.id === c.id ? " is-moving" : ""}`}
                style={{ left: c.x - room.x, top: c.y - room.y, width: c.w, ...(flow ? { minHeight: h(c) } : {}) }}
                tabIndex={0}
                aria-label={`${flow ? cardShape(board, c) : "Card"}: ${c.text || "Empty"}`}
                onFocus={() => { if (!editing) select(c.id); }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !editing && c.live) { e.preventDefault(); api.goTo(c.live); }
                  else if (e.key === "Enter" && !editing && !c.ask) { e.preventDefault(); setEditing({ id: c.id, text: c.text, fresh: false }); }
                  else if (!editing && (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10"))) {
                    e.preventDefault(); e.stopPropagation();
                    const b = e.currentTarget.getBoundingClientRect();
                    cardMenu(c.id, { clientX: b.left + 12, clientY: b.bottom + 6 });
                  }
                }}
                onContextMenu={(e) => { if (open) return; e.preventDefault(); e.stopPropagation(); cardMenu(c.id, e); }}
                onPointerDown={(e) => grab(raw, e)}
                onPointerUp={(e) => cardHold.props.onPointerUp(e)}
                onPointerCancel={(e) => cardHold.props.onPointerCancel(e)}
                onClickCapture={cardHold.props.onClickCapture}
                // A live card is its piece's, edited there: a double-click goes to it (S-L3).
                onDoubleClick={(e) => { e.stopPropagation(); if (c.live) api.goTo(c.live); else if (!c.ask) setEditing({ id: c.id, text: c.text, fresh: false }); }}
              >
                {flow && <svg className="pa-flow-shape" viewBox={`0 0 ${c.w} ${h(c)}`} aria-hidden="true"><path d={shapePath(cardShape(board, c), c.w, h(c))} /></svg>}
                {c.ask && <span className="pa-brd-tag">Autora asks</span>}
                {c.live && <span className="pa-brd-tag is-live" title={`Live from ${c.text}, whole: double-click to go to it`}>Live · {c.text}</span>}
                {c.live && !open ? <LiveBody live={c.live} /> : open ? (
                  <textarea
                    className="jf-field"
                    autoFocus
                    value={editing.text}
                    maxLength={400}
                    aria-label="The card's words"
                    placeholder={flow ? "Name this step" : "Write here"}
                    onChange={(e) => setEditing({ ...editing, text: e.target.value })}
                    onBlur={() => finish(true)}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); finish(true); }
                      else if (e.key === "Escape") { e.preventDefault(); finish(false); }
                    }}
                  />
                ) : (
                  <p>{c.text || <i>Empty</i>}</p>
                )}
                {picked === c.id && (
                  <button type="button" className="pa-brd-more" aria-label={`Menu for ${c.text || "this card"}`} aria-haspopup="menu" onClick={(e) => openMenu(e.currentTarget)}><IconMoreH size={13} /></button>
                )}
                {c.ask && (
                  <span className="pa-brd-acts">
                    <button type="button" onClick={() => newCard({ x: c.x + c.w + 24, y: c.y }, c.id)}>Answer</button>
                    <button type="button" aria-label="Not this question" onClick={() => take(removeCard(board, c.id), "Waved a question away")}><IconX size={10} /></button>
                  </span>
                )}
                {!open && <i className="pa-brd-dot" role="button" aria-label="Drag onto another card to link them" onPointerDown={(e) => pull(raw, e)} />}
              </div>
            );
            })}
          </div>
          {/* The picked card's menu, at its "⋯" and clear of the card (a finger's way to what a right-click does). It is the
              shared piece menu (BoardMenu, MN-1): Ask Autora at its top, the same keys and the same way of going away. */}
          {menu && !menu.line && (() => {
            const c = board.cards.find((x) => x.id === menu.id);
            if (!c) return null;
            const thing = flow ? "node" : "card";
            const others = board.cards.filter((x) => x.id !== c.id).slice(0, 24);
            return (
              <BoardMenu
                x={menu.x} y={menu.y} label="Card" onClose={closeMenu} pins="card"
                ask={(words) => {
                  const card = c.text.trim().slice(0, 400);
                  void sendWords(api.sessionId, `[Autora board, ${surface.title}] ${words.slice(0, 4000)}${card ? `\n<selection>\n${card}\n</selection>` : ""}`, { words });
                }}
                items={[
                  // Autora's question is answered, not written in; a live card is written in its own piece (S-L3).
                  ...(c.ask ? [{ label: "Answer", icon: <IconEdit size={15} />, act: () => newCard({ x: c.x + c.w + 24, y: c.y }, c.id) }]
                    : c.live ? [{ label: "Go to its piece", icon: <IconArrowRight size={15} />, act: () => api.goTo(c.live!) }]
                    : [{ label: "Write in it", icon: <IconEdit size={15} />, act: () => setEditing({ id: c.id, text: c.text, fresh: false }) }]),
                  { label: `Add a ${thing}`, icon: <IconPlus size={15} />, act: () => newCard(freeSpot(board, { x: c.x, y: c.y })) },
                  // Its colour, a node's shape and its links are its own settings, in its menu, not on a bar (NA-7).
                  ...(!c.ask ? [{ label: "Colour", icon: <IconPalette size={15} />, items: CARD_COLOURS.map((t) => ({
                    label: t.label, on: t.value === c.tone, icon: <i className="pa-tone" style={{ background: t.color }} />, act: () => take(editCard(board, c.id, { tone: t.value }), `Coloured a ${thing}`),
                  })) }] : []),
                  ...(flow ? [{ label: "Shape", icon: <IconOrg size={15} />, items: SHAPES.map((shape) => ({ label: SHAPE_NAME[shape], on: shape === cardShape(board, c), act: () => take(editCard(board, c.id, { shape }), "Changed node shape") })) }] : []),
                  ...(others.length ? [{ label: "Connect to", icon: <IconLink size={15} />, items: others.map((x) => ({ label: (x.text || "Empty").slice(0, 40), act: () => {
                    const result = linkCards(board, c.id, x.id, "", surface.params.direction);
                    take(typeof result === "string" ? result : result.board, `Connected ${thing}s`);
                  } })) }] : []),
                  { label: `Delete the ${thing}`, icon: <IconTrash size={15} />, sep: true, keys: "Delete", act: () => take(removeCard(board, c.id), `Took away a ${thing}`) },
                ]}
              />
            );
          })()}
          {/* A connector's own menu: its direction, its label and taking it away (NA-2). */}
          {menu?.line && (() => {
            const l = board.links.find((x) => x.id === menu.id);
            if (!l) return null;
            const now = linkDirection(board, l);
            return (
              <BoardMenu
                x={menu.x} y={menu.y} label="Connector" onClose={closeMenu} pins="connector"
                items={[
                  { label: "Direction", icon: <IconArrowRight size={15} />, items: DIRECTIONS.map((d) => ({ label: DIRECTION_NAME[d], on: d === now, act: () => take(editLink(board, l.id, { direction: d }), "Changed connector direction") })) },
                  { label: "Label", icon: <IconEdit size={15} />, controls: () => (
                    <label className="pa-brd-field">
                      <input className="pa-input" aria-label="Connector label" maxLength={40} defaultValue={l.label}
                        onBlur={(e) => { if (e.target.value !== l.label) take(editLink(board, l.id, { label: e.target.value }), "Changed connector label"); }}
                        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); closeMenu(); } }} />
                      {!flow && <span className="pa-note">Links group ideas; they don't make a sequence.</span>}
                    </label>
                  ) },
                  { label: "Delete the connector", icon: <IconTrash size={15} />, keys: "Delete", act: () => take(unlink(board, l.id), "Removed connector") },
                ]}
              />
            );
          })()}
        </div>
      </div>
    );
  }
