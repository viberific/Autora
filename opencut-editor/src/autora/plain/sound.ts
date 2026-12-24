/**
 * The sound of a clip where the browser has no AudioDecoder: at a plain http address, and in Safari before version 26.
 *
 * `decodeAudioData` is there everywhere, but it takes a whole file. So the sound is taken out of the clip as it is (the
 * packets copied into a file of their own, nothing decoded, so a long recording's pictures are never read into memory),
 * decoded once, and handed out in pieces the way the decoder would.
 */
import {
  AudioBufferSink as Sink, BufferTarget, EncodedAudioPacketSource, EncodedPacketSink, Mp4OutputFormat, Output,
  type InputAudioTrack, type WrappedAudioBuffer,
} from "mediabunny-itself";

interface Whole { buffer: AudioBuffer; /** Where in the clip its first sample is, in seconds. */ from: number }

const RATE = 48_000;
const PIECE = 0.5;
/** Kept as long as the clip's file is. */
const kept = new WeakMap<object, Promise<Whole | null>>();

/** The clip's sound as a file of its own, and when it starts. */
async function soundFile(track: InputAudioTrack): Promise<{ bytes: ArrayBuffer; from: number } | null> {
  const codec = await track.getCodec();
  const config = await track.getDecoderConfig();
  if (!codec || !config) return null;
  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat(), target });
  const source = new EncodedAudioPacketSource(codec);
  output.addAudioTrack(source);
  await output.start();
  let from: number | null = null;
  for await (const packet of new EncodedPacketSink(track).packets()) {
    from ??= packet.timestamp;
    await source.add(packet.clone({ timestamp: Math.max(0, packet.timestamp - from) }), { decoderConfig: config });
  }
  source.close();
  await output.finalize();
  return target.buffer && from !== null ? { bytes: target.buffer, from } : null;
}

async function whole(track: InputAudioTrack): Promise<Whole | null> {
  const sound = await soundFile(track);
  if (!sound) return null;
  // An offline context decodes without the page having been clicked, and leaves nothing open.
  const buffer = await new OfflineAudioContext(2, 1, RATE).decodeAudioData(sound.bytes);
  return { buffer, from: sound.from };
}

function wholeOf(track: InputAudioTrack, file: object): Promise<Whole | null> {
  let sound = kept.get(file);
  if (!sound) {
    sound = whole(track).catch((err: unknown) => {
      console.warn("The clip's sound could not be read:", err);
      return null;
    });
    kept.set(file, sound);
  }
  return sound;
}

/** The library's AudioBufferSink, which also works without a decoder. `fileOf`: the file a track came from. */
export function plainAudioSink(fileOf: (track: InputAudioTrack) => object) {
  return class AudioBufferSink extends Sink {
    constructor(private readonly track: InputAudioTrack) { super(track); }

    override buffers(start?: number, end?: number): AsyncGenerator<WrappedAudioBuffer, void, unknown> {
      return typeof AudioDecoder === "undefined" ? this.pieces(start ?? 0, end ?? Infinity) : super.buffers(start, end);
    }

    private async *pieces(start: number, end: number): AsyncGenerator<WrappedAudioBuffer, void, unknown> {
      const sound = await wholeOf(this.track, fileOf(this.track));
      if (!sound) return;
      const { buffer, from } = sound;
      const { sampleRate, numberOfChannels, length } = buffer;
      const last = Math.min(length, Math.ceil((end - from) * sampleRate));
      for (let at = Math.max(0, Math.floor((start - from) * sampleRate)); at < last; at += PIECE * sampleRate) {
        const size = Math.min(PIECE * sampleRate, last - at);
        const piece = new AudioBuffer({ length: size, numberOfChannels, sampleRate });
        for (let c = 0; c < numberOfChannels; c++) piece.copyToChannel(buffer.getChannelData(c).subarray(at, at + size), c);
        yield { buffer: piece, timestamp: from + at / sampleRate, duration: size / sampleRate };
      }
    }
  };
}
