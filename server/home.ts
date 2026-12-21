/**
 * One address for the box, at home and away.
 *
 * The person asked for a single page that lists every app on this server with
 * the two ways in -- the house address and the Cloudflare one -- and that
 * puts the one that works where they are standing first. It is served by
 * Autora itself (`/home`) rather than by a file on the host, so it is still
 * there after a restart, still right after an update, and still has Autora's
 * own look.
 *
 * The origin decides the order, not the app: a request that arrived on the
 * house network (or on plain http, or on a private name) is somebody sitting
 * at home; anything else came through the tunnel. Both links are always
 * shown, because the other one is often the one that is wanted -- pasting the
 * public link into a phone on the sofa, or the house link into a laptop that
 * is already on the VPN.
 */
import { isLocalAddress } from "./desktop";

type HomeApp = {
  id: string;
  name: string;
  what: string;
  /** Port on the box's own address; null when the app has no LAN lane. */
  lan: number | null;
  /** The tunnel's hostname, when Cloudflare routes one to it. */
  away: string | null;
  /** Said under the name when one of the two links cannot exist. */
  note?: string;
};

/**
 * Every app, in the order it is worth reading. The ports are the ones the
 * apps answer on themselves, not umbrelOS's hidden ingress ports: the box's
 * ingress redirects the public port to its own, so the number a person types
 * is the app's own.
 *
 * The LAN port is the one umbrelOS actually routes, which is not always the
 * `port:` in the app's manifest: umbreld assigns a public port and nftables
 * redirects it to a hidden one. Read it from the app's `url` in umbreld's
 * app-details API, or from `nft list ruleset | grep "redirect to"` on the
 * host. XFCE is the case in point: its manifest says 3100, the box serves it
 * on 4499, and 3100 is not redirected at all.
 */
const HOME_APPS: HomeApp[] = [
  {
    id: "autora",
    name: "Autora",
    what: "This page's own app: the agent, its windows and its memory",
    lan: 8817,
    away: "autora.049993.xyz",
  },
  {
    id: "flix",
    name: "Flix",
    what: "Films and series",
    lan: 8096,
    away: "flix.049993.xyz",
  },
  {
    id: "hassio",
    name: "Home Assistant",
    what: "The house: lights, sensors, automations",
    lan: 8123,
    away: "hassio.049993.xyz",
  },
  {
    id: "umbrel",
    name: "Umbrel",
    what: "The dashboard: every app, updates, settings",
    lan: 80,
    away: "umbrel.049993.xyz",
  },
  {
    id: "bambu",
    name: "XFCE",
    what: "A desktop in the browser, for the printer",
    lan: 4499,
    away: "bambu.049993.xyz",
    note: "only while the desktop app is running",
  },
];

