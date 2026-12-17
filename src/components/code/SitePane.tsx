import { useCallback, useEffect, useRef, useState } from "react";
import { codeApi } from "../../lib/code/api";
import { IconAlert, IconLink, IconMousePointer, IconRotateCw, IconX } from "../Icons";

/** What the site's helper says when something on the page is picked (server/codepage.ts, SITE_HELPER). */
export interface Picked { tag: string; id: string; classes: string[]; text: string }

/**
 * The app pane: the project's own site, run in a sandboxed frame with no access to Autora (served with a CSP sandbox
 * and framed with one too). It reloads when a file is saved. "Point at something" lets the person click a thing on the
 * page to find where it is written; the page's own errors show along the bottom, in words.
 */
export function SitePane({ project, reload, onPicked }: {
  project: string;
  /** Changes when the site should load again (a file was saved). */
  reload: number;
  onPicked: (p: Picked) => void;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [picking, setPicking] = useState(false);
  const [errors, setErrors] = useState<{ message: string; where?: string }[]>([]);
  const [manual, setManual] = useState(0);
  const pickedRef = useRef(onPicked);
  pickedRef.current = onPicked;

  const tell = useCallback((on: boolean) => {
    frame.current?.contentWindow?.postMessage({ type: "autora:code-pick", on }, "*");
  }, []);

  useEffect(() => { tell(picking); }, [picking, tell]);
  useEffect(() => { setErrors([]); }, [reload, manual, project]);

  useEffect(() => {
    const hear = (e: MessageEvent) => {
      // Only the frame's own page, and only the helper's messages: the sandboxed page cannot pretend to be anything else.
      if (!frame.current || e.source !== frame.current.contentWindow) return;
      const d = e.data as Record<string, unknown> | null;
      if (!d || d.source !== "autora-code") return;
      if (d.type === "autora:code-picked") {
        setPicking(false);
        pickedRef.current({
          tag: String(d.tag ?? "").slice(0, 40), id: String(d.id ?? "").slice(0, 80),
          classes: Array.isArray(d.classes) ? d.classes.slice(0, 8).map((c) => String(c).slice(0, 80)) : [],
          text: String(d.text ?? "").slice(0, 120),
        });
      } else if (d.type === "autora:code-error") {
        const message = String(d.message ?? "").slice(0, 300);
        setErrors((all) => (all.some((x) => x.message === message) ? all : [...all.slice(-4), { message, where: d.where ? String(d.where).slice(0, 80) : undefined }]));
      }
    };
    window.addEventListener("message", hear);
    return () => window.removeEventListener("message", hear);
  }, []);

  useEffect(() => {
    if (!picking) return;
    const off = (e: KeyboardEvent) => { if (e.key === "Escape") setPicking(false); };
    window.addEventListener("keydown", off);
    return () => window.removeEventListener("keydown", off);
  }, [picking]);

  const src = `${codeApi.siteUrl(project)}?v=${reload}.${manual}`;
  return (
    <div className={`cp-site${picking ? " is-picking" : ""}`}>
      <div className="cp-pane-bar">
        <span className="cp-pane-name">App</span>
        <span className="cp-pane-acts">
          <button type="button" className={`btn ghost cp-pick${picking ? " on" : ""}`} aria-pressed={picking}
            title="Click something on the page to find where it is written" onClick={() => setPicking((p) => !p)}>
            <IconMousePointer size={13} /> {picking ? "Click something…" : "Point at something"}
          </button>
          <button type="button" className="btn icon ghost" title="Load again" aria-label="Load the app again" onClick={() => setManual((n) => n + 1)}>
            <IconRotateCw size={13} />
          </button>
          <a className="btn icon ghost" href={codeApi.siteUrl(project)} target="_blank" rel="noopener noreferrer" title="Open on its own" aria-label="Open the app in a tab of its own">
            <IconLink size={13} />
          </a>
        </span>
      </div>
      <iframe
        ref={frame}
        key={project}
        className="cp-site-frame"
        title="The app"
        src={src}
        sandbox="allow-scripts allow-forms allow-modals allow-popups allow-pointer-lock allow-downloads"
        onLoad={() => tell(picking)}
      />
      {errors.length > 0 && (
        <div className="cp-site-errors" role="status">
          {errors.map((e, i) => (
            <div key={i} className="cp-site-error">
              <IconAlert size={12} />
              <span>{e.message}{e.where ? <em> ({e.where})</em> : null}</span>
            </div>
          ))}
          <button type="button" className="btn icon ghost" aria-label="Dismiss the errors" onClick={() => setErrors([])}><IconX size={11} /></button>
        </div>
      )}
    </div>
  );
}
