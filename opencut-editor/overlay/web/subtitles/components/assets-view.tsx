import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { extractTimelineAudio } from "@/media/mediabunny";
import { decodeAudioToFloat32 } from "@/media/audio";
import { useEditor } from "@/editor/use-editor";
import { transcriptionService } from "@/services/transcription/service";
import { insertCaptionChunksAsTextTrack } from "@/subtitles/insert";
import { parseSubtitleFile } from "@/subtitles/parse";
import { DEFAULT_TRANSCRIPTION_SAMPLE_RATE } from "@/transcription/audio";
import { TRANSCRIPTION_LANGUAGES } from "@/transcription/supported-languages";
import type { CaptionChunk, TranscriptionLanguage } from "@/transcription/types";

/* Autora's copy of this file. The original's "Generate transcript" needs a speech model from the internet that this page may not
   fetch, so it never worked here. Now it is there when Autora can listen (services/transcription/service.ts), says where the sound
   goes, and a subtitle file can be brought in either way. */

/** Speech as a small file: one channel, 16 bits, at the rate it was brought to. */
function wav(samples: Float32Array, rate: number): Blob {
	const head = new DataView(new ArrayBuffer(44)), pcm = new Int16Array(samples.length);
	for (let i = 0; i < samples.length; i++) pcm[i] = Math.max(-1, Math.min(1, samples[i])) * 32767;
	const text = (at: number, s: string) => { for (let i = 0; i < s.length; i++) head.setUint8(at + i, s.charCodeAt(i)); };
	text(0, "RIFF"); head.setUint32(4, 36 + pcm.byteLength, true); text(8, "WAVEfmt "); head.setUint32(16, 16, true);
	head.setUint16(20, 1, true); head.setUint16(22, 1, true); head.setUint32(24, rate, true); head.setUint32(28, rate * 2, true);
	head.setUint16(32, 2, true); head.setUint16(34, 16, true); text(36, "data"); head.setUint32(40, pcm.byteLength, true);
	return new Blob([head, pcm], { type: "audio/wav" });
}

const many = (n: number) => `${n} caption${n === 1 ? "" : "s"}`;

export function Captions() {
	const editor = useEditor();
	const [listens, setListens] = useState<boolean | null>(null);
	useEffect(() => { let here = true; void transcriptionService.available().then((yes) => { if (here) setListens(yes); }); return () => { here = false; }; }, []);
	const [language, setLanguage] = useState<TranscriptionLanguage>("auto");
	const [doing, setDoing] = useState<string | null>(null);
	const [said, setSaid] = useState<string | null>(null);
	const picker = useRef<HTMLInputElement>(null);

	/** `make` gives the captions, and anything to say with them; they go on a track of their own, over the picture. */
	const put = async (doingWhat: string, make: () => Promise<{ captions: CaptionChunk[]; also?: string }>) => {
		setSaid(null);
		setDoing(doingWhat);
		try {
			const { captions, also } = await make();
			setSaid(insertCaptionChunksAsTextTrack({ editor, captions }) === null ? "There are no words in it." : [`${many(captions.length)} on the timeline.`, also].filter(Boolean).join(" "));
		} catch (err) {
			setSaid(err instanceof Error ? err.message : String(err));
		} finally {
			setDoing(null);
		}
	};

	const listen = () => put("Taking the sound…", async () => {
		const sound = await extractTimelineAudio({ tracks: editor.scenes.getActiveScene().tracks, mediaAssets: editor.media.getAssets(), totalDuration: editor.timeline.getTotalDuration() });
		const { samples } = await decodeAudioToFloat32({ audioBlob: sound, sampleRate: DEFAULT_TRANSCRIPTION_SAMPLE_RATE });
		setDoing("Listening…");
		const segments = await transcriptionService.transcribe({ audio: wav(samples, DEFAULT_TRANSCRIPTION_SAMPLE_RATE), language });
		// Each stays long enough to be read, but never into the next one.
		return { captions: segments.map((s, i) => ({ text: s.text, startTime: s.start, duration: Math.max(0.1, Math.min(Math.max(s.end - s.start, 0.8), (segments[i + 1]?.start ?? Infinity) - s.start)) })) };
	});
	const read = (file: File) => put("Reading the file…", async () => {
		const { captions, skippedCueCount } = parseSubtitleFile({ fileName: file.name, input: await file.text() });
		return { captions, also: skippedCueCount ? `${skippedCueCount} could not be read.` : undefined };
	});

	return (
		<div className="scrollbar-thin flex h-full flex-col gap-3 overflow-y-auto p-3">
			{listens && (
				<>
					<Select value={language} onValueChange={(v) => setLanguage(v as TranscriptionLanguage)}>
						<SelectTrigger aria-label="Language spoken"><SelectValue /></SelectTrigger>
						<SelectContent>
							<SelectItem value="auto">Any language</SelectItem>
							{TRANSCRIPTION_LANGUAGES.map((l) => <SelectItem key={l.code} value={l.code}>{l.name}</SelectItem>)}
						</SelectContent>
					</Select>
					<Button type="button" disabled={doing !== null} onClick={() => void listen()}>Make captions from the sound</Button>
					<p className="text-muted-foreground text-xs">The video's sound is sent to Deepgram, which writes down what is said.</p>
				</>
			)}
			<input ref={picker} type="file" accept=".srt,.ass" className="hidden" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) void read(file); }} />
			<Button type="button" variant="outline" disabled={doing !== null} onClick={() => picker.current?.click()}>Open a subtitle file…</Button>
			{listens === false && <p className="text-muted-foreground text-xs">With a Deepgram key in Settings, captions can be made from the video's sound.</p>}
			{doing ? <p className="flex items-center gap-2 text-sm" role="status"><Spinner />{doing}</p> : said && <p className="text-sm" role="status">{said}</p>}
		</div>
	);
}
