/** A project nobody has used yet: the name it was made with, nothing on its timeline and no files in it. Starting a new one from there
    keeps it, so a stray blank one is not left behind each time. */
import type { EditorCore } from "@/core";

export const BLANK_NAME = "Untitled video";
/** That name, or the one projects used to be made with. */
export const isBlankName = (name: string): boolean => /^untitled (video|project)$/i.test(name);

export function isBlank(editor: EditorCore): boolean {
  const project = editor.project.getActiveOrNull();
  if (!project || !isBlankName(project.metadata.name) || editor.media.getAssets().length) return false;
  return project.scenes.length === 1 && editor.timeline.getTotalDuration() === 0;
}
