import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ago } from "../lib/ago";
import { CONFIG_TABS } from "../lib/configTabs";
import { readJson } from "../lib/poll";
import { TOOL_TABS } from "../lib/toolTabs";
import { IconBrain, IconFile, IconMessage, IconNotebook, IconSearch, IconSkill, IconSliders, IconWrench, IconX } from "./Icons";
import { PAGES, type PageId } from "./Rail";

/** What was found, as server/find.ts answers it. */
type Hit = {
  kind: "chat" | "said" | "file" | "notebook" | "memory" | "skill";
  id: string; title: string; text?: string; ts?: number; turn?: number; bucket?: string;
};
/** Where a row leads: a page (and its section), or something found. */
export type FindTarget = { page: PageId; tab?: string } | { hit: Hit };
type Row = { key: string; group: string; icon: ReactNode; title: string; text?: string; to: FindTarget };

const LOOK: Record<Hit["kind"], { group: string; icon: ReactNode }> = {
  chat: { group: "Chats", icon: <IconMessage size={14} /> },
  said: { group: "Said in a chat", icon: <IconMessage size={14} /> },
  file: { group: "Files", icon: <IconFile size={14} /> },
  notebook: { group: "Notebooks", icon: <IconNotebook size={14} /> },
  memory: { group: "Memories", icon: <IconBrain size={14} /> },
  skill: { group: "Skills", icon: <IconSkill size={14} /> },
};

/** The app's own places, by name: every page, and the sections inside Settings and Tools. */
const PLACES: Row[] = [
  ...PAGES.map((p) => ({ key: `page:${p.id}`, group: "Go to", icon: p.icon, title: p.label, to: { page: p.id } })),
  ...CONFIG_TABS.map((t) => ({ key: `config:${t.id}`, group: "Go to", icon: <IconSliders size={14} />, title: `Settings: ${t.label}`, to: { page: "config" as const, tab: t.id } })),
  ...TOOL_TABS.map((t) => ({ key: `tools:${t.id}`, group: "Go to", icon: <IconWrench size={14} />, title: `Tools: ${t.label}`, to: { page: "tools" as const, tab: t.id } })),
];

/**
 * Find anything (Ctrl+K, or the magnifier in the menu): the pages, the chats and what was said in them, files, notebooks,
 * memories and skills, in one list. Arrow keys move, Enter opens, Escape closes.
 */
export function FindBox({ onGo, onClose }: { onGo: (to: FindTarget) => void; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{ q: string; hits: Hit[]; partial: boolean } | null>(null);
  const [failed, setFailed] = useState(false);
  const [at, setAt] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const q = query.trim();

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    field.current?.focus();
    return () => { if (before?.isConnected) before.focus({ preventScroll: true }); };
  }, []);

  useEffect(() => {
    if (q.length < 2) return;
    const stop = new AbortController();
    const wait = window.setTimeout(() => {
      readJson<{ hits: Hit[]; partial: boolean }>(`/api/find?q=${encodeURIComponent(q)}`, { signal: stop.signal })
        .then((r) => { if (!stop.signal.aborted) { setFound({ q, hits: r.hits, partial: r.partial }); setFailed(false); } })
        .catch(() => { if (!stop.signal.aborted) setFailed(true); });
    }, 160);
    return () => { window.clearTimeout(wait); stop.abort(); };
  }, [q]);

  const rows = useMemo<Row[]>(() => {
    const low = q.toLowerCase();
    const places = PLACES.filter((p) => !low ? p.key.startsWith("page:") : p.title.toLowerCase().includes(low));
    // What was found for the last words stays until the next answer, so the list does not blink at every key.
    const hits = q.length >= 2 ? found?.hits ?? [] : [];
    return [...places.slice(0, low ? 5 : 20), ...hits.map((h, i) => ({
      key: `${h.kind}:${h.id}:${h.turn ?? i}`, ...LOOK[h.kind], title: h.title,
      text: [h.text, h.ts && h.kind !== "file" ? ago(h.ts) : ""].filter(Boolean).join(" · "), to: { hit: h },
    }))];
  }, [q, found]);
  const on = Math.min(at, Math.max(rows.length - 1, 0));
  useEffect(() => { list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" }); }, [on, rows]);

  const looking = q.length >= 2 && !failed && found?.q !== q;
  return (
    <div className="scrim" onClick={onClose} role="presentation">
      <div className="modal find-modal" role="dialog" aria-modal="true" aria-label="Find anything" onClick={(e) => e.stopPropagation()}>
        <label className="ses-search">
          <IconSearch size={14} />
          <input
            ref={field} type="search" role="combobox" aria-expanded="true" aria-controls="find-list" aria-label="Find anything"
            aria-activedescendant={rows[on] ? `find-${on}` : undefined}
            placeholder="Find a chat, a file, a page…" value={query}
            onChange={(e) => { setQuery(e.target.value); setAt(0); }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                if (rows.length) setAt((on + (e.key === "ArrowDown" ? 1 : rows.length - 1)) % rows.length);
              } else if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                e.preventDefault();
                if (rows[on]) onGo(rows[on].to);
              } else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onClose(); }
            }}
          />
          <button type="button" className="btn icon ghost" onClick={onClose} aria-label="Close search"><IconX size={14} /></button>
        </label>
        <div className="modal-body" ref={list} id="find-list" role="listbox" aria-label="What was found">
          {rows.map((r, i) => (
            <div key={r.key} role="presentation">
              {r.group !== rows[i - 1]?.group && <p className="find-group" role="presentation">{r.group}</p>}
              <button
                type="button" role="option" id={`find-${i}`} aria-selected={i === on} tabIndex={-1}
                className={`ses-entry ses-row find-row ${i === on ? "on" : ""}`}
                onMouseMove={() => { if (i !== on) setAt(i); }}
                onClick={() => onGo(r.to)}
              >
                {r.icon}
                <span className="ses-main"><b>{r.title}</b>{r.text && <em>{r.text}</em>}</span>
              </button>
            </div>
          ))}
          {failed && <p className="set-warn ses-error">Search did not answer. Try again.</p>}
          {!failed && rows.length === 0 && <p className="jf-hint">{looking ? "Looking…" : q.length < 2 ? "Type one more letter." : `Nothing matches “${q}”.`}</p>}
          {!looking && !failed && q.length >= 2 && found?.partial && <p className="jf-hint">Only the newest chats were read. Add a word to narrow it.</p>}
        </div>
      </div>
    </div>
  );
}
