import type { FontAtlas } from "@/fonts/types";
import { SYSTEM_FONTS } from "@/fonts/system-fonts";

/* Autora's copy of this file. The original asked Google Fonts for a stylesheet from this page, which the page may not do
   (it reaches nothing but Autora), so every typeface but the few a computer has fell back to the default. They come from
   Autora now, which fetches one the first time it is picked and keeps it (server/fonts.ts). */
const FONTS = "/autora-fonts";
const FONT_ATLAS_PATH = "/fonts/font-atlas.json";
const FONT_CHUNK_PATH_PREFIX = "/fonts/font-chunk-";
/** A weight, and an i for italic: the atlas's own names. The first is the one a family cannot be without. */
const STYLES = ["400", "700", "400i", "700i"];
/** How long a project waits for its typefaces before it opens without them. */
const OPEN_WAIT_MS = 6000;

const loads = new Map<string, Promise<void>>();

let cachedAtlas: FontAtlas | null = null;
let atlasFetchPromise: Promise<FontAtlas | null> | null = null;

export function getCachedFontAtlas(): FontAtlas | null {
	return cachedAtlas;
}

export function clearFontAtlasCache(): void {
	cachedAtlas = null;
	atlasFetchPromise = null;
	loads.clear();
}

export function loadFontAtlas(): Promise<FontAtlas | null> {
	if (cachedAtlas) return Promise.resolve(cachedAtlas);
	if (atlasFetchPromise) return atlasFetchPromise;

	atlasFetchPromise = fetch(FONT_ATLAS_PATH)
		.then(async (response) => {
			if (!response.ok) return null;
			const data: FontAtlas = await response.json();
			cachedAtlas = data;
			preloadChunkImages({ atlas: data });
			return data;
		})
		.catch(() => null);

	return atlasFetchPromise;
}

function preloadChunkImages({ atlas }: { atlas: FontAtlas }): void {
	const maxChunk = Math.max(
		...Object.values(atlas.fonts).map((entry) => entry.ch),
	);
	for (let i = 0; i <= maxChunk; i++) {
		// hint browser to preload chunk images without blocking
		const img = new Image();
		img.src = `${FONT_CHUNK_PATH_PREFIX}${i}.avif`;
	}
}

async function fetchFamily(family: string): Promise<void> {
	const atlas = await loadFontAtlas();
	const has = atlas?.fonts[family]?.s;
	if (atlas && !has) {
		throw new Error(
			`There is no typeface called ${family}. Any family on Google Fonts can be used, by its exact name.`,
		);
	}
	const faces = await Promise.allSettled(
		STYLES.filter((style, i) => i === 0 || has?.includes(style)).map(
			async (style) => {
				const face = new FontFace(
					family,
					`url("${FONTS}/${encodeURIComponent(family)}/${style}.ttf")`,
					{
						weight: style.slice(0, 3),
						style: style.endsWith("i") ? "italic" : "normal",
					},
				);
				document.fonts.add(await face.load());
			},
		),
	);
	if (faces[0].status === "rejected") {
		throw new Error(
			`${family} could not be fetched. Is Autora's computer online?`,
		);
	}
}

/** The typeface, ready to draw with. Rejects with a sentence for the person when it cannot be had. */
export function loadFullFont({ family }: { family: string }): Promise<void> {
	if (SYSTEM_FONTS.has(family)) return Promise.resolve();
	const going = loads.get(family);
	if (going) return going;
	const load = fetchFamily(family);
	loads.set(family, load);
	load.catch(() => loads.delete(family));
	return load;
}

/** The typefaces a project is written in. One that cannot be had never keeps the project from opening. */
export async function loadFonts({
	families,
}: {
	families: string[];
}): Promise<void> {
	await Promise.race([
		Promise.allSettled(families.map((family) => loadFullFont({ family }))),
		new Promise((resolve) => setTimeout(resolve, OPEN_WAIT_MS)),
	]);
}
