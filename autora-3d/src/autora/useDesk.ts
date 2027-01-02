/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useRef, useState } from 'react';
import type { Doc } from '../core/doc';
import { AgentError } from '../core/errors';
import { answer, bringDrawing, comment, commentsOf, goBackTo, runDesign, saveAs, scenesIn, testsIn, titleOf, versionsOf, type Ran, type RunKind } from '../project/desk';
import type { VersionEntry } from '../project/versions';
import type { MakeOptions } from '../project/making';
import type { Comment } from '../project/comments';

/** The model as a design, for the menu: what can be run and what came of it, its versions, its comments (project/desk.ts does the work). */
export interface Desk {
  /** Whether the model says anything of itself to check. */
  checks: boolean;
  tests: { file: string; title: string }[];
  scenes: { file: string; title: string }[];
  versions: VersionEntry[];
  comments: Comment[];
  /** What was last run on the model as it is now; null when nothing was, or it has changed since. */
  ran: Ran[] | null;
  running: boolean;
  run: (what: RunKind[], only?: string) => void;
  /** The sheet and the length there is to make it from. */
  stock: MakeOptions;
  setStock: (stock: MakeOptions) => void;
  save: (name: string) => void;
  restore: (name: string) => void;
  leave: (text: string, at: [number, number, number], bodyId?: string) => void;
  resolve: (id: string) => void;
  /** A drawing's bytes, DXF or SVG. */
  bring: (bytes: Uint8Array) => void;
}

export function useDesk(doc: Doc, read: () => Doc, commit: (doc: Doc) => void, notify: (text: string) => void): Desk {
  const [ran, setRan] = useState<{ of: Doc; list: Ran[] } | null>(null);
  const [running, setRunning] = useState(false);
  const [stock, setStock] = useState<MakeOptions>({});
  const turn = useRef(0);
  /** Does it, and says in the window's own way what went wrong if it did not work. */
  const attempt = useCallback((work: () => void) => {
    try {
      work();
    } catch (e) {
      notify(e instanceof AgentError && e.hint ? `${e.message} ${e.hint}` : e instanceof Error ? e.message : String(e));
    }
  }, [notify]);
  const run = useCallback((what: RunKind[], only?: string) => {
    const of = read();
    const mine = ++turn.current;
    setRunning(true);
    void runDesign(of, what, only, undefined, stock)
      .then((list) => { if (mine === turn.current) setRan({ of, list }); }, (e: unknown) => notify(e instanceof Error ? e.message : String(e)))
      .finally(() => { if (mine === turn.current) setRunning(false); });
  }, [read, notify, stock]);

  const files = doc.design?.files ?? {};
  const titled = (list: string[]) => list.map((file) => ({ file, title: titleOf(files, file) }));
  // Keeping a version or a note changes nothing that was run.
  const still = ran && ran.of.bodies === doc.bodies && ran.of.joints === doc.joints;
  return {
    checks: !!doc.design?.parts.some((p) => p.checks?.length),
    tests: titled(testsIn(files)),
    scenes: titled(scenesIn(files)),
    versions: versionsOf(doc),
    comments: commentsOf(doc),
    ran: still ? ran.list : null,
    running,
    run,
    stock,
    setStock: (next) => { setStock(next); setRan(null); },
    save: (name) => attempt(() => { commit(saveAs(read(), name)); notify(`Kept as “${name.trim()}”.`); }),
    restore: (name) => attempt(() => { commit(goBackTo(read(), name)); notify(`Back to “${name}”.`); }),
    leave: (text, at, bodyId) => attempt(() => { commit(comment(read(), text, at, { bodyId }).doc); notify('Comment left.'); }),
    resolve: (id) => attempt(() => commit(answer(read(), id))),
    bring: (bytes) => attempt(() => {
      const text = new TextDecoder().decode(bytes);
      const out = bringDrawing(read(), /<svg[\s>]/i.test(text) ? 'Drawing.svg' : 'Drawing.dxf', text);
      commit(out.doc);
      notify(`The drawing is in the model as ${out.part}.`);
    }),
  };
}
