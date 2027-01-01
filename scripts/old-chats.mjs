/**
 * Chats and files for an update to be tried on, all made up: puts them into a running Autora the way a person and a model would,
 * writes down what is in it, and says what of that is missing or different later, after an update.
 *
 * Used twice: on data folders kept from older versions (tests/update.test.ts; made by scripts/make-old-data.mjs), and on the image
 * itself, where the version Umbrel offers now is filled and the new one is started on its folder (scripts/check-image.mjs).
 * Plain JavaScript with nothing to install, as a build machine runs it straight from the checkout.
 */
import { createHash } from "node:crypto";
import http from "node:http";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** An 8 by 8 red PNG. */
export const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEklEQVR42mP4z8CAFWEXHbQSACj/P8Fu7N9hAAAAAElFTkSuQmCC", "base64");

const NOTES = "# Shed notes\n\n- 3 m by 2 m, door to the south\n- Roof: 30 degrees, cedar shingles\n- Crème brûlée paint for the trim\n";
/** What the model does for each thing said to it: its steps in turn, each a tool or the closing words. */
const PART = {
  "Write my shed notes to a file.": [{ tool: "artifact_save", args: { name: "shed-notes.md", content: NOTES, note: "Notes on the shed" } }, "Your shed notes are saved."],
  "Draw the shed.": [{ tool: "cad_batch", args: { commands: [
    { tool: "shape_add", args: { kind: "box", name: "Walls", x: 0, y: 0, width: 300, depth: 200, height: 220 } },
    { tool: "shape_add", args: { kind: "box", name: "Roof", x: 0, y: 0, elevation: 220, width: 340, depth: 240, height: 12 } },
  ] } }, "Here is the shed: walls and a flat roof for now."],
  "Remember that my shed door faces south.": [{ tool: "memory_write", args: { title: "Shed door faces south", body: "The door of the garden shed faces south.", kind: "fact", subject: "shed" } }, "I will remember that."],
  "What do I still have to buy?": [{ tool: "todo", args: { todos: ["Buy cedar shingles", "Buy two hinges"] } }, "| Thing | How many |\n|---|---|\n| Shingles | 240 |\n| Hinges | 2 |\n\nThat is **all**."],
  "How many files are in the shed folder?": [{ tool: "terminal", args: { command: "echo 3 files" } }, "There are 3 files."],
  "How long does sourdough rise?": ["About 12 hours at 20 °C. 🍞\n\n```\nflour 500 g\nwater 350 g\n```"],
  "And with cold water?": ["Longer: about 16 hours."],
  "What is in this picture?": ["A small red square."],
  "Make a tool that tells the floor area of the shed.": [{ tool: "tool_create", args: { name: "shed_floor", description: "Tells the floor area of the garden shed.", parameters: [], script: "echo The floor is 6 square metres" } }, "The tool is made."],
  "Is everything still here?": [{ tool: "artifact_list", args: {} }, { tool: "my_shed_floor", args: {} }, "Yes, it is all here."],
  // Only where the whole app is there to do them with: in the image.
  "Write a letter in Word.": [{ tool: "office_create", args: { type: "docx", name: "Letter", markdown: "# A letter\n\nDear Sam, the shed is done." } }, "The letter is written."],
  "Put the costs in a spreadsheet.": [{ tool: "office_create", args: { type: "xlsx", name: "Costs", rows: [["Thing", "Cost"], ["Shingles", 180], ["Hinges", 12]] } }, "The costs are in a spreadsheet."],
  "Make the plan a PDF.": [{ tool: "pdf_compose", args: { name: "Plan.pdf", title: "Plan", blocks: [{ type: "heading", text: "The plan", level: 1 }, { type: "paragraph", text: "Walls first, then the roof." }] } }, "The plan is a PDF."],
  "Read them all again.": [
    { tool: "office_read", args: { file: "Letter.docx", full: true } }, { tool: "office_read", args: { file: "Costs.xlsx", range: "A1:B3" } }, { tool: "pdf_read", args: { file: "Plan.pdf" } },
    "I have read them.",
  ],
  "Look at yourself in the browser.": [{ tool: "browser_open", args: { url: "http://127.0.0.1:8817/" } }, { tool: "browser_read", args: {} }, "I see my own page."],
  "Show me a little clock.": [{ tool: "widget_show", args: { title: "Clock", html: "<!doctype html><body><p id=t>12:00</p><script>document.getElementById('t').textContent='12:01'</script></body>" } }, "Here is a clock."],
};
export const WHOLE_APP = ["Write a letter in Word.", "Put the costs in a spreadsheet.", "Make the plan a PDF."];

