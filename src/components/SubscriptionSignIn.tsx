import { useCallback, useEffect, useRef, useState } from "react";
import { readJson } from "../lib/poll";

type SignIn = {
  installed: boolean;
  signed_in: boolean;
  via: string;
  pending: { url: string } | null;
  detail: string;
};

/** Every box for one subscription shows the same sign-in: Settings can draw two (the list at the top and the provider's row),
    and a second "Sign in" restarts the CLI, so the code from the first box's link was refused as "from an earlier sign-in".
    A box that starts, finishes or drops a sign-in tells the others. */
const SAID = "autora:signin";
type Said = { id: string; url: string; status?: SignIn };
function tell(said: Said): void {
  window.dispatchEvent(new CustomEvent<Said>(SAID, { detail: said }));
}

/**
 * A subscription's sign-in, done here rather than in a terminal in the container: the CLI's own sign-in runs on the server, the
 * link it prints opens the vendor's page in a new tab, and the code that page shows is pasted back (server/cli-signin.ts).
 */
export function SubscriptionSignIn({ id, label, onSignedIn, onlyWhileSignedOut = false, onlyIfInstalled = false }: {
  id: string;
  label: string;
  /** Told once the CLI says it is signed in, so the page around it can move on (the chat's setup card connects). */
  onSignedIn?: () => void;
  /** In a chat, under the line that says its sign-in was refused: nothing at all when it is signed in by now. */
  onlyWhileSignedOut?: boolean;
  /** Nothing at all when its CLI is not on this host: a list of every subscription only offers the ones that can sign in. */
  onlyIfInstalled?: boolean;
}) {
  const [status, setStatus] = useState<SignIn | null>(null);
  const [url, setUrl] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  /* Held in a ref: a caller's new function each render must not fetch the status again. */
  const told = useRef(onSignedIn);
  useEffect(() => { told.current = onSignedIn; });
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    let live = true;
    readJson<any>(`/api/providers/${id}/signin`)
      .then((body: SignIn) => {
        if (!live) return;
        setStatus(body);
        if (body.signed_in) told.current?.();
        if (body.pending?.url) setUrl(body.pending.url);
      })
      .catch(() => undefined);
    return () => { live = false; };
  }, [id]);

  useEffect(() => {
    const heard = (e: Event) => {
      const said = (e as CustomEvent<Said>).detail;
      if (said.id !== id) return;
      setUrl(said.url);
      setCode("");
      if (said.status) setStatus(said.status);
    };
    window.addEventListener(SAID, heard);
    return () => window.removeEventListener(SAID, heard);
  }, [id]);

  const start = useCallback(async () => {
    setBusy(true);
    setSaid(null);
    try {
      const res = await fetch(`/api/providers/${id}/signin`, { method: "POST" });
      const body = await res.json();
      if (!res.ok) { setSaid({ ok: false, text: body.detail ?? "The sign-in did not start." }); return; }
      tell({ id, url: body.url });
    } catch {
      setSaid({ ok: false, text: "Could not reach the server." });
    } finally {
      setBusy(false);
    }
  }, [id]);

  const finish = useCallback(async () => {
    setBusy(true);
    setSaid(null);
    try {
      const res = await fetch(`/api/providers/${id}/signin/code`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const body = await res.json();
      if (res.ok) {
        tell({ id, url: "", status: body });
        setSaid({ ok: true, text: "Signed in. Chats on this provider run on the subscription again." });
        told.current?.();
      } else {
        /* The server stops a sign-in that did not take, whatever the reason: the box offers a new one. */
        tell({ id, url: "", ...(res.status === 400 && body.installed !== undefined ? { status: body } : {}) });
        setSaid({ ok: false, text: body.detail ?? "The code was not taken." });
      }
    } catch {
      setSaid({ ok: false, text: "Could not reach the server." });
    } finally {
      setBusy(false);
    }
  }, [id, code]);

  /* agy signs in outside Autora: once the person has, they say so here and the next message tries it again. */
  const retry = useCallback(async () => {
    setBusy(true);
    setSaid(null);
    try {
      const res = await fetch(`/api/providers/${id}/signin/retry`, { method: "POST" });
      const body = await res.json();
      if (!res.ok) { setSaid({ ok: false, text: body.detail ?? "It could not be reset." }); return; }
      setStatus(body);
      setSaid({ ok: true, text: "Autora will use it again from your next message." });
      told.current?.();
    } catch {
      setSaid({ ok: false, text: "Could not reach the server." });
    } finally {
      setBusy(false);
    }
  }, [id]);

  if (!status) return null;
  const signedIn = status.signed_in;
  /* Signed in by the time this was drawn (and not just now, here): the line above is history, not a request. */
  if (onlyWhileSignedOut && signedIn && !said) return null;
  if (onlyIfInstalled && !status.installed) return null;
  /* agy keeps its own sign-in on the boxes that have it: nothing to do here. */
  const canSignIn = status.installed && status.via !== "agy";

  return (
    <div className="set-key">
      <div className="set-key-head">
        <b>{label} sign-in</b>
        {signedIn ? <em className="set-badge">signed in</em> : <em className="set-badge is-unset">not signed in</em>}
      </div>
      <p className="set-note">{status.detail}</p>
      {canSignIn && url ? (
        <>
          <p className="set-note">
            <a href={url} target="_blank" rel="noreferrer">Open the sign-in page</a>, approve it, then paste the code it shows.
          </p>
          <div className="set-key-edit">
            <input
              type="password"
              autoFocus
              value={code}
              onChange={(e) => setCode(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && code.trim()) { e.preventDefault(); void finish(); } }}
              placeholder="paste the code"
              spellCheck={false}
              aria-label={`${label} sign-in code`}
            />
            <button className="btn primary" onClick={() => void finish()} disabled={busy || !code.trim()}>
              {busy ? "Signing in…" : "Sign in"}
            </button>
            <button className="btn ghost" onClick={() => tell({ id, url: "" })}>Cancel</button>
          </div>
        </>
      ) : canSignIn ? (
        <button className="btn ghost" onClick={() => void start()} disabled={busy}>
          {busy ? "Starting…" : signedIn ? "Sign in again" : "Sign in"}
        </button>
      ) : status.installed && !signedIn ? (
        <button className="btn ghost" onClick={() => void retry()} disabled={busy}>
          {busy ? "Checking…" : "Try it again"}
        </button>
      ) : null}
      {said && <p className={said.ok ? "prov-ok" : "set-warn"}>{said.text}</p>}
    </div>
  );
}
