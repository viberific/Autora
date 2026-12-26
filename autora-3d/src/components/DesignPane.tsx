/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * The Design tab of the parts pane: what the design's own files say and what has been checked about them — the checks,
 * the saved stress tests, the Try it scenes, the Build it package, the named versions and the comments left on the model.
 * Everything here is read from `doc.design.files` (the text the model was compiled from) and run with the same code the
 * headless command line uses, so the window and the CLI cannot disagree.
 */
import React, { useMemo, useState } from 'react';
import type { Doc } from '../core/doc';
import { runChecks, checksText } from '../project/checks';
import { parseTest, runTest, testText, type TestReport } from '../project/stress';
import { parseTab, isTryTab, runTab, sceneText } from '../project/scene';
import { layOut, bedText } from '../project/threemf';
import { listVersions, readIndex, versionsText } from '../project/versions';
import { readComments, commentsText } from '../project/comments';

type Section = 'checks' | 'tests' | 'try' | 'build' | 'versions' | 'comments';

const SECTIONS: { id: Section; label: string }[] = [
  { id: 'checks', label: 'Checks' },
  { id: 'tests', label: 'Tests' },
  { id: 'try', label: 'Try it' },
  { id: 'build', label: 'Build it' },
  { id: 'versions', label: 'Versions' },
  { id: 'comments', label: 'Comments' },
];

const chip = (on: boolean) =>
  `h-7 px-2.5 rounded-full text-[11px] font-medium transition-colors ${on ? 'bg-accent-500 text-white' : 'bg-white/6 text-slate-300 hover:bg-white/12'}`;

export interface DesignPaneProps {
  doc: Doc;
  /** Restores a saved version's design files into the model. */
  onRestoreVersion?: (name: string) => void;
  /** Saves the design as it is now under a name. */
  onSaveVersion?: (name: string) => void;
}

/** Lines of a report, drawn small and monospaced so columns line up. */
const Lines = ({ lines }: { lines: string[] }) => (
  <pre className="whitespace-pre-wrap break-words font-mono text-[10.5px] leading-relaxed text-slate-300">{lines.join('\n')}</pre>
);

