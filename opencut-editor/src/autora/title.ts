/**
 * The picked title's look, for the piece's menu (docs/PANACEA-SPEC.md S-M3): its typeface, size, colour and setting, as the controls
 * the window draws (Autora's components/panacea/MenuControls.tsx reads the same shape) and as what one of them does here.
 */
import type { EditorCore } from "@/core";
import { loadFullFont } from "@/fonts/google-fonts";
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
  const key = `${at.element.id} ${id}`, now = Date.now(), same = last.key === key && now - last.at < SAME_MS;
  last = { key, at: now };
  editor.timeline.updateElements({
    updates: [{ trackId: at.trackId, elementId: at.element.id, patch: { params: { ...at.params, ...patch } as never } }],
    pushHistory: !same,
  });
}
