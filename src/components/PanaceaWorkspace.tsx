import { Suspense, useMemo, useRef, type MutableRefObject, type ReactNode } from "react";
import type { NativeWorkspaceActions, PieceKey, WorkspaceMode } from "../lib/workspace";
import { hostedWork } from "../lib/workspaceScene";
import { PanaceaWindow } from "./lazyWindows";
import { IconChevron, IconMaximize, IconMinimize } from "./Icons";

/** Every engine and native surface shares the Board's world and camera. */
export function PanaceaWorkspace({
  sessionId, modes, active, following, yielding = false, onPick, onFollow, onCloseMode, children,
  phone = false, collapsed = false, expanded = false, onToggle, onExpand, navigationHost, nativeActionsRef,
}: {
  sessionId: string;
  modes: readonly WorkspaceMode[];
  active: WorkspaceMode;
  following: boolean;
  /** Follow is on but waiting while the person works (lib/follow.ts): the view stays where they are. */
  yielding?: boolean;
  onPick: (mode: WorkspaceMode) => void;
  onFollow: () => void;
  onCloseMode?: (key: PieceKey) => void;
  children: ReactNode;
  phone?: boolean;
  collapsed?: boolean;
  expanded?: boolean;
  onToggle?: () => void;
  onExpand?: () => void;
  navigationHost?: HTMLElement | null;
  nativeActionsRef?: MutableRefObject<NativeWorkspaceActions | null>;
}) {
  const ownNativeActions = useRef<NativeWorkspaceActions | null>(null);
  const nativeActions = nativeActionsRef ?? ownNativeActions;
  const hosted = useMemo(() => hostedWork(children), [children]);
  const pick = (mode: WorkspaceMode) => {
    onPick(mode);
    if (phone && !expanded) onExpand?.();
  };
  return (
    <section className={`panacea-workspace${phone ? " is-phone" : ""}${collapsed ? " is-collapsed" : ""}`} aria-label="Panacea workspace" data-mode={active}>
      {/* In the app the workspace has no bar of its own: Follow sits in the dock (Board, S-C1a), on a phone too. Only the pinned
          stage, which can fold and grow, keeps one for it. */}
      {(onToggle || onExpand) && (
        <header className="pw-bar">
          <div className="spacer" />
          <button type="button" className={`${phone ? "stage-follow" : "pane-follow"}${following ? " is-on" : ""}`} onClick={onFollow}
            aria-pressed={following} title={following ? "Following the agent — stop following" : "Follow the agent's work"}>
            <span className="watch-dot" aria-hidden="true" /> Follow
          </button>
          {onExpand && !collapsed && <button className="stage-expand" type="button" onClick={onExpand}
            aria-pressed={expanded} aria-label={expanded ? "Shrink Panacea" : "Expand Panacea"}>
            {expanded ? <IconMinimize size={14} /> : <IconMaximize size={14} />}
          </button>}
          {onToggle && <button className="stage-fold" type="button" onClick={onToggle}
            aria-expanded={!collapsed} aria-label={collapsed ? "Show Panacea" : "Fold Panacea away"}>
            <IconChevron size={14} />
          </button>}
        </header>
      )}
      <div className="pw-surfaces" hidden={collapsed}>
        <Suspense fallback={<p className="jf-hint">Opening the workspace…</p>}>
          {/* Every chat has a canvas of its own (the key): its camera, its pieces' steps and what was put away end with it. Carried over,
              the next chat opened wherever this one was looked at, and could be written with this one's work before it had been read. */}
          <PanaceaWindow key={sessionId} sessionId={sessionId} hosted={hosted} nativeOpen={modes.includes("panacea")}
            followTarget={following && !yielding ? active : null} onJump={pick} onCloseWork={onCloseMode} navigationHost={navigationHost} nativeActions={nativeActions}
            /* Follow is the dock's when the workspace has no bar of its own to hold it (S-C1a). */
            following={following} followWaiting={yielding} onFollow={onToggle || onExpand ? undefined : onFollow} />
        </Suspense>
      </div>
    </section>
  );
}
