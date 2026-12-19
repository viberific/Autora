/**
 * Signing in to a hosted MCP server.
 *
 * A server reached over HTTP can say "who are you?" with a 401 and the MCP
 * authorization spec (OAuth 2.1 with PKCE, the server's own metadata, and a
 * client that registers itself). Google's, Slack's, Linear's and the hosted
 * Notion's servers all work this way, and until now Autora could only send a
 * fixed header, so none of them could be used. This is the missing half: the
 * SDK does the protocol, and this file is where it keeps what it learns and
 * how the person's browser gets to the sign-in page and back.
 *
 * The flow, from the Integrations page:
 *
 *   1. A server answers 401. It is marked as needing a sign-in (mcp.ts), and
 *      its card shows Sign in.
 *   2. Sign in opens GET /api/mcp/:id/signin in a new tab. That request comes
 *      from the person's own browser, so its address is the one Autora is
 *      reached at, and the way back is built from it:
 *      <that address>/api/mcp/oauth/callback. Autora registers itself with
 *      the server's sign-in service if it has not (or the way back changed),
 *      and the tab is sent on to the service's own sign-in page.
 *   3. The service sends the tab back with a code and the state it was given.
 *      The state names the server, the code is exchanged for tokens, and the
 *      server is connected. The tab says so and can be closed.
 *
 * Tokens are refreshed by the SDK as they expire. Everything is kept in one
 * file beside the settings, readable only by Autora's own user, and never in
 * the settings file or the logs. Nothing here is offered to the model.
 *
 * A server is only handed this provider once the person has started a
 * sign-in for it (a way back is known). Without a way back the SDK would try
 * a machine-to-machine grant instead, which is not what a person signing in
 * to their own account means.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { OAuthClientProvider, OAuthDiscoveryState } from "@modelcontextprotocol/sdk/client/auth.js";
import type { OAuthClientInformationMixed, OAuthClientMetadata, OAuthTokens } from "@modelcontextprotocol/sdk/shared/auth.js";
import { log } from "./logs";
import { stateDir } from "./state";
import { errorMessage } from "../src/lib/errors";

/** Where the sign-in service sends the browser back to, under Autora's address. */
export const CALLBACK_PATH = "/api/mcp/oauth/callback";

interface Saved {
  /** The full way back, as registered with the service. */
  redirect?: string;
  client?: OAuthClientInformationMixed;
  tokens?: OAuthTokens;
  verifier?: string;
  /** The state sent with the last sign-in, which the way back must carry. */
  state?: string;
  /** When that sign-in was started: a state older than STATE_TTL_MS is refused. */
  startedAt?: number;
  /** The service's sign-in page for the sign-in in progress. */
  pending?: string;
  discovery?: OAuthDiscoveryState;
}

/** How long a started sign-in stays good: long enough for a password manager and a code from a phone. */
export const STATE_TTL_MS = 15 * 60_000;

let filePath = "";
function storeFile(): string {
  if (!filePath) filePath = path.join(stateDir(), "mcp-oauth.json");
  return filePath;
}
/** Point the store somewhere else -- a test's temporary directory. */
export function setAuthStoreFile(file: string) {
  filePath = file;
}

function readAll(): Record<string, Saved> {
  try {
    const raw = JSON.parse(fs.readFileSync(storeFile(), "utf8"));
    return raw && typeof raw === "object" ? raw : {};
  } catch {
    return {};
  }
}

function writeAll(all: Record<string, Saved>) {
  try {
    const file = storeFile();
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    // Written aside and renamed, like the settings: a crash mid-write leaves the old file.
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(all), { mode: 0o600 });
    fs.renameSync(tmp, file);
  } catch (err) {
    log("warn", "mcp", `could not save sign-in details: ${errorMessage(err)}`);
  }
}

function read(id: string): Saved {
  return readAll()[id] ?? {};
}

function update(id: string, change: (saved: Saved) => Saved) {
  const all = readAll();
  all[id] = change({ ...(all[id] ?? {}) });
  writeAll(all);
}

/** Whether a sign-in was ever started for this server: only then does it get the provider. */
export function hasSignIn(id: string): boolean {
  return Boolean(read(id).redirect);
}

/** Whether Autora holds tokens for this server. */
export function signedIn(id: string): boolean {
  return Boolean(read(id).tokens?.access_token);
}

