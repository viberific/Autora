/**
 * Where an installation is reached (server/addresses.ts, docs/REVIEW-2026-12.md R23): the environment's names and those
 * saved in Settings together, a name only the environment gives kept once a request comes in under it (and only then),
 * Settings refusing what is not a name or would shut out the page making the change, and the routes that use them.
 *
 *   npx tsx tests/addresses.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "autora-addresses-"));
process.env.AUTORA_STATE_DIR = dir;
for (const name of ["AUTORA_ALLOWED_HOSTS", "AUTORA_DEV_HOSTS", "AUTORA_LAN_URL", "AUTORA_LAN_HOST"]) delete process.env[name];

const a = await import("../server/addresses");
const { allowedHost, useAllowedHosts } = await import("../server/crosssite");
const { startApp } = await import("./e2e-harness");

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed += 1;
  console.log(`  ok  ${name}`);
}

const file = path.join(dir, "addresses.json");
/** As after a restart: the file read again. */
const restart = () => a.useAddressesFile(file);
const env = (values: Record<string, string>) => {
  for (const name of ["AUTORA_ALLOWED_HOSTS", "AUTORA_DEV_HOSTS", "AUTORA_LAN_URL", "AUTORA_LAN_HOST"]) delete process.env[name];
  Object.assign(process.env, values);
};
const stillAllowed = (host: string, allowed: string) => allowedHost(host, allowed);

console.log("the two sources");

await test("the names are the environment's and the saved ones together; a saved home address wins", () => {
  restart();
  env({ AUTORA_ALLOWED_HOSTS: "tunnel.example.com", AUTORA_LAN_URL: "http://10.1.2.3:8817", AUTORA_LAN_HOST: "box.local" });
  const done = a.setAddresses({ allowedHosts: "mine.example.org", lanUrl: "192.168.1.5:8817" }, { stillAllowed });
  assert.equal(done.ok, true);
  const now = a.effectiveAddresses();
  assert.deepEqual(now.allowedHosts, ["tunnel.example.com", "mine.example.org"]);
  assert.equal(now.lanUrl, "http://192.168.1.5:8817");
  assert.equal(now.lanHost, "box.local", "the environment's, with none saved");
  assert.equal(a.allowedHostsSetting(), "tunnel.example.com,mine.example.org");
});

await test("what is saved outlives a restart, and the name check reads it", () => {
  restart();
  env({});
  assert.deepEqual(a.effectiveAddresses().allowedHosts, ["mine.example.org"]);
  useAllowedHosts(a.allowedHostsSetting);
  assert.equal(allowedHost("mine.example.org"), true);
  assert.equal(allowedHost("evil.example"), false);
  assert.equal(allowedHost("umbrel.local"), true, "private names need nothing");
});

console.log("kept on use");

await test("a name only the environment gives is saved when a request comes in under it, and kept when it goes", () => {
  fs.rmSync(file, { force: true });
  restart();
  env({ AUTORA_ALLOWED_HOSTS: "tunnel.example.com,other.example.com", AUTORA_LAN_URL: "http://10.1.2.3:8817" });
  a.keepOnUse("unrelated.example.net");
  a.keepOnUse("umbrel.local:8817");
  assert.equal(fs.existsSync(file), false, "nothing the environment gives arrived: nothing written");
  a.keepOnUse("Tunnel.Example.com");
  a.keepOnUse("10.1.2.3:8817");
  assert.deepEqual(a.savedAddresses(), { allowedHosts: ["tunnel.example.com"], lanUrl: "http://10.1.2.3:8817", lanHost: "" });
  // The compose file stops naming them, as the next release's will.
  env({});
  restart();
  const now = a.effectiveAddresses();
  assert.deepEqual(now.allowedHosts, ["tunnel.example.com"], "the one that was used is kept; other.example.com never arrived");
  assert.equal(now.lanUrl, "http://10.1.2.3:8817");
});

await test("a whole domain the environment gives (a wildcard behind a reverse proxy) is kept as the domain", () => {
  fs.rmSync(file, { force: true });
  restart();
  env({ AUTORA_ALLOWED_HOSTS: ".example.com" });
  a.keepOnUse("example.net");
  a.keepOnUse("notexample.com");
  assert.equal(fs.existsSync(file), false, "a name outside the domain keeps nothing");
  a.keepOnUse("autora.example.com");
  a.keepOnUse("home.example.com:443");
  assert.deepEqual(a.savedAddresses().allowedHosts, [".example.com"], "the domain, once, not each name under it");
  env({});
  restart();
  useAllowedHosts(a.allowedHostsSetting);
  assert.equal(allowedHost("anything.example.com"), true, "every name under it still answers once the environment stops giving it");
  assert.equal(allowedHost("evil.example"), false);
});

await test("a home address is kept only when a request arrives at that very address and port", () => {
  fs.rmSync(file, { force: true });
  restart();
  env({ AUTORA_LAN_URL: "http://10.1.2.3:8817" });
  a.keepOnUse("10.1.2.3:9999");
  a.keepOnUse("10.1.2.3");
  assert.equal(a.savedAddresses().lanUrl, "");
  env({ AUTORA_LAN_URL: "http://10.1.2.3" });
  a.keepOnUse("10.1.2.3");
  assert.equal(a.savedAddresses().lanUrl, "http://10.1.2.3", "port 80 is left out of both");
});

