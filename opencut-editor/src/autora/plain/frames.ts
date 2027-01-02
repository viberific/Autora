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
/** How far the playing <video> may be behind the editor before it is moved on; and how far back the editor goes when it begins somewhere else. */
const DRIFT = 0.25;
/** How late a busy machine may be to ask for a picture. */
const LATE = 0.3;
/** The editor asked for nothing this long: it stopped, the clip is over, or the machine is busy. */
const REST_MS = 400;
/** After this long it is not a busy moment any more: how fast the editor goes through the clip is worked out anew. */
const ANEW_MS = 2000;
/** The most to wait for a picture to be ready after its moment was reached. A busy machine can take most of a second, and the old picture
    was drawn and kept as the new one; a page out of sight is never told, and once that is seen it does not wait as long again. */
const PAINT_MS = 2000, UNSEEN_MS = 250;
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
  /** The editor playing it: from which moment, when that was, the last moment asked for, and when. */
  private run: { time: number; at: number; last: number; seen: number } | null = null;
  /** Being moved on to another moment: since when; and how long the last move took, in seconds. */
  private moving: number | null = null;
  private slow = 0;
  /** When it was last seen that two places in the picture show this clip, at two moments: one <video> cannot play both. */
  private shared = -Infinity;
  /** The browser said nothing of the last picture it was asked for: the page is out of sight. */
  private untold = false;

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
      const done = (told: boolean) => { this.untold = !told; clearTimeout(late); video.cancelVideoFrameCallback(waiting); resolve(); };
      const look = () => {
        waiting = video.requestVideoFrameCallback((_now, { mediaTime }) => {
          if (mediaTime <= at + 0.002 && at - mediaTime < 1) done(true); else look();
        });
      };
      const late = setTimeout(() => done(false), this.untold || document.hidden ? UNSEEN_MS : PAINT_MS);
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
    this.rest = setTimeout(() => video.pause(), REST_MS);
    let run = this.run;
    const back = !run || time < run.last - DRIFT;
    if (!run || back || time - run.last > 1 || now - run.seen > ANEW_MS) {
      this.run = run = { time, at: now, last: time, seen: now };
      video.playbackRate = 1;
      const off = time - video.currentTime;
      if (off > DRIFT || (back && off < -DRIFT)) video.currentTime = time;
    }
    run.last = time;
    run.seen = now;
    if (video.seeking || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return this.shown;
    if (this.moving !== null) { this.slow = Math.min(1, (now - this.moving) / 1000); this.moving = null; }
    // A clip that was sped up or slowed down: how fast the editor goes through it, once that is more than being asked late.
    const gone = (now - run.at) / 1000, went = time - run.time;
    const speed = Math.abs(went - gone) < LATE + gone * 0.06 ? 1 : went / gone;
    /* It is kept beside the editor by its speed, and goes back never: that showed again what had just been seen. Far behind, it is moved on;
       far ahead (a clip slower than a <video> can go), it waits. */
    const behind = time - video.currentTime;
    const rate = Math.min(16, Math.max(0.1, speed * (Math.abs(behind) < 0.05 ? 1 : Math.max(0.25, 1 + behind * 1.5))));
    if (Math.abs(rate - video.playbackRate) > 0.06) video.playbackRate = Math.abs(rate - 1) < 0.06 ? 1 : rate;
    const picture = this.draw(video.currentTime);
    // Moved on to where the editor will be by the time the move is done: aimed at where it is now, a slow machine was behind again each time.
    if (behind > DRIFT && !video.ended) { this.moving = now; video.currentTime = time + speed * this.slow; }
    else if (behind < -DRIFT) video.pause();
    else if (video.paused && !video.ended) void video.play().catch(() => undefined);
    return picture;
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
  /** The last picture for the screen was one of a playing clip: near the moment it was asked for, not exactly it. */
  private near = false;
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
    if (this.exact) return clip.still(time);
    this.near = this.isPlaying();
    return this.near ? clip.playing(time) : clip.still(time);
  }

  /** The editor stands still, on a picture that is only near: the preview draws the exact one (vite.config.ts), though the moment is the same. */
  owes(): boolean { return this.near && !this.isPlaying(); }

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
