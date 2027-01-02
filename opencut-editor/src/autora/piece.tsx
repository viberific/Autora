/**
 * Video as a piece (MD-4, docs/PANACEA-SPEC.md S-W1, S-M1, S-X7): no header and no tool bar. The preview and the timeline
 * are one piece (Brian, 2026-12-13), and every tool is in the piece's menu, the shared one Music has, drawn by the window
 * around this frame (components/OpenCutWindow.tsx, BoardMenu), since this frame is too small a place for a menu that must
 * reach past it.
 *
 * So this part only says what the menu holds and where it was asked for: a right-click anywhere in the editor (on a clip it
 * picks the clip first, instead of opening the editor's own clip menu), a finger held still, Shift+F10 or the menu key. The
 * window sends back the entry picked, and it runs here, as the bar's tool did (`useVideoTools`, rail.tsx).
 */
import { useEffect, useRef, useState } from "react";
import { useEditor } from "@/editor/use-editor";
import { ExportButton } from "@/components/editor/export-button";
import { PopoverAnchor } from "@/components/ui/popover";
import { GraphEditorPopover } from "@/timeline/components/graph-editor/popover";
import { useGraphEditorController } from "@/timeline/components/graph-editor/use-controller";
import { canDeleteScene } from "@/timeline/scenes";
import { announceChange } from "./bridge";
import { isBlankName } from "./blank";
import { ProjectDialogs, newProject, openProjectDialog, switchProject } from "@/components/editor/editor-header";
import { toast } from "sonner";
import { useVideoTools, type Sheet, type Tool } from "./rail";
import { HOLD_MS, HOLD_SLOP } from "./hold";
import { setMenuItems, type MenuItem } from "./menu";
import { lookControls, setLook } from "./looks";
import { setTitle, titleControls } from "./title";
import { addFiles } from "./commands";

const inWindow = window.parent !== window;

/** Where a bar's group goes in the menu (docs/MEDIA-MENUS.md, Video). */
const GROUP: Record<string, string> = { "Add to the video": "Add", "Edit clips": "Clip", Timeline: "Timeline", Playback: "Playback", History: "File", Project: "File" };

/** One entry, as the window draws it. Only what is needed now is sent (S-M6: what does not apply is left out, not greyed). */
export interface MenuEntry { id: string; label: string; group: string; on?: boolean; keys?: string }

type Item = MenuItem;

/** Two videos of one name (most are never given one) are told apart by when each was last worked on; those of one minute by a number. */
function whichOne(p: Saved, all: readonly Saved[]): string {
  const same = all.filter((x) => x.name === p.name);
  if (same.length < 2) return "";
  const said = (x: Saved) => new Date(x.updatedAt).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const minute = same.filter((x) => said(x) === said(p));
  return `, ${said(p)}${minute.length > 1 ? ` (${minute.indexOf(p) + 1})` : ""}`;
}
interface Saved { id: string; name: string; updatedAt: Date | string }

