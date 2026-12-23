"use client";

import { useParams } from "next/navigation";
import {
	ResizablePanelGroup,
	ResizablePanel,
	ResizableHandle,
} from "@/components/ui/resizable";
import { AssetsPanel } from "@/components/editor/panels/assets";
import { PropertiesPanel } from "@/components/editor/panels/properties";
import { Timeline } from "@/timeline/components";
import { PreviewPanel } from "@/preview/components";
import { EditorHeader } from "@/components/editor/editor-header";
import { ExportButton } from "@/components/editor/export-button";
import { EditorProvider } from "@/components/providers/editor-provider";
import { Onboarding } from "@/components/editor/onboarding";
import { MigrationDialog } from "@/project/components/migration-dialog";
import { usePanelStore } from "@/editor/panel-store";
import { usePasteMedia } from "@/media/use-paste-media";
import { MobileGate } from "@/components/editor/mobile-gate";
import { VideoRail, type Sheet } from "../../../../autora/rail";
import { VideoPiece } from "../../../../autora/piece";
import { OPEN_SHEET } from "../../../../autora/features";
import { useEffect, useMemo, useState } from "react";
import { useEditor } from "@/editor/use-editor";
import { ChangelogNotification } from "@/changelog/components/changelog-notification";
import {
	createPreviewOverlayControl,
	isPreviewOverlayVisible,
	mergePreviewOverlaySources,
} from "@/preview/overlays";
import { usePreviewStore } from "@/preview/preview-store";
import { getGuidePreviewOverlaySource } from "@/guides";
import {
	bookmarkNotesPreviewOverlay,
	getBookmarkPreviewOverlaySource,
} from "@/timeline/bookmarks/index";

export default function Editor() {
	const params = useParams();
	const projectId = params.project_id as string;
	const phone = isPhone();
	const piece = isPiece();
	const share = useShare();
	const [sheet, setSheet] = useState<Sheet>(null);
	// The agent opening a panel (video_project panel) opens it here too, where panels show only when asked for.
	useEffect(() => {
		const open = (e: Event) => setSheet((e as CustomEvent<Sheet>).detail ?? "media");
		window.addEventListener(OPEN_SHEET, open);
		return () => window.removeEventListener(OPEN_SHEET, open);
	}, []);

	return (
		<MobileGate>
			<EditorProvider projectId={projectId}>
				{/* Room for the tool bar only where there is one: a piece has none, and is the picture and the timeline to its edges. */}
				<div className={`bg-background ${piece ? "" : "has-rail"} ${phone ? "is-phone" : "is-desk"} flex h-screen w-screen flex-col overflow-hidden`}>
					{/* A piece (MD-4) has no header: what it held is in the piece's menu. */}
					{!phone && !piece && <EditorHeader />}
					<div className="min-h-0 min-w-0 flex-1">
						{phone ? <PhoneLayout sheet={sheet} /> : <EditorLayout docked={piece} sheet={sheet} />}
					</div>
					{/* The tool bar: every tool of the editor, in the one place (a phone pinned above the chat is for looking only). */}
					{!piece && !(phone && share === "picture") && <VideoRail phone={phone} sheet={sheet} setSheet={setSheet} />}
					{/* As a piece every tool is in its menu instead, which the window around this frame draws (src/autora/piece.tsx). */}
					{piece && <VideoPiece phone={phone} sheet={sheet} setSheet={setSheet} />}
					<Onboarding />
					<MigrationDialog />
					<ChangelogNotification />
				</div>
			</EditorProvider>
		</MobileGate>
	);
}

/** Autora's phone window (components/OpenCutWindow.tsx adds ?phone=1): the paired-down editor. */
function isPhone() {
	try {
		return new URLSearchParams(window.location.search).get("phone") === "1";
	} catch {
		return false;
	}
}

/** Autora's board shows the editor as a piece (components/OpenCutWindow.tsx adds ?piece=1): no header, no tool bar. */
function isPiece() {
	try {
		return new URLSearchParams(window.location.search).get("piece") === "1";
	} catch {
		return false;
	}
}

/**
 * How the picture and the timeline share a phone's room: one under the other; side by side where the room is wide and low (the
 * phone on its side); the picture alone in a strip too small to edit in.
 */
type Share = "stacked" | "beside" | "picture";
const shareNow = (): Share => {
	const { innerWidth: w, innerHeight: h } = window;
	if (h < 420 && w > h * 1.8) return h < 160 ? "picture" : "beside";
	return h < 300 ? "picture" : "stacked";
};
function useShare() {
	const [share, setShare] = useState(shareNow);
	useEffect(() => {
		const on = () => setShare(shareNow());
		window.addEventListener("resize", on);
		return () => window.removeEventListener("resize", on);
	}, []);
	return share;
}

/**
 * The editor on a phone: the picture, the timeline and two sheets. Three side-by-side panels and a timeline do not fit
 * a thumb's screen, so the preview takes the width, the timeline sits under it (beside it on a phone on its side), and Media
 * (what to put in) and Edit (the selected clip's properties) come up over the timeline when asked for. The same project, the same panels and
 * the same timeline: only the arrangement is different, and the agent can still do anything from the chat.
 */
