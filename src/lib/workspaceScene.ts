import { Children, cloneElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { pieceKey, workspaceMode, WORKSPACE_MODES, type PieceKey, type WorkspaceMode } from "./workspace";

/** `key` names the piece (its mode, or `pages~2` for a second document: PieceKey); `id` is the board's, `engine:<key>`. */
export type HostedWork = { id: string; key: PieceKey; mode: WorkspaceMode; title: string; content: ReactNode };

/** Engine controls are scene contents, never selected/hidden applications. */
export function hostedWork(children: ReactNode): HostedWork[] {
  return Children.toArray(children).flatMap((child) => {
    if (!isValidElement(child)) return [];
    const element = child as ReactElement<{ "data-pane"?: string; "data-slot"?: number; hidden?: boolean }>;
    const mode = workspaceMode(element.props["data-pane"] ?? "");
    if (!mode || mode === "panacea") return [];
    const key = pieceKey(mode, Number(element.props["data-slot"]) || 1);
    return [{ id: `engine:${key}`, key, mode, title: WORKSPACE_MODES[mode].name, content: cloneElement(element, { hidden: false, key }) }];
  });
}
