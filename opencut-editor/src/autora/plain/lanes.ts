/**
 * Which reader of a clip a picture comes from. One file is read forward by one reader; while one part of it goes over into another (a
 * transition, a picture in a picture) two moments of it are in every picture, and one reader would have to go back and forth for each. So the
 * second moment asked for while the first is being fetched has a reader of its own. It also has to: a reader has three canvases and draws on them
 * in turn, so one that read on to the second moment drew over the first.
 */
interface Lane { at: number; busy: number }
const AHEAD = 1, BACK = 0.1, MOST = 4;

export class Lanes {
  private readonly of = new Map<string, Lane[]>();

  /** The reader for this moment of the clip (a number from 0), and what to call once it has answered. */
  take(mediaId: string, time: number): { lane: number; done: () => void } {
    let lanes = this.of.get(mediaId);
    if (!lanes) this.of.set(mediaId, (lanes = [{ at: time, busy: 0 }]));
    const near = lanes.map((l, i) => ({ i, off: Math.abs(time - l.at), fits: l.busy ? time === l.at : time >= l.at - BACK && time <= l.at + AHEAD }))
      .filter((l) => l.fits).sort((a, b) => a.off - b.off)[0];
    let lane = near?.i ?? lanes.findIndex((l) => !l.busy);
    if (lane < 0) lane = lanes.length < MOST ? lanes.push({ at: time, busy: 0 }) - 1 : MOST - 1;
    const taken = lanes[lane]!;
    taken.at = time;
    taken.busy += 1;
    return { lane, done: () => { taken.busy -= 1; } };
  }

  /** The names its readers are kept under; the first is the clip's own. */
  static key(mediaId: string, lane: number): string { return lane ? `${mediaId}#${lane + 1}` : mediaId; }
  forget(mediaId: string): string[] {
    this.of.delete(mediaId);
    return Array.from({ length: MOST }, (_, lane) => Lanes.key(mediaId, lane));
  }
}
