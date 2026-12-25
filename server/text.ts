/** Small string helpers shared across the server. */

/** Text made safe to put inside HTML, an attribute's double quotes included. */
export const escapeHtml = (text: string): string =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Text matched literally inside a regular expression. */
export const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** "1 frame", "3 frames". */
export const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? "" : "s"}`;

/** A value from a request or a file as a trimmed string of at most `max` characters, with NUL bytes taken out. */
export const cleanText = (value: unknown, max: number): string => String(value ?? "").replace(/\u0000/g, "").trim().slice(0, max);

/** `text` cut to at most `max` characters, the last of them an ellipsis when anything was cut. */
export const ellipsize = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** A file's name as it is said to a person: without the ending of an Office file or a picture. */
export const plainName = (name: string): string => name.replace(/\.(docx|xlsx|pptx|png|jpe?g|webp|gif|svg)$/i, "").trim() || name;

/** What each verb of a tool's action is once it is done. */
const DONE: Record<string, string> = {
  add: "added", bevel: "bevelled", bind: "bound", blend: "blended", build: "built", clear: "cleared", copy: "copied", create: "created", cut: "cut", delete: "deleted", draw: "drawn",
  duplicate: "duplicated", export: "exported", get: "read", hide: "shown or hidden", import: "imported", invert: "inverted", join: "joined", list: "listed", load: "loaded", measure: "measured",
  move: "moved", mute: "muted or unmuted", paste: "pasted", place: "placed", pose: "posed", push: "pushed", redo: "put back", remove: "removed", rename: "renamed", reorder: "reordered",
  resize: "resized", save: "saved", separate: "separated", set: "set", smooth: "smoothed", split: "split", subtract: "subtracted", switch: "switched", toggle: "switched", trim: "trimmed",
  try: "tried", turn: "turned", undo: "taken back", unlink: "unlinked",
};

/** A step by its action, as a person reads it: "scene_create" is "scene created", "add_clip" is "clip added". */
export function stepDone(action: string): string {
  const words = action.toLowerCase().split("_"), last = words.length - 1;
  if (DONE[words[last]!]) return [...words.slice(0, last), DONE[words[last]!]].join(" ");
  return DONE[words[0]!] ? [...words.slice(1), DONE[words[0]!]].join(" ") : words.join(" ");
}
