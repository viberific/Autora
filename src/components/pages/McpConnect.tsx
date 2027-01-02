import { useState } from "react";
import { errorMessage } from "../../lib/errors";

/** One the page can set up by itself (server/mcpcatalog.ts, catalogForPage). */
export type CatalogEntry = {
  id: string; name: string; title: string; summary: string;
  needs: { env: string; label: string; url?: string; hint?: string; optional?: boolean; saved: boolean }[];
  params: { name: string; label: string; fallback?: string }[];
};

/**
 * Connect one integration from the list: what it is for, the key it needs asked for right here, and Connect. The key goes
 * into the secret store (Settings › Keys), and only its name into the integration's settings.
 */
export function McpConnect({ entry, onDone, onCancel, onError }: {
  entry: CatalogEntry;
  /** Connected, or kept with something still missing (the words say what). */
  onDone: (words: string | null) => void;
  onCancel: () => void;
  onError: (words: string | null) => void;
}) {
  const [keys, setKeys] = useState<Record<string, string>>({});
  const [params, setParams] = useState<Record<string, string>>(() => Object.fromEntries(entry.params.map((p) => [p.name, p.fallback ?? ""])));
  const [busy, setBusy] = useState(false);
  const waiting = entry.needs.some((n) => !n.optional && !n.saved && !keys[n.env]?.trim());

  const post = async (url: string, body: unknown) => {
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
      .catch(() => { throw new Error("Could not reach the server."); });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error ?? "It did not connect.");
    return data;
  };
  const connect = async () => {
    setBusy(true); onError(null);
    try {
      for (const n of entry.needs) if (keys[n.env]?.trim()) await post("/api/secrets", { name: n.env, value: keys[n.env].trim() });
      const data = await post(`/api/mcp/catalog/${entry.id}/install`, { params });
      const missing: string[] = Array.isArray(data.missing) ? data.missing : [];
      onDone(missing.length ? `${entry.title} is added, but still needs ${missing.join(", ")}. Add it in Settings, under Keys.` : null);
    } catch (err) {
      onError(errorMessage(err));
    } finally { setBusy(false); }
  };

  return (
    <form className="mcp-connect" onSubmit={(e) => { e.preventDefault(); if (!busy && !waiting) void connect(); }}>
      <b>{entry.title}</b>
      <p className="jf-hint">{entry.summary}</p>
      {entry.params.map((p) => (
        <label className="jf-row" key={p.name}><span>{p.label}</span>
          <input value={params[p.name] ?? ""} onChange={(e) => setParams({ ...params, [p.name]: e.target.value })} />
        </label>
      ))}
      {entry.needs.map((n) => (
        <label className="jf-row" key={n.env}>
          <span>
            {n.label}{n.optional ? " (optional)" : ""}
            {n.url && <> · <a href={n.url} target="_blank" rel="noreferrer">Get one</a></>}
          </span>
          <input type="password" autoComplete="off" value={keys[n.env] ?? ""} placeholder={n.saved ? "Saved already" : n.hint ?? ""}
            onChange={(e) => setKeys({ ...keys, [n.env]: e.target.value })} />
        </label>
      ))}
      <div className="jf-actions">
        <button type="button" className="btn ghost" onClick={onCancel}>Cancel</button>
        <button type="submit" className="btn primary" disabled={busy || waiting}>{busy ? "Connecting…" : "Connect"}</button>
      </div>
    </form>
  );
}
