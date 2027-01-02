import { useEffect, type RefObject } from "react";

/**
 * The app's keyboard: Ctrl+K (or Cmd+K) to find anything, Alt+K for the Mind, Alt+V for live voice, "/" to the message box, Escape to close the sheets. A
 * bare letter is never a shortcut: someone who clicked the empty canvas and typed "make me a game" was taken to the Mind
 * page at the k (docs/archive/TRY-IT-2026-11-19-GAME.md, F4). A letter with nothing focused is the start of a message, so on the
 * chat it goes to the message box and is typed there. Escape in a field leaves the field.
 */
export function useAppShortcuts(opts: {
  page: string;
  /** The message box. */
  composer: RefObject<HTMLTextAreaElement | null>;
  /** Alt+K: to the Mind, or back to the chat from it. */
  toggleMind: () => void;
  /** Alt+V: live voice, when the chat is live. */
  voice: { live: boolean; ready: boolean; blocked: boolean; toggle: () => void; explain: () => void };
  /** Ctrl+K or Cmd+K, a field or not. */
  find: () => void;
  /** Escape outside a field. */
  closeSheets: () => void;
}) {
  const { page, composer, toggleMind, voice, find, closeSheets } = opts;
  const { live, ready, blocked, toggle, explain } = voice;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing = !!target && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));

      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.code === "KeyK" && !e.defaultPrevented) {
        e.preventDefault();
        find();
        return;
      }
      if (e.key === "Escape" && typing) {
        target!.blur();
        return;
      }
      if (typing || e.metaKey || e.ctrlKey) return;

      if (e.altKey) {
        if (e.code === "KeyK") {
          e.preventDefault();
          toggleMind();
        } else if (e.code === "KeyV") {
          e.preventDefault();
          if (!live) return;
          if (ready) toggle();
          else if (blocked) explain();
        }
        return;
      }
      const printable = e.key.length === 1 && e.key !== " " && !e.repeat;
      if (printable && e.key !== "/" && page === "chat" && composer.current && !document.querySelector("[role=dialog], [aria-modal=true]")) {
        composer.current.focus();
        return;
      }

      switch (e.key) {
        case "/":
          e.preventDefault();
          composer.current?.focus();
          break;
        case "Escape":
          closeSheets();
          break;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [page, composer, toggleMind, live, ready, blocked, toggle, explain, find, closeSheets]);
}
