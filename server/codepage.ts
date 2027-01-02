/**
 * The Code page's server side: the projects in the working folder, their files, the site a project makes (served in a
 * sandbox so its scripts cannot act as Autora), finding where something picked on that site is written, and the two
 * things a model does here: a one-line "what this part does" over each section, and rewriting one part when the
 * person rewrites its English.
 *
 * Every path is confined to the working folder and never reaches Autora's own data (its state directory): a project is
 * the person's, Autora's settings are not. Files that hold secrets are never sent to a model.
 */
import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { problemsIn } from "../src/lib/code/check";
import { hashCode, type Lang } from "../src/lib/code/model";
import { languageOf } from "../src/lib/code/translate";

export class CodeError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

const SKIP = new Set([".git", "node_modules", "dist", "build", ".next", ".nuxt", ".svelte-kit", "target", "venv", ".venv", "__pycache__",
  ".cache", ".turbo", "coverage", ".idea", ".gradle", "vendor", ".parcel-cache", ".output", ".godot", ".import"]);
const BINARY = /\.(png|jpe?g|gif|webp|avif|ico|bmp|tiff?|psd|mp3|wav|ogg|flac|m4a|mp4|mov|webm|mkv|avi|pdf|zip|gz|tgz|rar|7z|woff2?|ttf|otf|eot|exe|dll|so|dylib|bin|wasm|class|jar|pyc|db|sqlite|glb|gltf|fbx|blend|obj|stl)$/i;
/** Files a model never sees: keys and the settings that hold them. */
const SECRET_FILE = /(^|\/)(\.env(\..*)?|.*\.(pem|key|p12|pfx|keystore)|id_(rsa|ed25519|ecdsa)(\.pub)?|credentials(\.json)?|secrets?\.(json|ya?ml|toml))$/i;

const MAX_READ = 1024 * 1024;
const MAX_TREE = 3000;
/** How many files are stated, or read, at once by the walks below. */
const STAT_BATCH = 32;

interface CodeProject {
  /** Its folder's name under the working folder; "." is the working folder itself. */
  name: string;
  kind: "web" | "react" | "node" | "python" | "godot" | "files";
  /** The folder inside it whose index.html is the site, when there is one ("" for the project's own). */
  site: string | null;
  changed: number;
}

interface CodeEntry { path: string; dir: boolean; size: number; text: boolean }

interface Match { path: string; line: number; from: number; to: number; why: string; score: number }

const fileHash = (text: string) => crypto.createHash("sha1").update(text).digest("hex").slice(0, 16);

export class CodePage {
  constructor(private readonly root: () => string, private readonly guarded: () => string[]) {}

  private real(p: string): string {
    try { return fs.realpathSync(p); } catch { return path.resolve(p); }
  }

  /** The project's folder, made sure to be inside the working folder. */
  projectDir(project: string): string {
    const root = this.real(this.root());
    if (project === "." || project === "") return root;
    if (!project || /[/\\]/.test(project) || project === ".." || project.startsWith(".")) throw new CodeError(400, "That is not a project here.");
    const dir = path.join(root, project);
    if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw new CodeError(404, `There is no project called “${project}”.`);
    const real = this.real(dir);
    if (this.guarded().map((g) => this.real(g)).some((g) => real === g || real.startsWith(g + path.sep))) throw new CodeError(403, "That is Autora's own data.");
    return dir;
  }

  /** A file of a project, confined to it and kept out of Autora's own data. */
  resolve(project: string, rel: string, forWrite = false): string {
    const base = this.projectDir(project);
    const clean = String(rel ?? "").replace(/\\/g, "/").replace(/^\/+/, "");
    if (!clean || clean.split("/").some((p) => p === "..")) throw new CodeError(400, "That is not a file in this project.");
    const full = path.resolve(base, clean);
    const realBase = this.real(base);
    const check = fs.existsSync(full) ? this.real(full) : path.join(this.real(path.dirname(full)), path.basename(full));
    if (check !== realBase && !check.startsWith(realBase + path.sep)) throw new CodeError(400, "That file is outside the project.");
    for (const g of this.guarded()) {
      const rg = this.real(g);
      if (check === rg || check.startsWith(rg + path.sep)) throw new CodeError(403, forWrite ? "That is Autora's own data, which this page does not change." : "That is Autora's own data.");
    }
    return full;
  }

