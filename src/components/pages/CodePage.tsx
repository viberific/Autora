import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { codeApi, CodeApiError, type CodeEntry, type CodeProject, type Match } from "../../lib/code/api";
import { hashCode, lineAt, setValue, type Lang, type Value } from "../../lib/code/model";
import { LANG_NAMES, languageOf, translate } from "../../lib/code/translate";
import { sure } from "../../lib/sure";
import { CodeEditor, type CodeEditorHandle } from "../code/CodeEditor";
import { EnglishPane, type EnglishActions, type Range } from "../code/EnglishPane";
import { FileTree } from "../code/FileTree";
import { SitePane, type Picked } from "../code/SitePane";
import { IconMessage, IconPlus, IconRotateCcw, IconRotateCw, IconSearch, IconX } from "../Icons";
import { usePhone } from "../../lib/screen";
/* The page's own styles, in its chunk rather than the first download (src/styles.css says why that is safe). */
import "../../styles/22-code-page.css";
import { Unread } from "../Unread";
import { every, useRead } from "../../lib/poll";

type Pane = "files" | "code" | "english" | "app";
type Status = "saved" | "unsaved" | "saving" | "conflict" | "error";

/** The languages whose parts get a model's one-line heading: code, not settings or prose, which read plainly already. */
const EXPLAINED = new Set<Lang>(["css", "html", "js", "ts", "jsx", "tsx", "python", "gdscript"]);

/** The file to open first in a project: its page, its entry, else its first text file. */
function firstFile(files: CodeEntry[]): string | null {
  const text = files.filter((f) => !f.dir && f.text);
  for (const want of ["index.html", "src/App.tsx", "src/App.jsx", "src/main.tsx", "src/main.js", "main.py", "app.py", "script.js", "main.js", "index.js", "README.md"]) {
    if (text.some((f) => f.path === want)) return want;
  }
  return text[0]?.path ?? null;
}

/**
 * Code: an IDE for people who do not read code. The file's code on one side and the same file in plain English on
 * the other, linked line for line: a value changed in the English (a size, a speed, a colour, a word) changes exactly
 * those characters in the code, live, and the app beside them reloads. Any line or part can be rewritten in English
 * for the model to rewrite its code, or asked about. Clicking something in the app finds where it is written.
 *
 * Projects are folders in the work folder (server/codepage.ts); the translation is the browser's own (src/lib/code/).
 */
