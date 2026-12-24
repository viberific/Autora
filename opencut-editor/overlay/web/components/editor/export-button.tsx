"use client";

import { useState } from "react";
import { TransitionTopIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { RadioGroup } from "radix-ui";
import { Switch } from "@/components/ui/switch";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/utils/ui";
import {
	getExportMimeType,
	getExportFileExtension,
	downloadBuffer,
} from "@/export";
import { Check, Copy, Download, RotateCcw } from "lucide-react";
import {
	EXPORT_FORMAT_VALUES,
	EXPORT_QUALITY_VALUES,
	type ExportFormat,
	type ExportQuality,
} from "@/export";
import { useEditor } from "@/editor/use-editor";
import { DEFAULT_EXPORT_OPTIONS } from "@/export/defaults";

function isExportFormat(value: string): value is ExportFormat {
	return EXPORT_FORMAT_VALUES.some((formatValue) => formatValue === value);
}

function isExportQuality(value: string): value is ExportQuality {
	return EXPORT_QUALITY_VALUES.some((qualityValue) => qualityValue === value);
}

type Option = readonly [value: string, label: string, about: string];
const FORMATS: readonly Option[] = [["mp4", "MP4", "Plays everywhere"], ["webm", "WebM", "A smaller file, for the web"]];
const QUALITIES: readonly Option[] = [["low", "Low", "The smallest file"], ["medium", "Medium", "A smaller file"], ["high", "High", "Right for most videos"], ["very_high", "Highest", "The largest file"]];

/** One choice, all of it in sight: its options in a row, and what the one picked means. */
function Choice({ label, value, options, onPick }: { label: string; value: string; options: readonly Option[]; onPick: (value: string) => void }) {
	return (
		<div className="flex flex-col gap-1.5">
			<div className="flex items-baseline justify-between gap-2">
				<Label>{label}</Label>
				<span className="text-muted-foreground text-xs">{options.find(([id]) => id === value)?.[2]}</span>
			</div>
			<RadioGroup.Root value={value} onValueChange={onPick} aria-label={label} className="bg-muted/60 flex gap-0.5 rounded-md p-0.5">
				{options.map(([id, name]) => (
					<RadioGroup.Item
						key={id}
						value={id}
						className="text-muted-foreground hover:text-foreground data-[state=checked]:bg-background data-[state=checked]:text-foreground focus-visible:ring-ring flex-1 cursor-pointer rounded-sm px-2 py-1.5 text-xs font-medium outline-hidden focus-visible:ring-2 data-[state=checked]:shadow-xs"
					>
						{name}
					</RadioGroup.Item>
				))}
			</RadioGroup.Root>
		</div>
	);
}

export function ExportButton() {
	const [isExportPopoverOpen, setIsExportPopoverOpen] = useState(false);
	const editor = useEditor();
	const activeProject = useEditor((e) => e.project.getActiveOrNull());
	const hasProject = !!activeProject;

	const handlePopoverOpenChange = ({ open }: { open: boolean }) => {
		if (!open) {
			editor.project.cancelExport();
			editor.project.clearExportState();
		}
		setIsExportPopoverOpen(open);
	};

	return (
		<Popover
			open={isExportPopoverOpen}
			onOpenChange={(open) => handlePopoverOpenChange({ open })}
		>
			<PopoverTrigger asChild>
				<button
					type="button"
					className={cn(
						"flex items-center gap-1.5 rounded-md bg-[#38BDF8] px-[0.12rem] py-[0.12rem] text-white",
						hasProject ? "cursor-pointer" : "cursor-not-allowed opacity-50",
					)}
					onClick={hasProject ? () => setIsExportPopoverOpen(true) : undefined}
					disabled={!hasProject}
					onKeyDown={(event) => {
						if (hasProject && (event.key === "Enter" || event.key === " ")) {
							event.preventDefault();
							setIsExportPopoverOpen(true);
						}
					}}
				>
					<div className="relative flex items-center gap-1.5 rounded-[0.6rem] bg-linear-270 from-[#2567EC] to-[#37B6F7] px-4 py-1 shadow-[0_1px_3px_0px_rgba(0,0,0,0.65)]">
						<HugeiconsIcon icon={TransitionTopIcon} className="z-50 size-3.5" />
						<span className="z-50 text-[0.875rem]">Export</span>
						<div className="absolute top-0 left-0 z-10 flex size-full items-center justify-center rounded-[0.6rem] bg-linear-to-t from-white/0 to-white/50">
							<div className="absolute top-[0.08rem] z-50 h-[calc(100%-2px)] w-[calc(100%-2px)] rounded-[0.6rem] bg-linear-270 from-[#2567EC] to-[#37B6F7]"></div>
						</div>
					</div>
				</button>
			</PopoverTrigger>
			{hasProject && <ExportPopover onOpenChange={setIsExportPopoverOpen} />}
		</Popover>
	);
}

function ExportPopover({
	onOpenChange,
}: {
	onOpenChange: (open: boolean) => void;
}) {
	const editor = useEditor();
	const activeProject = useEditor((e) => e.project.getActive());
	const exportState = useEditor((e) => e.project.getExportState());
	const { isExporting, progress, result: exportResult } = exportState;
	const [format, setFormat] = useState<ExportFormat>(
		DEFAULT_EXPORT_OPTIONS.format,
	);
	const [quality, setQuality] = useState<ExportQuality>(
		DEFAULT_EXPORT_OPTIONS.quality,
	);
	const [shouldIncludeAudio, setShouldIncludeAudio] = useState<boolean>(
		DEFAULT_EXPORT_OPTIONS.includeAudio ?? true,
	);

	const handleExport = async () => {
		if (!activeProject) return;

		const result = await editor.project.export({
			options: {
				format,
				quality,
				fps: activeProject.settings.fps,
				includeAudio: shouldIncludeAudio,
			},
		});

		if (result.cancelled) {
			editor.project.clearExportState();
			return;
		}

		if (result.success && result.buffer) {
			downloadBuffer({
				buffer: result.buffer,
				filename: `${activeProject.metadata.name}${getExportFileExtension({ format })}`,
				mimeType: getExportMimeType({ format }),
			});

			editor.project.clearExportState();
			onOpenChange(false);
		}
	};

	const handleCancel = () => {
		editor.project.cancelExport();
	};

	return (
		<PopoverContent className="bg-background mr-4 flex w-80 flex-col p-0">
			{exportResult && !exportResult.success ? (
				<ExportError
					error={exportResult.error || "It stopped without saying why."}
					onRetry={handleExport}
				/>
			) : (
				<>
					<div className="border-b p-3">
						<h3 className="font-medium text-sm">{isExporting ? "Exporting the video" : "Export video"}</h3>
					</div>

					<div className="flex flex-col gap-4">
						{!isExporting && (
							<div className="flex flex-col gap-4 p-3">
								{/* Autora: every choice in sight, with what it means, and a choice only where there is one. The sound of a WebM cannot be written at a plain http address. */}
								{typeof AudioEncoder !== "undefined" && (
									<Choice label="Format" value={format} options={FORMATS} onPick={(value) => isExportFormat(value) && setFormat(value)} />
								)}
								<Choice label="Quality" value={quality} options={QUALITIES} onPick={(value) => isExportQuality(value) && setQuality(value)} />
								<div className="flex items-center justify-between">
									<Label htmlFor="include-audio">Sound</Label>
									<Switch id="include-audio" checked={shouldIncludeAudio} onCheckedChange={setShouldIncludeAudio} />
								</div>
								<Button onClick={handleExport} className="w-full gap-2">
									<Download className="size-4" />
									Export
								</Button>
							</div>
						)}

						{isExporting && (
							<div className="space-y-4 p-3">
								<div className="flex flex-col gap-2">
									<p className="text-muted-foreground text-sm">{Math.round(progress * 100)}%</p>
									<Progress value={progress * 100} className="w-full" />
								</div>

								<Button
									variant="outline"
									className="w-full rounded-md"
									onClick={handleCancel}
								>
									Cancel
								</Button>
							</div>
						)}
					</div>
				</>
			)}
		</PopoverContent>
	);
}

function ExportError({
	error,
	onRetry,
}: {
	error: string;
	onRetry: () => void;
}) {
	const [copied, setCopied] = useState(false);

	const handleCopy = async () => {
		await navigator.clipboard.writeText(error);
		setCopied(true);
		setTimeout(() => setCopied(false), 1000);
	};

	return (
		<div className="space-y-4 p-3">
			<div className="flex flex-col gap-1.5">
				<p className="text-destructive text-sm font-medium">The video could not be exported</p>
				<p className="text-muted-foreground text-xs">{error}</p>
			</div>

			<div className="flex gap-2">
				{/* Autora: a page at a plain http address has no clipboard. */}
				{navigator.clipboard && (
					<Button
						variant="outline"
						size="sm"
						className="h-8 flex-1 text-xs"
						onClick={handleCopy}
					>
						{copied ? <Check className="text-constructive" /> : <Copy />}
						Copy
					</Button>
				)}
				<Button
					variant="outline"
					size="sm"
					className="h-8 flex-1 text-xs"
					onClick={onRetry}
				>
					<RotateCcw />
					Try again
				</Button>
			</div>
		</div>
	);
}
