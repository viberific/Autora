/**
 * The frame's half of the conversation with the window that holds it.
 *
 * Installed once, from the renderer's entry, before anything else runs: the
 * window answers commands and relays the engine's events, and both are useless
 * if this is not listening by the time the first one is asked for.
 */
import { installEditText } from "./edittext";
import { receiveEvent, settle } from "./transport";
import { pieceAsks } from "./piece-menu";

let installed = false;

/**
 * pdf.js's data files (character maps, standard fonts, image decoders), asked for through the window that holds the
 * frame. A frame with no origin sends no cookies, and behind a login proxy that turns every request it makes itself
 * away; the window's own requests carry them. Only files under the editor's own `pdfjs/` folder are ever asked for.
 */
const wanting = new Map<number, (r: Response) => void>();
let asset = 1;
function relayed(url: string): Promise<Response> {
  const id = asset++;
  return new Promise<Response>((resolve, reject) => {
    const timer = window.setTimeout(() => { wanting.delete(id); reject(new TypeError("the window did not answer for " + url)); }, 30_000);
    wanting.set(id, (r) => { window.clearTimeout(timer); resolve(r); });
    window.parent.postMessage({ type: "autora:spectra:asset", id, path: new URL(url, location.href).pathname }, location.origin);
  });
}
function relayPdfjsFetches(): void {
  if (window.parent === window) return;
  const real = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    try {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const at = new URL(url, location.href);
      if (at.origin === location.origin && /\/spectra-editor\/pdfjs\//.test(at.pathname) && (init?.method ?? "GET").toUpperCase() === "GET") return relayed(at.href);
    } catch { /* not a URL: left to the browser */ }
    return real(input, init);
  };
}

/** Tell the window what this frame is waiting for. */
export function announce(kind: "ready" | "closing", detail?: unknown): void {
  if (window.parent === window) return;
  window.parent.postMessage({ type: "autora:spectra:" + kind, ...(detail as object ?? {}) }, location.origin);
}

/** Autora's light or dark, as its page says (`--autora-scheme`, src/lib/frameTheme.ts); dark until it has. */
let scheme: "light" | "dark" = "dark";
const schemeQueries = new Set<SchemeQuery>();

/** `matchMedia("(prefers-color-scheme: …)")`, answered by Autora's theme and told when it changes. */
class SchemeQuery extends EventTarget implements MediaQueryList {
  onchange: ((this: MediaQueryList, ev: MediaQueryListEvent) => unknown) | null = null;
  constructor(readonly media: string, private readonly asks: "light" | "dark") { super(); }
  get matches(): boolean { return scheme === this.asks; }
  addListener(fn: ((this: MediaQueryList, ev: MediaQueryListEvent) => unknown) | null): void { this.addEventListener("change", fn as EventListener); }
  removeListener(fn: ((this: MediaQueryList, ev: MediaQueryListEvent) => unknown) | null): void { this.removeEventListener("change", fn as EventListener); }
  changed(): void {
    const ev = new MediaQueryListEvent("change", { matches: this.matches, media: this.media });
    this.dispatchEvent(ev);
    this.onchange?.call(this, ev);
  }
}

/**
 * The editor takes its light or dark from the operating system (`prefers-color-scheme`), and Autora has its own: dark by
 * night and light by day, or the one the person chose. Answered here, before the editor reads it, so the PDF is in the same
 * light as the canvas it sits on. (A theme the person picks inside the editor still wins: that is stored, and read first.)
 */
function followAutoraScheme(): void {
  const real = window.matchMedia.bind(window);
  window.matchMedia = (query: string) => {
    const asks = /prefers-color-scheme:\s*(light|dark)/.exec(query)?.[1] as "light" | "dark" | undefined;
    if (!asks) return real(query);
    const answer = new SchemeQuery(query, asks);
    schemeQueries.add(answer);
    return answer;
  };
}

function takeScheme(next: unknown): void {
  if ((next !== "light" && next !== "dark") || next === scheme) return;
  scheme = next;
  document.documentElement.dataset.autoraScheme = next; // autora.css: its light surfaces are for Autora's light theme only
  for (const q of schemeQueries) q.changed();
}

