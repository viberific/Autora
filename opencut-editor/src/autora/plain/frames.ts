/**
 * The pictures of a clip, drawn from an ordinary <video>.
 *
 * A browser gives a page its video decoder (VideoDecoder) only at an https address, or on the machine itself. Autora at
 * home is usually http://umbrel.local, and there the editor showed every clip as a black square. A <video> plays anywhere,
 * so it is what the pictures are taken from when there is no decoder: played along while the editor plays, and moved to the
 * exact picture when it stands still or is being exported.
 */
import { holds } from "./pictures";

export interface ClipFrame { canvas: OffscreenCanvas; timestamp: number; duration: number }

export const canDecodeVideo = (): boolean => typeof VideoDecoder !== "undefined";

/** Whether this browser plays a video of this codec, as its <video> says. */
export function playsCodec(codec: string): boolean {
  const probe = document.createElement("video");
  return ["video/mp4", "video/webm"].some((type) => probe.canPlayType(`${type}; codecs="${codec}"`) !== "");
}

const WAIT_MS = 8000;
/** How far the playing <video> may be from where the editor is before it is put right. */
const DRIFT = 0.25;
/** The editor asked for nothing this long: it stopped, or the clip is over. */
const REST_MS = 400;
/** The most to wait for a picture to be ready after its moment was reached: a page out of sight is never told. */
const PAINT_MS = 250;
/** A moment past the start of a picture, so that rounding never lands on the one before it. */
const INSIDE = 0.0005;

const once = (video: HTMLVideoElement, event: string) =>
  new Promise<void>((resolve, reject) => {
    const done = (err?: Error) => {
      clearTimeout(late);
      video.removeEventListener(event, ok);
      video.removeEventListener("error", bad);
      if (err) reject(err); else resolve();
    };
    const ok = () => done();
    const bad = () => done(new Error("This browser cannot play the clip"));
    const late = setTimeout(() => done(new Error("The clip did not answer in time")), WAIT_MS);
    video.addEventListener(event, ok);
    video.addEventListener("error", bad);
  });

class Clip {
  /** Three take turns: the one the compositor holds is not drawn on while it holds it. */
  private readonly pool: OffscreenCanvas[] = [];
  private turn = 0;
  private shown: (ClipFrame & { at: number }) | null = null;
  private chain: Promise<unknown> = Promise.resolve();
  private rest: ReturnType<typeof setTimeout> | undefined;
  private run: { time: number; at: number; last: number } | null = null;
  /** When it was last seen that two places in the picture show this clip, at two moments: one <video> cannot play both. */
  private shared = -Infinity;

  private constructor(private readonly video: HTMLVideoElement, private readonly url: string) {}

  static async open(file: Blob): Promise<Clip> {
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    video.tabIndex = -1;
    video.setAttribute("aria-hidden", "true");
    // In the page though out of sight: some browsers draw no pictures of a video that is nowhere.
    video.style.cssText = "position:fixed;left:0;top:0;width:1px;height:1px;opacity:0;pointer-events:none";
    const clip = new Clip(video, URL.createObjectURL(file));
    document.body.append(video);
    video.src = clip.url;
    try {
      const ready = once(video, "loadeddata");
      // A phone loads nothing of a video until it is played.
      void video.play().then(() => video.pause()).catch(() => undefined);
      await ready;
    } catch (err) {
      clip.close();
      throw err;
    }
    return clip;
  }

  get size() { return { width: this.video.videoWidth, height: this.video.videoHeight }; }

  /** The picture at a moment, exactly. */
  still(time: number): Promise<ClipFrame | null> {
    const next = this.chain.then(() => this.seek(time));
    this.chain = next.catch(() => undefined);
    return next;
  }