  async projects(): Promise<CodeProject[]> {
    const root = this.real(this.root());
    let entries: fs.Dirent[] = [];
    try { entries = await fs.promises.readdir(root, { withFileTypes: true }); } catch { return []; }
    const guarded = this.guarded().map((g) => this.real(g));
    const found: [string, string][] = [];
    for (const e of entries) {
      if (!e.isDirectory() || e.name.startsWith(".") || SKIP.has(e.name)) continue;
      const dir = path.join(root, e.name);
      if (guarded.some((g) => dir === g || g.startsWith(dir + path.sep) && dir !== root)) continue;
      found.push([e.name, dir]);
    }
    if (entries.some((e) => e.isFile() && !e.name.startsWith("."))) found.push([".", root]);
    const out = await Promise.all(found.map(([name, dir]) => describe(name, dir)));
    return out.sort((a, b) => b.changed - a.changed);
  }

  /**
   * Every folder and file of a project, folders first and in name order, up to MAX_TREE. Asynchronous: on Umbrel the work
   * folder is the host's own disk, and a walk of thousands of entries must not hold every other chat while it runs.
   */
  async tree(project: string): Promise<CodeEntry[]> {
    const base = this.projectDir(project);
    const guarded = this.guarded().map((g) => this.real(g));
    const out: CodeEntry[] = [];
    const walk = async (dir: string, rel: string, depth: number): Promise<void> => {
      if (out.length >= MAX_TREE || depth > 12) return;
      let entries: fs.Dirent[] = [];
      try { entries = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { return; }
      entries.sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name));
      const kept = entries.filter((e) => {
        if (e.name === ".git" || e.name === ".DS_Store" || (e.isDirectory() && SKIP.has(e.name))) return false;
        const full = path.join(dir, e.name);
        return !guarded.some((g) => full === g || full.startsWith(g + path.sep));
      });
      // This folder's file sizes, a batch at a time, before anything is listed: the order stays the walk's.
      const files = kept.filter((e) => e.isFile()).slice(0, Math.max(0, MAX_TREE - out.length));
      const sizes = new Map<string, number>();
      for (let i = 0; i < files.length; i += STAT_BATCH) {
        await Promise.all(files.slice(i, i + STAT_BATCH).map(async (e) => {
          sizes.set(e.name, await fs.promises.stat(path.join(dir, e.name)).then((st) => st.size, () => 0));
        }));
      }
      for (const e of kept) {
        if (out.length >= MAX_TREE) return;
        const p = rel ? `${rel}/${e.name}` : e.name;
        if (e.isDirectory()) { out.push({ path: p, dir: true, size: 0, text: false }); await walk(path.join(dir, e.name), p, depth + 1); }
        else if (e.isFile()) {
          const size = sizes.get(e.name) ?? 0;
          out.push({ path: p, dir: false, size, text: !BINARY.test(e.name) && size <= MAX_READ });
        }
      }
    };
    await walk(base, "", 0);
    return out;
  }

  read(project: string, rel: string): { text: string; hash: string } {
    const full = this.resolve(project, rel);
    let st: fs.Stats;
    try { st = fs.statSync(full); } catch { throw new CodeError(404, "That file is not there any more."); }
    if (!st.isFile()) throw new CodeError(400, "That is a folder.");
    if (st.size > MAX_READ) throw new CodeError(413, "That file is too big to open here.");
    const buf = fs.readFileSync(full);
    if (BINARY.test(full) || buf.subarray(0, 8000).includes(0)) throw new CodeError(415, "That file is not text.");
    const text = buf.toString("utf8");
    return { text, hash: fileHash(text) };
  }

  /** Writes a file; refused when it changed since `base` (the version the page last read), so nobody's edit is lost. */
  write(project: string, rel: string, text: string, base?: string): { hash: string } {
    const full = this.resolve(project, rel, true);
    if (typeof text !== "string") throw new CodeError(400, "Nothing to save.");
    if (Buffer.byteLength(text) > MAX_READ) throw new CodeError(413, "That is too big to save here.");
    if (base && fs.existsSync(full)) {
      const now = fileHash(fs.readFileSync(full, "utf8"));
      if (now !== base) throw Object.assign(new CodeError(409, "The file changed since it was opened."), { hash: now });
    }
    fs.mkdirSync(path.dirname(full), { recursive: true });
    const tmp = `${full}.autora-${process.pid}-${Date.now()}`;
    fs.writeFileSync(tmp, text);
    try {
      const mode = fs.statSync(full).mode;
      fs.chmodSync(tmp, mode);
    } catch { /* a new file */ }
    fs.renameSync(tmp, full);
    return { hash: fileHash(text) };
  }

  create(project: string, rel: string, dir: boolean) {
    const full = this.resolve(project, rel, true);
    if (fs.existsSync(full)) throw new CodeError(409, "Something with that name is already there.");
    if (dir) fs.mkdirSync(full, { recursive: true });
    else { fs.mkdirSync(path.dirname(full), { recursive: true }); fs.writeFileSync(full, ""); }
  }

  rename(project: string, from: string, to: string) {
    const a = this.resolve(project, from, true);
    const b = this.resolve(project, to, true);
    if (!fs.existsSync(a)) throw new CodeError(404, "That is not there any more.");
    if (fs.existsSync(b)) throw new CodeError(409, "Something with that name is already there.");
    fs.mkdirSync(path.dirname(b), { recursive: true });
    fs.renameSync(a, b);
  }

  remove(project: string, rel: string) {
    const full = this.resolve(project, rel, true);
    if (!fs.existsSync(full)) return;
    fs.rmSync(full, { recursive: true, force: true });
  }

  /**
   * A project that is a copy of a repository, cloned into the working folder under its own name. Only an https address, with
   * no password in it, and never one that could be read as an option; git is not let ask for anything, so a private one says
   * so instead of waiting.
   */
  async cloneProject(address: string, name = ""): Promise<CodeProject> {
    const said = String(address ?? "").trim();
    let url: URL;
    try { url = new URL(/^[\w.-]+\/[\w.-]+$/.test(said) ? `https://github.com/${said}` : said); } catch { throw new CodeError(400, "That is not a repository's web address."); }
    if (url.protocol !== "https:" || url.username || url.password) throw new CodeError(400, "Give the repository's https address, without a password in it.");
    const clean = (String(name ?? "").trim() || path.posix.basename(url.pathname).replace(/\.git$/, "")).replace(/[^\w .-]+/g, "").replace(/\s+/g, "-").slice(0, 60);
    if (!clean || clean.startsWith(".")) throw new CodeError(400, "That is not a repository's web address.");
    const dir = path.join(this.real(this.root()), clean);
    if (fs.existsSync(dir)) throw new CodeError(409, `There is already a project called “${clean}”.`);
    try {
      await promisify(execFile)("git", ["clone", "--", url.href, dir], { timeout: 180_000, env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_ASKPASS: "true" } });
    } catch (err) {
      const why = String((err as { stderr?: string }).stderr ?? "");
      throw new CodeError(400, /not found|could not read|Authentication|denied/i.test(why)
        ? "There is no repository at that address that can be copied without signing in. Ask Autora in a chat for a private one."
        : "The repository could not be copied. Check the address and the connection.");
    }
    return describe(clean, dir);
  }

  /** A new project: a folder of its own, with a page to start from when asked for one. */
  async newProject(name: string, starter: "web" | "empty"): Promise<CodeProject> {
    const clean = String(name ?? "").trim().replace(/[^\w .-]+/g, "").replace(/\s+/g, "-").slice(0, 60);
    if (!clean || clean.startsWith(".")) throw new CodeError(400, "Give the project a name.");
    const root = this.real(this.root());
    const dir = path.join(root, clean);
    if (fs.existsSync(dir)) throw new CodeError(409, `There is already a project called “${clean}”.`);
    fs.mkdirSync(dir, { recursive: true });
    if (starter === "web") {
      fs.writeFileSync(path.join(dir, "index.html"), STARTER_HTML.replaceAll("{name}", escapeHtml(name.trim().slice(0, 60))));
      fs.writeFileSync(path.join(dir, "style.css"), STARTER_CSS);
      fs.writeFileSync(path.join(dir, "script.js"), STARTER_JS);
    }
    return describe(clean, dir);
  }

  /** The file the site serves for a path, inside the project's site folder. */
  siteFile(project: string, rel: string): string | null {
    // Only where the site is: describe's last-changed scan (up to 200 stats) is not paid on every file the site loads.
    const site = siteOf(this.projectDir(project));
    if (site === null) return null;
    const clean = decodeURIComponent(rel || "").replace(/^\/+/, "") || "index.html";
    let full: string;
    try { full = this.resolve(project, site ? `${site}/${clean}` : clean); } catch { return null; }
    if (fs.existsSync(full) && fs.statSync(full).isDirectory()) full = path.join(full, "index.html");
    return fs.existsSync(full) ? full : null;
  }

  /** Where something picked on the site is written: its id, its marks, its words, best guesses first. */
  async find(project: string, q: { id?: string; classes?: string[]; text?: string; tag?: string }): Promise<Match[]> {
    const base = this.projectDir(project);
    const files = (await this.tree(project)).filter((f) => f.text && !f.dir && /\.(html?|jsx?|tsx?|vue|svelte|css|scss|less)$/i.test(f.path)).slice(0, 1500);
    /* Read a batch at a time, without holding the server. The walk kept to the project, left out Autora's own data and
       followed no links, and `text` says each is small enough and not binary, so the paths are read as they are. */
    const texts: (string | null)[] = [];
    for (let i = 0; i < files.length; i += STAT_BATCH) {
      texts.push(...await Promise.all(files.slice(i, i + STAT_BATCH).map((f) =>
        fs.promises.readFile(path.join(base, f.path), "utf8").catch(() => null))));
    }
    const out: Match[] = [];
    const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const id = (q.id ?? "").slice(0, 80), classes = (q.classes ?? []).slice(0, 8).map((c) => c.slice(0, 80)).filter(Boolean);
    const words = (q.text ?? "").trim().replace(/\s+/g, " ").slice(0, 80);
    for (const [i, f] of files.entries()) {
      const text = texts[i];
      if (text === null || text.includes("\0")) continue;
      const style = /\.(css|scss|less)$/i.test(f.path);
      const add = (re: RegExp, why: string, score: number) => {
        for (const m of text.matchAll(re)) {
          if (out.length > 400) return;
          const from = m.index ?? 0;
          out.push({ path: f.path, line: text.slice(0, from).split("\n").length, from, to: from + m[0].length, why, score });
        }
      };
      if (id) {
        if (style) add(new RegExp(`#${esc(id)}(?![\\w-])`, "g"), `styles for “${id}”`, 2);
        else { add(new RegExp(`\\bid=["'{]+${esc(id)}["'}]`, "g"), `where “${id}” is made`, 3); add(new RegExp(`["']#?${esc(id)}["']`, "g"), `a script using “${id}”`, 1); }
      }
      for (const c of classes) {
        if (style) add(new RegExp(`\\.${esc(c)}(?![\\w-])`, "g"), `styles for “${c}”`, 2);
        else add(new RegExp(`class(?:Name)?=["'{][^"'}]*\\b${esc(c)}\\b`, "g"), `marked “${c}”`, 3);
      }
      if (words && !style) {
        let at = text.indexOf(words);
        while (at >= 0 && out.length < 400) {
          out.push({ path: f.path, line: text.slice(0, at).split("\n").length, from: at, to: at + words.length, why: `the words “${words.slice(0, 40)}”`, score: 4 });
          at = text.indexOf(words, at + words.length);
        }
      }
    }
    const seen = new Set<string>();
    return out.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path) || a.from - b.from)
      .filter((m) => { const k = `${m.path}:${m.line}`; if (seen.has(k)) return false; seen.add(k); return true; })
      .slice(0, 20);
  }
}

