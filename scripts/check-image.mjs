#!/usr/bin/env node
/**
 * Starts the built image the way Umbrel does, on what an older Autora left behind, and says whether it works. Run by
 * .github/workflows/docker.yml on every pull request and again on main, before the version is offered on Umbrel; here:
 *
 *   docker build -t autora:check . && node scripts/check-image.mjs autora:check
 *
 * 1. The image Umbrel offers now (the tag in blofstedt-autora/docker-compose.yml) is started on an empty data folder and used for a
 *    while: chats, files, a 3D model, memory and settings, all made up (scripts/old-chats.mjs).
 * 2. The image to check is started on that folder. It has to come up healthy as the right version, show its page and every
 *    editor's, have everything that was there, go on with an old chat, and do real work with what only the image has: its shell, its
 *    Office engine, its PDF tools and its browser.
 *
 * Both are run from that compose file, so its limits and settings are checked with them; only what belongs to somebody's box is
 * changed (the port, the host's disk, the graphics chip where there is none). Everything wrong is told at once, as a build takes half
 * an hour. Needs Docker with compose, and nothing installed: it is run straight from a checkout.
 */
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { WHOLE_APP, carryOn, fill, look, missing, startModel, talk, tryOut } from "./old-chats.mjs";

const ROOT = path.join(import.meta.dirname, "..");
const COMPOSE = path.join(ROOT, "blofstedt-autora/docker-compose.yml");
const PORT = Number(process.env.CHECK_PORT || 18817);
const BASE = `http://127.0.0.1:${PORT}`;
const NAME = "autora-check";
/** What the page opens each editor at, and the page itself. */
const PAGES = ["/", "/home", "/autora-3d/index.html", "/office-app/docs/index.html", "/office-app/sheets/index.html", "/office-app/slides/index.html", "/autora-photo/index.html", "/spectra-editor/index.html", "/opencut-editor/index.html", "/gdevelop-editor/index.html"];

const image = process.argv[2];
if (!image) { console.error("Say which image: node scripts/check-image.mjs autora:check"); process.exit(2); }
const offered = process.env.CHECK_FROM || /^\s*image:\s*(\S+)/m.exec(fs.readFileSync(COMPOSE, "utf8"))[1];
const version = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8")).version;

const run = promisify(execFile);
const docker = async (...args) => (await run("docker", args, { maxBuffer: 64 * 1024 * 1024 })).stdout.trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const began = Date.now();
const say = (line) => console.log(`${String(Math.round((Date.now() - began) / 1000)).padStart(4)} s  ${line}`);

const box = fs.mkdtempSync(path.join(os.tmpdir(), "autora-image-"));
const wrong = [];
/** Runs one part; what it throws is one more thing wrong, and the parts after it still run. */
const part = async (what, fn) => {
  try {
    const found = (await fn()) ?? [];
    wrong.push(...found.map((f) => `${what}: ${f}`));
    say(`${found.length ? "WRONG" : "ok   "} ${what}`);
  } catch (err) {
    wrong.push(`${what}: ${err.message}`);
    say(`WRONG ${what}`);
  }
};

const compose = (of, ...args) => {
  const over = path.join(box, "over.yml");
  fs.writeFileSync(over, [
    "services:",
    "  app_proxy: !reset null", // Umbrel's own: it has no image here.
    "  app:",
    `    image: ${of}`,
    ...(fs.existsSync("/dev/dri") ? [] : ["    devices: !reset []"]),
    `    ports: !override ["127.0.0.1:${PORT}:8817"]`,
    `    volumes: !override ["${box}/data:/data", "${box}/host:/host:rw"]`,
    '    extra_hosts: ["host.docker.internal:host-gateway"]', // Where the made-up model is.
    "",
  ].join("\n"));
  return run("docker", ["compose", "-p", NAME, "-f", COMPOSE, "-f", over, ...args], { env: { ...process.env, APP_DATA_DIR: box }, maxBuffer: 64 * 1024 * 1024 });
};
const container = async () => (await compose(image, "ps", "-a", "-q", "app")).stdout.trim();
const logs = async () => { const r = await run("docker", ["logs", await container()], { maxBuffer: 64 * 1024 * 1024 }); return `${r.stdout}${r.stderr}`; };

/** Starts one and waits until it answers, and says what it was doing if it never does. */
async function up(of) {
  await compose(of, "up", "-d", "--no-build", "--pull", "never", "app");
  for (const end = Date.now() + 120_000; ;) {
    if (await fetch(`${BASE}/api/origin`).then((r) => r.ok, () => false)) return;
    const state = await docker("inspect", "-f", "{{.State.Status}} {{.RestartCount}}", await container());
    if (Date.now() > end || !/^(running|created) 0$/.test(state)) throw new Error(`it did not come up (${state}):\n${(await logs()).slice(-4000)}`);
    await sleep(500);
  }
}

/** A page, and each script and style it names. */
async function page(at) {
  const a = talk(BASE);
  const html = await a.ask("GET", at);
  const text = html.bytes.toString("utf8");
  if (html.status !== 200 || !/text\/html/.test(html.type) || !/<html/i.test(text)) return [`${at} answered ${html.status} ${html.type}: ${text.slice(0, 160)}`];
  // An address it does not know gets its front page, which every other page here has to be different from.
  if (at !== "/" && text.includes('name="autora-version"')) return [`${at} is not there: its front page came instead`];
  // What is written inside a script is not the page's own: an editor that prints has whole pages in its text.
  const tags = [...text.replace(/<!--[^]*?-->|(<script\b[^>]*>)[^]*?<\/script>/g, "$1").matchAll(/<(?:script|link)\b[^>]*>/g)].map((m) => m[0]).filter((t) => t.startsWith("<script") || /rel="?(?:stylesheet|modulepreload)/.test(t));
  const named = tags.flatMap((t) => /\b(?:src|href)="([^"]+)"/.exec(t)?.[1] ?? []).map((u) => new URL(u, BASE + at)).filter((u) => u.origin === BASE);
  const bad = [];
  for (const u of new Set(named.map((n) => n.href))) {
    const r = await a.ask("GET", u.slice(BASE.length));
    // The app answers an address it does not know with its own page, so a file that is missing arrives as HTML.
    if (r.status !== 200 || !r.bytes.length || /text\/html/.test(r.type)) bad.push(`${at} needs ${u.slice(BASE.length)}, which answered ${r.status} ${r.type}`);
  }
  return bad;
}

