/**
 * The media library the editor reads and writes video with, which also works where the browser gives a page no decoders:
 * at a plain http address (http://umbrel.local, where Autora usually is at home) there is no VideoDecoder, no AudioDecoder
 * and no encoder. `mediabunny` is aliased to this file (vite.config.ts); `mediabunny-itself` is the library.
 *
 * Pictures are plain/frames.ts, sound plain/sound.ts, encoding plain/record.ts (used by the exporter, overlay/web).
 */
import {
  CustomVideoDecoder, VideoSampleSink as Samples, registerDecoder, type Input, type InputAudioTrack, type InputVideoTrack, type VideoCodec,
} from "mediabunny-itself";
import { canDecodeVideo, pictureOf, playsCodec } from "../plain/frames";
import { plainAudioSink } from "../plain/sound";

export * from "mediabunny-itself";

/** The file a track is read from: what the editor's Input was made with. */
const fileOf = (track: { input: Input }): Blob => (track.input.source as unknown as { _blob: Blob })._blob;

if (!canDecodeVideo()) {
  /** Says which clips can be shown, as the <video> that shows them does. The library never decodes with it. */
  class Shown extends CustomVideoDecoder {
    static override supports(_codec: VideoCodec, config: VideoDecoderConfig): boolean { return playsCodec(config.codec); }
    init(): void { throw new Error("Pictures come from plain/frames.ts here"); }
    decode(): void { /* never called */ }
    flush(): void { /* never called */ }
    close(): void { /* nothing is open */ }
  }
  registerDecoder(Shown);
}

export const AudioBufferSink = plainAudioSink((track: InputAudioTrack) => fileOf(track));

/** What the editor asks of a clip's picture when it makes its thumbnail. */
interface Picture { draw: (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) => void; close: () => void }

export class VideoSampleSink {
  constructor(private readonly track: InputVideoTrack) {}

  async getSample(time: number): Promise<Picture | null> {
    if (canDecodeVideo()) return new Samples(this.track).getSample(time);
    const canvas = await pictureOf(fileOf(this.track), time);
    return canvas && { draw: (ctx, x, y, w, h) => ctx.drawImage(canvas, x, y, w, h), close: () => undefined };
  }
}