function esc(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** The address part of an http(s) URL: no path, no port, no brackets. */
function hostnameOf(origin: string | undefined): string | null {
  const text = String(origin ?? "").trim();
  const match = /^https?:\/\/([^/?#]+)/i.exec(text);
  if (!match) return null;
  const authority = match[1];
  const bracketed = /^\[([^\]]+)\]/.exec(authority);
  if (bracketed) return bracketed[1];
  return authority.replace(/:\d*$/, "");
}

/** Whether a Host header names this machine from inside the house. */
function atHome(host: string | undefined, secure: boolean): boolean {
  if (!host) return true;
  if (/^(localhost|127\.)/i.test(host)) return true;
  // Plain http on a real name is still the house network or a direct front
  // end: the tunnel only ever arrives as https.
  return isLocalAddress(host) || !secure;
}

type HomePageInput = {
  /** The Host header of this request. */
  host?: string;
  /** Whether the request reached the server over TLS (or behind a TLS proxy). */
  secure?: boolean;
  /** AUTORA_LAN_URL: the box's address on the home network. */
  lanOrigin?: string;
  /**
   * AUTORA_LAN_HOST: the name the box answers to at home, e.g. umbrel.local.
   * A name beats the address the page happened to arrive on, because it keeps
   * working from a phone, a new laptop, or after the router hands out a
   * different address.
   */
  lanName?: string;
};

/** One link: where it goes and what to call it. */
type Link = { where: "lan" | "away"; href: string; label: string };

function linksFor(app: HomeApp, lanHost: string | null): Link[] {
  const links: Link[] = [];
  if (app.lan !== null && lanHost) {
    const port = app.lan === 80 ? "" : `:${app.lan}`;
    links.push({ where: "lan", href: `http://${lanHost}${port}`, label: "Home network" });
  }
  if (app.away) links.push({ where: "away", href: `https://${app.away}`, label: "Cloudflare" });
  return links;
}

/**
 * The page. Server-rendered and self-contained: no bundle, no fetch, nothing
 * to go stale, and it reads in a text browser. Colours are Autora's own
 * tokens, written out because this page does not load the app's stylesheet.
 */
export function homePage(input: HomePageInput = {}): string {
  const host = String(input.host ?? "").trim() || undefined;
  const secure = Boolean(input.secure);
  const home = atHome(host, secure);
  // From inside the house the request's own address is the LAN address; from
  // outside, only AUTORA_LAN_URL knows it. Both are cut down to the address
  // itself: each app is listed on its own port, which is the number its own
  // page lives on, so the port in AUTORA_LAN_URL (Autora's) is not used for
  // the others.
  const lanHost =
    hostnameOf(`http://${String(input.lanName ?? "").trim()}`) ??
    (home
      ? hostnameOf(`http://${host ?? ""}`) ?? hostnameOf(input.lanOrigin)
      : hostnameOf(input.lanOrigin));
  // The app whose page this is: the one whose address, port and all, is the
  // address the request came in on.
  const requestAuthority = String(host ?? "").trim().toLowerCase();

  const rows = HOME_APPS.map((app, index) => {
    const links = linksFor(app, lanHost ?? null);
    // The order is the whole point: the link that works where they are first.
    const ordered = home ? links : [...links].reverse();
    const chips = ordered
      .map((link, position) => {
        const primary = position === 0 ? " is-primary" : "";
        return `<a class="chip${primary}" href="${esc(link.href)}">
          <span class="chip-where">${esc(link.label)}</span>
          <span class="chip-address">${esc(link.href.replace(/^https?:\/\//, ""))}</span>
        </a>`;
      })
      .join("");
    const visited = links.some(
      (link) => link.href.replace(/^https?:\/\//, "").toLowerCase() === requestAuthority,
    );    const missing =
      links.length === 0
        ? `<p class="missing">No address for this one yet.</p>`
        : links.length === 1
          ? `<p class="missing">${home ? "No address on the home network" : "Not reachable from outside"}${app.note ? ` — ${esc(app.note)}` : ""}.</p>`
          : "";
    return `<li class="app" style="--i:${index}">
        <div class="app-head">
          <h2>${esc(app.name)}${visited ? `<span class="you">you are here</span>` : ""}</h2>
          <p>${esc(app.what)}</p>
        </div>
        <div class="chips">${chips}</div>
        ${missing}
      </li>`;
  }).join("\n");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Home</title>
<meta name="color-scheme" content="dark">
<style>
  :root {
    --bg: #191a1c; --s1: #222326; --s2: #2a2c2f; --s3: #35373b;
    --border: rgba(255, 255, 255, 0.06); --border-strong: rgba(255, 255, 255, 0.11);
    --text: #edeff5; --text-2: #a8b0bf;
    --accent: #52728e; --accent-light: #a7c3d6; --accent-soft: rgba(82, 114, 142, 0.20);
    --r: 12px; --r-lg: 16px;
    --ease: cubic-bezier(0.32, 0.72, 0, 1);
    --sans: Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
    --mono: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace;
  }
  * { box-sizing: border-box; }
  html, body { margin: 0; }
  body {
    min-height: 100vh; padding: 48px 24px 64px;
    color: var(--text); background: var(--bg);
    font: 15px/1.55 var(--sans);
    -webkit-font-smoothing: antialiased;
  }
  /* One soft light behind the heading: the page is a door, not a dashboard. */
  body::before {
    content: ""; position: fixed; inset: -20% 30% 60% -10%; z-index: -1;
    background: radial-gradient(closest-side, var(--accent-soft), transparent 70%);
    pointer-events: none;
  }
  main { max-width: 720px; margin: 0 auto; }
  header { margin-bottom: 32px; }
  .where {
    display: inline-flex; align-items: center; gap: 8px;
    padding: 6px 12px; border-radius: 999px;
    border: 1px solid var(--border-strong); background: var(--s1);
    font-size: 12px; letter-spacing: 0.02em; color: var(--text-2);
  }
  .dot { width: 7px; height: 7px; border-radius: 50%; background: var(--accent-light); }
  h1 { margin: 16px 0 6px; font-size: clamp(26px, 5vw, 34px); font-weight: 650; letter-spacing: -0.02em; }
  header p { margin: 0; color: var(--text-2); max-width: 46ch; }
  ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 12px; }
  .app {
    padding: 18px 20px; border-radius: var(--r-lg);
    background: var(--s1); border: 1px solid var(--border);
    transition: border-color 180ms var(--ease), transform 180ms var(--ease), background 180ms var(--ease);
    animation: rise 220ms var(--ease) both; animation-delay: calc(var(--i) * 40ms);
  }
  .app:hover { border-color: var(--border-strong); background: var(--s2); }
  .app-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 8px; }
  h2 { margin: 0; font-size: 17px; font-weight: 600; letter-spacing: -0.01em; }
  .you {
    font-size: 11px; letter-spacing: 0.04em; text-transform: uppercase;
    color: var(--accent-light);
  }
  .app-head p { margin: 0; flex-basis: 100%; color: var(--text-2); font-size: 13px; }
  .chips { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 14px; }
  .chip {
    display: inline-flex; align-items: baseline; gap: 8px;
    min-height: 40px; padding: 9px 14px; border-radius: var(--r);
    border: 1px solid var(--border-strong); color: var(--text);
    text-decoration: none; transition: background 150ms var(--ease), border-color 150ms var(--ease);
  }
  .chip:hover { background: var(--s3); border-color: var(--border-strong); }
  .chip:focus-visible { outline: 2px solid var(--accent-light); outline-offset: 2px; }
  .chip.is-primary { background: var(--accent-soft); border-color: rgba(82, 114, 142, 0.42); }
  .chip.is-primary:hover { background: rgba(82, 114, 142, 0.24); }
  .chip-where { font-size: 13px; }
  .chip-address { font: 12px/1 var(--mono); color: var(--text-2); }
  .chip.is-primary .chip-address { color: var(--text); }
  .missing { margin: 10px 0 0; font-size: 12px; color: var(--text-2); }
  footer { margin-top: 28px; color: var(--text-2); font-size: 13px; max-width: 52ch; }
  footer code { font-family: var(--mono); font-size: 12px; color: var(--text); }
  @keyframes rise { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
  @media (prefers-reduced-motion: reduce) {
    .app, .chip { animation: none !important; transition: none !important; }
  }
  @media (max-width: 420px) {
    body { padding: 28px 16px 48px; }
    .chip { width: 100%; justify-content: space-between; }
  }
</style>
</head>
<body>
<main>
  <header>
    <p class="where"><span class="dot"></span>${home ? "You are on the home network" : "You are away from home"}</p>
    <h1>Home</h1>
    <p>Everything on this server, from wherever you are. The address that suits where you are is the first one under each name.</p>
  </header>
  <ul>
${rows}
  </ul>
  <footer>
    The <strong>home network</strong> addresses only answer inside the house, and are the quick ones there.
    The <strong>Cloudflare</strong> addresses work anywhere, behind Cloudflare Access, so they ask for your sign-in.
    ${lanHost ? "" : `No home-network address is known to this server: set it in Settings, System, Addresses (or <code>AUTORA_LAN_URL</code>).`}
  </footer>
</main>
</body>
</html>`;
}
