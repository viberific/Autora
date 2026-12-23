import { useState } from "react";
import {
  MINUTE_STEPS, cronOfSchedule, scheduleOf, type FlowWhen, type Schedule,
} from "../../lib/flows/blocks";
import { copyText } from "../../lib/clipboard";
import { curlFor } from "../../lib/flows/api";
import { IconClock, IconCopy, IconLink, IconPlay, IconRotateCcw } from "../Icons";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const pad = (n: number) => String(n).padStart(2, "0");

const SHAPES: { kind: Schedule["kind"]; label: string }[] = [
  { kind: "minutes", label: "every few minutes" },
  { kind: "hourly", label: "every hour" },
  { kind: "daily", label: "every day" },
  { kind: "weekdays", label: "every weekday" },
  { kind: "weekly", label: "every week" },
  { kind: "monthly", label: "every month" },
  { kind: "custom", label: "on a cron schedule" },
];

/** A schedule changed to another shape, keeping its time of day where it had one. */
function reshape(from: Schedule, kind: Schedule["kind"]): Schedule {
  const hour = "hour" in from ? from.hour : 8;
  const minute = "minute" in from ? from.minute : 0;
  switch (kind) {
    case "minutes": return { kind, every: 15 };
    case "hourly": return { kind, minute: 0 };
    case "daily": case "weekdays": return { kind, hour, minute };
    case "weekly": return { kind, day: 1, hour, minute };
    case "monthly": return { kind, day: 1, hour, minute };
    default: return { kind: "custom", cron: cronOfSchedule(from) };
  }
}

/** The first block: when the flow runs. Shaped like Scratch's hat, because everything else hangs from it. */
export function WhenBlock({
  when, onChange, hook, saved, secret, onRotate, nextRun, cronError,
}: {
  when: FlowWhen;
  onChange: (next: FlowWhen) => void;
  /** Where a webhook flow listens, once it is saved. */
  hook: { url: string; token_hint: string } | null | undefined;
  saved: boolean;
  /** A secret just made, shown this once. */
  secret: string | null;
  onRotate: () => void;
  nextRun: string | null;
  cronError: string | null;
}) {
  const [copied, setCopied] = useState(false);
  const sched = when.kind === "schedule" ? scheduleOf(when.cron) : null;
  const setSched = (s: Schedule) => onChange({ kind: "schedule", cron: cronOfSchedule(s) });
  const time = (s: Extract<Schedule, { hour: number }>) => (
    <input
      type="time"
      className="flow-blank is-text"
      value={`${pad(s.hour)}:${pad(s.minute)}`}
      aria-label="At"
      onChange={(e) => {
        const [h, m] = e.target.value.split(":").map(Number);
        if (Number.isFinite(h) && Number.isFinite(m)) setSched({ ...s, hour: h, minute: m });
      }}
    />
  );

  return (
    <div className="flow-when">
      <div className="flow-step-head">
        <span className="flow-step-icon">{when.kind === "schedule" ? <IconClock size={14} /> : when.kind === "webhook" ? <IconLink size={14} /> : <IconPlay size={14} />}</span>
        <div className="flow-sentence">
          <span className="flow-word">When</span>
          <select
            className="flow-blank is-choice"
            aria-label="When it runs"
            value={when.kind}
            onChange={(e) => {
              const kind = e.target.value as FlowWhen["kind"];
              onChange(kind === "schedule" ? { kind, cron: "0 8 * * *" } : { kind });
            }}
          >
            <option value="schedule">it is time</option>
            <option value="webhook">its web address is called</option>
            <option value="manual">I press Run</option>
          </select>
          {sched && (
            <>
              <select className="flow-blank is-choice" aria-label="How often" value={sched.kind}
                onChange={(e) => setSched(reshape(sched, e.target.value as Schedule["kind"]))}>
                {SHAPES.map((s) => <option key={s.kind} value={s.kind}>{s.label}</option>)}
              </select>
              {sched.kind === "minutes" && (
                <>
                  <span className="flow-word">every</span>
                  <select className="flow-blank is-choice" aria-label="Minutes" value={sched.every}
                    onChange={(e) => setSched({ kind: "minutes", every: Number(e.target.value) })}>
                    {MINUTE_STEPS.map((m) => <option key={m} value={m}>{m === 1 ? "1 minute" : `${m} minutes`}</option>)}
                  </select>
                </>
              )}
              {sched.kind === "hourly" && (
                <>
                  <span className="flow-word">at</span>
                  <input className="flow-blank is-number" type="number" min={0} max={59} value={sched.minute} aria-label="Minutes past"
                    onChange={(e) => setSched({ kind: "hourly", minute: Math.max(0, Math.min(59, Number(e.target.value) || 0)) })} />
                  <span className="flow-word">minutes past</span>
                </>
              )}
              {(sched.kind === "daily" || sched.kind === "weekdays") && (<><span className="flow-word">at</span>{time(sched)}</>)}
              {sched.kind === "weekly" && (
                <>
                  <span className="flow-word">on</span>
                  <select className="flow-blank is-choice" aria-label="Day" value={sched.day}
                    onChange={(e) => setSched({ ...sched, day: Number(e.target.value) })}>
                    {DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}
                  </select>
                  <span className="flow-word">at</span>{time(sched)}
                </>
              )}
              {sched.kind === "monthly" && (
                <>
                  <span className="flow-word">on day</span>
                  <input className="flow-blank is-number" type="number" min={1} max={31} value={sched.day} aria-label="Day of the month"
                    onChange={(e) => setSched({ ...sched, day: Math.max(1, Math.min(31, Number(e.target.value) || 1)) })} />
                  <span className="flow-word">at</span>{time(sched)}
                </>
              )}
              {sched.kind === "custom" && (
                <input className="flow-blank is-code" value={sched.cron} size={Math.max(10, sched.cron.length + 1)} spellCheck={false}
                  aria-label="Cron schedule" placeholder="0 8 * * 1-5"
                  onChange={(e) => onChange({ kind: "schedule", cron: e.target.value })} />
              )}
            </>
          )}
        </div>
      </div>
      {when.kind === "schedule" && (cronError || nextRun) && (
        <div className={`flow-result ${cronError ? "is-bad" : "is-note"}`}>
          <span className="flow-result-text">{cronError ? `That schedule cannot be read: ${cronError}` : `Next: ${nextRun}`}</span>
        </div>
      )}
      {when.kind === "webhook" && (
        <div className="flow-hook">
          {!saved || !hook ? (
            <span className="flow-result-text">Save it to get its web address and secret.</span>
          ) : (
            <>
              <code className="flow-hook-url">{hook.url}</code>
              {secret ? (
                <>
                  <span className="flow-result-text"><b>Copy this now:</b> the secret is shown once.</span>
                  <code className="flow-hook-url">{curlFor(hook.url, secret)}</code>
                  <button type="button" className="btn ghost" onClick={() => {
                    void copyText(curlFor(hook.url, secret)).then((ok) => { if (ok) setCopied(true); });
                  }}>
                    <IconCopy size={12} /> {copied ? "Copied" : "Copy the command"}
                  </button>
                </>
              ) : (
                <span className="flow-hook-row">
                  <span className="flow-result-text">secret {hook.token_hint} · what it sends is {"{webhook body}"}</span>
                  <button type="button" className="btn ghost" onClick={onRotate} title="Make a new secret; the old one stops working">
                    <IconRotateCcw size={12} /> New secret
                  </button>
                </span>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
