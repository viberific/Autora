import { WORKSPACE_MODES, type WorkspaceMode } from "../workspace";
import { takersOf, type SentFile } from "./flows";

/**
 * What accepts what (docs/PANACEA-SPEC.md, S-L6; Brian's answer 15, 2026-12-12): the one place that says what happens when
 * one piece is let go on another. There are two ways in and both are read from here:
 *
 *   - a window dragged onto another and held: a live join (joins.ts `JOINABLE`, read with `canJoin` and `joinRefusal`, which
 *     says why a pair can't be joined), its content shown in the receiver and kept up to date there, read-only (S-L3);
 *   - a piece's node dragged onto a window: a copy sent, which that app opens (flows.ts `takersOf`, from the apps' own Load).
 *
 * Anything else is refused with the reason, in one line, rather than doing nothing.
 */
type Acceptance = { how: "send" } | { how: "none"; why: string };

/** A window's name for a sentence: its app's name. */
const appName = (mode: WorkspaceMode): string => mode === "panacea" ? "the canvas" : WORKSPACE_MODES[mode]?.name ?? mode;

/** A piece's node let go on a window (the send gesture). `file` is what the piece sends; null when it sends nothing. */
export function sendAccepts(from: { mode: WorkspaceMode; file: SentFile | null }, to: { mode: WorkspaceMode }): Acceptance {
  if (!from.file) return { how: "none", why: `${appName(from.mode)} has nothing it can send yet.` };
  if (from.mode === to.mode) return { how: "none", why: `It's already ${appName(to.mode)}'s.` };
  if (takersOf(from.file, from.mode).includes(to.mode)) return { how: "send" };
  return { how: "none", why: `${appName(to.mode)} can't open ${from.file.name}.` };
}
