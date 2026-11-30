/**
 * Which address the relay dials, and which link the home page puts first.
 *
 * Both answer the same question from two sides: where is this person standing?
 * The relay needs an address a Python client can actually reach, and a
 * websocket through a Cloudflare Access login page is not one; the home page
 * needs to lead with what works there. Written because the failure they fix
 * looked like two unrelated bugs -- a relay that never connected through the
 * tunnel, and a list that offered the wrong address first.
 *
 *   npx tsx tests/home.test.ts
 */
import assert from "node:assert/strict";
import { isLocalAddress, relayPlace } from "../server/desktop";
import { homePage } from "../server/home";

console.log("home and relay address");

// What counts as the house.
for (const local of ["10.0.0.247:8817", "192.168.4.2", "172.20.0.1", "127.0.0.1:3170", "umbrel:8817", "box.local", "[::1]:8817"]) {
  assert.equal(isLocalAddress(local), true, local);
}
// A tailnet name is private too, and is checked where the relay keeps it.
for (const away of ["autora.049993.xyz", "example.com"]) {
  assert.equal(isLocalAddress(away), false, away);
}
console.log("  ok  house addresses and public names are told apart");

// 1. Asked for: wins over everything, and keeps its own scheme.
const typed = relayPlace({ asked: "http://10.0.0.247:8817", host: "autora.049993.xyz", secure: true, lanUrl: "http://10.0.0.247:8817" });
assert.deepEqual(typed, { http: "http://10.0.0.247:8817", ws: "ws://10.0.0.247:8817/ws/desktop-relay", host: "10.0.0.247:8817" });
assert.equal(relayPlace({ asked: "https://autora.049993.xyz" })?.ws, "wss://autora.049993.xyz/ws/desktop-relay");
assert.equal(relayPlace({ asked: "wss://autora.049993.xyz/" })?.ws, "wss://autora.049993.xyz/ws/desktop-relay");
assert.equal(relayPlace({ asked: "10.0.0.247:8817" })?.ws, "ws://10.0.0.247:8817/ws/desktop-relay");
console.log("  ok  an explicit address is used as typed, in every form it is typed in");

// Nothing that could be written into a script and run unwisely.
for (const bad of ["http://evil.example/x?y=1", "javascript:alert(1)", "host:port/../../etc", " ", "http://"]) {
  const place = relayPlace({ asked: bad, host: "10.0.0.247:8817" });
  if (place) {
    assert.match(place.ws, /^wss?:\/\/[A-Za-z0-9._\-[\]:]+\/ws\/desktop-relay$/, bad);
  }
}
console.log("  ok  a malformed address falls back to the request, never into the script");

// 2. Loaded over the tunnel: the relay is told the house address, because the
//    machine being controlled is usually sitting in the house.
const overTunnel = relayPlace({ host: "autora.049993.xyz", secure: true, lanUrl: "http://10.0.0.247:8817" });
assert.equal(overTunnel?.ws, "ws://10.0.0.247:8817/ws/desktop-relay");
console.log("  ok  a page opened over the tunnel hands the relay the house address");

// 3. Loaded in the house: the address it was loaded on, LAN or tailnet.
assert.equal(
  relayPlace({ host: "10.0.0.247:8817", secure: false, lanUrl: "http://10.0.0.247:8817" })?.ws,
  "ws://10.0.0.247:8817/ws/desktop-relay",
);
assert.equal(
  relayPlace({ host: "umbrel-1.example.ts.net:8443", secure: true, lanUrl: "http://10.0.0.247:8817" })?.ws,
  "wss://umbrel-1.example.ts.net:8443/ws/desktop-relay",
  "a tailnet name is not replaced by the LAN address",
);
console.log("  ok  a page opened at home keeps the address it was opened on");

// 4. No AUTORA_LAN_URL: the request's own address, as before.
assert.equal(relayPlace({ host: "autora.049993.xyz", secure: true })?.ws, "wss://autora.049993.xyz/ws/desktop-relay");
assert.equal(relayPlace({ host: undefined }), null, "nothing to go on is null, not a guess");
console.log("  ok  without AUTORA_LAN_URL nothing changes, and no address is invented");

// The page itself: both links always, the right one first.
const atHome = homePage({ host: "10.0.0.247:8817", secure: false, lanOrigin: "http://10.0.0.247:8817" });
assert.match(atHome, /You are on the home network/);
assert.ok(atHome.includes("http://10.0.0.247:8096"), "Flix on the house network");
assert.ok(atHome.includes("https://flix.049993.xyz"), "Flix over Cloudflare");
assert.ok(
  atHome.indexOf("http://10.0.0.247:8096") < atHome.indexOf("https://flix.049993.xyz"),
  "the house link comes first at home",
);
assert.ok(atHome.includes("you are here"), "the app being looked at is marked");
assert.ok(atHome.includes('http://10.0.0.247"'), "Umbrel is port 80, so no port");
console.log("  ok  at home: the house address first, both shown, this app marked");

const away = homePage({ host: "home.049993.xyz", secure: true, lanOrigin: "http://10.0.0.247:8817" });
assert.match(away, /You are away from home/);
assert.ok(
  away.indexOf("https://flix.049993.xyz") < away.indexOf("http://10.0.0.247:8096"),
  "the public link comes first away from home",
);
console.log("  ok  away: the Cloudflare address first, the house address still there");

// A name beats an address: it still works from a phone, a guest laptop, or
// after the router hands out a different address.
const named = homePage({
  host: "umbrel.local:8817",
  secure: false,
  lanOrigin: "http://10.0.0.247:8817",
  lanName: "umbrel.local",
});
assert.ok(named.includes("http://umbrel.local:8096"), "Flix by name");
assert.ok(!named.includes("http://10.0.0.247:8096"), "not by a bare address when a name is known");
const namedAway = homePage({
  host: "autora.049993.xyz",
  secure: true,
  lanOrigin: "http://10.0.0.247:8817",
  lanName: "umbrel.local",
});
assert.ok(
  namedAway.indexOf("https://flix.049993.xyz") < namedAway.indexOf("http://umbrel.local:8096"),
  "the name is used for the house link from outside too",
);
console.log("  ok  a home-network name is used in every house link");

// The LAN ports are the ones the box actually redirects. XFCE is the one that
// bites: its manifest says 3100, umbrelOS serves it on 4499 (nft redirect
// 4499 -> 23004 on umbrel-1), and 3100 is not redirected at all.
assert.ok(atHome.includes("http://10.0.0.247:4499"), "XFCE on the port the box routes");
assert.ok(!atHome.includes("http://10.0.0.247:3100"), "not the manifest's port");
for (const [name, port] of [
  ["Autora", "8817"],
  ["Flix", "8096"],
  ["Home Assistant", "8123"],
] as const) {
  assert.ok(atHome.includes(`:${port}"`), `${name} on its routed port ${port}`);
}
console.log("  ok  every house port is one the box redirects");

// Without a LAN address to build links from, the page says so instead of
// offering links that cannot work.
const unknown = homePage({ host: "home.049993.xyz", secure: true });
assert.ok(!unknown.includes("http://:8817"), "no half-built links");
assert.match(unknown, /AUTORA_LAN_URL/);
console.log("  ok  no LAN address known: said plainly, and no broken links");

// Nothing from the request lands in the page unescaped.
const nasty = homePage({ host: 'evil.example"><script>alert(1)</script>', secure: true });
assert.ok(!nasty.includes("<script>alert(1)</script>"), "a hostile Host header is not written into the page");
console.log("  ok  a hostile Host header cannot put script in the page");

console.log("home and relay address: all good");
