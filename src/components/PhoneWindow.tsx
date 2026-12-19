import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useWindowFull } from "../lib/fullscreen";
import { usePhoneState } from "../lib/phonedesk";
import { onPieceAction, pieceAction, pieceStatusOf, setPieceStatus } from "../lib/pieceBus";
import { useHoldToSelect } from "../lib/touchSelect";
import { BoardMenu, type BoardMenuIcon, type BoardMenuItem } from "./panacea/BoardMenu";
import { IconArrowDown, IconArrowLeft, IconArrowUp, IconFolder, IconGrid, IconHand, IconLink, IconMaximize, IconMinimize, IconPhone, IconX } from "./Icons";

/**
 * Autora Phone: the phone piece.
 *
 * A real Android phone beside the conversation, driven by phonedriver (server/phone.ts). The screen is a picture fetched
 * again every time the phone moves on, by either of us; the same screen as text sits beside it, which is what the agent
 * actually reads and what a tap names. The person can tap the picture themselves -- their tap goes through the server, so
 * the agent's next read sees it -- and can take the phone off the agent while they do.
 *
 * A piece (docs/PANACEA-SPEC.md, section 3): no window bar and no row of keys. Its name (the device) is on the handle, and
 * Back, Home, Recents, scrolling and Take control are in its right-click menu (a right-click on the screen, the menu key,
 * or a finger held on the screen on a phone), the shared one (BoardMenu).
 *
 * Nothing here holds the phone's state: the server does, so a window opened again shows where the phone really is.
 */