export function CodePage({ topSlot, onAskChat }: {
  topSlot?: HTMLElement | null;
  /** Hand a bigger job to the chat: the message box gets this, to finish and send. */
  onAskChat: (text: string) => void;
}) {
  const params = new URLSearchParams(location.search);
  const [projects, setProjects] = useState<CodeProject[] | null>(null);
  const [project, setProject] = useState<string | null>(params.get("project"));
  const [files, setFiles] = useState<CodeEntry[]>([]);
  const [path, setPath] = useState<string | null>(params.get("file"));
  const [text, setText] = useState("");
  const [loaded, setLoaded] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>("saved");
  const [problem, setProblem] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [linked, setLinked] = useState<string | null>(null);
  const [find, setFind] = useState("");
  const [finding, setFinding] = useState(false);
  const [siteReload, setSiteReload] = useState(0);
  const [matches, setMatches] = useState<Match[] | null>(null);
  const [making, setMaking] = useState(false);
  const [hidden, setHidden] = useState<Set<Pane>>(() => new Set());
  const phone = usePhone();
  const [front, setFront] = useState<Pane>("english");

  const editor = useRef<CodeEditorHandle>(null);
  /** What is on disk as this page last saw it, and its fingerprint: a save is refused when the file moved on since. */
  const disk = useRef<{ text: string; hash: string | null }>({ text: "", hash: null });
  const saveTimer = useRef<number | null>(null);
  const jumpAfterLoad = useRef<Range | null>(null);
  const guideBase = useRef<{ from: number; to: number; part: string } | null>(null);
  const noModel = useRef(false);
  /** The text as the code pane has it now (it outlives the pane, for the save on leaving). */
  const current = useRef("");
  const statusRef = useRef<Status>("saved");
  statusRef.current = status;
  const where = useRef({ project, path });
  where.current = { project, path };

  const info = projects?.find((p) => p.name === project) ?? null;
  const lang = path ? languageOf(path) : "text";

  // ---- projects and files

  const loadProjects = useCallback(async () => {
    const list = await codeApi.projects();
    setProjects(list);
    setProject((p) => (p && list.some((x) => x.name === p) ? p : list[0]?.name ?? null));
  }, []);
  const { unread, again } = useRead(loadProjects);

  const loadTree = useCallback(async () => {
    const p = where.current.project;
    if (!p) { setFiles([]); return; }
    const list = await codeApi.tree(p).catch(() => null);
    if (list && where.current.project === p) setFiles(list);
  }, []);
  useEffect(() => {
    void loadTree();
    // Files the agent or another program adds show up without a reload.
    return every(loadTree, 8000);
  }, [project, loadTree]);

  /* A project opens on its page (or its entry file) when no file was named. */
  useEffect(() => {
    if (!project || !files.length) return;
    if (path && files.some((f) => f.path === path && f.text)) return;
    setPath(firstFile(files));
  }, [project, files, path]);

  /* The project and file are in the address, so a reload comes back to them; leaving the page takes them away. */
  useEffect(() => {
    const url = new URL(location.href);
    if (project) url.searchParams.set("project", project); else url.searchParams.delete("project");
    if (path) url.searchParams.set("file", path); else url.searchParams.delete("file");
    history.replaceState(null, "", url.toString());
  }, [project, path]);
  useEffect(() => () => {
    const url = new URL(location.href);
    url.searchParams.delete("project");
    url.searchParams.delete("file");
    history.replaceState(null, "", url.toString());
  }, []);

  // ---- saving

  const save = useCallback(async () => {
    if (saveTimer.current) { window.clearTimeout(saveTimer.current); saveTimer.current = null; }
    const { project: p, path: f } = where.current;
    const now = current.current;
    if (!p || !f || now === disk.current.text) { if (statusRef.current !== "conflict") setStatus("saved"); return; }
    setStatus("saving");
    try {
      const hash = await codeApi.write(p, f, now, disk.current.hash);
      if (where.current.project !== p || where.current.path !== f) return;
      disk.current = { text: now, hash };
      setStatus(current.current === now ? "saved" : "unsaved");
      setSiteReload((n) => n + 1);
    } catch (err) {
      if (err instanceof CodeApiError && err.status === 409) { setStatus("conflict"); return; }
      setStatus("error");
      setProblem((err as Error).message);
    }
  }, []);

  /* Every change is saved a moment after the last keystroke or drag, so the app beside it follows. */
  const onChange = useCallback((next: string) => {
    current.current = next;
    setText(next);
    if (statusRef.current === "conflict") return;
    if (saveTimer.current) { window.clearTimeout(saveTimer.current); saveTimer.current = null; }
    if (next === disk.current.text) { setStatus("saved"); return; }
    setStatus("unsaved");
    saveTimer.current = window.setTimeout(() => { if (statusRef.current !== "conflict") void save(); }, 500);
  }, [save]);

  /* Leaving the file or the page saves what is waiting. */
  const flush = useCallback(() => {
    if (saveTimer.current) void save();
  }, [save]);
  useEffect(() => () => { flush(); }, [flush]);

  // ---- opening a file

  useEffect(() => {
    if (!project || !path) return;
    let live = true;
    setLoaded(null);
    setMatches((m) => (m && m.some((x) => x.path === path) ? m : null));
    void codeApi.read(project, path).then((got) => {
      if (!live) return;
      disk.current = { text: got.text, hash: got.hash };
      current.current = got.text;
      editor.current?.load(got.text);
      setText(got.text);
      setStatus("saved");
      setProblem(null);
      setLoaded(path);
      setLinked(null);
      noModel.current = false;
      const jump = jumpAfterLoad.current;
      jumpAfterLoad.current = null;
      if (jump) window.setTimeout(() => editor.current?.select(jump.from, jump.to), 0);
    }).catch((err: Error) => {
      if (!live) return;
      setProblem(err.message);
      setLoaded(null);
    });
    return () => { live = false; };
  }, [project, path]);

  /* Someone else changed the file (the agent, another program): taken in when nothing here is waiting to be saved, else
     the person chooses. */
  useEffect(() => {
    if (!project || !path || loaded !== path) return;
    const check = async () => {
      const hash = await codeApi.hash(project, path).catch(() => null);
      if (!hash || hash === disk.current.hash || where.current.path !== path) return;
      if (current.current === disk.current.text) {
        const got = await codeApi.read(project, path).catch(() => null);
        if (!got || where.current.path !== path) return;
        disk.current = { text: got.text, hash: got.hash };
        editor.current?.replaceAll(got.text);
        setSiteReload((n) => n + 1);
      } else {
        setStatus("conflict");
      }
    };
    return every(check, 3000);
  }, [project, path, loaded]);

  const keepMine = async () => {
    if (!project || !path) return;
    const hash = await codeApi.hash(project, path).catch(() => null);
    disk.current = { ...disk.current, hash };
    setStatus("unsaved");
    await save();
  };
  const takeTheirs = async () => {
    if (!project || !path) return;
    const got = await codeApi.read(project, path).catch((err: Error) => { setProblem(err.message); return null; });
    if (!got) return;
    disk.current = { text: got.text, hash: got.hash };
    editor.current?.replaceAll(got.text);
    setStatus("saved");
  };

  // ---- the English

  const shownText = useDeferredValue(text);
  const t = useMemo(() => translate(path ?? "", shownText), [path, shownText]);
  const hashes = useMemo(() => {
    const out: Record<string, string> = {};
    for (const s of t.sections) out[s.id] = hashCode(shownText.slice(s.from, s.to));
    return out;
  }, [t, shownText]);

  /* The model's line over each part: what is known comes at once, the rest is asked for once the file has been still
     for a moment. Settings and prose read plainly already, and nothing is asked for while there is no model. */
  useEffect(() => {
    if (!path || loaded !== path || !EXPLAINED.has(t.lang) || !t.sections.length) return;
    const ask = t.sections.map((s) => ({ hash: hashes[s.id], title: s.title, code: shownText.slice(s.from, s.to) }));
    let live = true;
    void codeApi.explain(path, ask, true).then((got) => { if (live) setNotes((n) => ({ ...n, ...got })); }).catch(() => undefined);
    const timer = window.setTimeout(() => {
      const missing = ask.filter((a) => !notes[a.hash]);
      if (!missing.length || noModel.current) return;
      void codeApi.explain(path, missing).then((got) => { if (live) setNotes((n) => ({ ...n, ...got })); }).catch(() => { noModel.current = true; });
    }, 2500);
    return () => { live = false; window.clearTimeout(timer); };
    // notes is read, not watched: a new note must not ask again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t, hashes, path, loaded]);

  /* The cursor at the end of a code line (after its ";") or in its indent is still on that line: the English line is
     found from the line's own text when the cursor itself is just outside it. */
  const onCursor = useCallback((pos: number) => {
    const now = current.current;
    const start = now.lastIndexOf("\n", pos - 1) + 1;
    const end = now.indexOf("\n", pos) < 0 ? now.length : now.indexOf("\n", pos);
    const line = now.slice(start, end);
    const first = start + (line.length - line.trimStart().length);
    const last = start + line.trimEnd().length - 1;
    const at = lineAt(t, pos) ?? lineAt(t, Math.max(first, Math.min(pos, last))) ?? lineAt(t, first);
    setLinked(at?.line.id ?? null);
  }, [t]);

  const notesRef = useRef(notes);
  notesRef.current = notes;
  const actions = useMemo<EnglishActions>(() => ({
    known: (r) => notesRef.current[hashCode(current.current.slice(r.from, r.to))] ?? null,
    onExplain: async (r, english) => {
      const f = where.current.path;
      if (!f) throw new Error("Nothing is open.");
      const code = current.current.slice(r.from, r.to);
      const hash = hashCode(code);
      if (notesRef.current[hash]) return notesRef.current[hash];
      const got = await codeApi.explain(f, [{ hash, title: english, code }]);
      setNotes((n) => ({ ...n, ...got }));
      if (!got[hash]) throw new Error("No explanation came back. Try again.");
      return got[hash];
    },
    onHover: (r) => { if (r) editor.current?.mark(r.from, r.to, false); else editor.current?.unmark(); },
    onPick: (r) => { editor.current?.mark(r.from, r.to, true); if (phone) setFront("code"); },
    onSet: (v: Value, input: string) => {
      const ed = editor.current;
      if (!ed) return false;
      const now = ed.text();
      let target: Value | undefined = v;
      // The English can be a keystroke behind the code: find the same value in the code as it is now.
      if (now.slice(v.from, v.to) !== v.raw) target = translate(where.current.path ?? "", now).values[v.id];
      if (!target || target.kind !== v.kind) return false;
      const next = setValue(now, target, input);
      if (!next) return false;
      if (next.text !== now) ed.replace(target.from, target.to, next.text.slice(target.from, target.to + next.delta));
      return true;
    },
    onRewrite: async (r, before, after) => {
      const ed = editor.current;
      const f = where.current.path;
      if (!ed || !f) return "Nothing is open.";
      const now = ed.text();
      const part = now.slice(r.from, r.to);
      try {
        const code = await codeApi.rewrite({ path: f, text: now, from: r.from, to: r.to, before, after });
        if (where.current.path !== f || ed.text().slice(r.from, r.to) !== part) return "The code changed while it was being rewritten. Try again.";
        ed.replace(r.from, r.to, code);
        return null;
      } catch (err) {
        return (err as Error).message;
      }
    },
    onGuide: async (r, english, question) => {
      const ed = editor.current;
      const f = where.current.path;
      if (!ed || !f) throw new Error("Nothing is open.");
      const now = ed.text();
      guideBase.current = { from: r.from, to: r.to, part: now.slice(r.from, r.to) };
      return codeApi.guide({ path: f, text: now, from: r.from, to: r.to, english, question });
    },
    onApply: (r, code) => {
      const ed = editor.current;
      const base = guideBase.current;
      if (!ed || !base || base.from !== r.from || ed.text().slice(r.from, r.to) !== base.part) return "The code changed since that answer. Ask again.";
      ed.replace(r.from, r.to, code);
      return null;
    },
  }), [phone]);

  // ---- the app

  const openAt = useCallback((m: { path: string; from: number; to: number }) => {
    if (m.path === where.current.path) editor.current?.select(m.from, m.to);
    else { flush(); jumpAfterLoad.current = { from: m.from, to: m.to }; setPath(m.path); }
  }, [flush]);

  /* After a jump, the English follows the code to the same line. */
  useEffect(() => {
    if (!matches?.length) return;
    const m = matches.find((x) => x.path === path);
    if (!m || loaded !== path) return;
    setLinked(lineAt(t, m.from)?.line.id ?? null);
  }, [matches, path, loaded, t]);

  const onPicked = useCallback(async (p: Picked) => {
    const proj = where.current.project;
    if (!proj) return;
    const found = await codeApi.find(proj, p).catch(() => []);
    if (!found.length) { setProblem(`Could not find where “${p.text || p.id || p.tag}” is written.`); return; }
    setProblem(null);
    setMatches(found);
    openAt(found[0]);
    if (phone) setFront("english");
  }, [openAt, phone]);

  // ---- files

  const openFile = (f: string) => { if (f === path) return; flush(); setPath(f); if (phone) setFront("english"); };
  const createFile = async (f: string) => {
    if (!project) return;
    try { await codeApi.create(project, f); await loadTree(); setPath(f); } catch (err) { setProblem((err as Error).message); }
  };
  const renameFile = async (from: string, to: string) => {
    if (!project) return;
    flush();
    try {
      await codeApi.rename(project, from, to);
      await loadTree();
      if (path === from) setPath(to);
      else if (path?.startsWith(`${from}/`)) setPath(to + path.slice(from.length));
    } catch (err) { setProblem((err as Error).message); }
  };
  const deleteFile = async (f: string) => {
    if (!project || !(await sure(`Delete “${f}”? It cannot be brought back from here.`))) return;
    try {
      await codeApi.remove(project, f);
      if (path === f || path?.startsWith(`${f}/`)) setPath(null);
      await loadTree();
    } catch (err) { setProblem((err as Error).message); }
  };

  /* Ctrl+S saves at once (it saves on its own a moment later anyway); Ctrl+F finds in the English. */
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      if (e.key === "s") { e.preventDefault(); void save(); }
      if (e.key === "f" && !(e.target as HTMLElement)?.closest?.(".cp-code-host")) { e.preventDefault(); setFinding(true); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [save]);

  const panes: Pane[] = phone ? ["files", "code", "english", ...(info?.site !== null && info ? ["app" as const] : [])] : ["code", ...(info?.site !== null && info ? ["app" as const] : [])];
  const shows = (p: Pane) => (phone ? front === p : p === "files" || p === "english" || !hidden.has(p)) && (p !== "app" || (info?.site ?? null) !== null);
  const paneName: Record<Pane, string> = { files: "Files", code: "Code", english: "English", app: "App" };

  const top = topSlot && createPortal(
    <div className="cp-top">
      {projects && projects.length > 0 && (
        <select className="page-select cp-project" aria-label="Project" value={project ?? ""} onChange={(e) => { flush(); setPath(null); setFiles([]); setMatches(null); setProject(e.target.value); }}>
          {projects.map((p) => <option key={p.name} value={p.name}>{p.name === "." ? "The work folder" : p.name}</option>)}
        </select>
      )}
      <button className="btn primary" onClick={() => setMaking(true)}>
        <IconPlus size={13} /> <span className="top-action-word">New project</span>
      </button>
    </div>,
    topSlot,
  );

  if (unread) return <div className="cp-page is-blank">{top}<Unread what="Your projects" again={again} /></div>;
  if (projects && !projects.length && !making) {
    return (
      <div className="cp-page is-blank">
        {top}
        <NewProject first onMade={(p) => { setMaking(false); void loadProjects().catch(() => undefined).then(() => { setProject(p.name); setPath(null); }); }} onClose={() => undefined} />
      </div>
    );
  }

  return (
    <div className={`cp-page${phone ? " is-phone" : ""}`}>
      {top}
      <div className="cp-bar">
        <div className="cp-file">
          {path ? <><span className="cp-file-path">{path}</span><span className="cp-file-lang">{LANG_NAMES[lang]}</span></> : null}
          <SaveState status={status} onKeep={() => void keepMine()} onTake={() => void takeTheirs()} />
        </div>
        <div className="cp-bar-acts">
          {finding ? (
            <span className="cp-find">
              <IconSearch size={12} />
              <input className="cp-find-input" autoFocus value={find} placeholder="Find in the English" aria-label="Find in the English"
                onChange={(e) => setFind(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape") { setFind(""); setFinding(false); } }} />
              <button type="button" className="btn icon ghost" aria-label="Stop finding" onClick={() => { setFind(""); setFinding(false); }}><IconX size={11} /></button>
            </span>
          ) : (
            <button type="button" className="btn icon ghost" title="Find in the English (Ctrl+F)" aria-label="Find in the English" onClick={() => setFinding(true)}><IconSearch size={13} /></button>
          )}
          <button type="button" className="btn icon ghost" title="Undo (Ctrl+Z)" aria-label="Undo" onClick={() => editor.current?.undo()}><IconRotateCcw size={13} /></button>
          <button type="button" className="btn icon ghost" title="Redo (Ctrl+Shift+Z)" aria-label="Redo" onClick={() => editor.current?.redo()}><IconRotateCw size={13} /></button>
          {path && project && (
            <button type="button" className="btn ghost" title="Hand a bigger change to Autora in the chat"
              onClick={() => { flush(); onAskChat(`In the project “${project === "." ? "the work folder" : project}”, in ${path}: `); }}>
              <IconMessage size={13} /> Ask Autora
            </button>
          )}
          <div className="seg cp-panes" role={phone ? "tablist" : "group"} aria-label="Panes">
            {panes.map((p) => {
              const on = phone ? front === p : !hidden.has(p);
              return (
                <button key={p} type="button" role={phone ? "tab" : undefined} aria-selected={phone ? on : undefined} aria-pressed={phone ? undefined : on}
                  className={on ? "on" : ""}
                  onClick={() => (phone ? setFront(p) : setHidden((h) => { const n = new Set(h); if (n.has(p)) n.delete(p); else n.add(p); return n; }))}>
                  {paneName[p]}
                </button>
              );
            })}
          </div>
        </div>
      </div>
      {problem && (
        <div className="cp-problem" role="alert">
          <span>{problem}</span>
          <button type="button" className="btn icon ghost" aria-label="Dismiss" onClick={() => setProblem(null)}><IconX size={11} /></button>
        </div>
      )}
      {matches && matches.length > 1 && (
        <div className="cp-matches" aria-label="Where it is written">
          <span className="cp-matches-label">Written in</span>
          {matches.slice(0, 8).map((m) => (
            <button key={`${m.path}:${m.line}`} type="button" className={`cp-match${m.path === path ? " is-here" : ""}`} title={m.why} onClick={() => openAt(m)}>
              {m.path.split("/").pop()} <em>line {m.line}</em>
            </button>
          ))}
          <button type="button" className="btn icon ghost" aria-label="Close" onClick={() => setMatches(null)}><IconX size={11} /></button>
        </div>
      )}
      <div className={`cp-panes-grid${shows("code") ? "" : " no-code"}${shows("app") ? "" : " no-app"}`}>
        <div className="cp-pane cp-pane-files" hidden={!shows("files")}>
          <FileTree files={files} open={path} onOpen={openFile} onCreate={(f) => void createFile(f)} onRename={(a, b) => void renameFile(a, b)} onDelete={(f) => void deleteFile(f)} />
        </div>
        <div className="cp-pane cp-pane-code" hidden={!shows("code")}>
          <div className="cp-pane-bar"><span className="cp-pane-name">Code</span></div>
          <CodeEditor ref={editor} lang={lang} onChange={onChange} onCursor={onCursor} />
        </div>
        <div className="cp-pane cp-pane-english" hidden={!shows("english")}>
          <div className="cp-pane-bar"><span className="cp-pane-name">In plain English</span></div>
          {loaded === path && path ? (
            <EnglishPane t={t} notes={notes} hashes={hashes} linked={linked} find={find} actions={actions} />
          ) : <div className="cp-english" />}
        </div>
        {info && info.site !== null && (
          <div className="cp-pane" hidden={!shows("app")}>
            <SitePane project={info.name} reload={siteReload} onPicked={(p) => void onPicked(p)} />
          </div>
        )}
      </div>
      {making && (
        <div className="cp-sheet-scrim" onClick={() => setMaking(false)}>
          <div className="cp-sheet" role="dialog" aria-label="New project" onClick={(e) => e.stopPropagation()}>
            <NewProject onMade={(p) => { setMaking(false); flush(); void loadProjects().catch(() => undefined).then(() => { setProject(p.name); setPath(null); setFiles([]); }); }} onClose={() => setMaking(false)} />
          </div>
        </div>
      )}
    </div>
  );
}

function SaveState({ status, onKeep, onTake }: { status: Status; onKeep: () => void; onTake: () => void }) {
  if (status === "conflict") {
    return (
      <span className="cp-save is-conflict">
        Changed somewhere else too.
        <button type="button" className="btn ghost" onClick={onTake}>Take that version</button>
        <button type="button" className="btn ghost" onClick={onKeep}>Keep mine</button>
      </span>
    );
  }
  const words: Record<Status, string> = { saved: "Saved", unsaved: "Saving soon", saving: "Saving…", error: "Not saved", conflict: "" };
  return <span className={`cp-save is-${status}`}>{words[status]}</span>;
}

function NewProject({ first = false, onMade, onClose }: { first?: boolean; onMade: (p: CodeProject) => void; onClose: () => void }) {
  const [name, setName] = useState("");
  const [starter, setStarter] = useState<"web" | "empty" | "repo">("web");
  const [repo, setRepo] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = starter === "repo" ? !!repo.trim() : !!name.trim();
  const make = async () => {
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    try { onMade(await (starter === "repo" ? codeApi.copyRepo(repo, name) : codeApi.newProject(name, starter))); } catch (err) { setError((err as Error).message); setBusy(false); }
  };
  return (
    <form className={`cp-new${first ? " is-first" : ""}`} onSubmit={(e) => { e.preventDefault(); void make(); }}>
      <h2 className="cp-new-title">{first ? "Start a project" : "New project"}</h2>
      <input className="cp-new-name" autoFocus value={name} placeholder={starter === "repo" ? "Its name (the repository's own if left empty)" : "Its name"} aria-label="Project name" onChange={(e) => setName(e.target.value)} />
      <div className="seg" role="radiogroup" aria-label="Start with">
        <button type="button" role="radio" aria-checked={starter === "web"} className={starter === "web" ? "on" : ""} onClick={() => setStarter("web")}>A web page</button>
        <button type="button" role="radio" aria-checked={starter === "empty"} className={starter === "empty" ? "on" : ""} onClick={() => setStarter("empty")}>An empty folder</button>
        <button type="button" role="radio" aria-checked={starter === "repo"} className={starter === "repo" ? "on" : ""} onClick={() => setStarter("repo")}>A repository</button>
      </div>
      {starter === "repo" && <input className="cp-new-name" autoFocus value={repo} placeholder="https://github.com/…" aria-label="The repository's address" onChange={(e) => setRepo(e.target.value)} />}
      {error && <p className="cp-new-error">{error}</p>}
      <div className="cp-new-acts">
        {!first && <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>}
        <button type="submit" className="btn primary" disabled={busy || !ready}>{starter !== "repo" ? "Make it" : busy ? "Copying…" : "Copy it here"}</button>
      </div>
    </form>
  );
}
