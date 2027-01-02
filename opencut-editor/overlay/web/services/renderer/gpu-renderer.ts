import {
	applyEffectPasses,
	applyMaskFeather as applyMaskFeatherWasm,
	initializeGpu,
} from "opencut-wasm";
import type { EffectPass, EffectUniformValue } from "@/effects/types";
import { ADJUST_PASS, type Grade } from "../../../autora/adjust";
import { drawGraded } from "../../../autora/plain/grade";

/** The engine that draws the picture is up, with WebGPU or with WebGL. */
let gpuAvailable = false;
let initPromise: Promise<void> | null = null;

/* Autora: everything in the picture is drawn by this engine, so nothing may be drawn before it is up: asked too soon it throws, and the
   whole editor went blank. It asks for a WebGPU adapter first and takes WebGL when there is none; on some machines (a mini PC with no
   graphics card) that request never answers and the engine never comes up. So the adapter is asked for here first, and one that has not
   answered in a few seconds is taken away: the engine then starts on WebGL. */
const ANSWER_MS = 6000;
/* A machine that did not answer once is remembered, in the preferences Autora keeps for the editor, and starts on WebGL at once. It is
   still asked, and forgotten again when it answers. */
const NO_GPU = "autora-no-gpu";
const remembered = (): boolean => {
	try {
		return localStorage.getItem(NO_GPU) === "1";
	} catch {
		return false;
	}
};
const remember = (none: boolean) => {
	try {
		if (none) localStorage.setItem(NO_GPU, "1");
		else localStorage.removeItem(NO_GPU);
	} catch {
		/* not kept: it waits again next time */
	}
};

/** Whether the adapter request answers at all; what it answers is the engine's to deal with. */
async function answers(): Promise<boolean> {
	const { gpu } = navigator as { gpu?: { requestAdapter(): Promise<unknown> } };
	if (!gpu) return true; // Nothing to ask: a plain http page, or a browser without WebGPU.
	const asked = gpu.requestAdapter().then(
		() => {
			remember(false);
			return true;
		},
		() => true,
	);
	if (remembered()) return false;
	return Promise.race([
		asked,
		new Promise<boolean>((resolve) =>
			setTimeout(() => resolve(false), ANSWER_MS),
		),
	]);
}

async function start(): Promise<void> {
	if (!(await answers())) {
		remember(true);
		Object.defineProperty(navigator, "gpu", {
			configurable: true,
			value: undefined,
		});
	}
	try {
		await initializeGpu();
		gpuAvailable = true;
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		console.warn(`GPU renderer unavailable: ${message}`);
	}
}

export function initializeGpuRenderer(): Promise<void> {
	initPromise ??= start();
	return initPromise;
}

export function isGpuAvailable(): boolean {
	return gpuAvailable;
}

export const gpuRenderer = {
	applyEffect({
		source,
		width,
		height,
		passes,
	}: {
		source: OffscreenCanvas;
		width: number;
		height: number;
		passes: EffectPass[];
	}): OffscreenCanvas {
		if (passes.length === 0 || !gpuAvailable) {
			return source;
		}

		/* Autora: light and colour are not the engine's to draw (src/autora/adjust.ts). */
		const grades = passes.filter((pass) => pass.shader === ADJUST_PASS);
		let from = source;
		if (grades.length > 0) {
			from = new OffscreenCanvas(width, height);
			drawGraded(
				from,
				source,
				grades.map((pass) => pass.uniforms as unknown as Grade),
			);
		}
		const rest = passes.filter((pass) => pass.shader !== ADJUST_PASS);
		if (rest.length === 0) return from;

		return applyEffectPasses({
			source: from,
			width,
			height,
			passes: serializeEffectPasses(rest),
		});
	},

	applyMaskFeather({
		maskCanvas,
		width,
		height,
		feather,
	}: {
		maskCanvas: OffscreenCanvas;
		width: number;
		height: number;
		feather: number;
	}): OffscreenCanvas {
		if (!gpuAvailable) {
			return maskCanvas;
		}

		return applyMaskFeatherWasm({
			mask: maskCanvas,
			width,
			height,
			feather,
		});
	},
};

function serializeEffectPasses(passes: EffectPass[]) {
	return passes.map((pass) => ({
		shader: pass.shader,
		uniforms: Object.entries(pass.uniforms).map(([name, value]) => ({
			name,
			value: normalizeUniformValue(value),
		})),
	}));
}

function normalizeUniformValue(value: EffectUniformValue): number[] {
	return typeof value === "number" ? [value] : value;
}
