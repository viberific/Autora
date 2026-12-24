import { useCallback, useEffect, useState } from "react";
import { IconCheck, IconMonitor } from "./Icons";
import { copyText } from "../lib/clipboard";
import { useRelay } from "../lib/relay";

/**
 * How to get the desktop relay running, with this server's address in it.
 *
 * The relay is the one part of Autora that has to be installed somewhere else,
 * and the instructions used to assume Autora was already installed there:
 * `python -m autora.relay` on a machine with no Autora answers "No module
 * named autora", which reads as the feature being broken rather than as a
 * missing download. So the file is served from here with the address already
 * filled in, and these are the three commands that follow, copyable, with the
 * server's own hostname in them rather than THIS_SERVER.
 */
export function RelaySetup() {
  const relay = useRelay();
  const [copied, setCopied] = useState<string | null>(null);

  const copy = useCallback((text: string, id: string) => {
    void copyText(text).then((ok) => { if (ok) setCopied(id); });
  }, []);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(null), 1400);
    return () => window.clearTimeout(timer);
  }, [copied]);

  if (!relay) return null;

  const download = `curl -O ${relay.download}`;
  const windows = `curl.exe -O ${relay.download}`;

  return (
    <section className="set-card">
      <h3>Let Autora use a computer</h3>

      <div className={`relay-state ${relay.connected ? "on" : ""}`}>
        <IconMonitor size={14} />
        {relay.connected ? (
          <span>
            <b>Connected</b>
            {relay.platform ? ` · ${relay.platform}` : ""}
            {relay.screen.w ? ` · ${relay.screen.w}×${relay.screen.h}` : ""}
          </span>
        ) : (
          <span><b>Not connected</b></span>
        )}
      </div>

      <p className="jf-hint">
        A small program, the relay, runs on the computer Autora should use: yours, not the one Autora is on. It calls Autora
        itself, so nothing has to be opened up on your side. That computer needs Python.
      </p>

      <ol className="relay-steps">
        <li>
          <span>Download it. This copy already knows the way to this Autora.</span>
          <Cmd id="dl" text={download} alt={windows} altLabel="Windows"
               copied={copied} onCopy={copy} />
        </li>
        <li>
          <span>Install what it needs.</span>
          <Cmd id="pip" text={relay.install}
               alt={`py -m pip install ${relay.install.replace(/^pip install /, "")}`}
               altLabel="Windows" copied={copied} onCopy={copy} />
        </li>
        <li>
          <span>Run it, and leave it running.</span>
          <Cmd id="run" text={relay.run} alt="py relay.py" altLabel="Windows"
               copied={copied} onCopy={copy} />
        </li>
      </ol>

      <details className="relay-trouble">
        <summary>It says it cannot connect</summary>
        <ul>
          <li>
            <b>Open Autora in a browser on that computer:</b> <code>{relay.download.replace(/\/relay\.py$/, "")}</code>. If the
            page does not load there, the relay cannot connect either.
          </li>
          <li>
            <b>If you run Autora yourself</b>, it answers only on its own computer until it is started with{" "}
            <code>AUTORA_HOST=0.0.0.0</code>. Everyone on your network can then use it.
          </li>
          <li>
            <b>At an https address with Autora's own certificate</b>, install{" "}
            <a href="/autora-ca.crt" download>the certificate</a> on that computer, or add <code>--insecure</code>.
          </li>
          <li>
            <b>On a Mac it sees the screen but cannot click or type:</b> System Settings, Privacy &amp; Security,
            Accessibility, and tick the terminal you ran it from.
          </li>
        </ul>
      </details>
    </section>
  );
}

function Cmd({
  id, text, alt, altLabel, copied, onCopy,
}: {
  id: string;
  text: string;
  alt?: string;
  altLabel?: string;
  copied: string | null;
  onCopy: (text: string, id: string) => void;
}) {
  const [which, setWhich] = useState<"main" | "alt">("main");
  const shown = which === "alt" && alt ? alt : text;
  return (
    <div className="relay-cmd">
      <code>{shown}</code>
      {alt && (
        <button
          className="cell-act"
          onClick={() => setWhich(which === "alt" ? "main" : "alt")}
          title={`Show the ${which === "alt" ? "macOS / Linux" : altLabel} version`}
        >
          {which === "alt" ? "macOS / Linux" : altLabel}
        </button>
      )}
      <button className="cell-act" onClick={() => onCopy(shown, id)}>
        {copied === id ? <><IconCheck size={11} /> copied</> : "copy"}
      </button>
    </div>
  );
}
