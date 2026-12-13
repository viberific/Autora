/**
 * "Are you sure?", in the app's own dialog instead of the browser's.
 *
 *     if (!(await sure("Delete this file?", "Delete"))) return;
 *
 * The browser's confirm() is an unthemed system box, awkward in an installed
 * app and impossible to reach with a screen reader's usual tools on some
 * phones. `SureHost` (mounted once, in App) draws this one. Without a host
 * (a test, say) it falls back to confirm().
 */
import { useSyncExternalStore } from "react";

type Answer = boolean | "other" | "more";
type Question = {
  message: string; yes: string;
  /** A third answer between Cancel and `yes` ("Don't save"); the dialog then shows `yes` as the main button, not a danger one. */
  other?: string;
  /** A fourth answer, beside `other` (a dropped document: Insert, Open beside, Replace). */
  more?: string;
  settle: (answer: Answer) => void;
};

let current: Question | null = null;
let mounted = 0;
const listeners = new Set<() => void>();
const tell = () => { for (const l of listeners) l(); };

function ask(message: string, yes: string, other?: string, more?: string): Promise<Answer> {
  // A second question while one is open answers the first with a no.
  current?.settle(false);
  return new Promise((resolve) => {
    current = {
      message,
      yes,
      ...(other ? { other } : {}),
      ...(more ? { more } : {}),
      settle: (answer) => { if (current?.settle === settle) { current = null; tell(); } resolve(answer); },
    };
    const settle = current.settle;
    tell();
  });
}

export function sure(message: string, yes = "Delete"): Promise<boolean> {
  if (mounted === 0) return Promise.resolve(window.confirm(message));
  return ask(message, yes).then((a) => a === true);
}

/**
 * Three answers: `yes`, `other`, or Cancel (Escape, a click outside). For closing work that is not saved (S-W8):
 * Save, Don't save, Cancel. Without a host it asks the browser twice: save it, and if not, close it anyway.
 */
export function sureOr(message: string, yes: string, other: string): Promise<"yes" | "other" | "cancel"> {
  if (mounted === 0) {
    if (window.confirm(`${message}\n\nOK: ${yes}`)) return Promise.resolve("yes");
    return Promise.resolve(window.confirm(`${other}?`) ? "other" : "cancel");
  }
  return ask(message, yes, other).then((a) => (a === true ? "yes" : a === "other" ? "other" : "cancel"));
}

/**
 * Four answers: `yes`, `other`, `more`, or Cancel. For a document dropped on an open one (CV-16): Insert, Open beside, Replace.
 * Without a host it asks the browser one answer at a time.
 */
export function sureOfThree(message: string, yes: string, other: string, more: string): Promise<"yes" | "other" | "more" | "cancel"> {
  if (mounted === 0) {
    if (window.confirm(`${message}\n\nOK: ${yes}`)) return Promise.resolve("yes");
    if (window.confirm(`${other}?`)) return Promise.resolve("other");
    return Promise.resolve(window.confirm(`${more}?`) ? "more" : "cancel");
  }
  return ask(message, yes, other, more).then((a) => (a === true ? "yes" : a === "other" ? "other" : a === "more" ? "more" : "cancel"));
}

export function useQuestion(): Question | null {
  return useSyncExternalStore(
    (l) => { listeners.add(l); return () => { listeners.delete(l); }; },
    () => current,
    () => null,
  );
}

/** The host registers itself so `sure` knows a dialog will be drawn. */
export function hostMounted(): () => void {
  mounted += 1;
  return () => { mounted -= 1; };
}
