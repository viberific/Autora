/**
 * Where this installation is reached: the public names it answers to, the dev copy's name, and its address and name on
 * the home network (docs/REVIEW-2026-12.md R23).
 *
 * Each has two sources. The server's environment (AUTORA_ALLOWED_HOSTS, AUTORA_DEV_HOSTS, AUTORA_LAN_URL,
 * AUTORA_LAN_HOST: a compose file, its .env, a shell) and what the person saved in Settings, System, Addresses, kept
 * in `addresses.json` beside the settings file so it outlives an update. The names are the two lists together; an
 * address or name saved in Settings wins over the environment's.
 *
 * Kept on use: the Umbrel compose file used to ship one installation's own domains and home address to everybody. So
 * that the installation they belong to keeps working once the compose file stops naming them, a value only the
 * environment gives is saved the first time a request actually arrives under it (`keepOnUse`). Another installation
 * never receives a request under somebody else's domain or address, so it never saves them.
 */
import path from "node:path";
import { readJsonFile, writeAtomic } from "./fsx";
import { stateDir } from "./state";

interface Addresses {
  /** Public names Autora answers to beyond addresses, localhost and private names (server/crosssite.ts). */
  allowedHosts: string[];
  /** Names dev mode's live copy is opened at (server/devmode.ts). */
  devHosts: string[];
  /** The box's address on the home network, scheme and port included: the relay's way in from the house. */
  lanUrl: string;
  /** The name the box answers to at home (umbrel.local): the Home page's house links. */
  lanHost: string;
}

const MAX_NAMES = 20;

let file = (): string => path.join(stateDir(), "addresses.json");
let saved: Addresses | null = null;

/** Tests: keep the file somewhere else, and forget what was read. */
export function useAddressesFile(at: string): void {
  file = () => at;
  saved = null;
  inForce = null;
}

/** A host name as typed (a URL, a port, upper case) cut down to the name; "" when it is not one. A leading dot, for a
    domain and every name under it, only where `dotted` allows it. */
function cleanName(raw: unknown, dotted: boolean): string {
  const name = String(raw ?? "").trim().toLowerCase()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, "").replace(/[/?#].*$/, "").replace(/:\d+$/, "").replace(/\.$/, "");
  const bare = dotted && name.startsWith(".") ? name.slice(1) : name;
  if (bare.length > 253 || !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(bare)) return "";
  return name;
}

function cleanNames(raw: unknown, dotted: boolean): string[] {
  const list = Array.isArray(raw) ? raw : String(raw ?? "").split(",");
  return [...new Set(list.map((n) => cleanName(n, dotted)).filter(Boolean))].slice(0, MAX_NAMES);
}

/** An http(s) origin, as `http://host:port`; "" when it is not one. */
function cleanUrl(raw: unknown): string {
  const text = String(raw ?? "").trim();
  if (!text) return "";
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `http://${text}`);
    if ((url.protocol !== "http:" && url.protocol !== "https:") || !url.hostname) return "";
    return url.origin;
  } catch {
    return "";
  }
}

function load(): Addresses {
  if (saved) return saved;
  const raw = readJsonFile(file());
  const kept = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  saved = {
    allowedHosts: cleanNames(Array.isArray(kept.allowedHosts) ? kept.allowedHosts : [], true),
    devHosts: cleanNames(Array.isArray(kept.devHosts) ? kept.devHosts : [], false),
    lanUrl: cleanUrl(kept.lanUrl),
    lanHost: cleanName(kept.lanHost, false),
  };
  return saved;
}

function persist(next: Addresses): void {
  writeAtomic(file(), JSON.stringify(next, null, 2));
  saved = next;
  inForce = null;
}

/* Read on every request (the name check), so the environment's four strings are parsed once per value they hold. */
let parsedEnv: { key: string; value: Addresses } | null = null;
let inForce: { key: string; value: Addresses } | null = null;
const envKey = (env: NodeJS.ProcessEnv) =>
  [env.AUTORA_ALLOWED_HOSTS, env.AUTORA_DEV_HOSTS, env.AUTORA_LAN_URL, env.AUTORA_LAN_HOST].map((v) => v ?? "").join("\n");

/** What the environment says. `*` in AUTORA_ALLOWED_HOSTS (the check turned off) is kept as it is. */
export function environmentAddresses(env: NodeJS.ProcessEnv = process.env): Addresses {
  const key = envKey(env);
  if (parsedEnv?.key === key) return parsedEnv.value;
  const allowed = String(env.AUTORA_ALLOWED_HOSTS ?? "");
  const value: Addresses = {
    allowedHosts: allowed.split(",").some((n) => n.trim() === "*") ? ["*"] : cleanNames(allowed, true),
    devHosts: cleanNames(env.AUTORA_DEV_HOSTS, false),
    lanUrl: cleanUrl(env.AUTORA_LAN_URL),
    lanHost: cleanName(env.AUTORA_LAN_HOST, false),
  };
  parsedEnv = { key, value };
  return value;
}

/** What the person saved in Settings. */
export function savedAddresses(): Addresses {
  return { ...load() };
}

/** In force now: the names from both sources, an address or name saved in Settings over the environment's. */
export function effectiveAddresses(env: NodeJS.ProcessEnv = process.env): Addresses {
  const key = envKey(env);
  if (inForce?.key === key && saved) return inForce.value;
  const mine = load();
  const theirs = environmentAddresses(env);
  const value: Addresses = {
    allowedHosts: [...new Set([...theirs.allowedHosts, ...mine.allowedHosts])],
    devHosts: [...new Set([...theirs.devHosts, ...mine.devHosts])],
    lanUrl: mine.lanUrl || theirs.lanUrl,
    lanHost: mine.lanHost || theirs.lanHost,
  };
  inForce = { key, value };
  return value;
}

