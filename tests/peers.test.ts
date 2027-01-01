/**
 * Who may connect, on a box where the app's proxy is the host itself.
 *
 * umbrelOS 1.5 has no app_proxy container: umbreld's ingress takes a request
 * from the house network and dials this container from the Docker bridge
 * gateway. Until that address was trusted, the house got umbrelOS's "Unable to
 * connect" page while the Cloudflare tunnel worked, which is a confusing pair
 * of symptoms for one bug. What is checked here: the gateway is read from the
 * routing table, `host-gateway` trusts it, a stranger is still refused, and a
 * name that never resolves does not repeat itself in the log every minute.
 *
 *   npx tsx tests/peers.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { HOST_GATEWAY, defaultGateway, peerGate } from "../server/peers";

console.log("peers");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "peers-test-"));
const routeFile = (name: string, body: string) => {
  const file = path.join(dir, name);
  fs.writeFileSync(file, body);
  return file;
};

// The real table from this box, copied shape and all: a header, a default
// route whose gateway is little-endian hex, and a local subnet line.
const umbrel = routeFile(
  "route-umbrel",
  [
    "Iface\tDestination\tGateway \tFlags\tRefCnt\tUse\tMetric\tMask\t\tMTU\tWindow\tIRTT",
    "eth0\t00000000\t0100150A\t0003\t0\t0\t0\t00000000\t0\t0\t0",
    "eth0\t0000150A\t00000000\t0001\t0\t0\t0\t0000FFFF\t0\t0\t0",
    "",
  ].join("\n"),
);

assert.equal(defaultGateway(umbrel), "10.21.0.1");
console.log("  ok  the default route's gateway is read as 10.21.0.1");

// 192.168.1.1, little-endian.
assert.equal(
  defaultGateway(routeFile("route-lan", "Iface\tDestination\tGateway \tFlags\tRefCnt\neth0\t00000000\t0101A8C0\t0003\t0\t0\t0\t00000000\t0\t0\t0\n")),
  "192.168.1.1",
);
console.log("  ok  a different subnet is read the same way");

assert.equal(
  defaultGateway(routeFile("route-none", "Iface\tDestination\tGateway \tFlags\tRefCnt\tUse\tMetric\tMask\t\tMTU\n")),
  null,
  "no default route means no trusted host",
);
assert.equal(defaultGateway(path.join(dir, "does-not-exist")), null);
console.log("  ok  no default route, and no file, both fail closed");

// A default route without RTF_GATEWAY (0001) has no address to trust.
assert.equal(
  defaultGateway(routeFile("route-nogw", "Iface\tDestination\tGateway\neth0\t00000000\t0100150A\t0001\t0\t0\t0\t00000000\n")),
  null,
);
console.log("  ok  a default route that is not a gateway is not trusted");

const logs: string[] = [];
const lookupOf = (table: Record<string, string[]>) => async (name: string) => {
  const found = table[name];
  if (!found) throw new Error("getaddrinfo ENOTFOUND " + name);
  return found;
};

let clock = 1_000_000;
const gate = peerGate(
  `blofstedt-autora_app_proxy_1,cloudflared_connector_1,${HOST_GATEWAY}`,
  (line) => logs.push(line),
  lookupOf({ cloudflared_connector_1: ["10.21.0.9"] }),
  () => clock,
  async () => [],
  () => "10.21.0.1",
);
assert.ok(gate, "a gate with names in it");

assert.equal(await gate.allows("10.21.0.1"), true, "the host's own ingress");
assert.equal(await gate.allows("10.21.0.9"), true, "the tunnel's connector");
assert.equal(await gate.allows("127.0.0.1"), true, "loopback is always let in");
assert.equal(await gate.allows("10.21.0.44"), false, "another app on the box is still refused");
console.log("  ok  the host gateway and the tunnel are trusted; another app is not");

const first = logs.filter((line) => line.includes("could not resolve blofstedt-autora_app_proxy_1")).length;
assert.equal(first, 1, logs.join("\n"));
clock += 120_000;
await gate.allows("10.21.0.1");
assert.equal(
  logs.filter((line) => line.includes("could not resolve blofstedt-autora_app_proxy_1")).length,
  1,
  "the same unresolved name is said once, not every minute",
);
console.log("  ok  an unresolvable name is logged once, not every refresh");

{
  // A container that is not let in and knocks every two minutes (a health check behind a proxy): one warning, the rest kept as repeats.
  const said: { line: string; again: boolean }[] = [];
  let at = 5_000_000;
  let names: Record<string, string[]> = { "10.21.0.2": ["caddy-home.umbrel_main_network"] };
  const door = peerGate(HOST_GATEWAY, (line, again = false) => said.push({ line, again }), lookupOf({}), () => at, async (a) => names[a] ?? [], () => "10.21.0.1")!;
  const knock = async (address: string) => { at += 120_000; assert.equal(await door.allows(address), false, `${address} is still refused`); await new Promise((r) => setImmediate(r)); };
  for (let i = 0; i < 80; i += 1) await knock("10.21.0.2");
  assert.equal(said.filter((l) => !l.again).length, 1, "said once");
  assert.match(said[0]!.line, /10\.21\.0\.2 \(caddy-home\) refused/);
  assert.equal(said.filter((l) => l.again).length, 79, "and every repeat is still there, as a repeat");
  // Made again on another address, or its name not found this once: the same peer.
  names = { "10.21.0.7": ["caddy-home.umbrel_main_network"] };
  await knock("10.21.0.7");
  await knock("10.21.0.2");
  assert.equal(said.filter((l) => !l.again).length, 1, "still the same container");
  // Someone else is news: another address, and another container on an address known already.
  await knock("10.21.0.44");
  names = { "10.21.0.2": ["stranger.umbrel_main_network"] };
  await knock("10.21.0.2");
  const news = said.filter((l) => !l.again).map((l) => l.line);
  assert.equal(news.length, 3, news.join("\n"));
  assert.match(news[1]!, /10\.21\.0\.44 refused/);
  assert.match(news[2]!, /\(stranger\) refused/);
  console.log("  ok  a refused peer is warned of once, however often it knocks; a new one is warned of too");
}

assert.equal(peerGate("", () => undefined), null, "no names at all means no gate");
assert.equal(peerGate(undefined, () => undefined), null);
console.log("  ok  an unset AUTORA_TRUSTED_PEERS leaves the gate open, as before");

const noGateway = peerGate(HOST_GATEWAY, (line) => logs.push(line), lookupOf({}), () => clock, async () => [], () => null);
assert.ok(noGateway);
assert.equal(await noGateway.allows("10.21.0.1"), false, "no default route means the host is not trusted");
assert.ok(logs.some((line) => line.includes("found no default route")), logs.join("\n"));
console.log("  ok  host-gateway without a default route fails closed and says why");

fs.rmSync(dir, { recursive: true, force: true });
console.log("peers: all good");
