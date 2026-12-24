import { store } from "../../../autora/bridge";
import type { TranscriptionLanguage, TranscriptionSegment } from "@/transcription/types";

/**
 * OpenCut transcribes in the browser with a speech model it downloads from Hugging Face, which this page may not reach. Autora has a
 * listening service of its own, the one the microphone uses, when the person has given it a key (server/dictation.ts): the sound of
 * the timeline goes there, through the window, when they ask for captions. Without a key there are none to be had, and the panel does
 * not offer them.
 */
class TranscriptionService {
	async available(): Promise<boolean> {
		const said = await store<{ available?: boolean } | null>({ op: "captions", ns: "" }).catch(() => null);
		return said?.available === true;
	}

	/** One segment a caption, as they are to be read. */
	async transcribe({ audio, language }: { audio: Blob; language: TranscriptionLanguage }): Promise<TranscriptionSegment[]> {
		const said = await store<{ captions?: TranscriptionSegment[]; error?: { message?: string } }>({ op: "captions", ns: "", ...(language === "auto" ? {} : { key: language }), value: audio });
		if (!said.captions) throw new Error(said.error?.message ?? "The sound could not be listened to.");
		return said.captions;
	}
}

export const transcriptionService = new TranscriptionService();
