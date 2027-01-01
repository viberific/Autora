/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { AgentError } from '../core/errors';

/** What compiling found wrong, with where. */
export class DesignError extends AgentError {}

/** What was written, for a message about it: a name in quotes, anything else as it was written, cut short. Never "[object Object]". */
export function said(v: unknown): string {
  if (typeof v === 'string') return `"${v.length > 80 ? `${v.slice(0, 77)}...` : v}"`;
  if (v === undefined) return 'nothing';
  const text = JSON.stringify(v) ?? String(v);
  return text.length > 80 ? `${text.slice(0, 77)}...` : text;
}

/** The most faults told at once. */
const MOST = 8;

/** Runs each piece of work, so that everything wrong is told in one go instead of one a call. `out` throws what was found. */
export function faults() {
  const found: DesignError[] = [];
  return {
    found,
    try: (work: () => void) => {
      try { work(); } catch (e) { if (e instanceof DesignError) found.push(e); else throw e; }
    },
    out: () => {
      if (!found.length) return;
      if (found.length === 1) throw found[0];
      const hints = [...new Set(found.map((e) => e.hint).filter((h): h is string => !!h))].slice(0, 3);
      throw new DesignError(`${found.length} things to put right:\n${found.slice(0, MOST).map((e, i) => `${i + 1}. ${e.message}`).join('\n')}${found.length > MOST ? `\nand ${found.length - MOST} more` : ''}`, hints.join('\n') || undefined);
    },
  };
}