function PhoneLayout({ sheet }: { sheet: Sheet }) {
	usePasteMedia();
	const share = useShare();
	const size =
		share === "beside" ? "h-full w-[54%]" : sheet ? "h-[50%]" : "h-[38%] min-h-[160px]";
	const overlayControls = useMemo(() => [], []);
	const noop = () => undefined;

	return (
		<div
			className={`flex size-full gap-1 px-2 pb-2 ${share === "beside" ? "flex-row" : "flex-col"}`}
			data-autora-phone=""
			data-share={share}
		>
			<div className="min-h-0 min-w-0 flex-1">
				<PreviewPanel overlayControls={overlayControls} overlayInstances={[]} onOverlayVisibilityChange={noop} />
			</div>
			{/* Short, the picture is all there is room for; a sheet asked for from the menu still comes up (S-X2). */}
			{(share !== "picture" || sheet) && (
				<>
					{/* Export is a tool of the bar (its button is kept here, unseen, because the render dialog opens beside its button). */}
					<div data-autora-export="" className="pointer-events-none fixed right-2 top-1 size-8 opacity-0" aria-hidden="true">
						<ExportButton />
					</div>
					<div className={`relative shrink-0 ${size}`}>
						{/* Kept mounted behind the sheet, so its zoom and scroll are where they were. */}
						<div className={sheet ? "hidden" : "size-full"}>
							<Timeline />
						</div>
						{sheet && (
							<div className="bg-background size-full overflow-auto rounded-xl border pb-16" data-phone-panel={sheet}>
								{sheet === "media" ? <AssetsPanel /> : <PropertiesPanel />}
							</div>
						)}
					</div>
				</>
			)}
		</div>
	);
}

/**
 * The editor on a desktop. `docked` (a Panacea piece, S-X2): the picture and the timeline only, and the media panel or the
 * picked clip's properties beside the picture only while the menu's entry for it has them open; the old window keeps both.
 */
function EditorLayout({ docked = false, sheet = null }: { docked?: boolean; sheet?: Sheet }) {
	usePasteMedia();
	const { panels, setPanel } = usePanelStore();
	const activeScene = useEditor((editor) =>
		editor.scenes.getActiveSceneOrNull(),
	);
	const currentTime = useEditor((editor) => editor.playback.getCurrentTime());
	const activeGuide = usePreviewStore((state) => state.activeGuide);
	const overlays = usePreviewStore((state) => state.overlays);
	const setOverlayVisibility = usePreviewStore(
		(state) => state.setOverlayVisibility,
	);
	const showBookmarkNotes = isPreviewOverlayVisible({
		overlay: bookmarkNotesPreviewOverlay,
		overlays,
	});

	const overlaySource = useMemo(
		() =>
			mergePreviewOverlaySources({
				sources: [
					getGuidePreviewOverlaySource({
						guideId: activeGuide,
					}),
					activeScene
						? getBookmarkPreviewOverlaySource({
								bookmarks: activeScene.bookmarks,
								time: currentTime,
								isVisible: showBookmarkNotes,
							})
						: {
								definitions: [bookmarkNotesPreviewOverlay],
								instances: [],
							},
				],
			}),
		[activeGuide, activeScene, currentTime, showBookmarkNotes],
	);

	const overlayControls = useMemo(
		() =>
			overlaySource.definitions.map((overlay) =>
				createPreviewOverlayControl({ overlay, overlays }),
			),
		[overlaySource.definitions, overlays],
	);

	return (
		<ResizablePanelGroup
			direction="vertical"
			className="size-full gap-[0.18rem]"
			onLayout={(sizes) => {
				setPanel({
					panel: "mainContent",
					size: sizes[0] ?? panels.mainContent,
				});
				setPanel({
					panel: "timeline",
					size: sizes[1] ?? panels.timeline,
				});
			}}
		>
			<ResizablePanel
				defaultSize={panels.mainContent}
				minSize={30}
				maxSize={85}
				className="min-h-0"
			>
				<ResizablePanelGroup
					direction="horizontal"
					className={`size-full gap-[0.19rem] ${docked ? "" : "px-3"}`}
					onLayout={(sizes) => {
						// Docked, the side panels come and go: their sizes are the old window's, and are left as they are.
						if (docked) return;
						setPanel({ panel: "tools", size: sizes[0] ?? panels.tools });
						setPanel({ panel: "preview", size: sizes[1] ?? panels.preview });
						setPanel({
							panel: "properties",
							size: sizes[2] ?? panels.properties,
						});
					}}
				>
					{(!docked || sheet === "media") && (
						<>
							<ResizablePanel
								id="tools"
								order={1}
								defaultSize={panels.tools}
								minSize={15}
								maxSize={40}
								className="min-w-0"
							>
								<div className="size-full" data-autora-side="media">
									<AssetsPanel />
								</div>
							</ResizablePanel>

							<ResizableHandle withHandle />
						</>
					)}

					<ResizablePanel
						id="preview"
						order={2}
						defaultSize={panels.preview}
						minSize={30}
						className="min-h-0 min-w-0 flex-1"
					>
						<PreviewPanel
							overlayControls={overlayControls}
							overlayInstances={overlaySource.instances}
							onOverlayVisibilityChange={setOverlayVisibility}
						/>
					</ResizablePanel>

					{(!docked || sheet === "edit") && (
						<>
							<ResizableHandle withHandle />

							<ResizablePanel
								id="properties"
								order={3}
								defaultSize={panels.properties}
								minSize={15}
								maxSize={40}
								className="min-w-0"
							>
								<div className="size-full" data-autora-side="edit">
									<PropertiesPanel />
								</div>
							</ResizablePanel>
						</>
					)}
				</ResizablePanelGroup>
			</ResizablePanel>

			<ResizableHandle withHandle />

			<ResizablePanel
				defaultSize={panels.timeline}
				minSize={15}
				maxSize={70}
				className={`min-h-0 ${docked ? "" : "px-3 pb-3"}`}
			>
				<Timeline />
			</ResizablePanel>
		</ResizablePanelGroup>
	);
}