const model = await startModel("0.0.0.0");
const modelUrl = `http://host.docker.internal:${model.port}/v1`;
fs.mkdirSync(path.join(box, "host"));
try {
  say(`from ${offered}, to ${image} (${version})`);
  for (let i = 1; offered !== image; i++) {
    try { await docker("image", "inspect", offered); break; } catch { /* not here yet */ }
    try { await docker("pull", "-q", offered); } catch (err) { if (i === 3) throw err; await sleep(10_000); }
  }
  say("the older one is here");
  await up(offered);
  const before = (await talk(BASE).must("GET", "/api/origin")).version;
  await fill(BASE, modelUrl, WHOLE_APP);
  const was = await look(BASE);
  say(`${before} has ${Object.keys(was.chats).length} chats and ${Object.keys(was.files).length} files in it`);
  await compose(offered, "stop");

  // As Umbrel updates: the same folder, the next image.
  await up(image);
  const id = await container();
  say(`${image} answers`);
  await part(`it is ${version}`, async () => { const now = (await talk(BASE).must("GET", "/api/origin")).version; return now === version ? [] : [`it says it is ${now}`]; });
  await part(`everything from ${before} is still there and opens`, async () => missing(was, await look(BASE)));
  await part("an old chat goes on, and its files are read again", () => carryOn(BASE, model, modelUrl, WHOLE_APP));
  await part("its pages load, with all they need", async () => (await Promise.all(PAGES.map(page))).flat());
  await part("it does new work of every kind", async () => {
    const a = talk(BASE);
    const { id: chat } = await a.must("POST", "/api/sessions", { title: "After the update" });
    await a.must("PATCH", `/api/sessions/${chat}`, { mode: "build" });
    const bad = [];
    for (const said of ["How many files are in the shed folder?", "Draw the shed.", "Show me a little clock.", ...WHOLE_APP]) {
      const went = await a.turn(chat, said);
      for (const e of went) if (e.kind === "error" || e.payload?.ok === false) bad.push(`"${said}": ${e.kind} ${JSON.stringify(e.payload).slice(0, 600)}`);
      if (!went.some((e) => e.kind === "tool.result" && e.payload?.ok)) bad.push(`"${said}": no tool was run`);
    }
    return bad;
  });
  await part("its own browser opens its own page", async () => {
    const chat = (await talk(BASE).must("GET", "/api/sessions")).find((c) => c.title === "After the update");
    return tryOut(BASE, model, chat.id, "Look at yourself in the browser.", { answers: [["a page that runs", /Page: [^\n]*Autora\nURL: [^\n]+\n(?:Snapshot: #\d+\n)?\nInteractive elements:\n(?!\(nothing)[^]*?\[\d+\] |elements on screen that are new or changed:\n[^]*?\[\d+\] /]] });
  });
  await part("Docker calls it healthy", async () => {
    // Its first look is 30 seconds after the start.
    for (const end = Date.now() + 100_000; ;) {
      const health = await docker("inspect", "-f", "{{.State.Health.Status}}", id);
      if (health === "healthy") return [];
      if (health === "unhealthy" || Date.now() > end) return [`${health}: ${await docker("inspect", "-f", "{{json .State.Health.Log}}", id)}`];
      await sleep(1000);
    }
  });
  await part("it ran through without a crash", async () => {
    const [restarts, oom] = (await docker("inspect", "-f", "{{.RestartCount}} {{.State.OOMKilled}}", id)).split(" ");
    const bad = (await logs()).split("\n").filter((l) => /uncaught|unhandled|ERR_MODULE_NOT_FOUND|Cannot find (module|package)|SyntaxError|heap out of memory/i.test(l));
    return [...(restarts === "0" ? [] : [`it was restarted ${restarts} times`]), ...(oom === "false" ? [] : ["it ran out of memory"]), ...bad.slice(0, 10)];
  });
  await part("it stops when asked", async () => {
    const at = Date.now();
    await compose(image, "stop");
    const code = await docker("inspect", "-f", "{{.State.ExitCode}}", id);
    return ["0", "143"].includes(code) ? [] : [`it ended with ${code} after ${Math.round((Date.now() - at) / 1000)} s`];
  });
  if (wrong.length) say(`the end of its log:\n${(await logs()).split("\n").slice(-60).join("\n")}`);
} catch (err) {
  wrong.push(err.stderr ? `${err.message}\n${err.stderr}` : err.message);
} finally {
  await compose(image, "down", "-v", "--remove-orphans").catch(() => undefined);
  await model.stop();
  // What the containers wrote belongs to root.
  await run("docker", ["run", "--rm", "--entrypoint", "rm", "-v", `${box}:/box`, image, "-rf", "/box/data", "/box/host"]).catch(() => undefined);
  fs.rmSync(box, { recursive: true, force: true });
}
if (wrong.length) { console.error(`\n${wrong.length} wrong with ${image}:\n\n- ${wrong.join("\n- ")}`); process.exit(1); }
say(`${image} works, and an update from ${offered} keeps everything`);
