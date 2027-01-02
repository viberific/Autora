/**
 * A title put on the video, with the caret in it, and the picked title's look, for the piece's menu (docs/PANACEA-SPEC.md S-M3): its typeface, size, colour and setting, as the controls
 * the window draws (Autora's components/panacea/MenuControls.tsx reads the same shape) and as what one of them does here.
 */
import { EditorCore } from "@/core";
import { loadFullFont } from "@/fonts/google-fonts";
import { DEFAULTS } from "@/timeline/defaults";
import { buildEffectElement, buildTextElement } from "@/timeline/element-utils";
import type { TextElement } from "@/timeline";
import { allTracks } from "./helpers";

const ALIGN = [{ value: "left", label: "Left" }, { value: "center", label: "Centre" }, { value: "right", label: "Right" }];
/** One control changed again within this long is the same change: one step to undo. */
const SAME_MS = 1200;

type Params = Record<string, string | number | boolean | undefined>;

/** The title, when it is the one thing picked. */
export function pickedTitle(editor: EditorCore) {
  const picked = editor.selection.getSelectedElements();
  if (picked.length !== 1) return null;
  for (const track of allTracks(editor.scenes.getActiveScene().tracks)) {
    const element = track.elements.find((e) => e.id === picked[0].elementId);
    if (element) return element.type === "text" ? { trackId: track.id, element, params: element.params as Params } : null;
  }
  return null;
}

export function titleControls(editor: EditorCore): unknown[] | undefined {
  const at = pickedTitle(editor);
  if (!at) return undefined;
  const p = at.params, size = Number(p.fontSize ?? 15);
  return [
    { kind: "typeface", id: "fontFamily", label: "Typeface", value: String(p.fontFamily ?? "Arial") },
    { kind: "slider", id: "fontSize", label: "Size", value: size, min: 3, max: Math.max(45, size), step: 1 },
    { kind: "colour", id: "color", label: "Colour", value: String(p.color ?? "#ffffff") },
    { kind: "toggle", id: "bold", label: "Bold", value: p.fontWeight === "bold" },
    { kind: "toggle", id: "italic", label: "Italic", value: p.fontStyle === "italic" },
    { kind: "choice", id: "textAlign", label: "Align", value: String(p.textAlign ?? "center"), options: ALIGN },
  ];
}

let last = { key: "", at: 0 };
/** The same thing changed again at once (a slider on its way) is one step to undo. */
export function sameChange(key: string): boolean {
  const now = Date.now(), same = last.key === key && now - last.at < SAME_MS;
  last = { key, at: now };
  return same;
}
/** One of them changed in the menu. Throws a sentence for the person when a typeface cannot be had. */
export async function setTitle(editor: EditorCore, id: string, value: unknown): Promise<void> {
  const patch: Params = {};
  if (id === "fontFamily" && typeof value === "string") { await loadFullFont({ family: value }); patch.fontFamily = value; }
  else if (id === "fontSize" && Number(value) > 0) patch.fontSize = Math.round(Number(value));
  else if (id === "color" && /^#[0-9a-f]{6}$/i.test(String(value))) patch.color = String(value);
  else if (id === "bold") patch.fontWeight = value ? "bold" : "normal";
  else if (id === "italic") patch.fontStyle = value ? "italic" : "normal";
  else if (id === "textAlign" && ALIGN.some((a) => a.value === value)) patch.textAlign = String(value);
  else return;
  const at = pickedTitle(editor);
  if (!at) return;
  const same = sameChange(`${at.element.id} ${id}`);
  editor.timeline.updateElements({
    updates: [{ trackId: at.trackId, elementId: at.element.id, patch: { params: { ...at.params, ...patch } as never } }],
    pushHistory: !same,
  });
}

/** A title being typed in on the preview, as the editor's own double click starts it. */
export interface Typing { trackId: string; elementId: string; element: TextElement }

let type: ((what: Typing) => void) | null = null;
/** The preview hands over its way to start typing in a title (a mark on use-preview-interaction.ts in vite.config.ts), and takes it back when it goes. */
export function typesTitles(fn: (what: Typing) => void): () => void {
  type = fn;
  return () => { if (type === fn) type = null; };
}

/** Put something on the timeline, from the playhead, and pick it. */
export function putAndPick(editor: EditorCore, element: Parameters<EditorCore["timeline"]["insertElement"]>[0]["element"]) {
  if (editor.playback.getIsPlaying()) editor.playback.pause();
  const all = () => allTracks(editor.scenes.getActiveScene().tracks).flatMap((track) => track.elements.map((e) => ({ trackId: track.id, elementId: e.id, element: e })));
  const before = new Set(all().map((e) => e.elementId));
  editor.timeline.insertElement({ element, placement: { mode: "auto" } });
  const made = all().find((e) => !before.has(e.elementId));
  if (made) editor.selection.setSelectedElements({ elements: [{ trackId: made.trackId, elementId: made.elementId }] });
  return made;
}

/** Add > Text: a title, its words selected under the caret, so what is typed next is the title. */
export function addTitle(editor: EditorCore): void {
  const { element } = DEFAULTS.text;
  const made = putAndPick(editor, buildTextElement({ raw: { ...element, params: { ...element.params, content: "Title" } }, startTime: editor.playback.getCurrentTime() }));
  // Once the preview has drawn it, and the menu that asked for it is gone.
  if (made?.element.type === "text") { const { trackId, elementId, element: title } = made; window.setTimeout(() => type?.({ trackId, elementId, element: title }), 80); }
}

/** Add > Blur: over everything under it, for as long as it lies there. */
export function addBlur(editor: EditorCore): void {
  putAndPick(editor, buildEffectElement({ effectType: "blur", startTime: editor.playback.getCurrentTime() }));
}

/** The typing is over: a title left without a word is not kept, since there would be nothing to see and nothing to press. */
export function typedTitle({ trackId, elementId }: Typing): void {
  const editor = EditorCore.getInstance();
  const left = editor.timeline.getElementsWithTracks({ elements: [{ trackId, elementId }] })[0]?.element;
  if (left?.type === "text" && !String((left.params as Params).content ?? "").trim()) editor.timeline.deleteElements({ elements: [{ trackId, elementId }] });
}