/** Which folder of a project is its site: "" for the project's own index.html, a build folder's, or null for none. */
function siteOf(dir: string): string | null {
  const has = (f: string) => fs.existsSync(path.join(dir, f));
  return has("index.html") ? "" : ["dist", "build", "public", "out", "www", "site"].find((d) => has(`${d}/index.html`)) ?? null;
}

async function describe(name: string, dir: string): Promise<CodeProject> {
  const has = (f: string) => fs.existsSync(path.join(dir, f));
  let kind: CodeProject["kind"] = "files";
  if (has("project.godot")) kind = "godot";
  else if (has("package.json")) {
    let pkg = "";
    try { pkg = fs.readFileSync(path.join(dir, "package.json"), "utf8"); } catch { /* unreadable */ }
    kind = /"(react|preact|next)"/.test(pkg) ? "react" : "node";
  } else if (has("index.html")) kind = "web";
  else if (has("requirements.txt") || has("pyproject.toml") || safeList(dir).some((f) => f.endsWith(".py"))) kind = "python";
  if (kind === "files" && safeList(dir).some((f) => /\.html?$/.test(f))) kind = "web";
  const site = siteOf(dir);
  // When it last changed: the folder and its first 200 entries, stated together rather than one at a time.
  const times = await Promise.all([dir, ...safeList(dir).slice(0, 200).map((f) => path.join(dir, f))]
    .map((f) => fs.promises.stat(f).then((st) => st.mtimeMs, () => 0)));
  return { name, kind, site, changed: Math.max(0, ...times) };
}

