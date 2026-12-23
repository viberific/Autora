/**
 * Dark pages: while Autora is dark, a document and a PDF are shown on dark paper, so a page is not the one blinding thing on the screen
 * (the person, 2026-12-23; docs/PANACEA-SPEC.md, S-W1a). On the screen only: the file, a print, an export and what the agent is shown keep
 * the page's own colours.
 *
 * The pages go with the theme until the person says otherwise with Dark pages in a document's or a PDF's menu. That choice is kept in this
 * browser, for every document and PDF, and ends when they turn it back to what the theme would give.
 */
import { useSyncExternalStore } from "react";
import { schemeNow } from "./scheme";

const KEY = "autora.darkPages";

/** Whether pages are dark now. */
export function darkPages(): boolean {
  let kept: string | null = null;
  try { kept = localStorage.getItem(KEY); } catch { /* nothing is kept in this browser: the theme says */ }
  return kept === null ? schemeNow() === "dark" : kept === "on";
}

/** The person's choice, for every open frame at once (lib/frameTheme.ts hears the event). */
export function chooseDarkPages(on: boolean): void {
  try {
    if (on === (schemeNow() === "dark")) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, on ? "on" : "off");
  } catch { return; }
  window.dispatchEvent(new Event("autora-theme"));
}

/** Told when the choice is made in another of Autora's tabs. */
export function onDarkPagesElsewhere(fn: () => void): () => void {
  const heard = (e: StorageEvent) => { if (e.key === KEY || e.key === null) fn(); };
  window.addEventListener("storage", heard);
  return () => window.removeEventListener("storage", heard);
}

function onDarkPages(fn: () => void): () => void {
  const elsewhere = onDarkPagesElsewhere(fn);
  window.addEventListener("autora-theme", fn);
  return () => { elsewhere(); window.removeEventListener("autora-theme", fn); };
}

/** Whether pages are dark, for a page Autora shows itself (components/OfficePages.tsx). */
export function useDarkPages(): boolean {
  return useSyncExternalStore(onDarkPages, darkPages);
}
