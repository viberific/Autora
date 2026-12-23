/**
 * The page's theme, for the editors that live in a sandboxed frame.
 *
 * A frame without `allow-same-origin` (the PDF editor, the Word / Excel /
 * PowerPoint editors) cannot read the page's custom properties. The page sends
 * the resolved tokens instead, when the frame loads and whenever the theme, the
 * font or the text size changes; the frame lays them on its root as
 * `--autora-*`, which its own stylesheet reads with dark literals as fallbacks
 * (so a frame opened on its own still looks right). The same names in both.
 *
 * Whether the page is light or dark goes with them (`--autora-scheme`), because
 * an editor has to be told as well as coloured: a sheet's grid and a PDF's room
 * are painted from the editor's own light or dark, not from a token. So does whether
 * its pages are dark (`--autora-pages`, lib/darkPages.ts); a frame whose menu has
 * Dark pages says the person's choice back (`autora:dark-pages`).
 *
 * A frame asks as its script starts (`autora:theme?`), so it is right before the
 * editor draws anything; the page also tells it when it loads, and on a change.
 * Until then the frame is not shown (`data-themed`, styles/16-pdf-window.css): an
 * editor's page before its script is a dark rectangle, a flash in a light window.
 *
 * OpenCut has its own, older channel (`autora:opencut:theme`); it will move
 * here the next time it is touched.
 */
import { useEffect, type RefObject } from "react";
import { chooseDarkPages, darkPages, onDarkPagesElsewhere } from "./darkPages";
import { schemeNow } from "./scheme";

/** [name in the frame, token on this page]. */
const TOKENS: Array<[string, string]> = [
  ["--autora-bg", "--bg"], ["--autora-s1", "--s1"], ["--autora-s2", "--s2"], ["--autora-s3", "--s3"], ["--autora-s4", "--s4"],
  ["--autora-sink", "--sink"], ["--autora-border", "--border"], ["--autora-border-strong", "--border-strong"],
  ["--autora-text", "--text"], ["--autora-text-2", "--text-2"], ["--autora-text-3", "--text-3"],
  ["--autora-accent", "--accent"], ["--autora-accent-rgb", "--accent-rgb"], ["--autora-accent-deep", "--accent-deep"],
  ["--autora-accent-light", "--accent-light"], ["--autora-on-accent", "--on-accent"],
  ["--autora-accent-soft", "--accent-soft"], ["--autora-accent-line", "--accent-line"],
  ["--autora-accent-2", "--accent-2"], ["--autora-accent-2-rgb", "--accent2-rgb"],
  ["--autora-live", "--live"], ["--autora-live-rgb", "--live-rgb"],
  ["--autora-warn", "--warn"], ["--autora-warn-rgb", "--warn-rgb"],
  ["--autora-danger", "--danger"], ["--autora-danger-rgb", "--danger-rgb"],
  // The one scrim behind what opens over the work (R18): a frame's All tools dims and frosts the way the page's dialogs do.
  ["--autora-scrim", "--scrim"], ["--autora-scrim-blur", "--scrim-blur"],
  // A hover wash and a hairline are white on dark and dark on light, and a shadow is lighter on light.
  ["--autora-line-rgb", "--line-rgb"], ["--autora-shadow", "--shadow"], ["--autora-shadow-lg", "--shadow-lg"],
  // The menu a frame draws is the page's menu to the person: its letters, and the text size they chose in Settings.
  ["--autora-font", "--sans"], ["--autora-ts", "--ts"],
];

function frameThemeVars(): Record<string, string> {
  const css = getComputedStyle(document.documentElement);
  const out: Record<string, string> = { "--autora-scheme": schemeNow(), "--autora-pages": darkPages() ? "dark" : "light" };
  for (const [to, from] of TOKENS) {
    const v = css.getPropertyValue(from).trim();
    if (v) out[to] = v;
  }
  return out;
}

/** Calls back whenever this page's theme, font or text size changes. */
export function onThemeChange(then: () => void): () => void {
  window.addEventListener("autora-theme", then);
  const watch = new MutationObserver(then);
  watch.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "style"] });
  return () => { window.removeEventListener("autora-theme", then); watch.disconnect(); };
}

/** Tokens of this page as plain "#rrggbb", each laid over `--bg` when it is see-through: for an editor that is drawn, not styled. */
export function plainColours<K extends string>(tokens: Record<K, string>): Record<K, string> {
  const css = getComputedStyle(document.documentElement);
  const g = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true });
  const out = {} as Record<K, string>;
  for (const k of Object.keys(tokens) as K[]) {
    if (!g) continue;
    for (const token of ["--bg", tokens[k]]) { g.fillStyle = css.getPropertyValue(token).trim() || "transparent"; g.fillRect(0, 0, 1, 1); }
    out[k] = `#${[...g.getImageData(0, 0, 1, 1).data.slice(0, 3)].map((n) => n.toString(16).padStart(2, "0")).join("")}`;
  }
  return out;
}

/**
 * Keep a frame's theme in step with this page's: when the frame asks and when it loads (any frame the ref points at,
 * however often it is re-created), and on every change after.
 */
export function useFrameTheme(frame: RefObject<HTMLIFrameElement>): void {
  useEffect(() => {
    const send = () => {
      if (!frame.current?.contentWindow) return;
      frame.current.contentWindow.postMessage({ type: "autora:theme", vars: frameThemeVars() }, "*");
    };
    const first = () => { send(); frame.current?.setAttribute("data-themed", "yes"); };
    /* A frame's load event does not bubble, but it can be caught on the way down -- from the document: a load event's path
       stops there and never reaches the window, so a listener on the window hears nothing at all. */
    const onLoad = (e: Event) => { if (e.target === frame.current) first(); };
    document.addEventListener("load", onLoad, true);
    const onAsk = (e: MessageEvent) => {
      if (!e.source || e.source !== frame.current?.contentWindow) return;
      const said = e.data as { type?: unknown; on?: unknown } | null;
      if (said?.type === "autora:theme?") first();
      else if (said?.type === "autora:dark-pages" && typeof said.on === "boolean") chooseDarkPages(said.on);
    };
    window.addEventListener("message", onAsk);
    const themed = onThemeChange(send);
    const elsewhere = onDarkPagesElsewhere(send);
    send();
    return () => {
      document.removeEventListener("load", onLoad, true);
      window.removeEventListener("message", onAsk);
      themed();
      elsewhere();
    };
  }, [frame]);
}