/** Forget everything about a server's sign-in: on Sign out, and when the server is removed. */
export function forgetSignIn(id: string) {
  const all = readAll();
  if (!(id in all)) return;
  delete all[id];
  writeAll(all);
}

/**
 * Get ready to send the browser to the sign-in page: remember the way back,
 * and drop a registration made for a different one (the person reached
 * Autora at another address last time), so the service is asked again.
 */
export function prepareSignIn(id: string, redirect: string) {
  update(id, (saved) => {
    const registered = (saved.client as { redirect_uris?: string[] } | undefined)?.redirect_uris;
    const stale = saved.redirect !== redirect || (registered && !registered.includes(redirect));
    return {
      ...saved,
      redirect,
      ...(stale ? { client: undefined } : {}),
      state: undefined,
      startedAt: Date.now(),
      pending: undefined,
      verifier: undefined,
    };
  });
}

/** The service's sign-in page for the sign-in just started, if there is one. */
export function pendingSignIn(id: string): string | null {
  return read(id).pending ?? null;
}

/** Which server a returning state belongs to, if it is one Autora sent and still current. */
export function serverForState(state: string, now = Date.now()): string | null {
  if (!state) return null;
  for (const [id, saved] of Object.entries(readAll())) {
    if (!saved.state || !saved.startedAt) continue;
    const a = Buffer.from(saved.state);
    const b = Buffer.from(state);
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      return now - saved.startedAt <= STATE_TTL_MS ? id : null;
    }
  }
  return null;
}

/** Done with a sign-in: the state and the verifier are good for one use. */
export function finishSignIn(id: string) {
  update(id, (saved) => ({ ...saved, state: undefined, verifier: undefined, pending: undefined, startedAt: undefined }));
}

/** The provider the SDK uses for one server: what it stores goes to the file above. */
export function providerFor(id: string): OAuthClientProvider {
  return {
    get redirectUrl() {
      return read(id).redirect;
    },
    get clientMetadata(): OAuthClientMetadata {
      const redirect = read(id).redirect;
      return {
        client_name: "Autora",
        redirect_uris: redirect ? [redirect] : [],
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        token_endpoint_auth_method: "none",
      };
    },
    state() {
      const state = crypto.randomBytes(24).toString("base64url");
      update(id, (saved) => ({ ...saved, state, startedAt: saved.startedAt ?? Date.now() }));
      return state;
    },
    clientInformation: () => read(id).client,
    saveClientInformation: (client) => update(id, (saved) => ({ ...saved, client })),
    tokens: () => read(id).tokens,
    saveTokens: (tokens) => update(id, (saved) => ({ ...saved, tokens })),
    redirectToAuthorization: (url) => update(id, (saved) => ({ ...saved, pending: url.toString() })),
    saveCodeVerifier: (verifier) => update(id, (saved) => ({ ...saved, verifier })),
    codeVerifier: () => {
      const verifier = read(id).verifier;
      if (!verifier) throw new Error("The sign-in was not started from this Autora, or it has expired. Press Sign in again.");
      return verifier;
    },
    invalidateCredentials: (scope) => update(id, (saved) => {
      if (scope === "all") return { redirect: saved.redirect };
      if (scope === "client") return { ...saved, client: undefined };
      if (scope === "tokens") return { ...saved, tokens: undefined };
      if (scope === "verifier") return { ...saved, verifier: undefined };
      return { ...saved, discovery: undefined };
    }),
    saveDiscoveryState: (discovery) => update(id, (saved) => ({ ...saved, discovery })),
    discoveryState: () => read(id).discovery,
  };
}

/**
 * The address the person's browser reached Autora at, from the request it
 * sent: the way back has to lead to the same place. A proxy in front
 * (Umbrel's, Cloudflare's) says the original host and scheme in the
 * X-Forwarded headers, which a web page cannot set.
 */
export function originOf(headers: Record<string, string | string[] | undefined>, fallbackProto: string): string | null {
  const first = (v: string | string[] | undefined) => String(Array.isArray(v) ? v[0] : v ?? "").split(",")[0].trim();
  const host = first(headers["x-forwarded-host"]) || first(headers.host);
  const proto = (first(headers["x-forwarded-proto"]) || fallbackProto || "http").toLowerCase();
  if (!host || !/^[A-Za-z0-9.-]+(:\d{1,5})?$|^\[[0-9A-Fa-f:.]+\](:\d{1,5})?$/.test(host)) return null;
  if (proto !== "http" && proto !== "https") return null;
  return `${proto}://${host}`;
}