export default function DesignPane({ doc, onRestoreVersion, onSaveVersion }: DesignPaneProps) {
  const files = doc.design?.files ?? null;
  const [section, setSection] = useState<Section>('checks');
  const [tests, setTests] = useState<Record<string, TestReport>>({});
  const [tries, setTries] = useState<Record<string, string[]>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [versionName, setVersionName] = useState('');

  const checks = useMemo(() => (files ? runChecks(doc) : []), [doc, files]);
  const versions = useMemo(() => (files ? listVersions(files) : []), [files]);
  const comments = useMemo(() => (files ? readComments(files) : []), [files]);
  const bed = useMemo(() => (files ? layOut(doc) : null), [doc, files]);
  const testFiles = useMemo(() => (files ? Object.keys(files).filter((f) => f.endsWith('.test.json')) : []), [files]);
  const tabFiles = useMemo(() => (files ? Object.keys(files).filter((f) => f.endsWith('.tab.json')) : []), [files]);
  const buildFile = useMemo(() => (files ? Object.keys(files).find((f) => f.endsWith('build.tab.json')) : undefined), [files]);

  if (!files) {
    return (
      <p className="px-2 py-4 text-xs text-slate-400">
        This model was not written as a design. Open a design folder (design.json and parts) to see its checks, tests, Try it scenes, Build it package and versions here.
      </p>
    );
  }

  const runOneTest = async (file: string) => {
    setBusy(file);
    try {
      const r = await runTest(doc, files[file], file);
      setTests((t) => ({ ...t, [file]: r }));
    } catch (e) {
      setTests((t) => ({ ...t, [file]: { pass: false, lines: [`FAILED TO RUN: ${e instanceof Error ? e.message : String(e)}`] } as unknown as TestReport }));
    }
    setBusy(null);
  };

  const runOneTry = async (file: string) => {
    setBusy(file);
    try {
      const tab = parseTab(files[file], file);
      if (!isTryTab(tab)) {
        setTries((t) => ({ ...t, [file]: ['Not a Try it tab.'] }));
      } else {
        const r = await runTab(doc, files[file], file, { tested: new Set((doc.design?.parts ?? []).map((p) => p.name)) });
        setTries((t) => ({ ...t, [file]: r.scenes.flatMap((s) => sceneText(s)) }));
      }
    } catch (e) {
      setTries((t) => ({ ...t, [file]: [`FAILED TO RUN: ${e instanceof Error ? e.message : String(e)}`] }));
    }
    setBusy(null);
  };

  return (
    <div className="flex flex-col gap-2 px-2 pb-3">
      <div className="flex flex-wrap gap-1">
        {SECTIONS.map((s) => (
          <button key={s.id} type="button" onClick={() => setSection(s.id)} className={chip(section === s.id)}>
            {s.label}
          </button>
        ))}
      </div>

      {section === 'checks' && (
        <div className="rounded-xl bg-white/4 border border-white/8 p-2">
          {checks.length === 0 ? (
            <p className="text-[11px] text-slate-400">No checks declared in the design.</p>
          ) : (
            <>
              <p className="text-[11px] text-slate-400 mb-1">
                {checks.filter((c) => c.pass).length} of {checks.length} pass
              </p>
              <Lines lines={checksText(checks)} />
            </>
          )}
        </div>
      )}

      {section === 'tests' && (
        <div className="flex flex-col gap-2">
          {testFiles.length === 0 && <p className="text-[11px] text-slate-400">No stress tests in the project.</p>}
          {testFiles.map((f) => (
            <div key={f} className="rounded-xl bg-white/4 border border-white/8 p-2">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-[11px] text-slate-300">{f}</span>
                <button type="button" onClick={() => void runOneTest(f)} disabled={busy === f} className={chip(false)}>
                  {busy === f ? 'Running…' : tests[f] ? 'Run again' : 'Run'}
                </button>
              </div>
              {tests[f] && (
                <div className="mt-1.5">
                  <span className={`text-[11px] font-semibold ${tests[f].pass ? 'text-emerald-300' : 'text-rose-300'}`}>{tests[f].pass ? 'PASS' : 'FAIL'}</span>
                  <Lines lines={testText(tests[f])} />
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {section === 'try' && (
        <div className="flex flex-col gap-2">
          {tabFiles.length === 0 && <p className="text-[11px] text-slate-400">No Try it scenes in the project.</p>}
          {tabFiles.map((f) => (
            <div key={f} className="rounded-xl bg-white/4 border border-white/8 p-2">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-[11px] text-slate-300">{f}</span>
                <button type="button" onClick={() => void runOneTry(f)} disabled={busy === f} className={chip(false)}>
                  {busy === f ? 'Running…' : tries[f] ? 'Run again' : 'Run'}
                </button>
              </div>
              {tries[f] && (
                <div className="mt-1.5">
                  <Lines lines={tries[f]} />
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {section === 'build' && (
        <div className="flex flex-col gap-2">
          {bed && (
            <div className="rounded-xl bg-white/4 border border-white/8 p-2">
              <Lines lines={bedText(bed)} />
            </div>
          )}
          {buildFile ? (
            <div className="rounded-xl bg-white/4 border border-white/8 p-2">
              <Lines lines={buildLines(files[buildFile])} />
            </div>
          ) : (
            <p className="text-[11px] text-slate-400">No build.tab.json in the project.</p>
          )}
        </div>
      )}

      {section === 'versions' && (
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-1">
            <input
              type="text"
              value={versionName}
              onChange={(e) => setVersionName(e.target.value)}
              placeholder="Version name"
              aria-label="Version name"
              className="flex-1 min-w-0 h-7 rounded-full bg-white/6 border border-white/8 px-2.5 text-[11px] text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-accent-400"
            />
            <button
              type="button"
              disabled={!versionName.trim() || !onSaveVersion}
              onClick={() => {
                onSaveVersion?.(versionName.trim());
                setVersionName('');
              }}
              className={chip(true)}
            >
              Save
            </button>
          </div>
          {versions.length === 0 ? (
            <p className="text-[11px] text-slate-400">No versions saved yet.</p>
          ) : (
            <div className="flex flex-col gap-1">
              {versions.map((v) => (
                <div key={v.name} className="flex items-center justify-between gap-2 rounded-xl bg-white/4 border border-white/8 px-2 py-1.5">
                  <div className="min-w-0">
                    <p className="truncate text-[11px] text-slate-200">{v.name}</p>
                    <p className="truncate text-[10px] text-slate-500">
                      {v.savedAt.slice(0, 16).replace('T', ' ')} · {v.parts} parts, {v.shapes} shapes
                    </p>
                  </div>
                  <button type="button" onClick={() => onRestoreVersion?.(v.name)} disabled={!onRestoreVersion} className={chip(false)}>
                    Restore
                  </button>
                </div>
              ))}
            </div>
          )}
          <Lines lines={versionsText(versions)} />
        </div>
      )}

      {section === 'comments' && (
        <div className="rounded-xl bg-white/4 border border-white/8 p-2">
          <Lines lines={commentsText(comments)} />
        </div>
      )}
    </div>
  );
}

/** The Build it package as lines, the same as the CLI prints. */
function buildLines(raw: string): string[] {
  try {
    const b = JSON.parse(raw) as { parts?: { qty?: number; name: string; material?: string; madeBy?: string[] }[]; steps?: { n: number; text?: string; work?: string; parts?: string[] }[]; shopping?: { qty?: number; name: string; designation?: string }[]; templates?: { name: string; parts?: string[] }[] };
    const out: string[] = [];
    if (b.parts?.length) {
      out.push('Parts:');
      for (const p of b.parts) out.push(`  ${p.qty ?? 1} x ${p.name} — ${p.material ?? 'material not stated'}, ${(p.madeBy ?? []).join('/') || 'make it'}`);
    }
    if (b.steps?.length) {
      out.push('Steps:');
      for (const s of b.steps) out.push(`  ${s.n}. ${s.text ?? s.work ?? ''}${s.parts?.length ? ` (${s.parts.join(', ')})` : ''}`);
    }
    if (b.shopping?.length) {
      out.push('Shopping:');
      for (const s of b.shopping) out.push(`  ${s.qty ?? 1} x ${s.name}${s.designation ? ` — ${s.designation}` : ''}`);
    }
    if (b.templates?.length) {
      out.push('Templates:');
      for (const t of b.templates) out.push(`  ${t.name}${t.parts?.length ? ` (${t.parts.join(', ')})` : ''}`);
    }
    return out.length ? out : ['Nothing in build.tab.json.'];
  } catch {
    return ['build.tab.json is not valid JSON.'];
  }
}
