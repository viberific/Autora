import { createContext, memo, useContext, useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from "react";
import {
  BLOCKS, CATEGORIES, blockDef, refsIn, shows, type Blank, type BlockDef, type BlockKind, type Category, type FlowStep, type FlowView,
  type TraceLine,
} from "../../lib/flows/blocks";
import type { Lane } from "../../lib/flows/edit";
import {
  IconCopy, IconDownload, IconEdit, IconEye, IconEyeOff, IconFile, IconGlobe, IconGrid, IconList, IconPlay, IconPlus, IconRepeat,
  IconSave, IconScissors, IconSearch, IconSparkle, IconStop, IconTerminal, IconTidy, IconTrash, IconZap, IconClock, IconMessage,
  IconLink, IconBot, IconCheck, IconX, IconMoreH,
} from "../Icons";

/** What every block on the canvas needs from the editor, handed down once instead of through each level of nesting. */
export interface FlowEditing {
  /** The names a block may use, nearest first. */
  valuesFor: (stepId: string) => string[];
  change: (id: string, fn: (s: FlowStep) => FlowStep) => void;
  insert: (lane: Lane, index: number, what: { kind: BlockKind } | { move: string }) => void;
  remove: (id: string) => void;
  duplicate: (id: string) => void;
  /** Open the list of blocks at a place in the flow. */
  pick: (lane: Lane, index: number) => void;
  /** Where the list of blocks is open, if anywhere. */
  picking: { lane: Lane; index: number } | null;
  closePick: () => void;
  /** What each block did in the run being looked at. */
  results: Map<string, TraceLine>;
  /** The block a run's line was clicked for. */
  focus: string | null;
  flows: FlowView[];
  selfId: string | null;
}

export const FlowEditContext = createContext<FlowEditing | null>(null);
const useEditing = () => useContext(FlowEditContext)!;

const ICONS: Partial<Record<BlockKind, (p: { size?: number }) => ReactNode>> = {
  get_page: IconGlobe, get_data: IconDownload, read_file: IconFile, run_command: IconTerminal,
  between: IconScissors, find: IconSearch, pick: IconList, replace: IconEdit, change_case: IconTidy, set: IconEdit,
  math: IconGrid, count: IconList, append: IconPlus,
  if: IconZap, for_each: IconRepeat, repeat: IconRepeat, wait: IconClock, stop: IconStop,
  remember: IconSave, forget: IconTrash,
  notify: IconMessage, write_file: IconSave, send_request: IconLink, run_flow: IconPlay, log: IconList,
  ask_ai: IconSparkle, ask_agent: IconBot,
};

export function BlockIcon({ kind, size = 14 }: { kind: BlockKind; size?: number }) {
  const Icon = ICONS[kind] ?? IconMoreH;
  return <Icon size={size} />;
}

const DRAG_KIND = "text/x-autora-block";
const DRAG_STEP = "text/x-autora-step";

function dragBlock(e: DragEvent, kind: BlockKind) {
  e.dataTransfer.setData(DRAG_KIND, kind);
  e.dataTransfer.effectAllowed = "copy";
}

// ------------------------------------------------------------------ blanks --

/** One blank of a sentence: a pill that grows with what is written in it. */
const BlankField = memo(function BlankField({ step, blank, values }: { step: FlowStep; blank: Blank; values: string[] }) {
  const { change, flows, selfId } = useEditing();
  const value = step.args[blank.key] ?? "";
  const set = (next: string) => change(step.id, (s) => ({ ...s, args: { ...s.args, [blank.key]: next } }));
  const field = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const [open, setOpen] = useState(false);

  const known = useMemo(() => new Set(values.map((v) => v.toLowerCase())), [values]);
  const unknown = refsIn(value).filter((r) => !known.has(r.toLowerCase()));
  const empty = !blank.optional && !value.trim();
  const cls = `flow-blank is-${blank.kind}${empty ? " is-empty" : ""}${unknown.length ? " is-unknown" : ""}`;
  const title = unknown.length ? `Nothing before this block makes ${unknown.map((u) => `{${u}}`).join(", ")}` : blank.placeholder;

  if (blank.kind === "choice") {
    return (
      <select className={cls} value={value} aria-label={blank.key} onChange={(e) => set(e.target.value)}>
        {blank.choices?.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
      </select>
    );
  }
  if (blank.kind === "flow") {
    const others = flows.filter((f) => f.id !== selfId);
    return (
      <select className={`${cls}${value ? "" : " is-empty"}`} value={value} aria-label="Which automation" onChange={(e) => set(e.target.value)}>
        <option value="">choose one…</option>
        {others.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
      </select>
    );
  }
  if (blank.kind === "name") {
    return (
      <span className={`flow-name${value.trim() ? "" : " is-empty"}`} title="What it makes is called this: use it later as {this name}">
        <input
          value={value}
          size={Math.max(4, value.length + 1)}
          maxLength={40}
          aria-label="Call it"
          spellCheck={false}
          onChange={(e) => set(e.target.value.replace(/[{}]/g, ""))}
        />
      </span>
    );
  }

  /** {name} put where the caret is; a "value" blank that holds only one value has it replaced. */
  const use = (name: string) => {
    const el = field.current;
    const token = `{${name}}`;
    if (blank.kind === "value" && (!value.trim() || /^\{[^{}]+\}$/.test(value.trim()))) { set(token); return; }
    const at = el?.selectionStart ?? value.length;
    const end = el?.selectionEnd ?? at;
    set(value.slice(0, at) + token + value.slice(end));
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(at + token.length, at + token.length); });
  };

  const common = {
    className: cls,
    value,
    placeholder: blank.placeholder,
    title,
    "aria-label": blank.placeholder ?? blank.key,
    spellCheck: blank.kind === "long",
    onFocus: () => setOpen(true),
    onBlur: () => setOpen(false),
    onChange: (e: { target: { value: string } }) => set(e.target.value),
  };

  return (
    <span className="flow-blank-wrap">
      {blank.kind === "long"
        ? <textarea {...common} ref={(el) => { field.current = el; }} rows={Math.min(8, value.split("\n").reduce((n, line) => n + 1 + Math.floor(line.length / 48), 0))} />
        : (
          <input
            {...common}
            ref={(el) => { field.current = el; }}
            inputMode={blank.kind === "number" ? "decimal" : undefined}
            size={Math.max(blank.kind === "number" ? 3 : 8, Math.min(60, (value || blank.placeholder || "").length + 1))}
          />
        )}
      {open && blank.kind !== "number" && values.length > 0 && (
        <span className="flow-values" role="listbox" aria-label="Use a value" onMouseDown={(e) => e.preventDefault()}>
          {values.slice(0, 14).map((name) => (
            <button key={name} type="button" role="option" aria-selected={false} onClick={() => use(name)}>{`{${name}}`}</button>
          ))}
        </span>
      )}
    </span>
  );
});

// ------------------------------------------------------------------ blocks --

function Sentence({ step, def }: { step: FlowStep; def: BlockDef }) {
  const { valuesFor } = useEditing();
  const values = valuesFor(step.id);
  return (
    <div className="flow-sentence">
      {def.parts.map((p, i) => typeof p === "string"
        ? <span key={i} className="flow-word">{p}</span>
        : shows(p, step.args) ? <BlankField key={p.key} step={step} blank={p} values={values} /> : null)}
    </div>
  );
}

function Result({ line }: { line: TraceLine }) {
  return (
    <div className={`flow-result ${line.ok ? "is-ok" : "is-bad"}`}>
      {line.ok ? <IconCheck size={11} /> : <IconX size={11} />}
      <span className="flow-result-text">{line.text}</span>
      {line.value && <code title={line.value}>{line.value}</code>}
    </div>
  );
}

const StepCard = memo(function StepCard({ step, lane, index }: { step: FlowStep; lane: Lane; index: number }) {
  const { remove, duplicate, change, results, focus } = useEditing();
  const def = blockDef(step.kind);
  const card = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (focus === step.id) card.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [focus, step.id]);
  if (!def) return null;
  const result = results.get(step.id);
  return (
    <div
      ref={card}
      className={`flow-step cat-${def.category}${step.off ? " is-off" : ""}${def.lanes ? " has-lanes" : ""}${focus === step.id ? " is-focus" : ""}`}
      data-step={step.id}
      data-lane={`${lane.parent ?? "root"}:${lane.lane}:${index}`}
    >
      <div
        className="flow-step-head"
        draggable
        onDragStart={(e) => {
          // A drag that began in a blank is selecting text, not moving the block.
          if ((e.target as HTMLElement).closest("input, textarea, select")) { e.preventDefault(); return; }
          e.dataTransfer.setData(DRAG_STEP, step.id);
          e.dataTransfer.effectAllowed = "move";
        }}
      >
        <span className="flow-step-icon" title={def.title}><BlockIcon kind={step.kind} /></span>
        <Sentence step={step} def={def} />
        <span className="flow-step-acts">
          {def.ai && <span className="flow-ai-tag" title="Wakes a model each run: it costs a little, and its answer can differ">AI</span>}
          <button type="button" className="btn icon ghost" title={step.off ? "Turn this block back on" : "Skip this block when it runs"}
            aria-label={step.off ? "Turn on" : "Turn off"} onClick={() => change(step.id, (s) => ({ ...s, off: !s.off }))}>
            {step.off ? <IconEyeOff size={13} /> : <IconEye size={13} />}
          </button>
          <button type="button" className="btn icon ghost" title="Duplicate" aria-label="Duplicate" onClick={() => duplicate(step.id)}>
            <IconCopy size={13} />
          </button>
          <button type="button" className="btn icon ghost" title="Delete this block" aria-label="Delete block" onClick={() => remove(step.id)}>
            <IconTrash size={13} />
          </button>
        </span>
      </div>
      {result && <Result line={result} />}
      {def.lanes && (
        <div className={`flow-lanes${def.lanes.length > 1 ? " is-branch" : ""}`}>
          {def.lanes.map((l) => (
            <div key={l} className={`flow-lane is-${l}`}>
              <span className="flow-lane-tag">{step.kind === "if" ? (l === "then" ? "Yes" : "Otherwise") : "Each time"}</span>
              <StepList steps={step[l] ?? []} lane={{ parent: step.id, lane: l }} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
});

/** A lane of blocks, with a place to add one between each pair and at the end. */
export function StepList({ steps, lane }: { steps: FlowStep[]; lane: Lane }) {
  return (
    <div className="flow-list">
      <Slot lane={lane} index={0} last={steps.length === 0} />
      {steps.map((s, i) => (
        <div key={s.id} className="flow-item">
          <StepCard step={s} lane={lane} index={i} />
          <Slot lane={lane} index={i + 1} last={i === steps.length - 1} />
        </div>
      ))}
    </div>
  );
}

/** A place a block can go: a + to choose one, and a target to drop one on. */
function Slot({ lane, index, last }: { lane: Lane; index: number; last: boolean }) {
  const { insert, pick, picking, closePick } = useEditing();
  const [over, setOver] = useState(false);
  const here = picking && picking.lane.parent === lane.parent && picking.lane.lane === lane.lane && picking.index === index;
  const accepts = (e: DragEvent) => e.dataTransfer.types.includes(DRAG_KIND) || e.dataTransfer.types.includes(DRAG_STEP);
  return (
    <div
      className={`flow-slot${last ? " is-last" : ""}${over ? " is-over" : ""}${here ? " is-picking" : ""}`}
      onDragOver={(e) => { if (!accepts(e)) return; e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        setOver(false);
        const kind = e.dataTransfer.getData(DRAG_KIND);
        const moved = e.dataTransfer.getData(DRAG_STEP);
        if (!kind && !moved) return;
        e.preventDefault();
        insert(lane, index, kind ? { kind: kind as BlockKind } : { move: moved });
      }}
    >
      <button
        type="button"
        className="flow-add"
        title="Add a block here"
        aria-label="Add a block here"
        onClick={() => (here ? closePick() : pick(lane, index))}
      >
        <IconPlus size={12} />
      </button>
      {here && <BlockPicker onPick={(kind) => insert(lane, index, { kind })} onClose={closePick} />}
    </div>
  );
}

// ----------------------------------------------------------------- choosing --

/** What a block's search finds it by: its title, its sentence's words and the words people use for it. */
const haystack = (b: BlockDef) =>
  [b.title, b.hint, b.words ?? "", ...b.parts.filter((p): p is string => typeof p === "string")].join(" ").toLowerCase();

function matchBlocks(query: string): BlockDef[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return BLOCKS;
  return BLOCKS.filter((b) => words.every((w) => haystack(b).includes(w)));
}

/** The blocks to choose from, searchable by what you want to do: "notify", "price", "every line". */
function BlockPicker({ onPick, onClose }: { onPick: (kind: BlockKind) => void; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const found = matchBlocks(query);
  const box = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    box.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, []);
  useEffect(() => {
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) onClose(); };
    const t = setTimeout(() => document.addEventListener("pointerdown", away), 0);
    return () => { clearTimeout(t); document.removeEventListener("pointerdown", away); };
  }, [onClose]);
  return (
    <div className="flow-picker" ref={box} role="dialog" aria-label="Add a block">
      <input
        className="flow-picker-search"
        autoFocus
        value={query}
        placeholder="What should happen? (notify, price, every line…)"
        aria-label="Search the blocks"
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") onClose();
          if (e.key === "Enter" && found[0]) onPick(found[0].kind);
        }}
      />
      <div className="flow-picker-list">
        {CATEGORIES.map((c) => {
          const here = found.filter((b) => b.category === c.id);
          if (!here.length) return null;
          return (
            <div key={c.id} className="flow-picker-group">
              <span className={`flow-cat-label cat-${c.id}`}>{c.label}</span>
              {here.map((b) => <BlockChip key={b.kind} def={b} onPick={onPick} />)}
            </div>
          );
        })}
        {!found.length && <p className="flow-picker-none">No block does that. Try other words, or "Ask AI".</p>}
      </div>
    </div>
  );
}

function BlockChip({ def, onPick }: { def: BlockDef; onPick: (kind: BlockKind) => void }) {
  return (
    <button
      type="button"
      className={`flow-chip cat-${def.category}`}
      draggable
      onDragStart={(e) => dragBlock(e, def.kind)}
      onClick={() => onPick(def.kind)}
      title={def.hint}
    >
      <BlockIcon kind={def.kind} size={13} />
      <span>{def.title}</span>
      {def.ai && <span className="flow-ai-tag">AI</span>}
    </button>
  );
}

/** The blocks down the side of the canvas, by category: drag one into place, or click to add it at the end. */
export function Palette({ onAdd }: { onAdd: (kind: BlockKind) => void }) {
  const [query, setQuery] = useState("");
  const [cat, setCat] = useState<Category | "all">("all");
  const found = matchBlocks(query).filter((b) => cat === "all" || b.category === cat);
  return (
    <aside className="flow-palette" aria-label="Blocks">
      <input className="flow-picker-search" value={query} placeholder="Find a block" aria-label="Find a block"
        onChange={(e) => setQuery(e.target.value)} />
      <div className="flow-cats" role="tablist" aria-label="Kinds of block">
        <button role="tab" aria-selected={cat === "all"} className={cat === "all" ? "on" : ""} onClick={() => setCat("all")}>All</button>
        {CATEGORIES.map((c) => (
          <button key={c.id} role="tab" aria-selected={cat === c.id} className={`cat-${c.id}${cat === c.id ? " on" : ""}`} onClick={() => setCat(c.id)}>
            {c.label}
          </button>
        ))}
      </div>
      <div className="flow-palette-list">
        {found.map((b) => <BlockChip key={b.kind} def={b} onPick={onAdd} />)}
      </div>
    </aside>
  );
}
