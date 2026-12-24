/**
 * A change sent to the server and sent again, because the connection went before the answer was back (src/lib/officeSaves.ts, `through`):
 * the second gets the answer of the first, and nothing is done twice.
 *
 * A page counts its calls and says with each, in `X-Autora-Call`, `<itself>.<this call>.<the first it still waits for>`: answers before
 * that one have arrived and are let go, so what is kept is what is on its way.
 */
const KEEP_MS = 15 * 60_000;

export class Once {
  private pages = new Map<string, { calls: Map<number, Promise<unknown>>; timer: NodeJS.Timeout }>();

  /** Do `work` for the call named `call`, or give the answer it had. `of` is what the page's calls are about (a chat's document). */
  answer<T>(of: string, call: string | undefined, work: () => Promise<T>): Promise<T> {
    const m = /^([\w-]{4,60})\.(\d{1,12})\.(\d{1,12})$/.exec(call ?? "");
    if (!m) return work();
    const id = `${of} ${m[1]}`, n = Number(m[2]), waits = Number(m[3]);
    let page = this.pages.get(id);
    if (page) clearTimeout(page.timer);
    else this.pages.set(id, page = { calls: new Map(), timer: undefined as unknown as NodeJS.Timeout });
    page.timer = setTimeout(() => this.pages.delete(id), KEEP_MS);
    page.timer.unref?.();
    for (const at of page.calls.keys()) if (at < waits) page.calls.delete(at);
    let had = page.calls.get(n) as Promise<T> | undefined;
    if (!had) {
      had = work();
      had.catch(() => undefined);
      page.calls.set(n, had);
    }
    return had;
  }
}
