import EventEmitter from "eventemitter3";

import {
	Output,
	Mp4OutputFormat,
	WebMOutputFormat,
	BufferTarget,
	CanvasSource,
	AudioBufferSource,
	EncodedVideoPacketSource,
	QUALITY_LOW,
	QUALITY_MEDIUM,
	QUALITY_HIGH,
	QUALITY_VERY_HIGH,
} from "mediabunny";
import type { FrameRate } from "opencut-wasm";
import { mediaTimeToSeconds } from "opencut-wasm";
import { TICKS_PER_SECOND } from "@/wasm";
import { frameRateToFloat } from "@/fps/utils";
import type { RootNode } from "./nodes/root-node";
import type { ExportFormat, ExportQuality } from "@/export";
import { CanvasRenderer, restorePreview } from "./canvas-renderer";
import { clipFrames } from "../../../autora/plain/frames";
import { canEncodeVideo, recordVideo } from "../../../autora/plain/record";

type ExportParams = {
	width: number;
	height: number;
	fps: FrameRate;
	format: ExportFormat;
	quality: ExportQuality;
	shouldIncludeAudio?: boolean;
	audioBuffer?: AudioBuffer;
};

const qualityMap = {
	low: QUALITY_LOW,
	medium: QUALITY_MEDIUM,
	high: QUALITY_HIGH,
	very_high: QUALITY_VERY_HIGH,
};

/* Autora: how large a recorded video may be, beside the "high" one. */
const recordedQuality = { low: 0.4, medium: 0.7, high: 1, very_high: 2 };

export type SceneExporterEvents = {
	progress: [progress: number];
	complete: [buffer: ArrayBuffer];
	error: [error: Error];
	cancelled: [];
};

export class SceneExporter extends EventEmitter<SceneExporterEvents> {
	private renderer: CanvasRenderer;
	private format: ExportFormat;
	private quality: ExportQuality;
	private shouldIncludeAudio: boolean;
	private audioBuffer?: AudioBuffer;

	private isCancelled = false;

	constructor({
		width,
		height,
		fps,
		format,
		quality,
		shouldIncludeAudio,
		audioBuffer,
	}: ExportParams) {
		super();
		this.renderer = new CanvasRenderer({
			width,
			height,
			fps,
		});

		this.format = format;
		this.quality = quality;
		this.shouldIncludeAudio = shouldIncludeAudio ?? false;
		this.audioBuffer = audioBuffer;
	}

	cancel(): void {
		this.isCancelled = true;
	}

	async export({
		rootNode,
	}: {
		rootNode: RootNode;
	}): Promise<ArrayBuffer | null> {
		try {
			return await clipFrames.exactly(() => this.write({ rootNode }));
		} finally {
			restorePreview();
		}
	}

	private async write({
		rootNode,
	}: {
		rootNode: RootNode;
	}): Promise<ArrayBuffer | null> {
		const fps = this.renderer.fps;
		const fpsFloat = frameRateToFloat(fps);
		const ticksPerFrame = Math.round(
			(TICKS_PER_SECOND * fps.denominator) / fps.numerator,
		);
		const frameCount = Math.floor(rootNode.duration / ticksPerFrame);

		const outputFormat =
			this.format === "webm" ? new WebMOutputFormat() : new Mp4OutputFormat();

		/* Autora: without an encoder (a plain http address) the pictures are recorded first, and then written as they are. */
		const recorded = canEncodeVideo()
			? null
			: await recordVideo({
					width: this.renderer.width,
					height: this.renderer.height,
					fps: fpsFloat,
					count: frameCount,
					quality: recordedQuality[this.quality],
					webm: this.format === "webm",
					draw: (i, read) =>
						this.renderer.render({
							node: rootNode,
							time: i * ticksPerFrame,
							read,
						}),
					stop: (i) => {
						this.emit("progress", i / frameCount);
						return this.isCancelled;
					},
				});
		if (!canEncodeVideo() && !recorded) {
			this.emit("cancelled");
			return null;
		}

		const output = new Output({
			format: outputFormat,
			target: new BufferTarget(),
		});

		const recordedSource =
			recorded && new EncodedVideoPacketSource(recorded.codec);
		const videoSource =
			recordedSource ??
			new CanvasSource(this.renderer.getOutputCanvas(), {
				codec: this.format === "webm" ? "vp9" : "avc",
				bitrate: qualityMap[this.quality],
			});

		output.addVideoTrack(videoSource, { frameRate: fpsFloat });

		let audioSource: AudioBufferSource | null = null;
		if (this.shouldIncludeAudio && this.audioBuffer) {
			/* Autora: an MP4's sound is AAC, which every player reads. A browser that cannot write it (any at a plain http
			   address, Firefox, Chrome on Linux, Safari before 26) is given an encoder; it used to be Opus there, which
			   QuickTime does not play, or nothing at all. */
			const audioCodec = this.format === "webm" ? "opus" : "aac";
			await soundEncoder({ codec: audioCodec, buffer: this.audioBuffer });

			audioSource = new AudioBufferSource({
				codec: audioCodec,
				bitrate: qualityMap[this.quality],
			});
			output.addAudioTrack(audioSource);
		}

		await output.start();

		if (audioSource && this.audioBuffer) {
			await audioSource.add(this.audioBuffer);
			audioSource.close();
		}

		for (const packet of recorded?.packets ?? []) {
			await recordedSource?.add(packet, { decoderConfig: recorded?.config });
		}

		for (let i = 0; i < frameCount && videoSource instanceof CanvasSource; i++) {
			if (this.isCancelled) {
				await output.cancel();
				this.emit("cancelled");
				return null;
			}

			const timeTicks = i * ticksPerFrame;
			const timeSeconds = mediaTimeToSeconds({ time: timeTicks });
			let added: Promise<void> | undefined;
			await this.renderer.render({
				node: rootNode,
				time: timeTicks,
				read: () => {
					added = videoSource.add(timeSeconds, 1 / fpsFloat);
				},
			});
			await added;

			this.emit("progress", i / frameCount);
		}

		if (this.isCancelled) {
			await output.cancel();
			this.emit("cancelled");
			return null;
		}

		videoSource.close();
		await output.finalize();
		this.emit("progress", 1);

		const buffer = output.target.buffer;
		if (!buffer) {
			this.emit("error", new Error("Failed to export video"));
			return null;
		}

		this.emit("complete", buffer);
		return buffer;
	}
}

/** Autora: makes sure the sound can be written, or says what to do instead. */
async function soundEncoder({
	codec,
	buffer,
}: {
	codec: "aac" | "opus";
	buffer: AudioBuffer;
}): Promise<void> {
	if (typeof AudioEncoder !== "undefined") {
		const { supported } = await AudioEncoder.isConfigSupported({
			codec: codec === "aac" ? "mp4a.40.2" : "opus",
			sampleRate: buffer.sampleRate,
			numberOfChannels: buffer.numberOfChannels,
			bitrate: 192000,
		});
		if (supported) return;
	}
	if (codec === "opus") {
		throw new Error(
			"This browser cannot write the sound of a WebM here. Export it as MP4.",
		);
	}
	const { registerAacEncoder } = await import("@mediabunny/aac-encoder");
	if (!aacReady) registerAacEncoder();
	aacReady = true;
}

let aacReady = false;