  private async seek(time: number): Promise<ClipFrame | null> {
    const { video } = this;
    this.run = null;
    clearTimeout(this.rest);
    if (!video.paused) video.pause();
    const at = Math.min(Math.max(0, time) + INSIDE, Math.max(0, (video.duration || 0) - INSIDE));
    if (this.shown?.at === at) return this.shown;
    if (Math.abs(video.currentTime - at) > 1e-6) {
      const there = once(video, "seeked"), drawn = this.painted(at);
      video.currentTime = at;
      await there;
      await drawn;
    }
    if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) await once(video, "canplay");
    return this.draw(at);
  }

  /** The picture of that moment can be drawn. "seeked" comes a little before it can on a busy machine, and the old one was drawn. */
  private painted(at: number): Promise<void> {
    const { video } = this;
    if (!("requestVideoFrameCallback" in video)) return Promise.resolve();
    return new Promise((resolve) => {
      let waiting = 0;
      const done = () => { clearTimeout(late); video.cancelVideoFrameCallback(waiting); resolve(); };
      const look = () => {
        waiting = video.requestVideoFrameCallback((_now, { mediaTime }) => {
          if (mediaTime <= at + 0.002 && at - mediaTime < 1) done(); else look();
        });
      };
      const late = setTimeout(done, PAINT_MS);
      look();
    });
  }

  /** The picture while the editor plays: the <video> plays beside it, and whatever it shows now is the picture. */
  playing(time: number): ClipFrame | null | Promise<ClipFrame | null> {
    const { video } = this;
    const now = performance.now();
    if (now - this.shared < 1000) return this.still(time);
    if (this.run && Math.abs(time - this.run.last) > 1 && now - this.run.at < 200) {
      this.shared = now;
      return this.still(time);
    }
    clearTimeout(this.rest);
    this.rest = setTimeout(() => { this.run = null; video.pause(); }, REST_MS);
    if (!this.run || time < this.run.last || time - this.run.last > 1) {
      this.run = { time, at: now, last: time };
      video.playbackRate = 1;
      video.currentTime = time;
    }
    this.run.last = time;
    // A clip that was sped up or slowed down: how fast the editor goes through it, once that can be told.
    const gone = (now - this.run.at) / 1000;
    if (gone > 0.4) {
      const rate = Math.min(16, Math.max(0.1, (time - this.run.time) / gone));
      if (Math.abs(rate - video.playbackRate) > 0.06) video.playbackRate = Math.abs(rate - 1) < 0.06 ? 1 : rate;
    }
    if (video.seeking || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return this.shown;
    if (Math.abs(video.currentTime - time) > DRIFT && !video.ended) video.currentTime = time;
    else if (video.paused && !video.ended) void video.play().catch(() => undefined);
    return this.draw(video.currentTime);
  }

  private draw(at: number): ClipFrame {
    if (this.shown?.at === at) return this.shown;
    const { width, height } = this.size;
    let canvas = this.pool[this.turn];
    if (!canvas || canvas.width !== width || canvas.height !== height) canvas = this.pool[this.turn] = new OffscreenCanvas(width, height);
    this.turn = (this.turn + 1) % 3;
    canvas.getContext("2d")?.drawImage(this.video, 0, 0, width, height);
    this.shown = { canvas, timestamp: at, duration: 0, at };
    holds(canvas, this.shown);
    return this.shown;
  }

  close(): void {
    clearTimeout(this.rest);
    this.video.pause();
    this.video.removeAttribute("src");
    this.video.load();
    this.video.remove();
    URL.revokeObjectURL(this.url);
  }
}

/** One picture of a file, for its thumbnail. */
export async function pictureOf(file: Blob, time: number): Promise<OffscreenCanvas | null> {
  const clip = await Clip.open(file);
  try { return (await clip.still(time))?.canvas ?? null; } finally { clip.close(); }
}

class ClipFrames {
  private readonly clips = new Map<string, Promise<Clip>>();
  /** A picture is being taken, or a video exported: every one is the exact one, though the editor may be playing. */
  private exact = 0;
  /** Whether the editor is playing: main.tsx says how to know. */
  isPlaying: () => boolean = () => false;

  async frameAt({ mediaId, file, time }: { mediaId: string; file: Blob; time: number }): Promise<ClipFrame | null> {
    let opening = this.clips.get(mediaId);
    if (!opening) {
      opening = Clip.open(file);
      this.clips.set(mediaId, opening);
    }
    const clip = await opening.catch((err: unknown) => {
      console.warn("The clip could not be shown:", err);
      return null; // kept: a file the browser cannot play is not opened again for every picture
    });
    if (!clip) return null;
    return this.exact === 0 && this.isPlaying() ? clip.playing(time) : clip.still(time);
  }

  async exactly<T>(work: () => Promise<T>): Promise<T> {
    this.exact += 1;
    try { return await work(); } finally { this.exact -= 1; }
  }

  clear(mediaId: string): void {
    void this.clips.get(mediaId)?.then((clip) => clip.close()).catch(() => undefined);
    this.clips.delete(mediaId);
  }

  clearAll(): void { for (const id of [...this.clips.keys()]) this.clear(id); }
}

export const clipFrames = new ClipFrames();
