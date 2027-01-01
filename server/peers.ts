/**
 * Who may connect to either app listener, when the deployment says.
 *
 * On Umbrel the login is the app proxy's, in a container of its own that
 * forwards to this one over Docker's network. But every app on the box is on
 * that network, and this container's port answers whoever reaches it: any
 * other app (or anything that compromises one) could talk to Autora directly,
 * past the login, and Autora runs commands as root with the host's whole
 * filesystem mounted. AUTORA_TRUSTED_PEERS names the containers that may
 * connect (comma-separated hostnames or addresses: on Umbrel, the app's own
 * proxy); every other peer is refused before a byte of HTTP is read. This
 * machine itself (loopback: the agent opening its own app) is always let in.
 *
 * Names are resolved through Docker's DNS and looked up again every minute,
 * and at once (at most every few seconds) when an unknown peer knocks, since
 * a recreated proxy comes back on a new address. Unresolved names never
 * admit unknown peers: a misspelt name fails closed and is logged.
 *
 * A refused peer is logged the first time it knocks, with the container name
 * Docker's DNS gives its address, so `docker logs` says exactly what to add
 * when a tunnel or proxy is turned away (the app itself cannot be opened then).
 * It is still refused every time after that, but a container that knocks every
 * two minutes for ever is one fact, not 700 warnings a day that hide the next
 * one: the repeats are said as `again`, which the server keeps under debug. A
 * container not seen before, or another one on the same address, is said anew.
 *
 * `host-gateway` in the list means this container's default route -- on Docker,
 * the host it runs on. umbrelOS 1.5 has no app_proxy container: it takes a LAN
 * request on the app's own port, redirects it to a hidden port of umbreld's
 * app gateway, and the gateway dials the container from that gateway address
 * (10.21.0.1 on this box). Without it, a request that came from the home
 * network is refused as if it were a stranger container, and the person sees
 * umbrelOS's "Unable to connect" page on the LAN while the tunnel works.
 * Named rather than written as an address so a re-created Docker network with
 * a different subnet keeps working.
 */
import dns from "node:dns/promises";
import net from "node:net";
import { readFileSync } from "node:fs";

const REFRESH_MS = 60_000;
const RETRY_MS = 5_000;

/** The name in AUTORA_TRUSTED_PEERS that stands for the host running this container. */
export const HOST_GATEWAY = "host-gateway";

/**
 * This container's default route gateway, read from the kernel's routing table.
 *
 * Not from the environment and not from DNS: a Docker container is not given a
 * name for its host, and /proc/net/route is where the address actually is. The
 * file's addresses are little-endian hex words, so "0100150A" is 10.21.0.1.
 * Null when there is no default route (or no file), which fails closed.
 */
export function defaultGateway(file = "/proc/net/route"): string | null {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    return null;
  }
  for (const line of text.split("\n").slice(1)) {
    const [destination, gateway, flags] = line.trim().split(/\s+/).slice(1, 4);
    if (destination !== "00000000") continue;
    // RTF_GATEWAY: a default route without it has no address to trust.
    if ((Number.parseInt(flags ?? "", 16) & 0x2) === 0) continue;
    const word = String(gateway ?? "");
    if (!/^[0-9a-f]{8}$/i.test(word)) continue;
    const octets = (word.match(/../g) ?? []).reverse().map((pair) => Number.parseInt(pair, 16));
    if (octets.length !== 4 || octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) continue;
    return octets.join(".");
  }
  return null;
}

/** An address as Node reports it, with the IPv4-in-IPv6 prefix taken off. */
export function plainAddress(address: string | undefined): string {
  const a = String(address ?? "").toLowerCase();
  return a.startsWith("::ffff:") && net.isIPv4(a.slice(7)) ? a.slice(7) : a;
}

function isLoopback(address: string): boolean {
  return address === "::1" || address.startsWith("127.");
}

interface PeerGate {
  /** Whether a connection from `address` may go ahead. */
  allows(address: string | undefined): Promise<boolean>;
  /** The addresses currently trusted (for tests and the log). */
  trusted(): Set<string>;
}

type Lookup = (name: string) => Promise<string[]>;

const lookupAll: Lookup = async (name) => (await dns.lookup(name, { all: true })).map((r) => r.address);

/** Docker's DNS names a container's address `<container>.<network>`; a second at most. */
const reverseAll: Lookup = (address) => {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<string[]>((resolve) => {
    timer = setTimeout(() => resolve([]), 1000);
    timer.unref();
  });
  return Promise.race([dns.reverse(address).catch(() => []), late]).finally(() => clearTimeout(timer));
};