/** A model that does just that, spoken to as a local one is. `asked` is what it was asked, newest last. */
export async function startModel(host = "127.0.0.1") {
  const asked = [];
  const words = (c) => (typeof c === "string" ? c : Array.isArray(c) ? c.map((p) => p?.text ?? "").join("") : "");
  const server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (d) => { raw += d; });
    req.on("end", () => {
      if (req.method === "GET") { res.setHeader("content-type", "application/json"); return void res.end(JSON.stringify({ data: [{ id: "made-up-1" }] })); }
      let body = {};
      try { body = JSON.parse(raw); } catch { /* not for us */ }
      const messages = body.messages ?? [];
      const system = messages.filter((m) => m.role === "system").map((m) => words(m.content)).join("\n");
      asked.push({ system, messages, tools: (body.tools ?? []).map((t) => t.function?.name) });
      let at = messages.length - 1;
      let part = null;
      for (; at >= 0 && !part; at--) if (messages[at].role === "user") part = Object.keys(PART).find((said) => words(messages[at].content).includes(said)) ?? null;
      const done = messages.slice(at + 2).filter((m) => m.role === "tool").length;
      const step = /You check one action/.test(system) ? '{"destructive": false, "requested": true}' : !body.tools?.length || !part ? "ok" : PART[part][Math.min(done, PART[part].length - 1)];
      const send = (o) => res.write(`data: ${JSON.stringify(o)}\n\n`);
      res.writeHead(200, { "content-type": "text/event-stream" });
      if (typeof step === "string") for (const w of step.match(/\S+\s*|\s+/g) ?? []) send({ choices: [{ delta: { content: w } }] });
      else send({ choices: [{ delta: { tool_calls: [{ index: 0, id: `call_${asked.length}`, type: "function", function: { name: step.tool, arguments: JSON.stringify(step.args) } }] } }] });
      send({ choices: [{ delta: {}, finish_reason: typeof step === "string" ? "stop" : "tool_calls" }] });
      send({ choices: [], usage: { prompt_tokens: 100, completion_tokens: 20 } });
      res.end("data: [DONE]\n\n");
    });
  });
  await new Promise((r) => server.listen(0, host, r));
  return { port: server.address().port, asked, stop: () => new Promise((r) => { server.close(r); server.closeAllConnections?.(); }) };
}

/** Talks to one Autora as its page does. */
export function talk(base) {
  const ask = async (method, url, body, headers = { "Content-Type": "application/json" }) => {
    const res = await fetch(base + url, { method, headers, body: body === undefined ? undefined : Buffer.isBuffer(body) ? body : JSON.stringify(body) });
    const bytes = Buffer.from(await res.arrayBuffer());
    let json = null;
    try { json = JSON.parse(bytes.toString("utf8")); } catch { /* a file or a page */ }
    return { status: res.status, type: res.headers.get("content-type") ?? "", bytes, json };
  };
  const must = async (...args) => {
    const r = await ask(...args);
    if (r.status >= 300) throw new Error(`${args[0]} ${args[1]} answered ${r.status}: ${r.bytes.toString("utf8").slice(0, 300)}`);
    return r.json;
  };
  const events = (chat) => must("GET", `/api/sessions/${chat}/events`);
  /** Says something and waits for the answer to end: what happened in that turn. */
  const turn = async (chat, text, attachments = [], ms = 90_000) => {
    const before = await events(chat);
    const ended = before.filter((e) => e.kind === "turn.agent.done").length;
    await must("POST", `/api/sessions/${chat}/message`, { text, ...(attachments.length ? { attachments } : {}) });
    for (const end = Date.now() + ms; ;) {
      const now = await events(chat);
      if (now.filter((e) => e.kind === "turn.agent.done").length > ended) return now.filter((e) => e.seq > (before.at(-1)?.seq ?? -1));
      if (Date.now() > end) throw new Error(`no answer to "${text}" in ${ms / 1000} s; last: ${now.slice(-4).map((e) => `${e.kind} ${JSON.stringify(e.payload).slice(0, 160)}`).join(" | ")}`);
      await sleep(100);
    }
  };
  const upload = async (name, type, data) => (await must("POST", "/api/artifacts", data, { "Content-Type": "application/octet-stream", "x-file-name": encodeURIComponent(name), "x-file-type": type })).artifact;
  return { ask, must, events, turn, upload };
}