export function PhoneWindow({ sessionId, phone }: { sessionId: string; phone: boolean }) {
  const state = usePhoneState();
  const [shot, setShot] = useState<string | null>(null);
  const [text, setText] = useState<string | null>(null);
  const [trouble, setTrouble] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [full, setFull] = useWindowFull();
  const [menu, setMenu] = useState<{ x: number; y: number; at: { x: number; y: number } } | null>(null);
  const rev = useRef<number | undefined>(undefined);
  const root = useRef<HTMLDivElement>(null);

  const base = `/api/phone/${encodeURIComponent(sessionId)}`;
  const device = state.trouble ? "No phone connected" : state.device ? state.device.replace(/^android:/, "") : "The phone";

  /** Where the menu is drawn: on the board, over the pieces; on a phone over the page, since the chat's sheet lies over the
      board there and would cover it. */
  const phoneRef = useRef(phone);
  phoneRef.current = phone;
  const menuHost = useCallback((): HTMLElement | null => (phoneRef.current ? document.body : root.current?.closest<HTMLElement>(".pa-board") ?? root.current), []);
  /** Open the menu at a point of the page (client pixels), drawn where its host is. */
  const openAt = useCallback((cx: number, cy: number) => {
    const host = menuHost();
    if (!host) return;
    const hr = host === document.body ? { left: 0, top: 0 } : host.getBoundingClientRect();
    const hk = host === root.current && host.offsetWidth ? host.getBoundingClientRect().width / host.offsetWidth : 1;
    const x = (cx - hr.left) / hk, y = (cy - hr.top) / hk;
    if (Number.isFinite(x) && Number.isFinite(y)) setMenu({ x, y, at: { x, y } });
  }, [menuHost]);
  const closeMenu = useCallback(() => setMenu(null), []);

  /** A new picture, and the text beside it. `force` is for the person's own tap, which never waits for the next tick. */
  const refresh = useCallback(async (force = false) => {
    if (!force && rev.current === state.rev && shot) return;
    rev.current = state.rev;
    try {
      const [pic, words] = await Promise.all([fetch(`${base}/screen`), fetch(`${base}/text`)]);
      if (pic.ok) {
        const blob = await pic.blob();
        setShot((old) => {
          if (old) URL.revokeObjectURL(old);
          return URL.createObjectURL(blob);
        });
        setTrouble(null);
      } else {
        const why = (await pic.json().catch(() => ({}))) as { error?: string };
        setTrouble(why.error ?? "The phone did not answer.");
      }
      setText(words.ok ? ((await words.json()) as { text: string }).text : null);
    } catch {
      setTrouble("The phone did not answer.");
    }
  }, [base, state.rev, shot]);

  // Every move, by either of us, takes a new picture.
  useEffect(() => { void refresh(); }, [refresh]);

  // And a slow tick, for a screen that changes on its own (a clock, a loading page).
  useEffect(() => {
    const t = setInterval(() => { if (!document.hidden) void refresh(true); }, 4000);
    return () => clearInterval(t);
  }, [refresh]);

  useEffect(() => () => { if (shot) URL.revokeObjectURL(shot); }, [shot]);

  const act = useCallback(async (body: Record<string, string>) => {
    setBusy(true);
    try {
      const r = await fetch(`${base}/act`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!r.ok) {
        const why = (await r.json().catch(() => ({}))) as { error?: string };
        setTrouble(why.error ?? "That did not work.");
      }
      await refresh(true);
    } finally {
      setBusy(false);
    }
  }, [base, refresh]);

  const tap = (e: React.MouseEvent<HTMLImageElement>) => {
    const img = e.currentTarget;
    const box = img.getBoundingClientRect();
    // The picture is the screen's own points at one pixel each: a click maps straight to a point.
    const x = Math.round(((e.clientX - box.left) / box.width) * img.naturalWidth);
    const y = Math.round(((e.clientY - box.top) / box.height) * img.naturalHeight);
    void act({ action: "tap", target: `${x},${y}` });
  };

  const hold = useCallback(() => void fetch(`${base}/held`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ held: !state.held }),
  }), [base, state.held]);

  // A finger held on the screen opens the menu (S-M1); a mouse taps with a plain click, and right-clicks for the menu.
  const fingerHold = useHoldToSelect({
    onHold: (e) => { if (e.pointerType !== "mouse") openAt(e.clientX, e.clientY); },
    suppressMenu: true,
  });

  // The handle says whose the phone is and what it is doing; the board's handle asks for the menu.
  useEffect(() => {
    setPieceStatus("phone", { name: state.held ? `${device} (yours)` : device, working: busy ? "Working" : undefined });
  }, [busy, device, state.held]);
  useEffect(() => onPieceAction("phone", (action) => {
    if (action !== "menu") return false;
    const r = root.current?.getBoundingClientRect();
    if (r) openAt(r.left + Math.min(48, r.width / 3), r.top + Math.min(48, r.height / 3));
    return true;
  }), [openAt]);

  /** The menu: the phone's keys and who has it, then the piece's own (S-M6: what does not apply is left out). */
  const buildMenu = (): { icons: BoardMenuIcon[]; items: BoardMenuItem[] } => {
    const live = !state.trouble && !busy;
    const key = (k: string) => () => void act({ action: "press", key: k });
    const scroll = (d: string) => () => void act({ action: "scroll", direction: d });
    const take = { label: state.held ? "Hand back" : "Take control", icon: <IconHand size={16} />, on: state.held, act: hold, why: "Always here" };
    const icons: BoardMenuIcon[] = live
      ? [
          { label: "Back", icon: <IconArrowLeft size={16} />, act: key("back"), why: "The phone's own keys" },
          { label: "Home", icon: <IconPhone size={16} />, act: key("home"), why: "The phone's own keys" },
          { label: "Recents", icon: <IconGrid size={16} />, act: key("recents"), why: "The phone's own keys" },
          take,
        ]
      : state.trouble ? [] : [take];
    const items: BoardMenuItem[] = [];
    if (live) {
      items.push({ label: "Phone", icon: <IconPhone size={15} />, items: [
        { label: "Back", icon: <IconArrowLeft size={15} />, act: key("back") },
        { label: "Home", icon: <IconPhone size={15} />, act: key("home") },
        { label: "Recents", icon: <IconGrid size={15} />, act: key("recents") },
        { label: "Scroll down", icon: <IconArrowDown size={15} />, act: scroll("down") },
        { label: "Scroll up", icon: <IconArrowUp size={15} />, act: scroll("up") },
      ] });
    }
    const maxed = pieceStatusOf("phone").maxed;
    items.push({ label: "File", icon: <IconFolder size={15} />, items: [
      ...(state.trouble ? [] : [{ label: state.held ? "Hand back" : "Take control", icon: <IconHand size={15} />, act: hold }]),
      ...(pieceStatusOf("phone").links ? [{ label: "Link to…", icon: <IconLink size={15} />, act: () => pieceAction("phone", "linkto") }] : []),
      { label: maxed || (phone && full) ? "Restore" : phone ? "Full screen" : "Maximise", icon: maxed || (phone && full) ? <IconMinimize size={15} /> : <IconMaximize size={15} />,
        act: () => { if (!pieceAction("phone", "max")) setFull(!full); } },
      { label: "Close", icon: <IconX size={15} />, act: () => pieceAction("phone", "close") },
    ] });
    // BoardMenu closes itself before an entry runs.
    const told = (it: BoardMenuItem): BoardMenuItem => ("items" in it ? { ...it, items: it.items.map((e) => ({ ...e, act: () => { closeMenu(); e.act(); } })) } : "act" in it ? { ...it, act: () => { closeMenu(); it.act(); } } : it);
    return { icons: icons.map((i) => ({ ...i, act: () => { closeMenu(); i.act(); } })), items: items.map(told) };
  };

  /** Something the menu cannot do, asked of the agent in this chat. */
  const ask = useCallback((words: string) => {
    closeMenu();
    const said = words.trim().slice(0, 4000);
    if (!said) return;
    void fetch(`/api/sessions/${encodeURIComponent(sessionId)}/message`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: `[Autora Phone: ${device.slice(0, 80)}] ${said}`, fromDoc: true }),
    }).then((r) => { if (!r.ok) setTrouble("That did not reach Autora. Try again."); }).catch(() => setTrouble("That did not reach Autora. Try again."));
  }, [closeMenu, device, sessionId]);

  return (
    <div ref={root} className={`pdf-window phone-window is-windowless ${phone ? "is-phone" : "is-desk"}${phone && full ? " is-full" : ""}`}
      onContextMenu={(e) => {
        e.preventDefault();
        if (fingerHold.isHolding()) return;
        openAt(e.clientX, e.clientY);
      }}
      onKeyDown={(e) => {
        if (e.key !== "ContextMenu" && !(e.shiftKey && e.key === "F10")) return;
        e.preventDefault();
        const r = root.current?.getBoundingClientRect();
        if (r) openAt(r.left + 24, r.top + 24);
      }}>
      {(trouble || state.trouble) && <div className="pdf-problem" role="status">{trouble ?? state.trouble}</div>}
      <div className="phone-stage">
        {shot
          ? <img className="phone-shot" src={shot} alt="The phone's screen" onClick={tap} draggable={false} tabIndex={0}
              onPointerDown={fingerHold.props.onPointerDown} onPointerMove={fingerHold.props.onPointerMove} onPointerUp={fingerHold.props.onPointerUp}
              onPointerCancel={fingerHold.props.onPointerCancel} onPointerLeave={fingerHold.props.onPointerLeave} onClickCapture={fingerHold.props.onClickCapture} />
          : <p className="phone-empty">{state.trouble ?? "Waiting for the phone…"}</p>}
        {text && <pre className="phone-text">{text}</pre>}
      </div>
      {menu && (() => {
        const { icons, items } = buildMenu();
        const host = menuHost();
        const m = <BoardMenu x={menu.x} y={menu.y} at={menu.at} label={device} icons={icons} items={items} pins="phone" onClose={closeMenu} ask={ask} />;
        return host && host !== root.current ? createPortal(m, host) : m;
      })()}
    </div>
  );
}