/** The allowed names as server/crosssite.ts reads them: comma-separated. */
export function allowedHostsSetting(): string {
  return effectiveAddresses().allowedHosts.join(",");
}

export function devHostsSetting(): string {
  return effectiveAddresses().devHosts.join(",");
}

export function lanUrlSetting(): string | undefined {
  return effectiveAddresses().lanUrl || undefined;
}

export function lanHostSetting(): string | undefined {
  return effectiveAddresses().lanHost || undefined;
}

/**
 * A request arrived under `host` (its Host header) and was let in: a name or home address that only the environment
 * gives is saved now, so it keeps working when the environment stops giving it. Cheap when there is nothing to keep,
 * as on almost every request.
 */
export function keepOnUse(host: string | undefined, env: NodeJS.ProcessEnv = process.env): void {
  if (!host) return;
  const authority = host.trim().toLowerCase().replace(/\.$/, "");
  const name = authority.replace(/:\d+$/, "");
  const theirs = environmentAddresses(env);
  if (!theirs.allowedHosts.length && !theirs.devHosts.length && !theirs.lanUrl) return;
  const mine = load();
  const next: Addresses = { ...mine, allowedHosts: [...mine.allowedHosts], devHosts: [...mine.devHosts] };
  let changed = false;
  /* The environment's entry this name came in under: the name itself, or a `.domain` it is under (a wildcard behind a
     reverse proxy), which is kept whole so every name under it goes on working. Never `*`, the check turned off. */
  const entry = theirs.allowedHosts.find((e) => e === name || (e.startsWith(".") && (name === e.slice(1) || name.endsWith(e))));
  if (entry && !mine.allowedHosts.includes(entry) && next.allowedHosts.length < MAX_NAMES) {
    next.allowedHosts.push(entry);
    changed = true;
  }
  if (theirs.devHosts.includes(name) && !mine.devHosts.includes(name) && next.devHosts.length < MAX_NAMES) {
    next.devHosts.push(name);
    changed = true;
  }
  /* An origin is `scheme://host[:port]`, the port left out when it is the scheme's own, as a Host header leaves it. */
  if (theirs.lanUrl && !mine.lanUrl && theirs.lanUrl.slice(theirs.lanUrl.indexOf("//") + 2) === authority) {
    next.lanUrl = theirs.lanUrl;
    changed = true;
  }
  if (!changed) return;
  try {
    persist(next);
  } catch {
    /* Not saved: the environment still gives it, and the next request tries again. */
  }
}

/**
 * Save what the person set in Settings. Refused, with the reason, when a value is not one or when it would shut out
 * the page making the change (the name it is open at, `arrivedAs`).
 */
export function setAddresses(
  input: { allowedHosts?: unknown; devHosts?: unknown; lanUrl?: unknown; lanHost?: unknown },
  arrivedAs: { host?: string; stillAllowed: (host: string, allowed: string) => boolean },
): { ok: true; addresses: Addresses } | { ok: false; error: string } {
  const mine = load();
  const next: Addresses = { ...mine };
  const listed = (raw: unknown) => (Array.isArray(raw) ? raw : String(raw ?? "").split(",")).map((n) => String(n).trim()).filter(Boolean);
  if (input.allowedHosts !== undefined) {
    const typed = listed(input.allowedHosts);
    if (typed.includes("*")) return { ok: false, error: "\"*\" turns the name check off; it can only be set in the server's environment." };
    const bad = typed.find((n) => !cleanName(n, true));
    if (bad) return { ok: false, error: `"${bad}" is not a domain name.` };
    if (typed.length > MAX_NAMES) return { ok: false, error: `At most ${MAX_NAMES} names.` };
    next.allowedHosts = cleanNames(typed, true);
  }
  if (input.devHosts !== undefined) {
    const typed = listed(input.devHosts);
    const bad = typed.find((n) => !cleanName(n, false));
    if (bad) return { ok: false, error: `"${bad}" is not a host name.` };
    if (typed.length > MAX_NAMES) return { ok: false, error: `At most ${MAX_NAMES} names.` };
    next.devHosts = cleanNames(typed, false);
  }
  if (input.lanUrl !== undefined) {
    const typed = String(input.lanUrl ?? "").trim();
    const url = cleanUrl(typed);
    if (typed && !url) return { ok: false, error: `"${typed}" is not an address like http://192.168.1.10:8817.` };
    next.lanUrl = url;
  }
  if (input.lanHost !== undefined) {
    const typed = String(input.lanHost ?? "").trim();
    const name = cleanName(typed, false);
    if (typed && !name) return { ok: false, error: `"${typed}" is not a host name.` };
    next.lanHost = name;
  }
  const theirs = environmentAddresses();
  const allowed = [...new Set([...theirs.allowedHosts, ...next.allowedHosts])];
  const devs = new Set([...theirs.devHosts, ...next.devHosts]);
  const both = allowed.find((n) => devs.has(n));
  if (both) return { ok: false, error: `"${both}" cannot be both Autora's name and dev mode's: dev mode takes every request for it.` };
  if (arrivedAs.host && !arrivedAs.stillAllowed(arrivedAs.host, allowed.join(","))) {
    return { ok: false, error: `This page is open at ${arrivedAs.host.replace(/:\d+$/, "")}; without it in the list, this page would be shut out.` };
  }
  try {
    persist(next);
  } catch {
    return { ok: false, error: "The addresses could not be saved." };
  }
  return { ok: true, addresses: savedAddresses() };
}
