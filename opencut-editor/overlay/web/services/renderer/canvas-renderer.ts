import type { FrameRate } from "opencut-wasm";
import type { AnyBaseNode } from "./nodes/base-node";
import { createCanvasSurface } from "./canvas-utils";
import { buildFrameDescriptor } from "./compositor/frame-descriptor";
import { wasmCompositor } from "./compositor/wasm-compositor";
import { resolveRenderTree } from "./resolve";
import { dress, drawSteps, type Dressed } from "../../../autora/plain/dress";
import { pictureIn } from "../../../autora/plain/pictures";
import {
	measureSpanAsync,
	measureSpanSync,
	onRenderPerfFrameComplete,
} from "@/diagnostics/render-perf";

/* Autora: every renderer here draws on one canvas, and that canvas is the preview the person sees. So each drawing is done
   whole before the next is begun, whoever wants it (a picture taken while the preview drew could come out as the preview's);
   what is wanted of it is copied out before anything else is drawn (`read`); and the preview is given its own picture back
   after a picture was taken or a video exported, which used to leave theirs on it. */
let line: Promise<unknown> = Promise.resolve();
const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
	const next = line.then(work);
	line = next.catch(() => undefined);
	return next;
};
type Built = Dressed;
/** `pictures`: what each texture held then, since its canvas may be drawn on again. */
type Drawn = Built & { pictures: object[] };
const picturesOf = ({ textures }: Built): object[] =>
	textures.map((t) => (t.kind === "external" ? pictureIn(t.source) : t));
/** What the preview shows: who drew it, what of, and what the compositor was given. */
let onScreen: {
	by: CanvasRenderer;
	node: AnyBaseNode;
	time: number;
	drawn: Drawn;
} | null = null;

/** Puts the preview's own picture back on it. */
export function restorePreview(): void {
	if (!onScreen) return;
	void inTurn(async () => {
		if (onScreen) onScreen.drawn = await onScreen.by.draw(onScreen);
	}).catch((error) => console.warn("The preview was not drawn again:", error));
}

export type CanvasRendererParams = {
	width: number;
	height: number;
	fps: FrameRate;
};

export class CanvasRenderer {
	canvas: OffscreenCanvas;
	context: OffscreenCanvasRenderingContext2D;
	width: number;
	height: number;
	fps: FrameRate;

	constructor({ width, height, fps }: CanvasRendererParams) {
		this.width = width;
		this.height = height;
		this.fps = fps;

		const surface = createCanvasSurface({ width, height });
		this.canvas = surface.canvas;
		this.context = surface.context;
	}

	getOutputCanvas(): HTMLCanvasElement {
		wasmCompositor.ensureInitialized({
			width: this.width,
			height: this.height,
		});
		return wasmCompositor.getCanvas();
	}

	setSize({ width, height }: { width: number; height: number }) {
		this.width = width;
		this.height = height;

		const surface = createCanvasSurface({ width, height });
		this.canvas = surface.canvas;
		this.context = surface.context;
	}

	/** Draws, for the preview; or, with `read`, for whoever reads the canvas in it before it is drawn over. */
	async render({
		node,
		time,
		read,
	}: {
		node: AnyBaseNode;
		time: number;
		read?: (canvas: HTMLCanvasElement) => void;
	}) {
		await inTurn(async () => {
			const drawn = await this.draw({ node, time });
			if (read) read(wasmCompositor.getCanvas());
			else onScreen = { by: this, node, time, drawn };
		});
	}

	async draw({
		node,
		time,
	}: {
		node: AnyBaseNode;
		time: number;
	}): Promise<Drawn> {
		await measureSpanAsync({
			name: "resolve",
			fn: () => resolveRenderTree({ node, renderer: this, time }),
		});
		/* Autora: with its transitions, and its light and colour. */
		const built = dress(
			await measureSpanAsync({
				name: "buildFrame",
				fn: () => buildFrameDescriptor({ node, renderer: this }),
			}),
			node,
			time,
		);
		this.put(built);
		return { ...built, pictures: picturesOf(built) };
	}

	/** The same again, at once, if everything in it is still what it was. */
	private again(drawn: Drawn) {
		const now = picturesOf(drawn);
		if (now.every((picture, i) => picture === drawn.pictures[i]))
			this.put(drawn);
	}

	/** Has the compositor draw what was built for it, at once. */
	private put(built: Built) {
		wasmCompositor.ensureInitialized({
			width: this.width,
			height: this.height,
		});
		measureSpanSync({
			name: "renderFrame",
			fn: () => drawSteps(built, wasmCompositor),
		});
	}

	async renderToCanvas({
		node,
		time,
		targetCanvas,
	}: {
		node: AnyBaseNode;
		time: number;
		targetCanvas: HTMLCanvasElement;
	}) {
		const ctx = targetCanvas.getContext("2d");
		if (!ctx) {
			throw new Error("Failed to get target canvas context");
		}

		await this.render({
			node,
			time,
			read: (canvas) => {
				measureSpanSync({
					name: "drawImage",
					fn: () =>
						ctx.drawImage(
							canvas,
							0,
							0,
							targetCanvas.width,
							targetCanvas.height,
						),
				});
				// Within the same moment, so the other picture is never seen on the preview; and again in full, in its turn.
				onScreen?.by.again(onScreen.drawn);
			},
		});
		restorePreview();
		onRenderPerfFrameComplete();
	}
}
