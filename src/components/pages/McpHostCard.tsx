import { useCallback, useState } from "react";
import { errorMessage } from "../../lib/errors";
import { Unread } from "../Unread";
import { readJson, useRead } from "../../lib/poll";

/**
 * Autora as an MCP server for other apps (server/mcphost.ts): off until turned on here, and then only to the token shown
 * once, right after it is made. Read-only: other apps can list and read Autora's files and nothing else.
 */
interface HostStatus {
  enabled: boolean;
  has_token: boolean;
  path: string;
  tools: string[];
}

export function McpHostCard() {
  const [status, setStatus] = useState<HostStatus | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { unread, again } = useRead(useCallback(() => readJson<HostStatus>("/api/mcp-host").then(setStatus), []));

  const post = async (url: string, body?: unknown) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body ?? {}),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.detail || `It did not work (${res.status}).`);
      if (typeof data.token === "string") setToken(data.token);
      again();
    } catch (err) {
      setError(errorMessage(err, "It did not work."));
    } finally {
      setBusy(false);
    }
  };

  if (!status) return unread ? <Unread what="Whether other apps may use Autora" again={again} /> : null;
  const address = `${window.location.origin}${status.path}`;

  return (
    <section className="set-card mcp-server">
      <div className="tool-head">
        <b>Let other apps use Autora</b>
        <div className="spacer" />
        <button
          className={`job-switch ${status.enabled ? "on" : ""}`}
          role="switch" aria-checked={status.enabled}
          aria-label={`Let other apps use Autora: ${status.enabled ? "on" : "off"}`}
          disabled={busy}
          onClick={() => {
            if (status.enabled) setToken(null);
            void post("/api/mcp-host", { enabled: !status.enabled });
          }}
        >
          <span className="job-knob" />
        </button>
      </div>
      <p className="jf-hint">
        Another app that speaks MCP (Claude Desktop, Cursor, another agent) can list and read your Autora files. It cannot
        change, send or run anything. Off until you turn it on, and then only with the token below.
      </p>
      {status.enabled && (
        <>
          <p className="mcp-where">Address: <code>{address}</code></p>
          {token ? (
            <p className="mcp-where">
              Token, shown this once: <code>{token}</code>. Give it to the other app as a Bearer token.
            </p>
          ) : (
            <p className="jf-hint">The token was shown when it was made. Lost it? Make a new one; the old one stops working.</p>
          )}
          <button className="btn" disabled={busy} onClick={() => void post("/api/mcp-host/token")}>
            Make a new token
          </button>
        </>
      )}
      {error && <p className="set-warn">{error}</p>}
    </section>
  );
}
