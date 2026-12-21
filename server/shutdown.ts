/**
 * Closing things down when the process is asked to stop.
 *
 * Docker (and Umbrel) kill the container 10 s after asking it to stop. Closing each browser and preview one after another
 * could take longer than that with a few open, and whatever was waiting to be written then went with the process. So the
 * closes start together, and the wait for them has a deadline: what has not closed by then is left to the kill.
 */

interface Closed {
  /** Closes that threw or rejected. */
  failed: number;
  /** Closes still running when the deadline came. */
  pending: number;
}

export async function closeAll(closers: (() => unknown)[], deadlineMs: number): Promise<Closed> {
  let failed = 0;
  let pending = closers.length;
  const each = closers.map(async (close) => {
    try {
      await close();
    } catch {
      failed += 1;
    } finally {
      pending -= 1;
    }
  });
  let timer: NodeJS.Timeout | undefined;
  const deadline = new Promise<void>((done) => { timer = setTimeout(done, deadlineMs); });
  await Promise.race([Promise.all(each), deadline]);
  clearTimeout(timer);
  return { failed, pending };
}
