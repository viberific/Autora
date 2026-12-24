import { useCallback, useSyncExternalStore } from "react";

/**
 * What a phone is, said once: the stylesheets' `@media (--phone)` (vite.config.ts writes these in) and `usePhone()` are the
 * same question. A narrow window, or a touch screen the size of a phone's whichever way it is held: on its side a phone is as
 * wide as a small tablet, and by its width alone it was given the computer's layout in 390px of height. It goes by the screen, not the
 * page, so a tablet whose page the keyboard makes short stays a tablet; an iPhone says its width is the short side either way up, an
 * Android phone turns both, so either side counts.
 */
const HANDSET = ["(pointer: coarse) and (max-device-width: 500px)", "(pointer: coarse) and (max-device-height: 500px)"];

export const SCREENS: Record<string, string> = {
  /** A phone, either way up, or a window as narrow as one. */
  "--phone": ["(max-width: 680px)", ...HANDSET].join(", "),
  /** The rest: a tablet, a laptop, a desktop. */
  "--not-phone": ["(pointer: fine)", "(pointer: none)", "(min-device-width: 501px) and (min-device-height: 501px)"].map((q) => `(min-width: 681px) and ${q}`).join(", "),
  /** A phone held on its side: wide, and hardly any height. */
  "--sideways": HANDSET.map((q) => `(min-width: 501px) and ${q}`).join(", "),
  /** The same with its keyboard up, where that makes the page shorter (Android; an iPhone says so with `data-keyboard`, lib/keyboard.ts). */
  "--sideways-typing": HANDSET.map((q) => `(min-width: 501px) and (max-height: 270px) and ${q}`).join(", "),
};

function useScreen(name: keyof typeof SCREENS): boolean {
  const query = SCREENS[name]!;
  const subscribe = useCallback((notify: () => void) => {
    if (typeof matchMedia !== "function") return () => undefined;
    const list = matchMedia(query);
    list.addEventListener("change", notify);
    return () => list.removeEventListener("change", notify);
  }, [query]);
  return useSyncExternalStore(subscribe, () => typeof matchMedia === "function" && matchMedia(query).matches, () => false);
}

/** The app is on a phone, either way up. */
export const usePhone = (): boolean => useScreen("--phone");
/** The phone is held on its side: the conversation stands beside the work, not over its foot (docs/PANACEA-SPEC.md, S-F1a). */
export const useSideways = (): boolean => useScreen("--sideways");
