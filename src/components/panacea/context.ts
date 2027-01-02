import { createContext, useContext } from "react";
import type { Value } from "../../lib/panacea/atoms";
import type { Canvas, Panel } from "../../lib/panacea/canvas";
import type { AnimState } from "../../lib/panacea/anim";
import type { BoardState } from "../../lib/panacea/board";
import type { Table } from "../../lib/panacea/surfaces";
import type { DocMode } from "../../lib/panacea/oldDoc";
import type { Profile } from "../../lib/panacea/profile";

/** What every atom of a panel can reach: the canvas, its values, and the person's hands on them. */
export interface PanaceaApi {
  canvas: Canvas;
  profile: Profile;
  /** The value at a bind, or undefined. An app's value (`music.bpm`) is read off that app (src/lib/panacea/apps/). */
  value: (key: string) => Value | undefined;
  /** Choices a control offers that come from an app: `tracks` (the song's tracks). */
  options: (source: string) => Array<{ value: string; label: string; color?: string }>;
  /** The person set a value with a control on `panel`. `label` names the step in the history. */
  set: (key: string, value: Value, panel: Panel, label: string) => void;
  /** The person set values on a surface from the surface itself (a column header pressed to sort), in one step. */
  setParams: (surface: string, values: Record<string, Value>, label: string) => void;
  /** A surface's action (reset, auto, export, clear). */
  act: (bind: string) => void;
  /** Send a request to the chat, with the panel's values. */
  ask: (text: string, panel: Panel) => void;
  /** A drag began or ended: the agent's changes wait for it. */
  hold: (on: boolean) => void;
  /** More opened or closed on a panel. */
  expand: (panel: Panel, open: boolean) => void;
  /** A board changed in its view; `label` names the step in the history, or null for a selection only. */
  writeBoard: (surface: string, board: BoardState, label: string | null) => void;
  /** An animation changed on its stage, its timeline or its menu, in the same way. */
  writeAnim: (surface: string, anim: AnimState, label: string | null) => void;
  /** The person wrote in a table, or changed its rows or columns; `label` names the step in the history. */
  writeTable: (surface: string, table: Table, label: string) => void;
  /** Who writes a document or a board: the person (`guide`) or Autora (`agent`). */
  setMode: (surface: string, mode: DocMode) => void;
  /** The chat, for the routes a bespoke piece or an export calls. */
  sessionId: string;
  /** Take the camera to a piece on the canvas (`engine:pages`, a surface's id): a live card's double-click goes to its source (S-L3). */
  goTo: (id: string) => void;
  /** Load the canvas again: after the server changed it on the person's behalf (a suggestion accepted, a step taken back). */
  refresh: () => void;
}

export const PanaceaCtx = createContext<PanaceaApi | null>(null);

export function usePanacea(): PanaceaApi {
  const api = useContext(PanaceaCtx);
  if (!api) throw new Error("usePanacea outside the Panacea window");
  return api;
}