export const useModel = (base, url) => talk(base).must("PATCH", "/api/settings", { provider: "local", models: { local: "made-up-1" }, base_urls: { local: url } });

/** Lives in it for a while. `also`: more to ask for, of what needs the whole app (WHOLE_APP). */
export async function fill(base, model, also = []) {
  const a = talk(base);
  await useModel(base, model);
  await a.must("PATCH", "/api/settings", { appearance: { mode: "dark" } });
  await a.ask("PATCH", "/api/memory-settings", { learning: false });
  const chat = async (title) => {
    const { id } = await a.must("POST", "/api/sessions", { title });
    await a.must("PATCH", `/api/sessions/${id}`, { mode: "build" });
    return id;
  };
  const shed = await chat("Garden shed");
  for (const said of ["Write my shed notes to a file.", "Draw the shed.", "Remember that my shed door faces south.", "What do I still have to buy?", "How many files are in the shed folder?", "Make a tool that tells the floor area of the shed.", ...also]) {
    const went = await a.turn(shed, said);
    const wrong = went.find((e) => e.kind === "error" || e.payload?.ok === false || e.payload?.error);
    if (wrong) throw new Error(`"${said}" went wrong: ${wrong.kind} ${JSON.stringify(wrong.payload).slice(0, 400)}`);
  }
  const bread = await chat("Bread & butter: crème");
  await a.turn(bread, "How long does sourdough rise?");
  await a.turn(bread, "And with cold water?");
  await a.turn(bread, "What is in this picture?", [(await a.upload("red square.png", "image/png", PNG)).id]);
  await a.must("PATCH", `/api/sessions/${bread}`, { pinned: true });
  const notes = await a.upload("Händel, notes.txt", "text/plain", Buffer.from("Water Music, 1717\n"));
  await a.must("POST", "/api/agents", { name: "Gardener", instructions: "You know about sheds." });
  await a.must("POST", "/api/skills", { text: "---\nname: shed-care\ndescription: How to look after a shed. Use when a shed comes up.\n---\n\n# Shed care\n\nOil the hinges every spring.\n" });
  await a.must("POST", "/api/jobs", { name: "Oil the hinges", cron: "0 9 1 4 *", prompt: "Remind me to oil the hinges.", enabled: false });
  const { notebook } = await a.must("POST", "/api/notebooks", { title: "Garden" });
  await a.must("POST", `/api/notebooks/${notebook.id}/entries`, { title: "Roses", text: "Prune them in March." });
  const folder = (await a.ask("POST", "/api/folders", { name: "House" })).json?.folder;
  if (folder) await a.must("POST", "/api/folders/move", { folder: folder.id, files: [notes.id], chats: [shed] });
}

/** Everything a person would miss. */
export async function look(base) {
  const a = talk(base);
  const get = (what) => a.must("GET", `/api/${what}`);
  const [settings, chats, kept, memory] = [await get("settings"), await get("sessions"), await get("artifacts"), await get("memory")];
  const local = settings.catalog.find((p) => p.id === "local");
  const found = {
    settings: { provider: settings.provider, model: local.model, address: local.base_url, look: settings.appearance.mode },
    chats: {}, files: {}, folders: {}, models: {}, memory: {}, agents: {}, skills: {}, jobs: {}, notebooks: {},
  };
  for (const c of chats) {
    found.chats[c.id] = { title: c.title, pinned: !!c.pinned, mode: c.mode, said: [] };
    const { said } = found.chats[c.id];
    let answering = false;
    for (const e of await a.events(c.id)) {
      // An answer is kept in pieces, as it came; how many there are is nobody's business.
      if (e.kind === "turn.agent.text" && answering) said[said.length - 1] += e.payload?.text ?? "";
      else if (/^turn\.(user|agent)/.test(e.kind) && e.payload?.text) said.push(`${e.actor}: ${e.payload.text}`);
      else if (e.kind === "tool.call") said.push(`${e.payload?.name} ${JSON.stringify(e.payload?.args)}`);
      answering = e.kind === "turn.agent.text";
    }
    const model = await a.ask("GET", `/api/cad/${c.id}/doc`);
    const doc = model.json?.doc ?? model.json;
    if (Array.isArray(doc?.bodies) && doc.bodies.length) found.models[c.id] = doc.bodies.map((b) => ({ name: b.name, elevation: b.elevation, height: b.extrusionHeight, points: b.points }));
  }
  for (const f of kept.artifacts) {
    const file = await a.ask("GET", `/api/artifacts/${f.id}?download`);
    found.files[f.id] = { name: f.name, type: f.mime, folder: f.folder ?? null, sum: file.status === 200 ? createHash("sha256").update(file.bytes).digest("hex") : `will not open (${file.status})` };
  }
  for (const f of kept.folders ?? []) found.folders[f.id] = f.name;
  for (const m of memory.records ?? memory) found.memory[m.id] = { title: m.title, body: m.body, kind: m.kind, status: m.status };
  for (const x of (await get("agents")).agents) found.agents[x.id] = { name: x.name, instructions: x.instructions, enabled: x.enabled };
  for (const x of (await get("skills")).skills) found.skills[x.name] = { description: x.description, status: x.status };
  for (const x of await get("jobs")) found.jobs[x.id] = { name: x.name, cron: x.cron, prompt: x.prompt, enabled: x.enabled };
  for (const x of (await get("notebooks")).notebooks) found.notebooks[x.id] = { title: x.title, entries: x.entries.map((e) => ({ id: e.id, title: e.title, text: e.text })) };
  return found;
}

