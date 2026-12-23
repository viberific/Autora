import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { IconCheck, IconFolder } from "./Icons";
import { LibraryPicker } from "./LibraryPicker";
import { LOAD_ACCEPT, LOAD_WHAT, loadTarget, offered, type LoadApp } from "../lib/loadable";
import { uploadAttachment } from "../lib/attachments";
import type { ArtifactInfo } from "../lib/notebooks";
import { sure } from "../lib/sure";

export type LoadResult = { kind?: string; engine?: string; artifact?: string; name?: string; said?: string; error?: string; replaceRequired?: boolean };

/**
 * Open a saved file in an app with no turn: the request Load makes, asking before it replaces open work. Null when
 * the person chose to keep what is open; throws with the reason it was refused.
 */
export async function loadInto(app: LoadApp, session: string, file: Pick<ArtifactInfo, "id">): Promise<LoadResult | null> {
  const request = (replace = false) => fetch(`/api/sessions/${encodeURIComponent(session)}/load`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ app, artifact: file.id, ...(replace ? { replace: true } : {}) }),
  });
  let res = await request();
  let body = (await res.json().catch(() => ({}))) as LoadResult;
  if (res.status === 409 && body.replaceRequired) {
    if (!(await sure(`${body.error ?? "This replaces open work."} Save a copy first if you want to keep it.`, "Replace work"))) return null;
    res = await request(true);
    body = await res.json().catch(() => ({})) as LoadResult;
  }
  if (!res.ok) throw new Error(body.error ?? `Autora answered ${res.status}`);
  return body;
}

/**
 * Load, beside Save in every tool window's bar: pick a saved file from Artifacts, or one on this device (it is kept in Artifacts first), and it
 * opens in this window, with no message to the agent and no turn. Only the files this app can open are offered (`loadable`, shared with the server's
 * route), and the chat's own folder is where they are listed with the rest, by project.
 *
 * What it opened is said in the button for a few seconds; a refusal is shown as the reason it did not.
 */
export function LoadButton({ app, session, disabled, phone, label = "Load", onLoaded, onFailed, openNonce = 0, buttonHidden = false }: {
  app: LoadApp;
  session: string;
  disabled?: boolean;
  /** A phone's bar is round buttons only. */
  phone?: boolean;
  label?: string;
  onLoaded?: (result: LoadResult) => void | Promise<void>;
  /** Opens the picker each time it changes: a piece with no title bar asks for Load from its menu (docs/PANACEA-SPEC.md, S-W3). */
  openNonce?: number;
  /** No button on screen: the picker is opened by `openNonce` alone. */
  buttonHidden?: boolean;
  /** Why it was not loaded, for a caller with no button to say it on. */
  onFailed?: (reason: string) => void;
}) {
  const [picking, setPicking] = useState(false);
  const [state, setState] = useState<"idle" | "loading" | "loaded" | "failed">("idle");
  const [said, setSaid] = useState("");
  const timer = useRef<number | null>(null);
  useEffect(() => () => { if (timer.current) window.clearTimeout(timer.current); }, []);
  useEffect(() => { if (openNonce > 0) setPicking(true); }, [openNonce]);

  const filter = useCallback((f: ArtifactInfo) => offered(app, f), [app]);
  const close = useCallback(() => setPicking(false), []);

  const load = useCallback(async (file: Pick<ArtifactInfo, "id" | "name" | "mime"> | File) => {
    setPicking(false);
    if (timer.current) window.clearTimeout(timer.current);
    setState("loading");
    setSaid("");
    try {
      const saved = file instanceof File ? await uploadAttachment(file) : file;
      if (!offered(app, saved)) throw new Error(`${saved.name} is not ${LOAD_WHAT[app]}.`);
      const body = await loadInto(loadTarget(app, saved), session, saved);
      if (!body) { setState("idle"); return; }
      await onLoaded?.(body);
      setSaid(body.said ?? `${file.name} is open.`);
      setState("loaded");
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      setSaid(reason);
      setState("failed");
      onFailed?.(reason);
    }
    timer.current = window.setTimeout(() => setState("idle"), 5000);
  }, [app, session, onLoaded, onFailed]);
  const device = useMemo(() => ({ accept: LOAD_ACCEPT[app], onFiles: (files: File[]) => { if (files[0]) void load(files[0]); } }), [app, load]);

  return (
    <>
      {!buttonHidden && <button
        className={`${phone ? "btn icon ghost" : "pdf-pill"} win-save win-load is-${state}`}
        onClick={() => setPicking(true)}
        disabled={disabled || state === "loading"}
        title={state === "idle" ? `Load ${LOAD_WHAT[app]} from Artifacts` : said || undefined}
        aria-label={state === "loaded" ? `Loaded. ${said}` : state === "failed" ? `Not loaded. ${said}` : label}
      >
        {phone ? (state === "loaded" ? <IconCheck size={15} /> : <IconFolder size={15} />) : (
          <>
            {state === "loaded" && <IconCheck size={12} />}
            {state === "loading" ? "Loading…" : state === "loaded" ? "Loaded" : state === "failed" ? "Not loaded" : label}
          </>
        )}
      </button>}
      <span className="sr-only" aria-live="polite">{state === "loaded" || state === "failed" ? said : ""}</span>
      {picking && (
        <LibraryPicker
          tabs={["files"]}
          title={`Load ${LOAD_WHAT[app]}`}
          action="Load"
          filter={filter}
          single
          device={device}
          onClose={close}
          onPick={(picked) => { if (picked.files[0]) void load(picked.files[0]); }}
        />
      )}
    </>
  );
}