await test("a name that used to open dev mode's copy is refused, not let through to Autora by the domain it is under", () => {
  fs.writeFileSync(file, JSON.stringify({ allowedHosts: [".example.com"], devHosts: ["autora-dev.example.com"], lanUrl: "", lanHost: "" }));
  restart();
  env({});
  useAllowedHosts(a.allowedHostsSetting);
  assert.deepEqual(a.savedAddresses().allowedHosts, [".example.com"], "an old file reads cleanly");
  assert.equal(allowedHost("autora.example.com"), true);
  assert.equal(allowedHost("autora-dev.example.com"), false);
  assert.equal(allowedHost("Autora-Dev.example.com:443"), false);
  // It stays so once something else is saved, and from an old compose file too.
  assert.equal(a.setAddresses({ lanHost: "box.local" }, { stillAllowed }).ok, true);
  restart();
  assert.equal(allowedHost("autora-dev.example.com"), false);
  env({ AUTORA_DEV_HOSTS: "other-dev.example.com" });
  assert.equal(allowedHost("other-dev.example.com"), false);
  // The person may give the name to Autora itself.
  assert.equal(a.setAddresses({ allowedHosts: [".example.com", "autora-dev.example.com"] }, { stillAllowed }).ok, true);
  assert.equal(allowedHost("autora-dev.example.com"), true);
});

console.log("what Settings refuses");

await test("not a name, a wildcard, and a list that would shut this page out", () => {
  fs.rmSync(file, { force: true });
  restart();
  env({});
  const refused = (input: Parameters<typeof a.setAddresses>[0], host?: string) => {
    const done = a.setAddresses(input, { host, stillAllowed });
    assert.equal(done.ok, false, JSON.stringify(input));
    return done.ok ? "" : done.error;
  };
  assert.match(refused({ allowedHosts: ["*"] }), /environment/);
  assert.match(refused({ allowedHosts: ["not a name"] }), /not a domain name/);
  assert.match(refused({ lanHost: ".example.com" }), /not a host name/);
  assert.match(refused({ lanUrl: "ftp://10.0.0.1" }), /not an address/);
  a.setAddresses({ allowedHosts: ["mine.example.org"] }, { stillAllowed });
  assert.match(refused({ allowedHosts: [] }, "mine.example.org"), /shut out/);
  assert.equal(a.setAddresses({ allowedHosts: [] }, { host: "127.0.0.1:3000", stillAllowed }).ok, true, "from an address, nothing is shut out");
  assert.deepEqual(a.savedAddresses().allowedHosts, []);
});

await test("names are cut down to the name: a URL, a port and upper case", () => {
  restart();
  env({});
  const done = a.setAddresses({ allowedHosts: "HTTPS://Autora.Example.com/path, .example.net", lanHost: "Box.Local", lanUrl: "" }, { stillAllowed });
  assert.equal(done.ok, true);
  assert.deepEqual(a.savedAddresses(), { allowedHosts: ["autora.example.com", ".example.net"], lanUrl: "", lanHost: "box.local" });
  a.setAddresses({ allowedHosts: [], lanHost: "" }, { stillAllowed });
});

console.log("through the server");

await test("a name the environment allows is served and kept; Settings adds one; the page at a name cannot drop it", async () => {
  // The server keeps its own state under its AUTORA_HOME, not in this process's folder.
  delete process.env.AUTORA_STATE_DIR;
  env({});
  const app = await startApp({ env: { AUTORA_ALLOWED_HOSTS: "tunnel.example.com", AUTORA_LAN_URL: "http://10.1.2.3:8817" } });
  try {
    const port = Number(new URL(app.base).port);
    const ask = (method: string, host: string, url: string, body?: unknown) => new Promise<{ status: number; body: any }>((resolve, reject) => {
      const data = body === undefined ? undefined : JSON.stringify(body);
      const req = http.request({ host: "127.0.0.1", port, method, path: url, headers: { host, ...(data ? { "content-type": "application/json" } : {}) } }, (res) => {
        let text = "";
        res.on("data", (c) => { text += c; });
        res.on("end", () => { let parsed: any = text; try { parsed = JSON.parse(text); } catch { /* text */ } resolve({ status: res.statusCode ?? 0, body: parsed }); });
      });
      req.on("error", reject);
      req.end(data);
    });
    assert.equal((await ask("GET", "elsewhere.example.com", "/api/addresses")).status, 403, "a name nobody allowed");
    const first = await ask("GET", "tunnel.example.com", "/api/addresses");
    assert.equal(first.status, 200);
    assert.deepEqual(first.body.environment.allowedHosts, ["tunnel.example.com"]);
    assert.deepEqual((await app.api("GET", "/api/addresses")).body.saved.allowedHosts, ["tunnel.example.com"], "kept once used");
    const kept = JSON.parse(fs.readFileSync(path.join(app.home, "settings", "addresses.json"), "utf8"));
    assert.deepEqual(kept.allowedHosts, ["tunnel.example.com"]);
    assert.equal(kept.lanUrl, "", "the home address was never used");

    const added = await app.api("PUT", "/api/addresses", { allowedHosts: ["tunnel.example.com", "mine.example.org"], lanUrl: "http://192.168.1.5:8817" });
    assert.equal(added.status, 200, JSON.stringify(added.body));
    assert.equal(added.body.effective.lanUrl, "http://192.168.1.5:8817");
    assert.equal((await ask("GET", "mine.example.org", "/api/addresses")).status, 200);
    const relay = (await app.api("GET", "/api/relay")).body;
    assert.equal(relay.lan_url, "http://192.168.1.5:8817", "the relay offers the saved home address");

    const dropped = await ask("PUT", "mine.example.org", "/api/addresses", { allowedHosts: ["tunnel.example.com"] });
    assert.equal(dropped.status, 400);
    assert.match(dropped.body.error, /shut out/);
  } finally {
    await app.stop();
  }
});

fs.rmSync(dir, { recursive: true, force: true });
console.log(`\naddresses: ${passed} passed`);