export function installHost(): void {
  if (installed) return;
  installed = true;
  followAutoraScheme();
  relayPdfjsFetches();
  // The editor's interface: classes that put Spectra's own chrome away, and the floating tool bar, grid and trays (rail.tsx).
  void import("./rail").then((m) => m.installRail());

  window.addEventListener("message", (event: MessageEvent) => {
    /* Only Autora may drive it: the window that holds this frame, at the address this page came from (the server lets no
       other site frame it). Opened on its own, the page has no parent, and a window that opened it from another site is
       refused here too: its events would feed the engine (receiveEvent) in a page that has Autora's origin. */
    if (event.origin !== location.origin) return;
    if (window.parent !== window && event.source !== window.parent) return;
    const msg = event.data as
      | { type?: string; id?: number; ok?: boolean; value?: unknown; event?: string; payload?: unknown }
      | null;
    if (!msg || typeof msg !== "object" || typeof msg.type !== "string") return;

    if (msg.type === "autora:theme") {
      // The page's theme tokens (src/lib/frameTheme.ts), laid on the root: autora.css reads them as `--autora-*`.
      const vars = (msg as { vars?: unknown }).vars;
      if (vars && typeof vars === "object") {
        for (const [name, value] of Object.entries(vars as Record<string, unknown>)) {
          if (/^--autora-[a-z0-9-]+$/.test(name) && typeof value === "string" && /^[#\w(),.%\s-]{1,120}$/.test(value)) {
            document.documentElement.style.setProperty(name, value);
          }
        }
        takeScheme((vars as Record<string, unknown>)["--autora-scheme"]);
      }
      return;
    }
    if (msg.type === "autora:spectra:asset-result" && typeof msg.id === "number") {
      const m = msg as { id: number; status?: number; mime?: string; body?: ArrayBuffer };
      const done = wanting.get(m.id);
      wanting.delete(m.id);
      done?.(new Response(m.body ?? null, { status: m.status ?? 502, headers: m.mime ? { "Content-Type": m.mime } : {} }));
      return;
    }
    if (msg.type === "autora:spectra:locate" && typeof msg.id === "number") {
      // Where a page is on this screen, for the agent's cursor in the window that holds the frame.
      const page = Number((msg as { page?: number }).page);
      const id = msg.id;
      const cells = Array.from(document.querySelectorAll<HTMLElement>(".docview-row > .page[data-page-id]"));
      const cell = Number.isInteger(page) && page >= 1 ? cells[page - 1] : undefined;
      /* Brought into view so that the place on it the agent worked is on screen, a little above the middle: the page
         is usually taller than the window, and its middle is not where anything was done. */
      const fy = Number((msg as { fy?: number }).fy);
      if (cell) {
        let scroller: HTMLElement | null = cell.parentElement;
        while (scroller && !(scroller.scrollHeight > scroller.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(scroller).overflowY))) scroller = scroller.parentElement;
        const r = cell.getBoundingClientRect();
        const target = r.top + (Number.isFinite(fy) ? Math.min(1, Math.max(0, fy)) : 0.5) * r.height;
        if (scroller) scroller.scrollTop += target - innerHeight * 0.4;
        else cell.scrollIntoView({ block: "center", inline: "nearest" });
      }
      // A frame later, once the scroll has landed.
      requestAnimationFrame(() => {
        const r = cell?.getBoundingClientRect();
        window.parent.postMessage({
          type: "autora:spectra:located", id,
          rect: r && r.width > 0 ? { x: r.left, y: r.top, w: r.width, h: r.height, view: { w: innerWidth, h: innerHeight } } : null,
        }, location.origin);
      });
      return;
    }
    if (msg.type === "autora:spectra:save") {
      /* The window's Save: the editor's own Ctrl+S, then said once Save has nothing left to do. Asked of the editor's own Save
         command, which is on only while there is something unsaved: a piece shows no Save button to look at. */
      void import("../renderer/commands/context").then(({ isCommandEnabled }) => {
        const unsaved = () => isCommandEnabled("file.save");
        if (unsaved()) document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "s", code: "KeyS", ctrlKey: true, bubbles: true, cancelable: true }));
        const began = Date.now();
        const check = () => {
          if (!unsaved() || Date.now() - began > 10_000) window.parent.postMessage({ type: "autora:spectra:saved", ok: !unsaved() }, location.origin);
          else setTimeout(check, 150);
        };
        setTimeout(check, 150);
      });
      return;
    }
    if (msg.type === "autora:spectra:menu") {
      // The piece's handle was right-clicked on the board: its menu opens here, where its entries are (piece.tsx).
      const m = msg as { x?: unknown; y?: unknown };
      const detail = { x: Number(m.x) || 24, y: Number(m.y) || 24 };
      // Kept too, for a menu that is not drawn yet: the editor says it is ready before the piece's menu is listening.
      pieceAsks().menu = detail;
      window.dispatchEvent(new CustomEvent("autora-piece-menu", { detail }));
      return;
    }
    if (msg.type === "autora:spectra:held") {
      // Whether the person holds the PDF, so the menu says Take control or Hand back.
      const held = (msg as { held?: unknown }).held === true;
      pieceAsks().held = held;
      window.dispatchEvent(new CustomEvent("autora-piece-held", { detail: { held } }));
      return;
    }
    if (msg.type === "autora:spectra:result" && typeof msg.id === "number") {
      settle(msg.id, msg.ok !== false, msg.value);
    } else if (msg.type === "autora:spectra:event" && typeof msg.event === "string") {
      receiveEvent(msg.event, msg.payload);
    }
  });

  // The page's theme, asked for now so that the editor is in it from the first thing it draws (src/lib/frameTheme.ts).
  if (window.parent !== window) window.parent.postMessage({ type: "autora:theme?" }, location.origin);

  // What goes wrong in here is said to the window that holds the frame, which shows it: a frame that has failed is
  // otherwise only grey, and the reason is in a console nobody has open.
  let said = 0;
  const complain = (message: string) => {
    if (said++ >= 3 || window.parent === window) return;
    window.parent.postMessage({ type: "autora:spectra:error", message }, location.origin);
  };
  window.addEventListener("error", (e) => complain(e.message || "an error"));

  window.addEventListener("pagehide", () => announce("closing"));
  installEditText();
  announce("ready");
}
