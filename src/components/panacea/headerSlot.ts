import { useEffect, useLayoutEffect, useState, type RefObject } from "react";
import { PIECE_BAR_SLOT } from "../../lib/workspace";

/** A place the app's header keeps for the canvas (lib/workspace.ts), once it is in the page: the header is drawn before the canvas is, but a
    canvas can outlive a header that is redrawn. */
export function useHeaderSlot(id: string): HTMLElement | null {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const find = () => setSlot(document.getElementById(id));
    find();
    const watch = new MutationObserver(find);
    const header = document.querySelector(".top");
    if (header) watch.observe(header, { childList: true });
    return () => watch.disconnect();
  }, [id]);
  return slot;
}

/** The least of the header the chat's name is held to, so it can still be read (App.tsx, `data-name-room`). */
const NAME_MIN = 120;

/**
 * Where a maximised piece's handle stands (docs/PANACEA-SPEC.md, S-W4): the piece has the canvas's whole area, so "just outside its
 * top-left corner" is in the app's header. The chat's name in front of it ends where the piece begins (`--chat-name`, the width it is
 * given, and `--chat-give`, that it keeps it), so each name stands over what it names. Null while `on` is false.
 */
export function usePieceBar(board: RefObject<HTMLElement | null>, on: boolean): HTMLElement | null {
  const slot = useHeaderSlot(PIECE_BAR_SLOT);
  useLayoutEffect(() => {
    const el = board.current, header = slot?.closest<HTMLElement>(".top"), name = header?.querySelector(".session-btn");
    if (!on || !el || !header || !name) return;
    const place = () => {
      const room = el.getBoundingClientRect().left - name.getBoundingClientRect().left - (parseFloat(getComputedStyle(header).columnGap) || 0);
      // With the conversation along the foot the piece begins where the header does: the two names just follow each other.
      if (room < NAME_MIN) { leave(); return; }
      header.style.setProperty("--chat-name", `${Math.round(room)}px`);
      header.style.setProperty("--chat-give", "0");
    };
    const leave = () => { header.style.removeProperty("--chat-name"); header.style.removeProperty("--chat-give"); };
    place();
    const watch = new ResizeObserver(place);
    watch.observe(el);
    return () => { watch.disconnect(); leave(); };
  }, [board, slot, on]);
  return on ? slot : null;
}
