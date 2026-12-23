/**
 * Encoding a video where the browser has no VideoEncoder: at a plain http address.
 *
 * What it does have there is MediaRecorder, which records a canvas as it changes. The pictures of the export are put on
 * one, no faster than they would play, and recorded; what was recorded is then read back as encoded pictures, and each is
 * given the moment it has in the video instead of the moment it was recorded at. So the export takes as long as the video
 * lasts, or longer, and no picture is out of place.
 */
import { ALL_FORMATS, BlobSource, EncodedPacketSink, Input, type EncodedPacket, type VideoCodec } from "mediabunny-itself";
import { placed } from "./placed";

export const canEncodeVideo = (): boolean => typeof VideoEncoder !== "undefined";

export interface Recorded { codec: VideoCodec; config: VideoDecoderConfig; packets: EncodedPacket[] }

interface Job {
  width: number;
  height: number;
  fps: number;
  count: number;
  /** 0.5 (small) to 2 (large). */
  quality: number;
  webm: boolean;
  /** Draws picture `i`, and hands it to `read`, which copies it. */
  draw: (i: number, read: (picture: CanvasImageSource) => void) => Promise<void>;
  /** Called after each picture; true stops the recording. */
  stop: (i: number) => boolean;
}

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function kind({ width, height, webm }: Job): string | undefined {
  const level = width * height > 1920 * 1088 ? "33" : "28";
  const vp = ["video/webm;codecs=vp9", "video/webm;codecs=vp8"];
  const all = webm ? vp : [`video/mp4;codecs=avc1.6400${level}`, "video/webm;codecs=avc1", ...vp, "video/mp4"];
  return typeof MediaRecorder === "undefined" ? undefined : all.find((t) => MediaRecorder.isTypeSupported(t));
}

/** Records the pictures; null when it was stopped. */
export async function recordVideo(job: Job): Promise<Recorded | null> {
  const { width, height, fps, count } = job;
  const mimeType = kind(job);
  if (!mimeType) throw new Error("This browser cannot write a video at an http:// address. Open Autora at its https:// address and export again.");
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { alpha: false });
  // The picture being made; the one above is only ever changed at the moment it is recorded.
  const next = new OffscreenCanvas(width, height).getContext("2d", { alpha: false });
  if (!ctx || !next) throw new Error("The pictures of the video could not be drawn");
  const track = canvas.captureStream(0).getVideoTracks()[0] as CanvasCaptureMediaStreamTrack;
  const recorder = new MediaRecorder(new MediaStream([track]), {
    mimeType,
    // About what the library gives each quality: 6 Mbit/s for a high 1280 x 720 at 30 pictures a second.
    videoBitsPerSecond: Math.round(Math.max(200_000, width * height * Math.min(60, fps) * 0.11 * job.quality)),
    videoKeyFrameIntervalDuration: 2000,
  } as MediaRecorderOptions);
  const parts: Blob[] = [];
  let failed: Error | null = null;
  recorder.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
  recorder.onerror = () => { failed = new Error("The browser stopped writing the video"); };
  const stopped = new Promise<void>((resolve) => { recorder.onstop = () => resolve(); });
  recorder.start(1000);

  const drawn: number[] = [];
  let cancelled = false;
  try {
    for (let i = 0; i < count && !failed; i++) {
      await job.draw(i, (picture) => next.drawImage(picture, 0, 0, width, height));
      const due = drawn.length ? drawn[drawn.length - 1] + 1000 / fps - performance.now() : 0;
      if (due > 0) await wait(due);
      ctx.drawImage(next.canvas, 0, 0);
      track.requestFrame();
      drawn.push(performance.now());
      cancelled = job.stop(i);
      if (cancelled) break;
    }
    await wait(200); // the last picture is still on its way to the recorder
  } finally {
    if (recorder.state !== "inactive") recorder.stop();
    track.stop();
  }
  await stopped;
  if (cancelled) return null;
  if (failed) throw failed;

  const input = new Input({ source: new BlobSource(new Blob(parts, { type: mimeType })), formats: ALL_FORMATS });
  try {
    const video = await input.getPrimaryVideoTrack();
    const codec = await video?.getCodec();
    const config = await video?.getDecoderConfig();
    if (!video || !codec || !config) throw new Error("The browser wrote nothing of the video");
    const raw: EncodedPacket[] = [];
    for await (const packet of new EncodedPacketSink(video).packets()) raw.push(packet);
    const first = raw[0]?.timestamp ?? 0;
    const at = placed(raw.map((p) => (p.timestamp - first) * 1000), drawn.map((t) => t - drawn[0]));
    const packets = at.map((i, n) => raw[n].clone({ timestamp: i / fps, duration: ((at[n + 1] ?? count) - i) / fps }));
    return { codec, config, packets };
  } finally {
    input.dispose();
  }
}