/** A gate for the names in `spec`, or null when none are configured. */
export function peerGate(
  spec: string | undefined,
  /** `again`: this same peer has been said before. */
  log: (line: string, again?: boolean) => void = () => undefined,
  lookup: Lookup = lookupAll,
  now: () => number = Date.now,
  reverse: Lookup = reverseAll,
  gateway: () => string | null = defaultGateway,
): PeerGate | null {
  const names = String(spec ?? "").split(",").map((n) => n.trim()).filter(Boolean);
  if (names.length === 0) return null;

  let addresses = new Set<string>();
  let lastTry = 0;
  let running: Promise<void> | null = null;
  const lastRefusal = new Map<string, number>();
  /** The refused peers already said: their names, and the addresses they came from. */
  const refusedBefore = new Set<string>();
  /* One line per name per state, not per minute: on umbrelOS 1.5 the app_proxy
     name that older manifests list never resolves, and repeating its failure
     every minute drowns the line that matters -- the refused peer. */
  const said = new Map<string, string>();
  const note = (key: string, line: string) => {
    if (said.get(key) === line) return;
    said.set(key, line);
    log(line);
  };

  const refused = (address: string) => {
    const at = now();
    if (at - (lastRefusal.get(address) ?? -Infinity) < REFRESH_MS) return;
    lastRefusal.set(address, at);
    if (lastRefusal.size > 256) lastRefusal.delete(lastRefusal.keys().next().value!);
    void reverse(address).catch(() => []).then((found) => {
      const name = found.map((n) => n.split(".")[0]).find(Boolean);
      // By name first: a container that was made again comes back on another address, and one whose name was not found this time is known by its address.
      const again = refusedBefore.has(name ?? address);
      for (const known of [name, address]) if (known) refusedBefore.add(known);
      while (refusedBefore.size > 512) refusedBefore.delete(refusedBefore.values().next().value!);
      log(`connection from ${address}${name ? ` (${name})` : ""} refused: not one of AUTORA_TRUSTED_PEERS` +
        ` (${names.join(", ")})${name ? `; add ${name} to it if that is your proxy or tunnel` : ""}`, again);
    });
  };

  const refresh = () => {
    running ??= (async () => {
      lastTry = now();
      const next = new Set<string>();
      for (const name of names) {
        if (net.isIP(name)) {
          next.add(plainAddress(name));
          continue;
        }
        if (name === HOST_GATEWAY) {
          const address = gateway();
          if (address) {
            next.add(plainAddress(address));
            said.delete(name);
          } else {
            note(name, `AUTORA_TRUSTED_PEERS: ${name} found no default route, so the host may not connect`);
          }
          continue;
        }
        try {
          const found = await lookup(name);
          if (found.length === 0) note(name, `AUTORA_TRUSTED_PEERS: ${name} resolved to no addresses`);
          else said.delete(name);
          for (const a of found) next.add(plainAddress(a));
        } catch (err) {
          note(name, `AUTORA_TRUSTED_PEERS: could not resolve ${name}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
      if (next.size > 0) {
        addresses = next;
      }
    })().finally(() => {
      running = null;
    });
    return running;
  };

  void refresh();

  return {
    trusted: () => addresses,
    async allows(raw) {
      const address = plainAddress(raw);
      if (isLoopback(address)) return true;
      // The first look-up, still under way at start, decides the first peers.
      if (running) await running;
      if (now() - lastTry > REFRESH_MS) await refresh();
      if (addresses.has(address)) return true;
      // An unknown peer: the proxy may have come back on a new address.
      if (now() - lastTry > RETRY_MS) {
        await refresh();
        if (addresses.has(address)) return true;
      }
      refused(address);
      return false;
    },
  };
}

/** Pause a connection until its actual peer is trusted, before HTTP or TLS reads it. */
export function gateConnections(
  server: net.Server,
  gate: Pick<PeerGate, "allows"> | null,
  log: (line: string) => void,
): net.Server {
  if (!gate) return server;
  const listener = net.createServer({ pauseOnConnect: true }, (socket) => {
    void gate.allows(socket.remoteAddress).then((ok) => {
      if (!ok || socket.destroyed) return void socket.destroy();
      server.emit("connection", socket);
      socket.resume();
    }, (err: unknown) => {
      log(`peer check failed: ${err instanceof Error ? err.message : String(err)}`);
      socket.destroy();
    });
  });
  listener.on("error", (err) => server.emit("error", err));
  return listener;
}