export function VideoPiece({ phone, sheet, setSheet }: { phone: boolean; sheet: Sheet; setSheet: (next: Sheet | ((now: Sheet) => Sheet)) => void }) {
  const editor = useEditor();
  const tools = useVideoTools(phone, sheet, setSheet, true);
  const active = useEditor((e) => e.project.getActive());
  const saved = useEditor((e) => e.project.getSavedProjects());
  useEffect(() => { void editor.project.loadAllProjects(); }, [editor, active.metadata.name]);
  const hasClips = useEditor((e) => Number(e.timeline.getTotalDuration()) > 0);

  const scenes = useEditor((e) => e.scenes.getScenes());
  const scene = useEditor((e) => e.scenes.getActiveScene());
  /* A change to the timeline is told once the hand rests, for the piece's History. */
  const seenScene = useRef(scene);
  useEffect(() => {
    if (seenScene.current === scene) return;
    const t = window.setTimeout(() => { seenScene.current = scene; announceChange(); }, 1200);
    return () => window.clearTimeout(t);
  }, [scene]);
  /* How the picked keyframe eases into the next: the editor's own curve, opened where the menu was asked for. */
  const ease = useGraphEditorController();
  const [asked, setAsked] = useState({ x: 0, y: 0 });

  const items: Item[] = tools.map((t: Tool) => {
    const item: Item = { id: t.id, label: t.label, group: GROUP[t.group] ?? t.group, on: t.on, keys: t.keys, needed: t.needed, run: t.run };
    if (t.id === "selectall") item.group = "Timeline";
    if (t.id === "edit") { item.label = sheet === "edit" ? "Hide properties" : "Properties"; item.group = "Clip"; }
    if (t.id === "settings") { item.label = "Project settings"; item.group = "File"; }
    if (t.id === "export") item.label = "Export video";
    // A panel shows only when asked for (S-X2): the entry that opened it puts it away.
    if (t.group === "Add to the video" && t.id !== "edit" && sheet === "media" && t.on) item.label = `Hide ${t.label.toLowerCase()}`;
    return item;
  });
  if (!phone) {
    // The header is gone, so Export is the menu's: its own button is kept, unseen, because its dialog opens beside it.
    items.push({ id: "export", label: "Export video", group: "File", needed: hasClips, run: () => document.querySelector<HTMLElement>("[data-autora-export] button")?.click() });
  }
  items.push({ id: "ease", label: "Ease between keyframes…", group: "Clip", needed: ease.canOpen, run: () => ease.onOpenChange(true) });
  items.push({ id: "scene-new", label: "New scene", group: "Scenes", needed: hasClips || scenes.length > 1, run: () => void (async () => {
    const taken = new Set(editor.scenes.getScenes().map((s) => s.name));
    let n = taken.size + 1;
    while (taken.has(`Scene ${n}`)) n += 1;
    await editor.scenes.switchToScene({ sceneId: await editor.scenes.createScene({ name: `Scene ${n}`, isMain: false }) });
  })() });
  // A video has one scene until another is made: there is nothing to choose before that.
  if (scenes.length > 1) {
    for (const s of scenes) items.push({ id: `scene:${s.id}`, label: s.name, group: "Scenes", on: s.id === scene.id, run: () => void editor.scenes.switchToScene({ sceneId: s.id }) });
    items.push({ id: "scene-delete", label: `Delete “${scene.name}”`, group: "Scenes", needed: canDeleteScene({ scene }).canDelete, run: () => void editor.scenes.deleteScene({ sceneId: scene.id }) });
  }
  // What the header's projects menu held.
  items.push({ id: "project:new", label: "New project", group: "Projects", run: () => void newProject(editor) });
  // A blank one nobody used is not work to go back to.
  const others = saved.filter((x) => x.id !== active.metadata.id && (x.duration > 0 || !isBlankName(x.name))).slice(0, 8);
  for (const p of others) {
    items.push({ id: `project:${p.id}`, label: `Open “${p.name}”${whichOne(p, others)}`, group: "Projects", run: () => void switchProject(editor, p.id) });
  }
  items.push({ id: "project:delete", label: "Delete project", group: "Projects", run: () => openProjectDialog("delete") });
  items.push({ id: "shortcuts", label: "Keyboard shortcuts", group: "File", needed: !phone, run: () => openProjectDialog("shortcuts") });
  // The person renames from the handle (the window's File); the agent's hand presses this one, the editor's own dialog.
  items.push({ id: "project:rename", label: "Rename", group: "File", run: () => openProjectDialog("rename") });

  // The files of the Media panel the menu was asked for on: what the editor's own menu there held, which this one stands in for.
  const [files, setFiles] = useState<string[]>([]);
  const them = files.length > 1 ? `${files.length} files ` : "";
  items.push({ id: "media:add", label: `Add ${them}to the timeline`, group: "Media file", needed: files.length > 0, run: () => void addFiles(files) });
  items.push({ id: "media:remove", label: `Remove ${them}from the project`, group: "Media file", needed: files.length > 0, run: () => editor.media.removeMediaAssets({ projectId: active.metadata.id, ids: files }) });

  const now = useRef(items);
  now.current = items;
  useEffect(() => { setMenuItems(() => now.current); return () => setMenuItems(() => []); }, []);

  useEffect(() => {
    if (!inWindow) return;
    const entries = (): MenuEntry[] => now.current.filter((i) => i.needed !== false).map(({ id, label, group, on, keys }) => ({ id, label, group, on, keys }));
    /** The menu, asked for at this point of the frame. A beat later, so a clip picked just now is in what it lists. */
    const open = (x: number, y: number) => { setAsked({ x, y }); window.setTimeout(() => window.parent.postMessage({ type: "autora:opencut:menu", x, y, entries: entries(), title: titleControls(editor), looks: lookControls(editor) }, location.origin), 40); };
    /** A right-click or a hold on a clip picks it, as a click would (keeping a picked group picked). */
    const pick = (target: EventTarget | null) => {
      const file = target instanceof Element ? target.closest<HTMLElement>("[data-media-id]") : null;
      const picked = [...document.querySelectorAll<HTMLElement>('[data-media-id][aria-selected="true"]')];
      setFiles((file && picked.includes(file) ? picked : file ? [file] : []).map((f) => f.dataset.mediaId ?? ""));
      // A keyframe, the same way: its ease is in the menu.
      if (target instanceof Element) target.closest<HTMLElement>('[aria-label="Select keyframe"]')?.click();
      const el = target instanceof Element ? target.closest<HTMLElement>("[data-element-id]") : null;
      const id = el?.dataset.elementId, trackId = el?.dataset.inTrack;
      if (!id || !trackId) return;
      if (!editor.selection.getSelectedElements().some((s) => s.elementId === id)) editor.selection.setSelectedElements({ elements: [{ trackId, elementId: id }] });
    };
    const typing = (t: EventTarget | null) => t instanceof Element && !!t.closest("input:not([type=range]), textarea, [contenteditable=true]");
    /** When a hold last opened the menu: the browser's own contextmenu that follows a held finger is the same ask. */
    let held = 0;
    const onContext = (e: MouseEvent) => {
      if (typing(e.target)) return;
      // Before the editor's own clip and track menus see it (they listen lower down).
      e.preventDefault();
      e.stopPropagation();
      if (Date.now() - held < 1200) return;
      pick(e.target);
      open(e.clientX, e.clientY);
    };
    let hold: { x: number; y: number; t: number; target: EventTarget | null } | null = null;
    const endHold = () => { if (hold) { window.clearTimeout(hold.t); hold = null; } };
    const onDown = (e: PointerEvent) => {
      if (e.pointerType !== "touch" || typing(e.target)) return;
      endHold();
      if (!e.isPrimary) return; // A second finger: a pinch, not a hold.
      const { clientX: x, clientY: y, target, pointerId } = e;
      hold = { x, y, target, t: window.setTimeout(() => {
        hold = null;
        held = Date.now();
        lifting = true;
        /* The press is over as far as the editor is concerned: its own long-press menus (the preview's, a clip's) wait on it
           a little longer than this, and would open over the piece's menu and take the focus from it. */
        target?.dispatchEvent(new PointerEvent("pointercancel", { bubbles: true, pointerId, pointerType: "touch", isPrimary: true }));
        pick(target);
        open(x, y);
      }, HOLD_MS) };
    };
    /* The finger that held lifts after the menu is up: the mouse events a browser makes from that lift would press inside this
       frame and take the focus back from the menu, which closes it. */
    let lifting = false;
    const onLift = (e: TouchEvent) => { if (lifting && e.touches.length === 0) { lifting = false; e.preventDefault(); } };
    const onMove = (e: PointerEvent) => { if (hold && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > HOLD_SLOP) endHold(); };
    const onKey = (e: KeyboardEvent) => {
      if (typing(e.target)) return;
      if (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) { e.preventDefault(); e.stopPropagation(); pick(e.target); open(16, 16); }
    };
    const onMessage = (e: MessageEvent) => {
      if (e.source !== window.parent || e.origin !== location.origin) return;
      const msg = e.data as { type?: unknown; id?: unknown; value?: unknown; x?: unknown; y?: unknown } | null;
      if (msg?.type === "autora:opencut:tool" && typeof msg.id === "string") now.current.find((i) => i.id === msg.id)?.run();
      else if (msg?.type === "autora:opencut:title" && typeof msg.id === "string") {
        void (async () => { if (!setLook(editor, String(msg.id), msg.value)) await setTitle(editor, String(msg.id), msg.value); })().catch((err: unknown) => toast.error(err instanceof Error ? err.message : String(err)))
          .then(() => window.parent.postMessage({ type: "autora:opencut:menu-title", title: titleControls(editor), looks: lookControls(editor) }, location.origin));
      }
      else if (msg?.type === "autora:opencut:menu-at") { pick(null); open(Number(msg.x) || 16, Number(msg.y) || 16); }
    };
    window.addEventListener("contextmenu", onContext, true);
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("pointermove", onMove, true);
    window.addEventListener("pointerup", endHold, true);
    window.addEventListener("pointercancel", endHold, true);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("touchend", onLift, { capture: true, passive: false });
    window.addEventListener("message", onMessage);
    return () => {
      window.removeEventListener("touchend", onLift, true);
      endHold();
      window.removeEventListener("contextmenu", onContext, true);
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("pointermove", onMove, true);
      window.removeEventListener("pointerup", endHold, true);
      window.removeEventListener("pointercancel", endHold, true);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("message", onMessage);
    };
  }, [editor]);

  return (
    <>
      <ProjectDialogs />
      <GraphEditorPopover open={ease.open} onOpenChange={ease.onOpenChange} value={ease.state.status === "ready" ? ease.state.cubicBezier : null} message={ease.state.message}
        componentOptions={ease.state.componentOptions} activeComponentKey={ease.state.activeComponentKey} onActiveComponentKeyChange={ease.onActiveComponentKeyChange}
        onPreviewValue={ease.onPreviewValue} onCommitValue={ease.onCommitValue} onCancelPreview={ease.onCancelPreview}>
        <PopoverAnchor asChild><span className="pointer-events-none fixed size-0" style={{ left: asked.x, top: asked.y }} aria-hidden="true" /></PopoverAnchor>
      </GraphEditorPopover>
      {!phone && (
        <div data-autora-export="" className="pointer-events-none fixed right-2 top-1 size-8 opacity-0" aria-hidden="true">
          <ExportButton />
        </div>
      )}
    </>
  );
}
