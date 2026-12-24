import { toast } from "sonner";

export interface MediaUploadToastResult {
	uploadedCount: number;
	assetNames?: string[];
}

/** How long adding a file may take before it is said: a small one is in the Media panel by then, which says enough (S-W5). */
const LONG = 800;

/**
 * Adding files to the project. OpenCut announced every one of them, also when none was added ("No media assets were uploaded",
 * "clip.mp4 has been uploaded"); here only a long one is said, while it lasts. What went wrong with a file is said where it goes
 * wrong (media/processing.ts, core/managers/media-manager.ts; the marks in vite.config.ts).
 */
export async function showMediaUploadToast<T extends MediaUploadToastResult>({
	filesCount,
	promise,
}: {
	filesCount: number;
	promise: Promise<T> | (() => Promise<T>);
}): Promise<T> {
	let shown: string | number | undefined;
	const timer = window.setTimeout(() => { shown = toast.loading(filesCount === 1 ? "Adding the file…" : `Adding ${filesCount} files…`); }, LONG);
	try {
		return await (typeof promise === "function" ? promise() : promise);
	} catch (error) {
		toast.error(filesCount === 1 ? "The file was not added" : "Not every file was added", { description: error instanceof Error ? error.message : undefined });
		throw error;
	} finally {
		window.clearTimeout(timer);
		if (shown !== undefined) toast.dismiss(shown);
	}
}