function safeList(dir: string): string[] {
  try { return fs.readdirSync(dir); } catch { return []; }
}

// ----------------------------------------------------------------- the site --

/**
 * Put into every page the site serves: lets the Code page point at a thing on the page to find its code, and hear the
 * page's errors. It only ever talks to the frame's parent, and only in messages; the sandbox keeps it from Autora.
 */
const SITE_HELPER = `<script>(function(){
var picking=false,box=null;
function send(m){try{parent.postMessage(Object.assign({source:"autora-code"},m),"*")}catch(e){}}
addEventListener("message",function(e){if(e.source!==parent)return;var d=e.data||{};if(d.type==="autora:code-pick"){picking=!!d.on;if(!picking&&box){box.remove();box=null}document.documentElement.style.cursor=picking?"crosshair":""}});
function where(el){var p=[];while(el&&el.parentElement&&el!==document.body){p.unshift(el.tagName.toLowerCase()+":"+Array.prototype.indexOf.call(el.parentElement.children,el));el=el.parentElement}return p.join("/")}
function info(el){var own=Array.prototype.filter.call(el.childNodes,function(n){return n.nodeType===3}).map(function(n){return n.textContent}).join(" ").replace(/\\s+/g," ").trim();
return{type:"autora:code-picked",tag:el.tagName.toLowerCase(),id:el.id||"",classes:Array.prototype.slice.call(el.classList||[],0,8),text:own.slice(0,120)||(el.innerText||"").trim().split("\\n")[0].slice(0,120),where:where(el)}}
addEventListener("mousemove",function(e){if(!picking)return;var el=e.target;if(!(el instanceof Element))return;if(!box){box=document.createElement("div");box.style.cssText="position:fixed;pointer-events:none;z-index:2147483647;outline:2px solid #8b7bff;border-radius:3px;background:rgba(139,123,255,.14);transition:all .08s";document.documentElement.appendChild(box)}var r=el.getBoundingClientRect();box.style.left=r.left+"px";box.style.top=r.top+"px";box.style.width=r.width+"px";box.style.height=r.height+"px"},true);
addEventListener("click",function(e){if(!picking)return;e.preventDefault();e.stopPropagation();if(e.target instanceof Element)send(info(e.target))},true);
addEventListener("error",function(e){send({type:"autora:code-error",message:String(e.message||"Something went wrong"),where:String(e.filename||"").split("/").pop()+(e.lineno?":"+e.lineno:"")})});
addEventListener("unhandledrejection",function(e){send({type:"autora:code-error",message:String(e.reason&&e.reason.message||e.reason)})});
})();</script>`;

