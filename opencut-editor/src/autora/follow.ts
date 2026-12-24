import { EditorCore } from "@/core";
import { loadFonts } from "@/fonts/google-fonts";
import { storageService } from "@/services/storage/service";
import { getElementFontFamilies } from "@/timeline/element-utils";
import { store } from "./bridge";
import { allTracks } from "./helpers";

/**
 * The same project was changed on another page (a phone, another tab): this page takes it as it is kept now, and stays where it was:
 * the moment on the timeline, the scene, what is picked and how the timeline is looked at. The files are read again only when the other
 * page brought one in or took one out. Undo starts afresh: a step of it holds the timeline as it was here, without the other page's work.
 */
export async function follow(id: string): Promise<void> {
  const editor = EditorCore.getInstance();
  const now = editor.project.getActiveOrNull();
  if (now?.metadata.id !== id || editor.project.getIsLoading()) return;
  const project = (await storageService.loadProject({ id }))?.project;
  if (!project?.scenes?.length || editor.project.getActiveOrNull()?.metadata.id !== id) return;
  const at = editor.playback.getCurrentTime(), scene = editor.scenes.getActiveSceneOrNull()?.id, picked = editor.selection.getSelectedElements();
  const kept = await store<string[]>({ op: "list", ns: `video-editor-media-${id}/media-metadata` });
  editor.save.pause();
  try {
    const have = editor.media.getAssets().map((a) => a.id);
    if (kept.length !== have.length || kept.some((k) => !have.includes(k))) await editor.media.loadProjectMedia({ projectId: id });
    await loadFonts({ families: [...new Set(project.scenes.flatMap((s) => getElementFontFamilies({ tracks: s.tracks })))] });
    editor.project.setActiveProject({ project: { ...project, timelineViewState: now.timelineViewState } });
    editor.scenes.initializeScenes({ scenes: project.scenes, currentSceneId: project.scenes.some((s) => s.id === scene) ? scene : project.currentSceneId });
    editor.command.clear();
    const there = new Set(allTracks(editor.scenes.getActiveScene().tracks).flatMap((t) => t.elements.map((e) => e.id)));
    editor.selection.setSelectedElements({ elements: picked.filter((p) => there.has(p.elementId)) });
    editor.playback.seek({ time: at });
  } finally {
    editor.save.resume();
  }
}
