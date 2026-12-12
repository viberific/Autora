/**
 * The shortcuts the canvas's own menus show beside their entries (docs/PANACEA-SPEC.md, S-S4): every entry that has a key
 * shows it, written the way the person's keyboard says it (Ctrl on Windows and Linux, ⌘ on a Mac). The keys themselves are
 * handled where they always were (PanaceaWindow.tsx onKey, a piece's own key handler in Board.tsx); this only names them.
 */
type ShortcutFor = "undo" | "redo" | "save" | "rename" | "remove" | "add" | "menu" | "paste";

/** Whether this is a Mac, by the browser's own word. A phone or tablet has no keys to show, and is never asked. */
export function isMac(nav: { platform?: string; userAgent?: string } | undefined = typeof navigator === "undefined" ? undefined : navigator): boolean {
  if (!nav) return false;
  return /Mac/i.test(nav.platform ?? "") || /Macintosh|Mac OS X/i.test(nav.userAgent ?? "");
}

/** The shortcut for an entry, as the menu shows it: "Ctrl+Z" or "⌘Z". */
export function shortcut(what: ShortcutFor, mac = isMac()): string {
  switch (what) {
    case "undo": return mac ? "⌘Z" : "Ctrl+Z";
    case "redo": return mac ? "⌘⇧Z" : "Ctrl+Y";
    case "save": return mac ? "⌘S" : "Ctrl+S";
    case "rename": return "F2";
    case "remove": return mac ? "⌫" : "Del";
    case "add": return "/";
    case "menu": return "Shift+F10";
    case "paste": return mac ? "⌘V" : "Ctrl+V";
  }
}