/** A page with the helper put in: before </body>, or at the end when there is none. */
export function withHelper(html: string): string {
  const at = html.search(/<\/body\s*>/i);
  return at >= 0 ? html.slice(0, at) + SITE_HELPER + html.slice(at) : html + SITE_HELPER;
}

/** The site's frame may run its scripts and forms, never as Autora: no same origin, so no cookies, storage or API of Autora's. */
export const SITE_CSP = "sandbox allow-scripts allow-forms allow-modals allow-popups allow-pointer-lock allow-downloads";

// --------------------------------------------------------------- the model --

export type Ask = (system: string, prompt: string, maxTokens: number) => Promise<string>;

interface SectionAsk { hash: string; title: string; code: string }

/** One line per section, cached by the section's code so an unchanged part is never explained twice. */
export class CodeNotes {
  private readonly notes = new Map<string, string>();
  constructor(saved: Record<string, string> | null, private readonly save: () => void) {
    for (const [k, v] of Object.entries(saved ?? {})) if (typeof v === "string") this.notes.set(k, v);
  }

  toJSON(): Record<string, string> { return Object.fromEntries(this.notes); }

  known(hashes: string[]): Record<string, string> {
    const out: Record<string, string> = {};
    for (const h of hashes) { const n = this.notes.get(h); if (n) out[h] = n; }
    return out;
  }

