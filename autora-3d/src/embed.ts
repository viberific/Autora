/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useRef } from 'react';
import { Doc, parseDoc } from './core/doc';

/**
 * Autora 3D inside Autora's window.
 *
 * Autora opens this app in a frame (`?embed=autora`) beside the conversation and keeps the model on its server, so the
 * agent and the person work on one document. The frame and its parent talk by postMessage, both ways, and only to each other:
 *
 *   parent → frame   { autora3d: 'load', doc }     the agent changed the model: show this one
 *   parent → frame   { autora3d: 'theme', vars }   Autora's current colours (see `themeStyle`)
 *   frame → parent   { autora3d: 'ready' }         booted: send the model
 *   frame → parent   { autora3d: 'changed', doc }  the person changed the model
 *   frame → parent   { autora3d: 'save' }          Ctrl+S: the window's Save, as if pressed
 *
 * Everything else (the tools, the geometry, the gestures) is the same app as on its own.
 */

/**
 * Asks Autora to bring shapes into the chat's game (Autora Games), with physics or without: frame -> parent
 * { autora3d: 'toGame', shapes, physics }. Autora answers { autora3d: 'toGameDone', ok, text }.
 */
export function sendToGame(shapes: string[], physics: 'none' | 'falls' | 'fixed'): void {
  window.parent.postMessage({ autora3d: 'toGame', shapes, physics }, window.location.origin);
}

/** Whether this page is Autora's frame rather than a page of its own. */
export const embedded = (): boolean => {
  try {
    return new URLSearchParams(window.location.search).get('embed') === 'autora' && window.parent !== window;
  } catch {
    return false;
  }
};

/**
 * A piece on Autora's canvas (`&piece=1`, docs/PANACEA-SPEC.md S-W1, S-M7): no top bar and no tool rail. Every tool is in
 * Autora's own right-click menu, which this frame fills:
 *
 *   frame → parent   { autora3d: 'menu', x, y, entries }   a right-click (or the menu key) here: draw the menu at x, y
 *   parent → frame   { autora3d: 'tool', id }              an entry was picked: do it
 *   parent → frame   { autora3d: 'menu-at', x, y }         open the menu at this point (a right-click on the piece's handle)
 */
export const inPiece = (): boolean => {
  try {
    return embedded() && new URLSearchParams(window.location.search).get('piece') === '1';
  } catch {
    return false;
  }
};

/** One entry of the menu, as Autora draws it (CadWindow.tsx, FrameEntry). */
export interface MenuEntry { id: string; label: string; group: string; on?: boolean; keys?: string }

export function sendMenu(x: number, y: number, entries: MenuEntry[]): void {
  window.parent.postMessage({ autora3d: 'menu', x: Math.round(x), y: Math.round(y), entries }, window.location.origin);
}

/** What Autora asks of the menu: a tool picked, or the menu opened at a point. */
export function onMenuAsk(handle: (ask: { tool?: string; at?: { x: number; y: number } }) => void): () => void {
  const onMessage = (e: MessageEvent) => {
    if (e.source !== window.parent || e.origin !== window.location.origin) return;
    const m = e.data as { autora3d?: string; id?: unknown; x?: unknown; y?: unknown } | null;
    if (!m || typeof m !== 'object') return;
    if (m.autora3d === 'tool' && typeof m.id === 'string') handle({ tool: m.id });
    else if (m.autora3d === 'menu-at') handle({ at: { x: Number(m.x) || 16, y: Number(m.y) || 16 } });
  };
  window.addEventListener('message', onMessage);
  return () => window.removeEventListener('message', onMessage);
}

/** Autora's tokens (its `--bg`, `--s1`… custom properties) and the colour steps this app's classes read. */
const THEME_MAP: Record<string, string> = {
  '--color-slate-950': '--bg',
  '--color-slate-900': '--s1',
  '--color-slate-800': '--s2',
  '--color-slate-700': '--s4',
  '--color-slate-500': '--text-3',
  '--color-slate-400': '--text-2',
  '--color-slate-100': '--text',
  '--color-accent-400': '--accent-light',
  '--color-accent-500': '--accent',
  '--color-accent-600': '--accent-deep',
};

/** Which values Autora should send: the right-hand names above, read from its root element. */
export const THEME_TOKENS = Object.values(THEME_MAP);

/**
 * The style declarations that make this app wear Autora's current theme.
 * Takes whatever the parent sent and keeps only known tokens with plain colour values, so a message cannot inject CSS.
 */
export function themeStyle(vars: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!vars || typeof vars !== 'object') return out;
  const given = vars as Record<string, unknown>;
  for (const [prop, token] of Object.entries(THEME_MAP)) {
    const v = given[token];
    if (typeof v === 'string' && /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%/]+\))$/i.test(v.trim())) out[prop] = v.trim();
  }
  return out;
}

/** How long a burst of edits waits before it is sent up: one message per pause, not one per frame of a drag. */
const SEND_AFTER_MS = 250;

/**
 * Connects the app to Autora when it is a frame. `apply` shows a model the agent changed (as one undo step);
 * the document is sent up whenever the person changes it. A model that came down is never sent back up.
 */
export function useAutoraEmbed(doc: Doc, apply: (doc: Doc) => void, picked = ''): void {
  const on = useRef(embedded()).current;
  const known = useRef<Doc | null>(null);
  /** Nothing goes up before the first model came down: the empty one this page starts with is not the person's work. */
  const loaded = useRef(false);
  const applyRef = useRef(apply);
  applyRef.current = apply;

  useEffect(() => {
    if (!on) return;
    const origin = window.location.origin;
    const onMessage = (e: MessageEvent) => {
      if (e.source !== window.parent || e.origin !== origin) return;
      const m = e.data as { autora3d?: string; doc?: unknown; vars?: unknown } | null;
      if (!m || typeof m !== 'object') return;
      if (m.autora3d === 'load') {
        const next = parseDoc(m.doc);
        if (!next) return;
        known.current = next;
        loaded.current = true;
        applyRef.current(next);
      } else if (m.autora3d === 'theme') {
        for (const [prop, value] of Object.entries(themeStyle(m.vars))) document.documentElement.style.setProperty(prop, value);
      }
    };
    window.addEventListener('message', onMessage);
    window.parent.postMessage({ autora3d: 'ready' }, origin);
    return () => window.removeEventListener('message', onMessage);
  }, [on]);

  /* What the person has picked (shapes, a face, edges), in words, sent up once it settles: the agent is told it on its next
     turn, so "make this taller" means what they picked. Not a change to the model. */
  const sentPick = useRef('');
  useEffect(() => {
    if (!on || picked === sentPick.current) return;
    const id = window.setTimeout(() => {
      sentPick.current = picked;
      window.parent.postMessage({ autora3d: 'picked', text: picked }, window.location.origin);
    }, SEND_AFTER_MS);
    return () => window.clearTimeout(id);
  }, [on, picked]);

  useEffect(() => {
    if (!on || !loaded.current || doc === known.current) return;
    // The model that came down, as the app keeps it, is not a change of the person's: sent back late it would undo a
    // change the agent made after it.
    const content = (d: Doc | null) => (d ? JSON.stringify([d.bodies, d.groups, d.repeats, d.library, d.look, d.rig]) : '');
    if (content(doc) === content(known.current)) {
      known.current = doc;
      return;
    }
    const id = window.setTimeout(() => {
      known.current = doc;
      window.parent.postMessage({ autora3d: 'changed', doc }, window.location.origin);
    }, SEND_AFTER_MS);
    return () => window.clearTimeout(id);
  }, [on, doc]);
}
