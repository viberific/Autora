/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useRef, useState } from 'react';
import { Doc, parseDoc, savedDoc } from './core/doc';
import type { PieceModel } from './autora/piece';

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
 *   parent → frame   { autora3d: 'flush' }         send a change still waiting out its pause now; answered { autora3d: 'flushed' }
 *   frame → parent   { autora3d: 'save' }          Ctrl+S: the window's Save, as if pressed
 *
 * As a piece (`?piece=1`, autora/piece.ts) the window draws this app's menu, so also:
 *
 *   frame → parent   { autora3d: 'menu', x, y, entries, panels, icons }   open the menu here (frame pixels)
 *   frame → parent   { autora3d: 'menu-update', entries, panels, icons }  the menu is open and the model moved: redraw it
 *   frame → parent   { autora3d: 'status', text }   what the handle says ("2 shapes · 3 hidden")
 *   parent → frame   { autora3d: 'tool', id }       an entry or an icon was pressed
 *   parent → frame   { autora3d: 'set', panel, id, value }   a control in the menu changed (a picture comes as its bytes)
 *   parent → frame   { autora3d: 'menu-at', x?, y? }   open the menu (the handle's, the menu key's): at the pick when no point
 *   parent → frame   { autora3d: 'menu-closed' }    the menu went: stop sending updates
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

/** Autora's tokens (its `--bg`, `--s1`… custom properties) and the colour steps this app's classes read. Every step the
 *  interface uses has one: a step left at its own value is a pale grey meant for a dark window, unreadable in a light one. */
const THEME_MAP: Record<string, string> = {
  '--color-slate-950': '--bg',
  '--color-slate-900': '--s1',
  '--color-slate-800': '--s2',
  '--color-slate-700': '--s4',
  '--color-slate-500': '--text-3',
  '--color-slate-400': '--text-2',
  '--color-slate-300': '--text-2',
  '--color-slate-200': '--text',
  '--color-slate-100': '--text',
  '--color-accent-100': '--accent-light',
  '--color-accent-200': '--accent-light',
  '--color-accent-300': '--accent-light',
  '--color-accent-400': '--accent-light',
  '--color-accent-500': '--accent',
  '--color-accent-600': '--accent-deep',
  '--color-rose-300': '--danger',
  '--color-amber-300': '--warn',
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

/** Wear the theme Autora sent, light or dark (index.css has what differs between them). */
export function wearTheme(vars: unknown): void {
  const root = document.documentElement;
  for (const [prop, value] of Object.entries(themeStyle(vars))) root.style.setProperty(prop, value);
  root.dataset.scheme = (vars as { scheme?: unknown } | null)?.scheme === 'light' ? 'light' : 'dark';
}

/** How long a burst of edits waits before it is sent up: one message per pause, not one per frame of a drag. */
const SEND_AFTER_MS = 250;

/**
 * Connects the app to Autora when it is a frame. `apply` shows a model the agent changed (as one undo step), or the `first`, which is the
 * model as it was opened;
 * the document is sent up whenever the person changes it. A model that came down is never sent back up.
 */
export function useAutoraEmbed(doc: Doc, apply: (doc: Doc, first: boolean) => void, picked = ''): void {
  const on = useRef(embedded()).current;
  const known = useRef<Doc | null>(null);
  /** Nothing goes up before the first model came down: the empty one this page starts with is not the person's work. */
  const loaded = useRef(false);
  const applyRef = useRef(apply);
  applyRef.current = apply;
  /** The change still waiting out its pause, sent at once when the window asks (it is about to go). */
  const unsent = useRef<(() => void) | null>(null);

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
        const first = !loaded.current;
        loaded.current = true;
        applyRef.current(next, first);
      } else if (m.autora3d === 'theme') {
        wearTheme(m.vars);
      } else if (m.autora3d === 'flush') {
        unsent.current?.();
        window.parent.postMessage({ autora3d: 'flushed' }, origin);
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
    const content = (d: Doc | null) => (d ? JSON.stringify(savedDoc(d)) : '');
    if (content(doc) === content(known.current)) {
      known.current = doc;
      return;
    }
    const send = () => {
      unsent.current = null;
      known.current = doc;
      window.parent.postMessage({ autora3d: 'changed', doc }, window.location.origin);
    };
    unsent.current = send;
    const id = window.setTimeout(send, SEND_AFTER_MS);
    return () => {
      window.clearTimeout(id);
      unsent.current = null;
    };
  }, [on, doc]);
}

/**
 * The piece's side of its menu (autora/piece.ts): the menu is sent up when asked for at a point, kept current while it is open
 * (a slider moved in it changes the model, and the menu shows the new number), and what the window sends back is run here.
 * `where` gives the point to open at when the window asks without one (the handle, Shift+F10): the pick's middle, or the view's.
 */
export function usePieceBridge(on: boolean, model: PieceModel, where: () => { x: number; y: number }): (x: number, y: number) => void {
  const modelRef = useRef(model);
  modelRef.current = model;
  const whereRef = useRef(where);
  whereRef.current = where;
  const open = useRef(false);
  const sent = useRef('');
  const origin = typeof window === 'undefined' ? '' : window.location.origin;
  /* Asked for at a point: sent once the app has drawn what that ask did (a right-click picks the shape under it first), so the
     menu is about the pick, not the moment before it. */
  const [asked, setAsked] = useState<{ x: number; y: number; n: number } | null>(null);
  const show = useRef((x: number, y: number) => setAsked((a) => ({ x, y, n: (a?.n ?? 0) + 1 })));
  useEffect(() => {
    if (!on || !asked) return;
    const menu = modelRef.current.menu;
    open.current = true;
    sent.current = JSON.stringify(menu);
    window.parent.postMessage({ autora3d: 'menu', x: asked.x, y: asked.y, entries: menu.entries, panels: menu.panels, icons: menu.icons }, origin);
  }, [on, asked, origin]);

  useEffect(() => {
    if (!on) return;
    const onMessage = (e: MessageEvent) => {
      if (e.source !== window.parent || e.origin !== origin) return;
      const m = e.data as { autora3d?: string; id?: unknown; panel?: unknown; value?: unknown; x?: unknown; y?: unknown } | null;
      if (!m || typeof m !== 'object') return;
      if (m.autora3d === 'tool' && typeof m.id === 'string') modelRef.current.run(m.id);
      else if (m.autora3d === 'set' && typeof m.panel === 'string' && typeof m.id === 'string') modelRef.current.set(m.panel, m.id, m.value);
      else if (m.autora3d === 'menu-closed') open.current = false;
      else if (m.autora3d === 'menu-at') {
        const at = typeof m.x === 'number' && typeof m.y === 'number' ? { x: m.x, y: m.y } : whereRef.current();
        show.current(at.x, at.y);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [on, origin]);

  // While it is open, what changed is redrawn there (a control's own number, an entry that now applies).
  const json = on ? JSON.stringify(model.menu) : '';
  useEffect(() => {
    if (!on || !open.current || json === sent.current) return;
    sent.current = json;
    const menu = modelRef.current.menu;
    window.parent.postMessage({ autora3d: 'menu-update', entries: menu.entries, panels: menu.panels, icons: menu.icons }, origin);
  }, [on, json, origin]);

  // The handle's words.
  const status = on ? model.menu.status : '';
  useEffect(() => {
    if (on) window.parent.postMessage({ autora3d: 'status', text: status }, origin);
  }, [on, status, origin]);

  return show.current;
}
