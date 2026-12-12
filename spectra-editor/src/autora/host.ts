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
    window.parent.postMessage({ type: "autora:spectra:asset", id, path: new URL(url, location.href).pathname }, "*");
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
  window.parent.postMessage({ type: "autora:spectra:" + kind, ...(detail as object ?? {}) }, "*");
}

/**
 * The editor takes its light or dark from the operating system (`prefers-color-scheme`); Autora is dark in every theme,
 * so on a light machine the PDF window was a white island in a dark app. Said here, before the editor reads it: this
 * frame is always dark. (A theme the person picks inside the editor still wins: that is stored, and read first.)
 */
function followAutoraDark(): void {
  const real = window.matchMedia.bind(window);
  window.matchMedia = (query: string) => {
    if (/prefers-color-scheme:\s*light/.test(query)) return real("not all");
    if (/prefers-color-scheme:\s*dark/.test(query)) return real("all");
    return real(query);
  };
}

export function installHost(): void {
  if (installed) return;
  installed = true;
  followAutoraDark();
  relayPdfjsFetches();
  // The editor's interface: classes that put Spectra's own chrome away, and the floating tool bar, grid and trays (rail.tsx).
  void import("./rail").then((m) => m.installRail());

  window.addEventListener("message", (event: MessageEvent) => {
    // Only the window that holds this frame may drive it.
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
        }, "*");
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
          if (!unsaved() || Date.now() - began > 10_000) window.parent.postMessage({ type: "autora:spectra:saved", ok: !unsaved() }, "*");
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
    if (msg.type === "autora:halt") {
      void import("./hand").then((h) => h.haltHand((msg as { stop?: unknown }).stop === true));
      return;
    }
    if (msg.type === "autora:spectra:hand" && typeof (msg as { id?: unknown }).id === "string") {
      // The agent's edit, to be done here by its hand with the editor's own tools (Visible work; see hand.ts).
      const m = msg as unknown as { id: string; job?: unknown; who?: unknown };
      void import("./hand").then((h) => h.runHand(m.id, (m.job ?? {}) as import("./hand").HandJob, (m.who ?? {}) as { name?: string; color?: string; board?: boolean }));
      return;
    }
    if (msg.type === "autora:spectra:result" && typeof msg.id === "number") {
      settle(msg.id, msg.ok !== false, msg.value);
    } else if (msg.type === "autora:spectra:event" && typeof msg.event === "string") {
      receiveEvent(msg.event, msg.payload);
    }
  });

  // What goes wrong in here is said to the window that holds the frame, which shows it: a frame that has failed is
  // otherwise only grey, and the reason is in a console nobody has open.
  let said = 0;
  const complain = (message: string) => {
    if (said++ >= 3 || window.parent === window) return;
    window.parent.postMessage({ type: "autora:spectra:error", message }, "*");
  };
  window.addEventListener("error", (e) => complain(e.message || "an error"));

  window.addEventListener("pagehide", () => announce("closing"));
  installEditText();
  announce("ready");
}
