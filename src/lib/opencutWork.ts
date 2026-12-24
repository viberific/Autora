/**
 * What of a video project is the person's work, as the editor's storage writes it: everything but the picture on its card, when it was
 * last written, and where on the timeline one page happens to be looking. The editor writes a project for those too, and a write that
 * changes only them is nothing for the same project open on another page to follow (server/opencut.ts, OpenCutWindow.tsx).
 */
export function workOf(project: unknown): string {
  if (!project || typeof project !== "object") return "";
  const { metadata, timelineViewState: _view, currentSceneId: _scene, ...rest } = project as { metadata?: Record<string, unknown>; timelineViewState?: unknown; currentSceneId?: unknown };
  const { thumbnail: _picture, updatedAt: _at, duration: _long, ...about } = metadata ?? {};
  return JSON.stringify({ ...rest, metadata: about });
}

/** Where the editor keeps its projects. */
export const PROJECTS = "video-editor-projects/projects";
