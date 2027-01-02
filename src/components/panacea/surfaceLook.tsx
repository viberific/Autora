import type { ReactNode } from "react";
import type { Surface } from "../../lib/panacea/canvas";
import type { NewKind } from "../../lib/panacea/newWork";
import { IconGrid, IconImage, IconOrg, IconTable, IconVideo } from "../Icons";
import { workIcon } from "./workIcon";
import type { WorkspaceMode } from "../../lib/workspace";

/** The drawing for a canvas piece: in its handle and in the dock. */
export function surfaceIcon(s: Surface, size: number): ReactNode {
  switch (s.kind) {
    case "image": return <IconImage size={size} />;
    case "data": return <IconTable size={size} />;
    case "animation": return <IconVideo size={size} />;
    case "doc": return workIcon("pages", size);
    case "board": return s.board?.diagram === "flowchart" ? <IconOrg size={size} /> : <IconGrid size={size} />;
  }
}

/** What the dock's list files it under. */
export const SURFACE_GROUP: Record<Surface["kind"], string> = { board: "Boards", image: "Photos", data: "Tables", doc: "Pages", animation: "Animations" };

/** The drawing for an entry of New: a piece of the canvas's own, or the window it opens in. */
export const newIcon = (kind: NewKind, mode: WorkspaceMode): ReactNode =>
  kind === "board" ? <IconGrid size={15} /> : kind === "flowchart" ? <IconOrg size={15} /> : kind === "table" ? <IconTable size={15} /> : kind === "animation" ? <IconVideo size={15} /> : workIcon(mode);
