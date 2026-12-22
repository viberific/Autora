import type { ReactNode } from "react";
import type { WorkspaceMode } from "../../lib/workspace";
import { IconApp, IconBulb, IconCube, IconFile, IconGame, IconGlobe, IconImage, IconMusic, IconNotebook, IconPhone, IconSlides, IconSparkle, IconTable, IconVideo } from "../Icons";

/** The drawing for each kind of work: the same one in its handle, in the dock, in New and in Send to. */
export function workIcon(mode: WorkspaceMode, size = 17): ReactNode {
  switch (mode) {
    case "pages": return <IconNotebook size={size} />;
    case "sheets": return <IconTable size={size} />;
    case "slides": return <IconSlides size={size} />;
    case "pdf": return <IconFile size={size} />;
    case "photo": return <IconImage size={size} />;
    case "video": return <IconVideo size={size} />;
    case "studio": return <IconMusic size={size} />;
    case "cad": return <IconCube size={size} />;
    case "game": return <IconGame size={size} />;
    case "browser": return <IconGlobe size={size} />;
    case "app": return <IconApp size={size} />;
    case "phone": return <IconPhone size={size} />;
    case "widget": return <IconBulb size={size} />;
    default: return <IconSparkle size={size} />;
  }
}