/** What of `was` is not there any more, or is not as it was. What is new since does not matter. */
export function missing(was, now, at = "") {
  if (Array.isArray(was) && at.endsWith(".said")) {
    // In the order it was said, whatever a newer version puts in between.
    let from = 0;
    return was.flatMap((line) => { const i = (now ?? []).indexOf(line, from); if (i < 0) return [`${at}: lost ${JSON.stringify(line).slice(0, 160)}`]; from = i + 1; return []; });
  }
  if (was && typeof was === "object") return Object.keys(was).flatMap((k) => (now && typeof now === "object" && k in now ? missing(was[k], now[k], `${at}.${k}`) : [`${at}.${k}: gone (was ${JSON.stringify(was[k]).slice(0, 160)})`]));
  return Object.is(was, now) ? [] : [`${at}: was ${JSON.stringify(was)?.slice(0, 160)}, is ${JSON.stringify(now)?.slice(0, 160)}`];
}

/** Says `text` in a chat, then looks in what the model was told for the chat as it was (`before`), and for what its tools
    answered (`answers`): each [what it is, how it reads]. What is not there, in words. */
export async function tryOut(base, model, chat, text, { before = [], answers = [] }) {
  const from = model.asked.length;
  const went = await talk(base).turn(chat, text);
  const read = (messages) => messages.map((m) => (typeof m.content === "string" ? m.content : JSON.stringify(m.content))).join("\n");
  const asked = model.asked.slice(from);
  const thread = asked.map((q) => read(q.messages.filter((m) => m.role !== "tool"))).join("\n");
  // Only this turn's: an answer from long ago would be a pass that says nothing.
  const tools = asked.map((q) => read(q.messages.slice(q.messages.findLastIndex((m) => m.role === "user" && read([m]).includes(text)) + 1).filter((m) => m.role === "tool"))).join("\n");
  const ends = (t) => (t.length > 3200 ? `${t.slice(0, 2000)}\n[...]\n${t.slice(-1200)}` : t || "nothing");
  const wrong = [...before.map((b) => [...b, thread]), ...answers.map((b) => [...b, tools])].filter(([, reads, where]) => !reads.test(where))
    .map(([what,, where]) => `"${text}": ${what} is not there. What is: ${ends(where)}`);
  if (!went.some((e) => e.kind === "turn.agent.text")) wrong.push(`"${text}" got no answer`);
  return wrong;
}

/** An old chat goes on: the model is given what was said before, and its tools still work on what is there. */
export async function carryOn(base, model, modelUrl, also = []) {
  const a = talk(base);
  await useModel(base, modelUrl);
  const chats = await a.must("GET", "/api/sessions");
  const shed = chats.find((c) => c.title === "Garden shed");
  if (!shed) return ["the chat \"Garden shed\" is not in the list"];
  const wrong = await tryOut(base, model, shed.id, "Is everything still here?", {
    before: [["what the chat said before", /What do I still have to buy\?/]],
    answers: [["the old file, in the list of files,", /file_\w+ +shed-notes\.md/], ["what the tool it had made itself says", /The floor is 6 square metres/]],
  });
  if (also.length) wrong.push(...await tryOut(base, model, shed.id, "Read them all again.", { answers: [["the letter", /Dear Sam, the shed is done/], ["the spreadsheet", /Shingles[^]*180/], ["the PDF", /Walls first, then the roof/]] }));
  return wrong;
}
