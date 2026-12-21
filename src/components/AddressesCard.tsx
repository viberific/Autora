import { useEffect, useState } from "react";

/**
 * Where this Autora is reached: your own domains in front of it, dev mode's address, and its address and name on the
 * home network (server/addresses.ts). What the server's environment sets (a compose file, its .env) is shown and kept;
 * what is typed here is saved with the settings, so an update keeps it.
 */
type Addresses = { allowedHosts: string[]; devHosts: string[]; lanUrl: string; lanHost: string };
type Answer = { saved: Addresses; environment: Addresses; effective: Addresses };
type Field = keyof Addresses;

const FIELDS: { id: Field; label: string; placeholder: string; what: string; list: boolean }[] = [
  {
    id: "allowedHosts", label: "Your own domains", placeholder: "autora.example.com", list: true,
    what: "Names in front of Autora, such as a tunnel's, separated by commas; .example.com takes the domain and every name under it. Addresses, localhost and home-network names need none. Any other name is refused, so a web page cannot point a name of its own at this box.",
  },
  {
    id: "devHosts", label: "Dev mode's address", placeholder: "autora-dev.example.com", list: true,
    what: "The name the live copy dev mode edits opens at, on the same tunnel or proxy as Autora.",
  },
  {
    id: "lanUrl", label: "Home network address", placeholder: "http://192.168.1.10:8817", list: false,
    what: "This box on the home network, handed to the desktop relay when this page came in over a public name.",
  },
  {
    id: "lanHost", label: "Home network name", placeholder: "umbrel.local", list: false,
    what: "The name the Home page's house links use.",
  },
];

const shown = (value: string[] | string) => (Array.isArray(value) ? value.join(", ") : value);

export function AddressesCard() {
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [draft, setDraft] = useState<Record<Field, string>>({ allowedHosts: "", devHosts: "", lanUrl: "", lanHost: "" });
  const [note, setNote] = useState<string | null>(null);

  const take = (next: Answer) => {
    setAnswer(next);
    setDraft({
      allowedHosts: shown(next.saved.allowedHosts), devHosts: shown(next.saved.devHosts),
      lanUrl: next.saved.lanUrl, lanHost: next.saved.lanHost,
    });
  };

  useEffect(() => {
    let alive = true;
    fetch("/api/addresses", { headers: { Accept: "application/json" } })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: Answer | null) => { if (alive && d) take(d); })
      .catch(() => undefined);
    return () => { alive = false; };
  }, []);

  const save = (field: Field) => {
    if (!answer || draft[field].trim() === shown(answer.saved[field])) return;
    const value = FIELDS.find((f) => f.id === field)?.list
      ? draft[field].split(",").map((n) => n.trim()).filter(Boolean)
      : draft[field].trim();
    setNote(null);
    fetch("/api/addresses", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ [field]: value }),
    })
      .then(async (r) => {
        const d = await r.json().catch(() => null);
        if (r.ok && d) take(d as Answer);
        else {
          setNote(typeof d?.error === "string" ? d.error : "That could not be saved.");
          setDraft((now) => ({ ...now, [field]: shown(answer.saved[field]) }));
        }
      })
      .catch(() => setNote("That could not be saved."));
  };

  if (!answer) return null;

  return (
    <section className="set-card">
      <h3>Addresses</h3>
      <p className="jf-hint">
        Where this Autora is reached. What the server's environment sets is kept as it is; what you type here is saved
        with the settings and survives an update.
      </p>
      {FIELDS.map((field) => {
        const theirs = shown(answer.environment[field.id]);
        return (
          <div key={field.id}>
            <label className="jf-row is-spaced">
              <span>{field.label}</span>
              <input
                type="text"
                value={draft[field.id]}
                placeholder={field.placeholder}
                spellCheck={false}
                autoComplete="off"
                onChange={(e) => setDraft((now) => ({ ...now, [field.id]: e.target.value }))}
                onBlur={() => save(field.id)}
                onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
              />
            </label>
            <p className="jf-hint">
              {field.what}
              {theirs && ` Also set by the server's environment: ${theirs}.`}
            </p>
          </div>
        );
      })}
      {note && (
        <p className="set-warn" role="alert">
          {note}
        </p>
      )}
    </section>
  );
}
