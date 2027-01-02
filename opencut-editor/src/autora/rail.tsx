/**
 * The video window's tool bar: the one every Autora app wears (docs/TOOL-RAIL.md; the component is the app's own,
 * src/components/ToolRail.tsx, built in here). Round coloured tools down the right side of a desktop and along the bottom of
 * a phone, as many as fit and never scrolling, and an All tools grid for the rest.
 *
 * Nothing here is a second implementation. A tool runs one of OpenCut's own actions (`invokeAction`, the registry the
 * keyboard shortcuts use, so a shortcut and its tool can never disagree), opens one of the assets panel's tabs, or flips one
 * of the timeline's switches. What used to be a vertical strip of tabs at the left of the editor and most of the timeline's
 * toolbar are these tools and are gone from the page; the agent has every one of them from the chat whatever is shown.
 */
import { useEffect, type ReactNode } from "react";
import {
  AlignLeftIcon, AlignRightIcon, Bookmark02Icon, Copy01Icon, Delete02Icon, Link02Icon, MagnetIcon, PauseIcon, PlayIcon,
  ScissorIcon, Undo02Icon, Redo02Icon, ViewIcon, VolumeMute02Icon, ClipboardIcon, SquareIcon, ArrowLeft01Icon, ArrowRight01Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { ToolRail } from "../../../src/components/ToolRail";
import { VERB, type RailTool } from "../../../src/lib/toolrail";
import { getActionDefinition, invokeAction, type TAction, type TActionWithOptionalArgs } from "@/actions";
import { tabs, TAB_KEYS, useAssetsPanelStore, type Tab } from "@/components/editor/panels/assets/assets-panel-store";
import { useEditor } from "@/editor/use-editor";
import { announcePick } from "./bridge";
import { findElement } from "./helpers";
import { addAdjustment } from "./looks";
import { addBlur, addTitle } from "./title";
import { OcRippleIcon } from "@/components/icons";
import { useTimelineStore } from "@/timeline/timeline-store";

const ico = (icon: Parameters<typeof HugeiconsIcon>[0]["icon"]): ReactNode => <HugeiconsIcon icon={icon} size={20} />;

/** The first shortcut an action has, written the way a tooltip says it. */
const keyOf = (action: TAction): string => {
  const first = getActionDefinition({ action }).defaultShortcuts?.[0];
  if (!first) return "";
  return String(first).split("+").map((k) => (k.length === 1 ? k.toUpperCase() : k[0]!.toUpperCase() + k.slice(1))).join("+");
};
const about = (text: string, action?: TAction) => (action && keyOf(action) ? `${text} (${keyOf(action)})` : text);

const PANEL_COLOUR: Record<Tab, string> = {
  media: VERB.select, sounds: VERB.draw, text: VERB.text, stickers: VERB.highlight, effects: VERB.shape, transitions: VERB.note,
  captions: VERB.insert, adjustment: VERB.stamp, settings: "#94a3b8",
};

export type Sheet = "media" | "edit" | null;

/** A tool as this editor builds it: the icon is a ReactNode of this editor's own React types. */
export type Tool = Omit<RailTool, "icon"> & { icon: ReactNode; /** The shortcut, as a menu writes it beside the entry. */ keys?: string };
type SetSheet = (next: Sheet | ((now: Sheet) => Sheet)) => void;

export function VideoRail({ phone, sheet, setSheet }: { phone: boolean; sheet: Sheet; setSheet: SetSheet }) {
  const tools = useVideoTools(phone, sheet, setSheet);
  // Panel tools beyond Media share the sheet on a phone, so a phone's bar leaves them to the grid.
  /* The app and this editor each have their own copy of React's types, which TypeScript sees as two different ReactNodes. */
  return <ToolRail app="video" tools={tools as unknown as RailTool[]} phone={phone} hint={phone ? "Tap a tool to use it." : undefined} />;
}

/** Every tool of the editor, as the bar shows them and as the piece's menu lists them (piece.tsx). */
/**
 * `docked`: the panels are sheets that show only when asked for (a phone, and the editor as a Panacea piece, S-X2), so each
 * panel tool opens its panel and, pressed again, puts it away; otherwise (the old window) the left panel is always there and a
 * tool only switches what it shows.
 */
export function useVideoTools(phone: boolean, sheet: Sheet, setSheet: SetSheet, docked = phone): Tool[] {
  const editor = useEditor();
  const { activeTab, setActiveTab } = useAssetsPanelStore();
  const snapping = useTimelineStore((s) => s.snappingEnabled);
  const ripple = useTimelineStore((s) => s.rippleEditingEnabled);
  const toggleSnapping = useTimelineStore((s) => s.toggleSnapping);
  const toggleRipple = useTimelineStore((s) => s.toggleRippleEditing);
  const playing = useEditor((e) => e.playback.getIsPlaying());
  const bookmarked = useEditor((e) => e.scenes.isBookmarked({ time: e.playback.getCurrentTime() }));
  // What the work has, which is what the bar follows (`needed` on each tool, src/lib/toolrail.ts): clips to play and cut,
  // clips picked to copy, delete or mute, something on the clipboard, something to take back or put back.
  const hasClips = useEditor((e) => Number(e.timeline.getTotalDuration()) > 0);
  const picked = useEditor((e) => e.selection.getSelectedElements().length) > 0;
  /* What is picked, in words, said to the window so the agent knows what "this clip" is: names, with where each starts. */
  const pickedClips = useEditor((e) => {
    const chosen = e.selection.getSelectedElements();
    if (!chosen.length) return "";
    const names = chosen.slice(0, 4).map((c: { elementId: string }) => {
      try {
        const { element } = findElement(e, c.elementId);
        return `${element.type} "${String(element.name ?? "").slice(0, 40)}"`;
      } catch { return "a clip"; }
    });
    return `${chosen.length === 1 ? "the clip" : `${chosen.length} clips`}: ${names.join(", ")}${chosen.length > 4 ? ", ..." : ""}`;
  });
  useEffect(() => {
    // At most once a second, and the last word wins.
    const t = window.setTimeout(() => announcePick(pickedClips), 400);
    return () => window.clearTimeout(t);
  }, [pickedClips]);
  const canUndo = useEditor((e) => e.command.canUndo());
  const canRedo = useEditor((e) => e.command.canRedo());
  const canPaste = useEditor((e) => e.clipboard.hasEntry());
  const act = (action: TActionWithOptionalArgs) => () => invokeAction(action);

  // A transition belongs to a picked clip, so it stands in that clip's menu (looks.ts), not among the things to add.
  const panelTools: Tool[] = TAB_KEYS.filter((key) => key !== "transitions").map((key) => {
    const label = key === "effects" ? "Blur" : tabs[key].label;
    const Icon = tabs[key].icon;
    const phoneSheet = phone && key === "media";
    return {
      id: key, label, group: "Add to the video", icon: <Icon className="size-5" />, color: PANEL_COLOUR[key],
      phone: phoneSheet, desktop: ["media", "text", "effects", "captions"].includes(key),
      // Effects and captions are put on clips, and captions come from their sound: nothing for them to do on an empty timeline.
      needed: key === "effects" || key === "adjustment" || key === "captions" ? hasClips : true,
      on: phoneSheet ? sheet === "media" : docked ? sheet === "media" && activeTab === key : activeTab === key,
      about: key === "text" ? "A title at the playhead" : key === "effects" ? "Blur everything for a while, from the playhead" : key === "adjustment" ? "Light and colour over everything for a while, from the playhead" : phone ? "Open the media" : `Show ${label.toLowerCase()} on the left`,
      run: () => {
        // Its panel held one tile that added a title: the entry adds it (title.ts).
        if (key === "text") { addTitle(editor); return; }
        if (key === "adjustment") { addAdjustment(editor); if (docked) setSheet("edit"); return; }
        // How strong it is stands in its properties.
        if (key === "effects") { addBlur(editor); if (docked) setSheet("edit"); return; }
        if (phone && key === "media") setSheet((now) => (now === "media" ? null : "media"));
        else if (docked) { if (sheet === "media" && activeTab === key) setSheet(null); else { setActiveTab(key); setSheet("media"); } }
        else setActiveTab(key);
      },
    };
  });

  const tools: Tool[] = [
    ...panelTools,
    ...(docked ? [{ id: "edit", label: "Edit", group: "Add to the video", icon: ico(Copy01Icon), color: VERB.select, phone: true, on: sheet === "edit", needed: picked || sheet === "edit", about: "The picked clip's properties", run: () => setSheet((now: Sheet) => (now === "edit" ? null : "edit")) } as Tool] : []),
    { id: "play", needed: hasClips || playing, label: playing ? "Pause" : "Play", group: "Playback", icon: ico(playing ? PauseIcon : PlayIcon), color: VERB.text, phone: true, desktop: true, on: playing, about: about("Play or pause", "toggle-play"), run: act("toggle-play") },
    { id: "start", needed: hasClips, label: "To the start", group: "Playback", icon: ico(ArrowLeft01Icon), color: VERB.text, about: about("Go to the start", "goto-start"), run: act("goto-start") },
    { id: "end", needed: hasClips, label: "To the end", group: "Playback", icon: ico(ArrowRight01Icon), color: VERB.text, about: about("Go to the end", "goto-end"), run: act("goto-end") },
    { id: "split", needed: hasClips, label: "Split", group: "Edit clips", icon: ico(ScissorIcon), color: VERB.shape, phone: true, desktop: true, about: about("Cut the clip at the playhead", "split"), run: act("split") },
    { id: "splitleft", needed: hasClips, label: "Cut left", group: "Edit clips", icon: ico(AlignLeftIcon), color: VERB.shape, about: about("Split and remove everything before the playhead", "split-left"), run: act("split-left") },
    { id: "splitright", needed: hasClips, label: "Cut right", group: "Edit clips", icon: ico(AlignRightIcon), color: VERB.shape, about: about("Split and remove everything after the playhead", "split-right"), run: act("split-right") },
    { id: "duplicate", needed: picked, label: "Duplicate", group: "Edit clips", icon: ico(Copy01Icon), color: VERB.text, phone: true, desktop: true, about: about("Copy the clip straight after itself", "duplicate-selected"), run: act("duplicate-selected") },
    { id: "copy", needed: picked, label: "Copy", group: "Edit clips", icon: ico(Copy01Icon), color: "#94a3b8", about: about("Copy the picked clips", "copy-selected"), run: act("copy-selected") },
    { id: "paste", needed: canPaste, label: "Paste", group: "Edit clips", icon: ico(ClipboardIcon), color: "#94a3b8", about: about("Paste at the playhead", "paste-copied"), run: act("paste-copied") },
    { id: "audio", needed: picked, label: "Extract audio", group: "Edit clips", icon: ico(Link02Icon), color: VERB.insert, about: "Separate a clip's sound, or put it back", run: act("toggle-source-audio") },
    { id: "mute", needed: picked, label: "Mute", group: "Edit clips", icon: ico(VolumeMute02Icon), color: VERB.highlight, about: about("Mute or unmute the picked clips", "toggle-elements-muted-selected"), run: act("toggle-elements-muted-selected") },
    { id: "hide", needed: picked, label: "Show / hide", group: "Edit clips", icon: ico(ViewIcon), color: VERB.highlight, about: about("Show or hide the picked clips", "toggle-elements-visibility-selected"), run: act("toggle-elements-visibility-selected") },
    { id: "selectall", needed: hasClips, label: "Select all", group: "Edit clips", icon: ico(SquareIcon), color: VERB.select, about: about("Pick every clip", "select-all"), run: act("select-all") },
    { id: "delete", needed: picked, label: "Delete", group: "Edit clips", icon: ico(Delete02Icon), color: VERB.remove, phone: true, desktop: true, about: about("Remove the picked clips", "delete-selected"), run: act("delete-selected") },
    { id: "snapping", needed: hasClips, label: "Snapping", group: "Timeline", icon: ico(MagnetIcon), color: VERB.note, desktop: true, on: snapping, about: about("Clips snap to each other and the playhead", "toggle-snapping"), run: () => toggleSnapping() },
    { id: "ripple", needed: hasClips, label: "Ripple", group: "Timeline", icon: <OcRippleIcon size={20} />, color: VERB.note, on: ripple, about: "Closing a gap moves what follows", run: () => toggleRipple() },
    { id: "bookmark", needed: hasClips, label: "Bookmark", group: "Timeline", icon: ico(Bookmark02Icon), color: VERB.stamp, on: bookmarked, about: about("Mark this moment", "toggle-bookmark"), run: act("toggle-bookmark") },
    { id: "undo", needed: canUndo, label: "Undo", group: "History", icon: ico(Undo02Icon), color: "#94a3b8", phone: true, desktop: true, about: about("Take back the last change", "undo"), run: act("undo") },
    { id: "redo", needed: canRedo, label: "Redo", group: "History", icon: ico(Redo02Icon), color: "#94a3b8", desktop: true, about: about("Put it back", "redo"), run: act("redo") },
    ...(phone ? [{ id: "export", needed: hasClips, label: "Export", group: "Project", icon: ico(PlayIcon), color: VERB.shape, about: "Render the video", run: () => document.querySelector<HTMLElement>("[data-autora-export] button")?.click() } as Tool] : []),
  ];
  for (const t of tools) if (!t.keys) { const m = /\(([^()]+)\)$/.exec(t.about ?? ""); if (m) t.keys = m[1]; }
  return tools;
}