  async explain(ask: Ask, filePath: string, lang: Lang, sections: SectionAsk[]): Promise<Record<string, string>> {
    if (SECRET_FILE.test(filePath)) throw new CodeError(403, "This file holds secrets, so it is not sent to a model.");
    const want = sections.filter((s) => s && typeof s.hash === "string" && typeof s.code === "string" && hashCode(s.code) === s.hash && !this.notes.has(s.hash)).slice(0, 30);
    if (want.length) {
      const parts = want.map((s, i) => `### p${i}\n${String(s.title).slice(0, 200)}\n\`\`\`\n${s.code.slice(0, 3000)}\n\`\`\``).join("\n\n");
      const reply = await ask(
        "You explain code to someone who does not program. For each part given, write one short sentence in plain English " +
        "(at most 18 words) saying what it does for the person using the app or game, not how it does it. No code words, " +
        "no jargon, no names in backticks. Answer with one JSON object mapping each part's id (p0, p1, ...) to its sentence, and nothing else.",
        `The file is ${filePath} (${lang}).\n\n${parts}`,
        1500,
      );
      const start = reply.indexOf("{"), end = reply.lastIndexOf("}");
      let parsed: Record<string, unknown> = {};
      try { parsed = JSON.parse(reply.slice(start, end + 1)); } catch { throw new CodeError(502, "The model's answer could not be read."); }
      want.forEach((s, i) => {
        const line = parsed[`p${i}`];
        if (typeof line === "string" && line.trim()) this.notes.set(s.hash, line.trim().replace(/`/g, "").slice(0, 240));
      });
      while (this.notes.size > 4000) this.notes.delete(this.notes.keys().next().value as string);
      this.save();
    }
    return this.known(sections.map((s) => s?.hash).filter((h): h is string => typeof h === "string"));
  }
}

/**
 * The person rewrote the English of one part: the model rewrites only that part's code to match. Refused when the
 * result no longer reads as code, so the file is never left broken by it.
 */
export async function rewritePart(ask: Ask, a: { path: string; text: string; from: number; to: number; before: string; after: string }): Promise<string> {
  if (SECRET_FILE.test(a.path)) throw new CodeError(403, "This file holds secrets, so it is not sent to a model.");
  const { text, from, to } = a;
  if (!(from >= 0 && to <= text.length && from <= to)) throw new CodeError(400, "That part is not in the file.");
  if (!String(a.after ?? "").trim()) throw new CodeError(400, "Say what it should do.");
  const lang = languageOf(a.path);
  const part = text.slice(from, to);
  const window = 20000;
  const context = text.slice(Math.max(0, from - window), from) + "⟦PART START⟧" + part + "⟦PART END⟧" + text.slice(to, to + window);
  const reply = await ask(
    "You change code for someone who does not program. They changed the plain-English description of one part of a file. " +
    "Rewrite only that part so it does what the new description says, keeping everything else about it the same: its " +
    "style, names and indentation, and anything the description does not mention. Answer with the new code for that part " +
    "only: no explanation, no code fences, nothing before or after it.",
    `The file is ${a.path} (${lang}). The part is between ⟦PART START⟧ and ⟦PART END⟧:\n\n${context}\n\n` +
    `The part, as it reads now: ${String(a.before ?? "").slice(0, 2000)}\n` +
    `What the person wants it to say instead: ${String(a.after).slice(0, 2000)}\n\n` +
    `The part's code now:\n${part}`,
    Math.min(8000, 400 + Math.ceil(part.length / 2)),
  );
  let code = reply.replace(/^\s*```[\w-]*\n?/, "").replace(/\n?```\s*$/, "").replace(/⟦PART (START|END)⟧/g, "");
  // The part starts after its line's indentation: a model that repeats it would indent the first line twice.
  code = code.replace(/^[ \t]+/, "").replace(/\s+$/, part.match(/\s*$/)?.[0] ?? "");
  if (!code.trim()) throw new CodeError(502, "The model gave back nothing for that part.");
  const next = text.slice(0, from) + code + text.slice(to);
  if (problemsIn(lang, next).length > problemsIn(lang, text).length) throw new CodeError(422, "The model's change did not read as code, so nothing was changed. Try saying it another way.");
  return code;
}

/**
 * The person asked about one part ("how do I make this slower?", "what does this do?"). The model answers in plain
 * English, pointing at the values they can change themselves, and offers a change only when they asked for one: the
 * page shows it and they decide. A change that no longer reads as code is dropped, so "Do it" never breaks the file.
 */
export async function guidePart(ask: Ask, a: { path: string; text: string; from: number; to: number; english: string; question: string }): Promise<{ answer: string; code: string | null }> {
  if (SECRET_FILE.test(a.path)) throw new CodeError(403, "This file holds secrets, so it is not sent to a model.");
  const { text, from, to } = a;
  if (!(from >= 0 && to <= text.length && from <= to)) throw new CodeError(400, "That part is not in the file.");
  const question = String(a.question ?? "").trim().slice(0, 2000);
  if (!question) throw new CodeError(400, "Ask something about it.");
  const lang = languageOf(a.path);
  const part = text.slice(from, to);
  const window = 12000;
  const context = text.slice(Math.max(0, from - window), from) + "⟦PART START⟧" + part + "⟦PART END⟧" + text.slice(to, to + window);
  const reply = await ask(
    "You guide someone who does not read code but is building something. They see their code as plain English with values " +
    "they can change themselves (numbers, colours, words, switches). Answer their question about one part in plain English, " +
    "two to five short sentences, no code words or jargon. When a value they can change does what they want, say which one " +
    "(by what it means, e.g. \"the speed\", \"the corner rounding\") and what to set it to, so they can do it. Only when they " +
    "asked for a change that is more than one value, also write the new code for the part. Answer as one JSON object: " +
    "{\"answer\": \"...\", \"code\": \"the whole new code for the part, or null\"} and nothing else.",
    `The file is ${a.path} (${lang}). The part is between ⟦PART START⟧ and ⟦PART END⟧:\n\n${context}\n\n` +
    `The part, as they read it in English:\n${String(a.english ?? "").slice(0, 4000)}\n\nTheir question: ${question}`,
    Math.min(8000, 700 + Math.ceil(part.length / 2)),
  );
  const start = reply.indexOf("{"), end = reply.lastIndexOf("}");
  let parsed: { answer?: unknown; code?: unknown } = {};
  try { parsed = JSON.parse(reply.slice(start, end + 1)); } catch { return { answer: reply.trim().slice(0, 3000), code: null }; }
  const answer = typeof parsed.answer === "string" && parsed.answer.trim() ? parsed.answer.trim().slice(0, 3000) : "";
  if (!answer) throw new CodeError(502, "The model's answer could not be read.");
  let code = typeof parsed.code === "string" && parsed.code.trim() ? parsed.code.replace(/^\s*```[\w-]*\n?/, "").replace(/\n?```\s*$/, "") : null;
  if (code !== null) {
    code = code.replace(/^[ \t]+/, "").replace(/\s+$/, part.match(/\s*$/)?.[0] ?? "");
    const next = text.slice(0, from) + code + text.slice(to);
    if (code === part || problemsIn(lang, next).length > problemsIn(lang, text).length) code = null;
  }
  return { answer, code };
}

// ---------------------------------------------------------------- starters --

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const STARTER_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>{name}</title>
  <link rel="stylesheet" href="style.css">
</head>
<body>
  <main class="card">
    <h1>{name}</h1>
    <p>A page of your own. Change anything here.</p>
    <button id="hello">Say hello</button>
  </main>
  <script src="script.js"></script>
</body>
</html>
`;

const STARTER_CSS = `body {
  margin: 0;
  min-height: 100vh;
  display: grid;
  place-items: center;
  font-family: system-ui, sans-serif;
  background: #f4f1ea;
  color: #222222;
}

.card {
  padding: 32px;
  border-radius: 16px;
  background: #ffffff;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.12);
  text-align: center;
}

button {
  padding: 10px 18px;
  border: 0;
  border-radius: 8px;
  background: #5b4bdb;
  color: #ffffff;
  font-size: 16px;
  cursor: pointer;
  transition: transform 0.2s ease-out;
}

button:hover {
  transform: scale(1.05);
}
`;

const STARTER_JS = `const button = document.querySelector("#hello");

button.addEventListener("click", () => {
  button.textContent = "Hello!";
});
`;
